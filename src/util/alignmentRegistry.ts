/**
 * The alignment registry behind the Semantic Alignments tab.
 *
 * - The registry file, public/registry/alignments.ttl in this repository, is published with the hub
 *   and loaded at startup. Changing that file changes the registry for everyone.
 * - Pipelines that users add in the hub are kept in their browser (localStorage) as Turtle, one block
 *   per pipeline, and listed on top of the file's. This is a proof of concept, so that storage is best
 *   effort.
 * - Users can edit any registry pipeline. The edit is kept in their browser and listed instead of the
 *   file's pipeline. It changes only the values the user changed; the pipeline's type stays.
 * - Downloading the registry gives the file with the browser's pipelines: added and edited.
 * The profile registry works the same way; registryStore.ts holds what the two share.
 */

import type { Quad, Quad_Subject } from "@rdfjs/types";
import { createStore, DataFactory, getObjects, parseQuads } from "./rdf";
import { ALIGNMENT_ROLES, extractPipelines, SMAP_NS as SMAP } from "./PipelineExtractor";
import {
  entryQuads,
  insertAfter,
  readBrowserAdditions,
  registryFileWithBrowserEntries,
  replaceText,
  setModified,
  turtleIri as iri,
  turtleLiteral as literal,
  turtleLongLiteral as longLiteral,
  writeBrowserAdditions,
  writeTurtle,
  type BrowserAddition,
} from "./registryStore";
import type { AlignmentKind, MappingSyntax, Pipeline } from "./types";
import { YAML_MEDIA_TYPE, YARRRML_SPEC, yarrrmlToRml } from "./yarrrml";

export type { BrowserAddition } from "./registryStore";

export const REGISTRY_FILE_URL = new URL(`${import.meta.env.BASE_URL}registry/alignments.ttl`, window.location.href).href;

/** The docker image that runs SPARQL-based pipelines, as in the docker-compose export. */
export const SPARQL_PIPELINE_IMAGE = "ghcr.io/dexagod/ldes-sparql-graphstore-pipeline:latest";

const STORAGE_KEY = "semantic-assets-hub:alignment-registry";
const PROF = "http://www.w3.org/ns/dx/prof/";
const DCAT = "http://www.w3.org/ns/dcat#";
const DCT_TITLE = "http://purl.org/dc/terms/title";
const DCT_FORMAT = "http://purl.org/dc/terms/format";
const DCT_CONFORMS_TO = "http://purl.org/dc/terms/conformsTo";
const DCAT_KEYWORD = `${DCAT}keyword`;
const RML_NAMESPACES = ["http://w3id.org/rml/", "http://semweb.mmlab.be/ns/rml#", "http://www.w3.org/ns/r2rml#"];

/** The media type of a pipeline's query or mapping. */
function mediaTypeOf(kind: AlignmentKind, syntax: MappingSyntax | undefined): string {
  if (kind === "sparql") return "application/sparql-query";
  return syntax === "yarrrml" ? YAML_MEDIA_TYPE : "text/turtle";
}

/** The prefixes the Turtle of browser additions uses, by name. */
const PREFIX_NAMESPACES: Record<string, string> = {
  smap: SMAP,
  prof: PROF,
  role: `${PROF}role/`,
  sd: "http://www.w3.org/ns/sparql-service-description#",
  dct: "http://purl.org/dc/terms/",
  dcat: DCAT,
  xsd: "http://www.w3.org/2001/XMLSchema#",
};
const PREFIXES = Object.entries(PREFIX_NAMESPACES).map(([name, namespace]) => `@prefix ${name}: <${namespace}> .`).join("\n");

export interface AlignmentRegistryState {
  fileUrl: string;
  status: "loading" | "ready" | "error";
  /** Why the registry file could not be loaded. */
  error?: string;
  /** The registry's dct:title, from the file. */
  title?: string;
  /** The registry file as loaded, to build the download from. */
  fileText?: string;
  filePipelines: Pipeline[];
  browserAdditions: BrowserAddition[];
  browserPipelines: Pipeline[];
}

export const INITIAL_REGISTRY_STATE: AlignmentRegistryState = {
  fileUrl: REGISTRY_FILE_URL,
  status: "loading",
  filePipelines: [],
  browserAdditions: [],
  browserPipelines: [],
};

/** What the user enters for a new alignment pipeline, or for an edit of one. */
export interface NewAlignment {
  kind: AlignmentKind;
  name: string;
  sourceProfile: { id: string; title?: string };
  targetProfile: { id: string; title?: string };
  keywords: string[];
  /** The SPARQL CONSTRUCT query, or the RML mapping, in Turtle or in YARRRML. */
  artifact: string;
  /** For an RML-based pipeline: the syntax of the mapping. Unset, it is Turtle. */
  mappingSyntax?: MappingSyntax;
}

/**
 * Loads the registry file and this browser's additions. When the file cannot be loaded, the
 * result says why, and the browser's pipelines are still listed.
 */
export async function loadAlignmentRegistry(): Promise<AlignmentRegistryState> {
  const browserAdditions = readBrowserAdditions(STORAGE_KEY);
  const browserPipelines: Pipeline[] = [];
  for (const addition of browserAdditions) {
    try {
      browserPipelines.push(await readAddition(addition));
    } catch (error) {
      console.error("Skipping an alignment pipeline kept in this browser", addition.id, error);
    }
  }

  const loaded = { ...INITIAL_REGISTRY_STATE, browserAdditions, browserPipelines };
  try {
    const response = await fetch(REGISTRY_FILE_URL, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`);
    const fileText = await response.text();
    const store = createStore(await parseQuads(fileText, REGISTRY_FILE_URL));
    return {
      ...loaded,
      status: "ready",
      fileText,
      title: getObjects(store, DataFactory.namedNode(REGISTRY_FILE_URL), DataFactory.namedNode(DCT_TITLE))[0]?.value,
      filePipelines: await extractPipelines(store, "registry", REGISTRY_FILE_URL),
    };
  } catch (error) {
    console.error("Could not load the alignment registry file", error);
    return { ...loaded, status: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The registry's pipelines: the file's, each in its edited version when it was edited in this browser,
 * then those added in this browser.
 */
export function registryPipelines(registry: AlignmentRegistryState): Pipeline[] {
  const inFile = new Set(registry.filePipelines.map((pipeline) => pipeline.id));
  const inBrowser = new Map(registry.browserPipelines.map((pipeline) => [pipeline.id, pipeline]));
  return [
    ...registry.filePipelines.map((pipeline): Pipeline => {
      const edited = inBrowser.get(pipeline.id);
      return edited ? { ...edited, origin: "edited" } : pipeline;
    }),
    ...registry.browserPipelines.filter((pipeline) => !inFile.has(pipeline.id)),
  ];
}

/** What the pipeline form shows to edit a pipeline. */
export function alignmentFormValues(pipeline: Pipeline): NewAlignment {
  const kind = pipeline.kind ?? "sparql";
  return {
    kind,
    name: pipeline.name,
    sourceProfile: { id: pipeline.sourceProfile, title: pipeline.sourceProfileTitle },
    targetProfile: { id: pipeline.targetProfile, title: pipeline.targetProfileTitle },
    keywords: pipeline.keyword,
    artifact: (kind === "sparql" ? pipeline.query : pipeline.mapping) ?? "",
    ...(kind === "rml" ? { mappingSyntax: pipeline.mappingSyntax ?? "turtle" } : {}),
  };
}

/**
 * Checks an edit of a registry pipeline, and describes the edited pipeline in Turtle. Returns the block
 * to keep in the browser and the pipeline read back from it. The edit starts from the pipeline as this
 * browser lists it: its edited version, or the file's. Only the values the form changed change; a query
 * or mapping that the registry links to stays linked unless its text or syntax changed. Throws an Error whose
 * message tells the user what to fix.
 */
export async function prepareAlignmentEdit(
  registry: AlignmentRegistryState,
  id: string,
  input: NewAlignment,
): Promise<{ addition: BrowserAddition; pipeline: Pipeline }> {
  const store = await entryStore(registry, id);
  const current = (await extractPipelines(store, "registry", REGISTRY_FILE_URL)).find((pipeline) => pipeline.id === id);
  if (!current) throw new Error("The hub no longer finds this pipeline in the registry. Reload the page and try again.");
  const before = alignmentFormValues(current);
  if (input.kind !== before.kind) throw new Error("An edit cannot change the type of a pipeline. Add a new pipeline instead.");
  // An RML mapping can change its syntax, Turtle or YARRRML: that changes the mapping too.
  const syntaxChanged = input.kind === "rml" && (input.mappingSyntax ?? "turtle") !== (before.mappingSyntax ?? "turtle");
  const artifactChanged = syntaxChanged || input.artifact.trim() !== before.artifact.trim();
  await checkAlignment(input, { checkArtifact: artifactChanged });

  const node = DataFactory.namedNode(id);
  const property = (subject: Quad_Subject, predicate: string, object: Quad["object"]) =>
    DataFactory.quad(subject, DataFactory.namedNode(predicate), object);
  let quads = entryQuads(store, node);
  quads = replaceText(quads, node, DCT_TITLE, before.name, input.name);

  // Keywords: replaced as a whole when the set changed, in the language of the earlier ones.
  const sameKeywords = before.keywords.length === input.keywords.length && before.keywords.every((keyword) => input.keywords.includes(keyword));
  if (!sameKeywords) {
    const isKeyword = (quad: Quad) => quad.subject.equals(node) && quad.predicate.value === DCAT_KEYWORD;
    const earlier = quads.find(isKeyword)?.object;
    const language = earlier?.termType === "Literal" && earlier.language ? earlier.language : undefined;
    const keywords = input.keywords.map((keyword) => property(node, DCAT_KEYWORD, DataFactory.literal(keyword, language)));
    const index = quads.findIndex(isKeyword);
    const kept = quads.filter((quad) => !isKeyword(quad));
    quads = index >= 0 ? [...kept.slice(0, index), ...keywords, ...kept.slice(index)] : insertAfter(kept, (quad) => quad.subject.equals(node) && quad.predicate.value === DCT_TITLE, keywords);
  }

  for (const [predicate, from, to] of [
    [`${SMAP}sourceProfile`, before.sourceProfile.id, input.sourceProfile.id],
    [`${SMAP}targetProfile`, before.targetProfile.id, input.targetProfile.id],
  ] as const) {
    if (from === to) continue;
    quads = quads.map((quad) => quad.subject.equals(node) && quad.predicate.value === predicate ? property(node, predicate, DataFactory.namedNode(to)) : quad);
  }

  if (artifactChanged) {
    // The resource that holds the query or mapping: in the mapping profile, with the role of the pipeline's type.
    const mappingProfiles = quads.filter((quad) => quad.subject.equals(node) && quad.predicate.value === `${SMAP}usesMappingProfile`).map((quad) => quad.object);
    const resource = quads.find((quad) =>
      mappingProfiles.some((profile) => quad.subject.equals(profile)) && quad.predicate.value === `${PROF}hasResource`
      && quads.some((role) => role.subject.equals(quad.object) && role.predicate.value === `${PROF}hasRole` && role.object.value === ALIGNMENT_ROLES[input.kind]))?.object;
    if (!resource || resource.termType !== "BlankNode") throw new Error("The hub cannot find where this pipeline keeps its query or mapping, so it cannot change it.");
    // A mapping in another syntax also replaces what the resource said about the earlier one: its format, and the
    // standard it conforms to.
    const replaced = new Set([`${PROF}hasArtifact`, `${DCAT}mediaType`, ...(syntaxChanged ? [DCT_FORMAT, DCT_CONFORMS_TO] : [])]);
    quads = [
      ...quads.filter((quad) => !(quad.subject.equals(resource) && replaced.has(quad.predicate.value))),
      property(resource, `${DCAT}mediaType`, DataFactory.literal(mediaTypeOf(input.kind, input.mappingSyntax))),
      ...(syntaxChanged && input.mappingSyntax === "yarrrml" ? [property(resource, DCT_CONFORMS_TO, DataFactory.namedNode(YARRRML_SPEC))] : []),
      property(resource, `${PROF}hasArtifact`, DataFactory.literal(input.artifact.trim())),
    ];
  }
  quads = setModified(quads, node, new Date());

  // Name the profiles too, as a new pipeline does, so the registry can show them when no catalog describes them.
  const profileTitles = [input.sourceProfile, input.targetProfile].flatMap((profile) =>
    profile.title && profile.title !== profile.id
      ? [
          property(DataFactory.namedNode(profile.id), "http://www.w3.org/1999/02/22-rdf-syntax-ns#type", DataFactory.namedNode(`${PROF}Profile`)),
          property(DataFactory.namedNode(profile.id), DCT_TITLE, DataFactory.literal(profile.title)),
        ]
      : []);

  const addition = { id, turtle: writeTurtle([...quads, ...profileTitles], { prefixes: PREFIX_NAMESPACES, base: REGISTRY_FILE_URL }) };
  return { addition, pipeline: await readAddition(addition) };
}

/** The store that holds the pipeline as this browser lists it: its edited version, or the registry file. */
async function entryStore(registry: AlignmentRegistryState, id: string) {
  const kept = registry.browserAdditions.find((addition) => addition.id === id);
  if (kept) return createStore(await parseQuads(`${PREFIXES}\n\n${kept.turtle}`, REGISTRY_FILE_URL));
  if (registry.fileText !== undefined) return createStore(await parseQuads(registry.fileText, REGISTRY_FILE_URL));
  throw new Error("The registry file is not loaded, so its pipelines cannot be edited.");
}

/**
 * Checks a new alignment and describes it in Turtle. Returns the block to keep in the browser and
 * the pipeline read back from it. Throws an Error whose message tells the user what to fix.
 */
export async function prepareBrowserAddition(input: NewAlignment): Promise<{ addition: BrowserAddition; pipeline: Pipeline }> {
  await checkAlignment(input);
  const id = `urn:uuid:${crypto.randomUUID()}`;
  const addition = { id, turtle: alignmentTurtle(input, id, new Date()) };
  return { addition, pipeline: await readAddition(addition) };
}

/** Keeps the additions in this browser. Best effort: this is a proof of concept. */
export function saveBrowserAdditions(additions: BrowserAddition[]): void {
  writeBrowserAdditions(STORAGE_KEY, additions);
}

/** The registry file with this browser's pipelines, added and edited, to replace public/registry/alignments.ttl. */
export function registryDownloadText(registry: AlignmentRegistryState): string {
  const inFile = new Set(registry.filePipelines.map((pipeline) => pipeline.id));
  return registryFileWithBrowserEntries({
    fileText: registry.fileText,
    fileUrl: REGISTRY_FILE_URL,
    fallback: "# Semantic Assets Hub alignment registry",
    prefixes: PREFIXES,
    added: { heading: "# Alignment pipelines added in the browser", entries: registry.browserAdditions.filter((addition) => !inFile.has(addition.id)) },
    edited: { heading: "# Alignment pipelines edited in the browser", entries: registry.browserAdditions.filter((addition) => inFile.has(addition.id)) },
  });
}

async function readAddition(addition: BrowserAddition): Promise<Pipeline> {
  const store = createStore(await parseQuads(`${PREFIXES}\n\n${addition.turtle}`, REGISTRY_FILE_URL));
  const pipeline = (await extractPipelines(store, "browser", REGISTRY_FILE_URL)).find((found) => found.id === addition.id);
  if (!pipeline) throw new Error("The pipeline could not be read back from its Turtle.");
  return pipeline;
}

async function checkAlignment(input: NewAlignment, { checkArtifact = true } = {}): Promise<void> {
  if (!input.name.trim()) throw new Error("Give the pipeline a name.");
  if (!input.sourceProfile.id || !input.targetProfile.id) throw new Error("Select a source and a target dataset profile.");
  if (input.sourceProfile.id === input.targetProfile.id) throw new Error("The source and target dataset profiles must be different.");
  // An edit that leaves the query or mapping as the registry has it does not check it.
  if (!checkArtifact) return;

  const artifact = input.artifact.trim();
  const yarrrml = input.mappingSyntax === "yarrrml";
  if (!artifact) throw new Error(input.kind === "sparql" ? "Enter the SPARQL CONSTRUCT query." : `Enter the ${yarrrml ? "YARRRML" : "RML"} mapping.`);
  if (input.kind === "sparql") {
    if (!/\bCONSTRUCT\b/i.test(artifact)) throw new Error("A SPARQL-based pipeline needs a CONSTRUCT query.");
    return;
  }

  let quads: Quad[];
  if (yarrrml) {
    // A YARRRML mapping is checked through the RML that it converts to; the hub keeps the YARRRML.
    quads = await yarrrmlToRml(artifact);
  } else {
    try {
      quads = await parseQuads(artifact, REGISTRY_FILE_URL);
    } catch (error) {
      throw new Error(`The RML mapping is not valid Turtle: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const usesRml = quads.some((quad) =>
    [quad.predicate, quad.object].some((term) => term.termType === "NamedNode" && RML_NAMESPACES.some((ns) => term.value.startsWith(ns))));
  if (!usesRml) throw new Error("The mapping uses no RML terms, such as rml:logicalSource or rml:subjectMap.");
}

/** The Turtle that describes a new alignment pipeline, in the registry's model (see PipelineExtractor.ts). */
function alignmentTurtle(input: NewAlignment, id: string, created: Date): string {
  const lines = [
    `${iri(id)} a smap:AlignmentPipeline ;`,
    `    dct:title ${literal(input.name.trim())} ;`,
    `    dct:created ${literal(created.toISOString())}^^xsd:dateTime ;`,
  ];
  if (input.keywords.length) lines.push(`    dcat:keyword ${input.keywords.map(literal).join(", ")} ;`);
  lines.push(
    `    smap:sourceProfile ${iri(input.sourceProfile.id)} ;`,
    `    smap:targetProfile ${iri(input.targetProfile.id)} ;`,
  );
  if (input.kind === "sparql") lines.push(`    smap:hasImplementation ${literal(SPARQL_PIPELINE_IMAGE)} ;`);
  lines.push(
    "    smap:usesMappingProfile [",
    "        a prof:Profile ;",
    "        prof:hasResource [",
    "            a prof:ResourceDescriptor ;",
    `            prof:hasRole ${iri(ALIGNMENT_ROLES[input.kind])} ;`,
    `            dcat:mediaType ${literal(mediaTypeOf(input.kind, input.mappingSyntax))} ;`,
    ...(input.kind === "rml" && input.mappingSyntax === "yarrrml" ? [`            dct:conformsTo ${iri(YARRRML_SPEC)} ;`] : []),
    `            prof:hasArtifact ${longLiteral(input.artifact.trim())}`,
    "        ]",
    "    ] .",
  );
  // Name the profiles too, so the registry can show them when no catalog that describes them is loaded.
  for (const profile of [input.sourceProfile, input.targetProfile]) {
    if (profile.title && profile.title !== profile.id) {
      lines.push(`${iri(profile.id)} a prof:Profile ;`, `    dct:title ${literal(profile.title)} .`);
    }
  }
  return lines.join("\n");
}
