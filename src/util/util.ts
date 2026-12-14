import type { Quad, Term } from "@rdfjs/types";
import {
  DataFactory,
  createStore,
  dereferenceQuads,
  getObjects,
  getSubjects,
  type QuadStore,
} from "./rdf";
import { CompactObject, Feed, Scalar } from "./types";

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

const NUMERIC_DATATYPES = new Set<string>([
  "http://www.w3.org/2001/XMLSchema#integer",
  "http://www.w3.org/2001/XMLSchema#int",
  "http://www.w3.org/2001/XMLSchema#long",
  "http://www.w3.org/2001/XMLSchema#short",
  "http://www.w3.org/2001/XMLSchema#byte",
  "http://www.w3.org/2001/XMLSchema#nonNegativeInteger",
  "http://www.w3.org/2001/XMLSchema#positiveInteger",
  "http://www.w3.org/2001/XMLSchema#unsignedInt",
  "http://www.w3.org/2001/XMLSchema#unsignedLong",
  "http://www.w3.org/2001/XMLSchema#unsignedShort",
  "http://www.w3.org/2001/XMLSchema#unsignedByte",
  "http://www.w3.org/2001/XMLSchema#decimal",
  "http://www.w3.org/2001/XMLSchema#double",
  "http://www.w3.org/2001/XMLSchema#float"
]);

export function extractObject(root: Term, store: QuadStore, followNamedNodes: boolean = true, visited = new Set()): CompactObject {
  let object = { id: root.value };
  if (visited.has(root.value)) return object
  visited.add(root.value)
  for (let quad of store.getQuads(root, null, null, null)) {
    const p = compactPredicate(quad.predicate.value)
    switch (quad.object.termType) {
      case "Variable":
      console.error("Encountered a variable in the source data.")
      break;
      case "NamedNode":
      if (followNamedNodes) {
        const extracted = extractObject(quad.object, store, followNamedNodes, visited)
        if (Object.keys(extracted).length === 0) {
          addValue(object, p, quad.object.value)
        } else if (Object.keys(extracted).length === 1 && Object.keys(extracted)[0] === "id") {
          addValue(object, p, quad.object.value)
        } else {    
          extracted.id = quad.object.value
          addValue(object, p, extracted)
        }   
      } else {
        addValue(object, p, quad.object.value)
      }
      break;
      case "BlankNode":
      addValue(object, p, extractObject(quad.object, store, followNamedNodes, visited))
      break;
      case "Literal":
      addValue(object, p, termToScalar(quad.object))
      break;
      default:
      break;
    }
  }
  return object
}


// --- Small helpers -----------------------------------------------------------

function compactPredicate(iri: string): string {
  const hashIdx = iri.lastIndexOf("#");
  const slashIdx = iri.lastIndexOf("/");
  const idx = Math.max(hashIdx, slashIdx);
  
  if (idx >= 0 && idx < iri.length - 1) {
    return iri.substring(idx + 1);
  }
  return iri;
}

function termToScalar(term: Term): Scalar {
  if (term.termType === "NamedNode") {
    return term.value;
  }
  if (term.termType === "Literal") {
    const dt = term.datatype?.value || "";
    
    // Dates
    if (
      dt === "http://www.w3.org/2001/XMLSchema#dateTime" ||
      dt === "http://www.w3.org/2001/XMLSchema#date"
    ) {
      return new Date(term.value);
    }
    
    // Numerics
    if (NUMERIC_DATATYPES.has(dt)) {
      const n = Number(term.value);
      if (!Number.isNaN(n)) return n;
    }
    
    return term.value;
  }
  
  // BlankNode should be handled via expandNode; fallback:
  return (term as any).value ?? "";
}

function addValue(
  obj: CompactObject,
  key: string,
  value: CompactObject | Scalar
): void {
  const existing = obj[key];
  if (existing === undefined) {
    obj[key] = value;
  } else if (Array.isArray(existing)) {
    (existing as any[]).push(value);
  } else {
    obj[key] = [existing as any, value] as any;
  }
}

export async function getPipelineFeed(url: string){
  
  let quads = await fetchRDF(url)
  
  // small filter to fix some issues in parsing GHRC pipelines
  quads = quads.map(q => q.object.value.startsWith(url+'ghrc.io') 
  ? DataFactory.quad(q.subject, q.predicate, DataFactory.namedNode(q.object.value.split(url)[1]), q.graph)
  : q)
  
  const store = createStore(quads);
  
  // TODO:: MAKE THIS FOLLOW RELATIONS OR STH
  const feedIds = getSubjects(
      store,
    DataFactory.namedNode(RDF_TYPE), 
    DataFactory.namedNode("https://w3id.org/ldes#EventStream"), 
    null
  )
  if (!feedIds || feedIds.length < 1) return;
  
  const feedId = feedIds[0]
  
  const feed: Feed = {
    id: feedId.value,
    name: getObjects(
        store,
      feedId,
      DataFactory.namedNode('http://purl.org/dc/terms/title'), 
      null)[0]?.value,
      url,
      active: true,
      isLdesFeed: true,
    }
    return feed
  }
  
    export function isUrl(value: string): boolean {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    }
    
    
    
    
    
    /**
     * Fetch and parse a remote RDF resource. Content negotiation and parser
     * selection are handled by rdf-dereference.
     */
    export async function fetchRDF(url: string): Promise<Quad[]> {
      const { quads } = await dereferenceQuads(url);
      return quads;
    }