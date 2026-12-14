/**
 * Reads alignment pipelines (smap:AlignmentPipeline) from RDF. A pipeline names its source and
 * target dataset profiles, and its mapping profile (smap:usesMappingProfile, a prof:Profile) has
 * one resource that holds the query or mapping, recognised by its prof:hasRole:
 *  - sd:SPARQL11Query: a SPARQL CONSTRUCT query (SPARQL-based pipeline)
 *  - role:mapping: an RML mapping (RML-based pipeline), in Turtle, or in YARRRML when the resource says so
 *    (see yarrrml.ts)
 * The artifact is the text itself, or the URL of a document holding it.
 */

import type { Term } from "@rdfjs/types";
import { DataFactory, getObjects, getSubjects, type QuadStore } from "./rdf";
import type { AlignmentKind, CompactObject, Pipeline } from "./types";
import { extractObject } from "./util";
import { describesYarrrml } from "./yarrrml";

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const DCT_TITLE = "http://purl.org/dc/terms/title";

/**
 * The namespace of the hub's vocabulary for alignment pipelines (smap:). It ends in "#" because extractObject
 * names properties by what follows the last "#" or "/" of their IRI.
 */
export const SMAP_NS = "https://w3id.org/smap#";
const SMAP_ALIGNMENT_PIPELINE = SMAP_NS + "AlignmentPipeline";
const SMAP_SOURCE_PROFILE = SMAP_NS + "sourceProfile";
const SMAP_TARGET_PROFILE = SMAP_NS + "targetProfile";

/** The prof:hasRole of the resource holding a pipeline's query or mapping, per kind of pipeline. */
export const ALIGNMENT_ROLES: Record<AlignmentKind, string> = {
  sparql: "http://www.w3.org/ns/sparql-service-description#SPARQL11Query",
  rml: "http://www.w3.org/ns/dx/prof/role/mapping",
};

/**
 * Every alignment pipeline described in the store. `documentUrl` is the URL the RDF was parsed
 * against. A pipeline that cannot be read is logged and skipped.
 */
export async function extractPipelines(
  store: QuadStore,
  origin: Pipeline["origin"],
  documentUrl: string,
): Promise<Pipeline[]> {
  const roots = getSubjects(store, DataFactory.namedNode(RDF_TYPE), DataFactory.namedNode(SMAP_ALIGNMENT_PIPELINE));
  const pipelines: Pipeline[] = [];
  for (const root of roots) {
    try {
      pipelines.push(await readPipeline(root, store, origin, documentUrl));
    } catch (error) {
      console.error("Skipping alignment pipeline", root.value, error);
    }
  }
  return pipelines;
}

async function readPipeline(root: Term, store: QuadStore, origin: Pipeline["origin"], documentUrl: string): Promise<Pipeline> {
  const pipeline = extractObject(root, store, true) as Pipeline;
  pipeline.id = root.value;
  pipeline.origin = origin;
  pipeline.active = true;
  pipeline.name = firstString(pipeline.title) ?? root.value;
  pipeline.keyword = asArray<unknown>(pipeline.keyword).filter((keyword): keyword is string => typeof keyword === "string");

  // Read the profiles from the quads: extractObject turns a profile the registry describes
  // (for example with its title) into an object, but pipelines refer to profiles by IRI.
  const source = getObjects(store, root, DataFactory.namedNode(SMAP_SOURCE_PROFILE))[0];
  const target = getObjects(store, root, DataFactory.namedNode(SMAP_TARGET_PROFILE))[0];
  if (!source || !target) throw new Error("No smap:sourceProfile or smap:targetProfile");
  pipeline.sourceProfile = source.value;
  pipeline.targetProfile = target.value;
  pipeline.sourceProfileTitle = titleOf(store, source);
  pipeline.targetProfileTitle = titleOf(store, target);

  pipeline.endpoint = implementationImage(pipeline.hasImplementation, documentUrl);

  for (const resource of asArray<unknown>(pipeline.usesMappingProfile?.hasResource)) {
    if (!isObject(resource)) continue;
    const role = typeof resource.hasRole === "string" ? resource.hasRole : (resource.hasRole as CompactObject | undefined)?.id;
    const artifact = firstString(resource.hasArtifact);
    if (!artifact) continue;
    if (role === ALIGNMENT_ROLES.sparql) {
      pipeline.kind = "sparql";
      // Strip stray quotes that some published queries carry around the query text.
      pipeline.query = (await artifactText(artifact)).trim().replace(/^"+/, "").replace(/"+$/, "");
    } else if (role === ALIGNMENT_ROLES.rml) {
      pipeline.kind = "rml";
      pipeline.mapping = (await artifactText(artifact)).trim();
      // The media type: dcat:mediaType, or dct:format, which the compact object also names `format`.
      pipeline.mappingSyntax = describesYarrrml({
        mediaTypes: [...asArray<unknown>(resource.mediaType), ...asArray<unknown>(resource.format)].map(firstString).filter((value): value is string => !!value),
        conformsTo: asArray<unknown>(resource.conformsTo).map(firstString).filter((value): value is string => !!value),
        artifact,
      })
        ? "yarrrml"
        : "turtle";
    }
  }
  return pipeline;
}

/** The artifact itself, or the content of the document it links to. */
async function artifactText(artifact: string): Promise<string> {
  if (!/^https?:\/\/\S+$/i.test(artifact.trim())) return artifact;
  try {
    const response = await fetch(artifact.trim());
    if (response.ok) return await response.text();
    console.error(`Could not fetch ${artifact}: HTTP ${response.status}`);
  } catch (error) {
    console.error(`Could not fetch ${artifact}`, error);
  }
  return artifact;
}

/**
 * The docker image that runs the pipeline. Image names written as IRIs (<ghcr.io/...>) are
 * relative and resolve against the document's URL, so that prefix is removed again.
 */
function implementationImage(value: unknown, documentUrl: string): string | undefined {
  const image = firstString(value);
  if (!image) return undefined;
  const base = new URL(".", documentUrl).href;
  return image.startsWith(base) ? image.slice(base.length) : image;
}

function titleOf(store: QuadStore, profile: Term): string | undefined {
  return getObjects(store, profile, DataFactory.namedNode(DCT_TITLE)).find((term) => term.termType === "Literal")?.value;
}

function firstString(value: unknown): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first === "string") return first;
  if (isObject(first) && typeof first.id === "string") return first.id;
  return undefined;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function isObject(value: unknown): value is CompactObject {
  return !!value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}
