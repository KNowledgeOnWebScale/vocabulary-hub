/**
 * Central RDF plumbing for the hub.
 *
 * Every remote lookup goes through `rdf-dereference`: it negotiates content,
 * follows redirects and picks a parser for whatever the server returns
 * (Turtle, TriG, N-Triples, N-Quads, JSON-LD, RDF/XML, RDFa, ...), so no
 * format-specific parser has to be wired up anywhere else in this codebase.
 */

import type { IDereferenceOptions } from "rdf-dereference";
import { DataFactory as RdfDataFactory } from "rdf-data-factory";
import { RdfStore } from "rdf-stores";
import type { Quad, Term } from "@rdfjs/types";

/** Shared term factory, matching the one the parsers emit terms with. */
export const DataFactory = new RdfDataFactory();

/** Indexed in-memory quad store used by the loaders. */
export type QuadStore = RdfStore<number>;

export interface DereferencedRdf {
  quads: Quad[];
  /** Final URL after redirects, i.e. the base IRI the quads were resolved against. */
  url: string;
  headers?: Headers;
}

/**
 * Some servers label RDF/XML as `text/xml` or `application/xml`. That routes the
 * response to the RDFa-in-XML parser, which silently yields no quads, so relabel
 * those responses to let the RDF/XML parser pick them up.
 */
const MISLABELLED_RDFXML_TYPES = new Set(["text/xml", "application/xml"]);

const rdfFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!MISLABELLED_RDFXML_TYPES.has(contentType)) return response;

  const headers = new Headers(response.headers);
  headers.set("content-type", "application/rdf+xml");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

/**
 * rdf-dereference pulls in the whole Comunica actor stack (~900 kB), which is
 * only needed once the app actually fetches RDF. Loading it on first use keeps
 * it out of the initial bundle; the module is cached after the first call.
 */
let dereferencerModule: Promise<typeof import("rdf-dereference")> | null = null;

function loadDereferencer(): Promise<typeof import("rdf-dereference")> {
  dereferencerModule ??= import("rdf-dereference");
  return dereferencerModule;
}

/** Dereference a URL and collect the resulting quads. */
export async function dereferenceQuads(
  url: string,
  options: IDereferenceOptions = {}
): Promise<DereferencedRdf> {
  const { rdfDereferencer } = await loadDereferencer();
  const result = await rdfDereferencer.dereference(url, { fetch: rdfFetch, ...options });

  const quads = await new Promise<Quad[]>((resolve, reject) => {
    const collected: Quad[] = [];
    // Attach the error handler first: adding a `data` listener starts the flow.
    result.data.on("error", reject);
    result.data.on("data", (quad: Quad) => collected.push(quad));
    result.data.on("end", () => resolve(collected));
  });

  return { quads, url: result.url, headers: result.headers };
}

/** Dereference a URL straight into a queryable store. */
export async function dereferenceStore(
  url: string,
  options: IDereferenceOptions = {}
): Promise<DereferencedRdf & { store: QuadStore }> {
  const result = await dereferenceQuads(url, options);
  return { ...result, store: createStore(result.quads) };
}

/**
 * Parse RDF text the hub already holds, such as Turtle kept in the browser, with the
 * same parsers as remote documents: the dereferencer gets the text instead of fetching.
 * `baseUrl` resolves relative IRIs and must be an http(s) URL.
 */
export async function parseQuads(text: string, baseUrl: string, contentType = "text/turtle"): Promise<Quad[]> {
  const serveText: typeof fetch = async () => new Response(text, { headers: { "content-type": contentType } });
  return (await dereferenceQuads(baseUrl, { fetch: serveText })).quads;
}

export function createStore(quads: Iterable<Quad> = []): QuadStore {
  const store = RdfStore.createDefault();
  addQuads(store, quads);
  return store;
}

export function addQuads(store: QuadStore, quads: Iterable<Quad>): void {
  for (const quad of quads) store.addQuad(quad);
}

/** Unique subjects of the quads matching the pattern. */
export function getSubjects(
  store: QuadStore,
  predicate: Term | null,
  object: Term | null,
  graph: Term | null = null
): Term[] {
  return uniqueTerms(store.getQuads(null, predicate, object, graph).map((quad) => quad.subject));
}

/** Unique objects of the quads matching the pattern. */
export function getObjects(
  store: QuadStore,
  subject: Term | null,
  predicate: Term | null,
  graph: Term | null = null
): Term[] {
  return uniqueTerms(store.getQuads(subject, predicate, null, graph).map((quad) => quad.object));
}

function uniqueTerms(terms: Term[]): Term[] {
  const byKey = new Map<string, Term>();
  for (const term of terms) {
    const language = "language" in term ? term.language : "";
    const datatype = "datatype" in term ? term.datatype.value : "";
    const key = `${term.termType}\u0000${term.value}\u0000${language}\u0000${datatype}`;
    if (!byKey.has(key)) byKey.set(key, term);
  }
  return [...byKey.values()];
}
