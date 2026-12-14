/**
 * The profile registry behind the Dataset Profiles tab. It works like the alignment registry
 * (see registryStore.ts):
 * - The registry file, public/registry/profiles.ttl in this repository, is published with the hub
 *   and loaded at startup. Changing that file changes the registry for everyone.
 * - Profiles that users add in the hub are kept in their browser and listed on top of the file's.
 * - Users can edit any registry profile. The edit is kept in their browser and listed instead of the
 *   file's profile. It changes only the values the user changed: the profile's other statements, such
 *   as its other resources and the languages of its texts, stay as they are.
 * - Downloading the registry gives the file with the browser's profiles: added and edited.
 *
 * A dataset profile is a prof:Profile. Its validation resource, such as its SHACL shapes, is a
 * prof:ResourceDescriptor with prof:hasRole role:validation. The descriptor's dct:conformsTo names
 * the validation language, and its prof:hasArtifact is the URL of the document that holds the
 * resource or, as the alignment registry keeps queries and mappings, the resource's text.
 */

import type { Quad, Quad_Subject, Term } from "@rdfjs/types";
import { createStore, DataFactory, getSubjects, parseQuads, type QuadStore } from "./rdf";
import { extractObject } from "./util";
import { pickLiteral } from "./DcatCatalogLoader";
import { preferredLanguages } from "./datasetNormalization";
import {
  entryQuads,
  readBrowserAdditions,
  registryFileWithBrowserEntries,
  replaceText,
  setModified,
  turtleIri,
  turtleLiteral,
  turtleLongLiteral,
  writeBrowserAdditions,
  writeTurtle,
  type BrowserAddition,
} from "./registryStore";
import type { CompactObject, Profile } from "./types";
// A type only: a value import would put Monaco (several megabytes) in the page's first load.
import type { EditorLanguage } from "./monacoEditor";

export const PROFILE_REGISTRY_FILE_URL = new URL(`${import.meta.env.BASE_URL}registry/profiles.ttl`, window.location.href).href;

const STORAGE_KEY = "semantic-assets-hub:profile-registry";
const PROF = "http://www.w3.org/ns/dx/prof/";
const DCT = "http://purl.org/dc/terms/";
const SHACL = "http://www.w3.org/ns/shacl#";
const DCAT = "http://www.w3.org/ns/dcat#";
const RDF_TYPE = DataFactory.namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
const PROF_PROFILE = DataFactory.namedNode(`${PROF}Profile`);
const PROF_HAS_RESOURCE = `${PROF}hasResource`;
const PROF_HAS_ROLE = `${PROF}hasRole`;
const PROF_HAS_ARTIFACT = `${PROF}hasArtifact`;
const DCT_CONFORMS_TO = `${DCT}conformsTo`;
const DCAT_MEDIA_TYPE = `${DCAT}mediaType`;

/** The prof:hasRole of a profile's validation resource. */
const VALIDATION_ROLE = `${PROF}role/validation`;

/** An absolute IRI: a scheme, then no characters that IRIs cannot have. */
const ABSOLUTE_IRI = /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^`\\]+$/;

/** The prefixes the Turtle of browser additions uses, by name. */
const PREFIX_NAMESPACES: Record<string, string> = {
  prof: PROF,
  role: `${PROF}role/`,
  dct: DCT,
  dcat: DCAT,
  xsd: "http://www.w3.org/2001/XMLSchema#",
};
const PREFIXES = Object.entries(PREFIX_NAMESPACES).map(([name, namespace]) => `@prefix ${name}: <${namespace}> .`).join("\n");

/** The languages a validation resource can be in. */
export type ValidationLanguage = "shacl" | "shex" | "json-schema";

export interface ValidationLanguageInfo {
  /** The language's name. */
  label: string;
  /** What a validation resource in the language is called, as in "Enter the SHACL shapes". */
  resource: string;
  /** The standard that the resource descriptor's dct:conformsTo names. */
  standard: string;
  /** IRIs that name the standard too: these, and IRIs under them, such as a JSON Schema draft. */
  aliases: string[];
  /** The format of a resource entered as text, and its media type. */
  textFormat: string;
  mediaType: string;
}

export const VALIDATION_LANGUAGES: Record<ValidationLanguage, ValidationLanguageInfo> = {
  shacl: {
    label: "SHACL",
    resource: "SHACL shapes",
    standard: "https://www.w3.org/TR/shacl/",
    aliases: ["https://www.w3.org/TR/shacl", "http://www.w3.org/ns/shacl"],
    textFormat: "Turtle",
    mediaType: "text/turtle",
  },
  shex: {
    label: "ShEx",
    resource: "ShEx schema",
    standard: "http://shex.io/shex-semantics/",
    aliases: ["http://shex.io/shex-semantics", "https://shex.io/shex-semantics", "http://www.w3.org/ns/shex"],
    textFormat: "ShExC",
    mediaType: "text/shex",
  },
  "json-schema": {
    label: "JSON Schema",
    resource: "JSON Schema",
    standard: "https://json-schema.org/",
    aliases: ["https://json-schema.org", "http://json-schema.org"],
    textFormat: "JSON",
    mediaType: "application/schema+json",
  },
};

/** The code editor's language for each validation language: SHACL shapes are written in Turtle. */
export const EDITOR_LANGUAGES: Record<ValidationLanguage, EditorLanguage> = {
  shacl: "turtle",
  shex: "shex",
  "json-schema": "json",
};

export interface ProfileRegistryState {
  fileUrl: string;
  status: "loading" | "ready" | "error";
  /** Why the registry file could not be loaded. */
  error?: string;
  /** The registry's dct:title, from the file. */
  title?: string;
  /** The registry file as loaded, to build the download from. */
  fileText?: string;
  fileProfiles: Profile[];
  browserAdditions: BrowserAddition[];
  browserProfiles: Profile[];
}

export const INITIAL_PROFILE_REGISTRY_STATE: ProfileRegistryState = {
  fileUrl: PROFILE_REGISTRY_FILE_URL,
  status: "loading",
  fileProfiles: [],
  browserAdditions: [],
  browserProfiles: [],
};

/** Where a validation resource is: entered in the hub as text, or in a document the profile links to. */
export type ValidationSource = "text" | "link";

/** What the user enters for a new dataset profile, or for an edit of one. */
export interface NewProfile {
  name: string;
  /** The profile's IRI. When it is empty, the hub makes a urn:uuid IRI. An edit keeps the profile's IRI. */
  iri: string;
  description: string;
  validation: {
    /**
     * The validation language. Only an edit can leave it unset: the registry names a language that the
     * hub does not know, such as CSV on the Web, and the edit keeps it.
     */
    language: ValidationLanguage | undefined;
    source: ValidationSource;
    /** The URL of the document that holds the resource, or the resource's text. Empty: the profile has none. */
    artifact: string;
    /** The standard that the resource descriptor names (its dct:conformsTo), as the profile states it. */
    standard?: string;
  };
}

/** A profile's validation resource, as the Dataset Profiles tab shows it. */
export interface ValidationResource {
  /** The URL of the document that holds the resource, or the resource's text. */
  artifact: string;
  /** Whether the artifact is a URL to fetch the resource from. */
  isLink: boolean;
  /** The language that the descriptor's dct:conformsTo names, when the hub knows it. */
  language?: ValidationLanguage;
  /** The descriptor's dct:conformsTo. */
  standard?: string;
}

/**
 * Loads the registry file and this browser's additions. When the file cannot be loaded, the
 * result says why, and the browser's profiles are still listed.
 */
export async function loadProfileRegistry(): Promise<ProfileRegistryState> {
  const browserAdditions = readBrowserAdditions(STORAGE_KEY);
  const browserProfiles: Profile[] = [];
  for (const addition of browserAdditions) {
    try {
      browserProfiles.push(await readAddition(addition));
    } catch (error) {
      console.error("Skipping a dataset profile kept in this browser", addition.id, error);
    }
  }

  const loaded = { ...INITIAL_PROFILE_REGISTRY_STATE, browserAdditions, browserProfiles };
  try {
    const response = await fetch(PROFILE_REGISTRY_FILE_URL, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`);
    const fileText = await response.text();
    const store = createStore(await parseQuads(fileText, PROFILE_REGISTRY_FILE_URL));
    return {
      ...loaded,
      status: "ready",
      fileText,
      title: pickLiteral(store, DataFactory.namedNode(PROFILE_REGISTRY_FILE_URL), `${DCT}title`, preferredLanguages()),
      fileProfiles: extractProfiles(store, "registry"),
    };
  } catch (error) {
    console.error("Could not load the profile registry file", error);
    return { ...loaded, status: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The registry's profiles: the file's, each in its edited version when it was edited in this browser,
 * then those added in this browser.
 */
export function registryProfiles(registry: ProfileRegistryState): Profile[] {
  const inFile = new Set(registry.fileProfiles.map((profile) => profile.id));
  const inBrowser = new Map(registry.browserProfiles.map((profile) => [profile.id, profile]));
  return [
    ...registry.fileProfiles.map((profile): Profile => {
      const edited = inBrowser.get(profile.id);
      return edited ? { ...edited, origin: "edited" } : profile;
    }),
    ...registry.browserProfiles.filter((profile) => !inFile.has(profile.id)),
  ];
}

/** What the profile form shows to edit a profile: its title, description and first validation resource. */
export function profileFormValues(profile: Profile): NewProfile {
  const resource = validationResources(profile)[0];
  return {
    name: textOf(profile.title) ?? "",
    iri: profile.id,
    description: textOf(profile.description) ?? "",
    validation: resource
      ? { language: resource.language, source: resource.isLink ? "link" : "text", artifact: resource.artifact, standard: resource.standard }
      : { language: "shacl", source: "text", artifact: "" },
  };
}

/**
 * Checks an edit of a registry profile, and describes the edited profile in Turtle. Returns the block to
 * keep in the browser and the profile read back from it. The edit starts from the profile as this browser
 * lists it: its edited version, or the file's. Only the values the form changed change. Throws an Error
 * whose message tells the user what to fix.
 */
export async function prepareProfileEdit(
  registry: ProfileRegistryState,
  id: string,
  input: NewProfile,
): Promise<{ addition: BrowserAddition; profile: Profile }> {
  const store = await entryStore(registry, id);
  const node = DataFactory.namedNode(id);
  const current = extractProfiles(store, "registry").find((profile) => profile.id === id);
  if (!current) throw new Error("The hub no longer finds this profile in the registry. Reload the page and try again.");
  const before = profileFormValues(current);

  if (!input.name.trim()) throw new Error("Give the profile a name.");
  const validationChanged = input.validation.language !== before.validation.language
    || input.validation.source !== before.validation.source
    || input.validation.artifact.trim() !== before.validation.artifact.trim();
  // A profile without a validation resource can stay without one.
  if (validationChanged && (input.validation.artifact.trim() || before.validation.artifact)) await checkValidation(input.validation);

  let quads = entryQuads(store, node);
  quads = replaceText(quads, node, `${DCT}title`, before.name, input.name);
  quads = replaceText(quads, node, `${DCT}description`, before.description, input.description);
  if (validationChanged) quads = editValidation(quads, node, before.validation, input.validation);
  quads = setModified(quads, node, new Date());

  const addition = { id, turtle: writeTurtle(quads, { prefixes: PREFIX_NAMESPACES, base: PROFILE_REGISTRY_FILE_URL }) };
  return { addition, profile: await readAddition(addition) };
}

/** The store that holds the profile as this browser lists it: its edited version, or the registry file. */
async function entryStore(registry: ProfileRegistryState, id: string): Promise<QuadStore> {
  const kept = registry.browserAdditions.find((addition) => addition.id === id);
  if (kept) return createStore(await parseQuads(`${PREFIXES}\n\n${kept.turtle}`, PROFILE_REGISTRY_FILE_URL));
  if (registry.fileText !== undefined) return createStore(await parseQuads(registry.fileText, PROFILE_REGISTRY_FILE_URL));
  throw new Error("The registry file is not loaded, so its profiles cannot be edited.");
}

/**
 * The profile's quads with its validation resource changed as the form says. The resource changed is
 * the one the form showed: the validation resource with the artifact the form started from. Its other
 * statements, such as its title, stay. Its standard changes only with its language, and its media type
 * is the language's for a text, and the server's to say for a link (one that was given stays, unless
 * the language or the kind of artifact changed).
 */
function editValidation(quads: Quad[], profile: Quad_Subject, before: NewProfile["validation"], after: NewProfile["validation"]): Quad[] {
  const has = (subject: Term, predicate: string, value?: string) =>
    quads.some((quad) => quad.subject.equals(subject) && quad.predicate.value === predicate && (value === undefined || quad.object.value.trim() === value));
  const descriptor = quads
    .filter((quad) => quad.subject.equals(profile) && quad.predicate.value === PROF_HAS_RESOURCE)
    .map((quad) => quad.object)
    .find((node) => has(node, PROF_HAS_ROLE, VALIDATION_ROLE) && has(node, PROF_HAS_ARTIFACT, before.artifact.trim()));

  const artifact = after.artifact.trim();
  const info = after.language ? VALIDATION_LANGUAGES[after.language] : undefined;
  const languageChanged = after.language !== before.language;
  const value = after.source === "link" ? DataFactory.namedNode(artifact) : DataFactory.literal(artifact);
  const property = (subject: Quad_Subject, predicate: string, object: Quad["object"]) => DataFactory.quad(subject, DataFactory.namedNode(predicate), object);

  // The descriptor is described with the profile, as a blank node: change its statements.
  if (descriptor && descriptor.termType === "BlankNode") {
    const dropped = new Set([PROF_HAS_ARTIFACT]);
    if (languageChanged) dropped.add(DCT_CONFORMS_TO);
    if (after.source === "text" ? !!info : languageChanged || before.source === "text") dropped.add(DCAT_MEDIA_TYPE);
    const kept = quads.filter((quad) => !(quad.subject.equals(descriptor) && dropped.has(quad.predicate.value)));
    const added = [
      ...(languageChanged && info ? [property(descriptor, DCT_CONFORMS_TO, DataFactory.namedNode(info.standard))] : []),
      ...(after.source === "text" && info ? [property(descriptor, DCAT_MEDIA_TYPE, DataFactory.literal(info.mediaType))] : []),
      property(descriptor, PROF_HAS_ARTIFACT, value),
    ];
    return [...kept, ...added];
  }

  // No validation resource yet, or one described on its own: link a new one, as a new profile has it.
  const kept = descriptor
    ? quads.filter((quad) => !(quad.subject.equals(profile) && quad.predicate.value === PROF_HAS_RESOURCE && quad.object.equals(descriptor)))
    : quads;
  if (!artifact) return kept;
  const node = DataFactory.blankNode();
  return [
    ...kept,
    property(profile, PROF_HAS_RESOURCE, node),
    property(node, RDF_TYPE.value, DataFactory.namedNode(`${PROF}ResourceDescriptor`)),
    property(node, PROF_HAS_ROLE, DataFactory.namedNode(VALIDATION_ROLE)),
    ...(info ? [property(node, DCT_CONFORMS_TO, DataFactory.namedNode(info.standard))] : []),
    ...(after.source === "text" && info ? [property(node, DCAT_MEDIA_TYPE, DataFactory.literal(info.mediaType))] : []),
    property(node, PROF_HAS_ARTIFACT, value),
  ];
}

/**
 * Checks a new profile and describes it in Turtle. Returns the block to keep in the browser and
 * the profile read back from it. `known` are the profiles the hub lists, whose IRIs a new profile
 * cannot take. Throws an Error whose message tells the user what to fix.
 */
export async function prepareProfileAddition(
  input: NewProfile,
  known: Profile[],
): Promise<{ addition: BrowserAddition; profile: Profile }> {
  const id = input.iri.trim() || `urn:uuid:${crypto.randomUUID()}`;
  await checkProfile(input, id, known);
  const { language } = input.validation;
  if (!language) throw new Error("Choose the language of the validation resource.");
  const addition = { id, turtle: profileTurtle({ ...input, validation: { ...input.validation, language } }, id, new Date()) };
  return { addition, profile: await readAddition(addition) };
}

/** Keeps the additions in this browser. Best effort: this is a proof of concept. */
export function saveProfileAdditions(additions: BrowserAddition[]): void {
  writeBrowserAdditions(STORAGE_KEY, additions);
}

/** The registry file with this browser's profiles, added and edited, to replace public/registry/profiles.ttl. */
export function profileRegistryDownloadText(registry: ProfileRegistryState): string {
  const inFile = new Set(registry.fileProfiles.map((profile) => profile.id));
  return registryFileWithBrowserEntries({
    fileText: registry.fileText,
    fileUrl: PROFILE_REGISTRY_FILE_URL,
    fallback: "# Semantic Assets Hub profile registry",
    prefixes: PREFIXES,
    added: { heading: "# Dataset profiles added in the browser", entries: registry.browserAdditions.filter((addition) => !inFile.has(addition.id)) },
    edited: { heading: "# Dataset profiles edited in the browser", entries: registry.browserAdditions.filter((addition) => inFile.has(addition.id)) },
  });
}

/** A profile's validation resources: its resource descriptors with prof:hasRole role:validation. */
export function validationResources(profile: Profile): ValidationResource[] {
  return asArray(profile.hasResource).flatMap((resource) => {
    if (!isObject(resource) || !asArray(resource.hasRole).some((role) => idOf(role) === VALIDATION_ROLE)) return [];
    const artifact = idOf(asArray(resource.hasArtifact)[0])?.trim();
    if (!artifact) return [];
    return [{ artifact, isLink: isHttpUrl(artifact), language: languageOf(resource.conformsTo), standard: idOf(asArray(resource.conformsTo)[0]) }];
  });
}

/** The profiles the store describes under an IRI, as the Dataset Profiles tab shows them. */
function extractProfiles(store: QuadStore, origin: NonNullable<Profile["origin"]>): Profile[] {
  const languages = preferredLanguages();
  return getSubjects(store, RDF_TYPE, PROF_PROFILE)
    .filter((node) => node.termType === "NamedNode")
    .map((node) => ({
      ...(extractObject(node, store, true) as Profile),
      id: node.value,
      title: pickLiteral(store, node, `${DCT}title`, languages),
      description: pickLiteral(store, node, `${DCT}description`, languages),
      origin,
    }));
}

async function readAddition(addition: BrowserAddition): Promise<Profile> {
  const store = createStore(await parseQuads(`${PREFIXES}\n\n${addition.turtle}`, PROFILE_REGISTRY_FILE_URL));
  const profile = extractProfiles(store, "browser").find((found) => found.id === addition.id);
  if (!profile) throw new Error("The profile could not be read back from its Turtle.");
  return profile;
}

async function checkProfile(input: NewProfile, id: string, known: Profile[]): Promise<void> {
  if (!input.name.trim()) throw new Error("Give the profile a name.");
  if (!ABSOLUTE_IRI.test(id)) {
    throw new Error("The IRI must be absolute and have no spaces, such as https://example.org/profiles/traffic-counts.");
  }
  const listed = known.find((profile) => profile.id === id);
  if (listed) {
    const title = typeof listed.title === "string" && listed.title ? `: ${listed.title}` : "";
    throw new Error(`The hub lists a profile with this IRI already${title}.`);
  }

  await checkValidation(input.validation);
}

/** Checks a validation resource as the form gives it. A resource in a language the hub does not know is kept as entered. */
async function checkValidation({ language, source, artifact: entered }: NewProfile["validation"]): Promise<void> {
  const artifact = entered.trim();
  const resource = language ? VALIDATION_LANGUAGES[language].resource : "validation resource";
  if (source === "link") {
    if (!isHttpUrl(artifact)) throw new Error(`Enter the http(s) URL of the document that holds the ${resource}.`);
    return;
  }
  if (!artifact) throw new Error(`Enter the ${resource}.`);

  if (language === "shacl") {
    let quads: Quad[];
    try {
      quads = await parseQuads(artifact, PROFILE_REGISTRY_FILE_URL);
    } catch (error) {
      throw new Error(`The SHACL shapes are not valid Turtle: ${error instanceof Error ? error.message : String(error)}`);
    }
    const usesShacl = quads.some((quad) =>
      [quad.predicate, quad.object].some((term) => term.termType === "NamedNode" && term.value.startsWith(SHACL)));
    if (!usesShacl) throw new Error("The shapes use no SHACL terms, such as sh:NodeShape or sh:property.");
  } else if (language === "json-schema") {
    let schema: unknown;
    try {
      schema = JSON.parse(artifact);
    } catch (error) {
      throw new Error(`The JSON Schema is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (typeof schema !== "boolean" && !isObject(schema)) throw new Error("A JSON Schema is a JSON object, or true or false.");
  }
  // The hub has no ShEx parser, so a ShEx schema is kept as entered.
}

/** The Turtle that describes a new profile, in the registry's model (see the module comment). */
function profileTurtle(input: NewProfile & { validation: { language: ValidationLanguage } }, id: string, created: Date): string {
  const { language, source } = input.validation;
  const artifact = input.validation.artifact.trim();
  const { standard, mediaType } = VALIDATION_LANGUAGES[language];
  const lines = [`${turtleIri(id)} a prof:Profile ;`, `    dct:title ${turtleLiteral(input.name.trim())} ;`];
  if (input.description.trim()) lines.push(`    dct:description ${turtleLiteral(input.description.trim())} ;`);
  lines.push(
    `    dct:created ${turtleLiteral(created.toISOString())}^^xsd:dateTime ;`,
    "    prof:hasResource [",
    "        a prof:ResourceDescriptor ;",
    "        prof:hasRole role:validation ;",
    `        dct:conformsTo ${turtleIri(standard)} ;`,
  );
  // The media type of a linked document is the server's to say.
  if (source === "text") lines.push(`        dcat:mediaType ${turtleLiteral(mediaType)} ;`);
  lines.push(
    `        prof:hasArtifact ${source === "link" ? turtleIri(artifact) : turtleLongLiteral(artifact)}`,
    "    ] .",
  );
  return lines.join("\n");
}

/** The validation language that a dct:conformsTo value names, if the hub knows it. */
function languageOf(conformsTo: unknown): ValidationLanguage | undefined {
  for (const value of asArray(conformsTo)) {
    const iri = idOf(value)?.replace(/[/#]+$/, "");
    if (!iri) continue;
    for (const [language, info] of Object.entries(VALIDATION_LANGUAGES) as [ValidationLanguage, ValidationLanguageInfo][]) {
      if (info.aliases.some((alias) => iri === alias || iri.startsWith(`${alias}/`))) return language;
    }
  }
  return undefined;
}

function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

/** The first text in a value: the value itself, or its first item. */
function textOf(value: unknown): string | undefined {
  const first = asArray(value)[0];
  return typeof first === "string" && first ? first : undefined;
}

/** A value's IRI or text: the value itself when it is a string, or the id of the object it is. */
function idOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (isObject(value) && typeof value.id === "string") return value.id;
  return undefined;
}

function asArray(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function isObject(value: unknown): value is CompactObject {
  return !!value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}
