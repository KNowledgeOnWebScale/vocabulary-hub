/**
 * Shared post-processing for datasets loaded from any catalog source.
 *
 * Loaders compact RDF or JSON-LD into loosely typed objects: a title can be a
 * list of language variants, a publisher a described resource, a single
 * keyword a plain string. The dataset browser expects plain strings, a keyword
 * list and distributions with their access URL, download URL and format name,
 * so every loader passes its datasets through `toDisplayableDataset`.
 */

import type { CompactObject, Dataset, DatasetDistribution, Scalar } from "./types";

type CompactValue = CompactObject[string];

/** Properties that name a described resource, in order of preference. */
const LABEL_KEYS = ["name", "prefLabel", "label", "title", "fn", "id"];

/** Language tags to prefer for multilingual literals: the browser's languages, then English. */
export function preferredLanguages(): string[] {
  const browserLanguages = typeof navigator === "undefined" ? [] : navigator.languages ?? [];
  return [...new Set([...browserLanguages, "en"].map(primaryLanguage))];
}

/** "nl-BE" becomes "nl". */
export function primaryLanguage(tag: string): string {
  return tag.toLowerCase().split("-")[0];
}

/** The first human-readable string in a compacted value. Described resources yield their label, else their ID. */
export function firstText(value: CompactValue): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") return value || undefined;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = firstText(item);
      if (text) return text;
    }
    return undefined;
  }
  for (const key of LABEL_KEYS) {
    const text = firstText(value[key]);
    if (text) return text;
  }
  return undefined;
}

/** A compacted value as a list: one item, several, or none. */
function asList(value: CompactValue): CompactValue[] {
  return Array.isArray(value) ? value : value === undefined ? [] : [value];
}

/** All distinct strings in a compacted value. */
export function textList(value: CompactValue): string[] {
  const texts = asList(value).map((item) => firstText(item)).filter((text): text is string => !!text);
  return [...new Set(texts)];
}

/** The IRI of a compacted value: the string itself, or the `id` of a described resource. */
export function iriOf(value: CompactValue): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return iriOf(value[0]);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return typeof value.id === "string" ? value.id : undefined;
  }
  return undefined;
}

function firstScalar(value: CompactValue): Scalar | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first === "string" || typeof first === "number" || first instanceof Date) return first;
  return firstText(first);
}

/**
 * Readable names for data formats. The keys are lower-cased media types, and format codes or
 * names without separators: RDF_TURTLE, rdf-turtle and "RDF Turtle" are all looked up as rdfturtle.
 */
const FORMAT_NAMES = new Map<string, string>(Object.entries({
  "text/turtle": "Turtle", "application/x-turtle": "Turtle", turtle: "Turtle", rdfturtle: "Turtle", ttl: "Turtle",
  "application/ld+json": "JSON-LD", jsonld: "JSON-LD", rdfjsonld: "JSON-LD",
  "application/n-triples": "N-Triples", ntriples: "N-Triples", rdfntriples: "N-Triples", nt: "N-Triples",
  "application/n-quads": "N-Quads", nquads: "N-Quads", rdfnquads: "N-Quads", nq: "N-Quads",
  "application/trig": "TriG", trig: "TriG", rdftrig: "TriG",
  "application/rdf+xml": "RDF/XML", "rdf/xml": "RDF/XML", rdfxml: "RDF/XML",
  "text/n3": "N3", "text/rdf+n3": "N3", n3: "N3", rdfn3: "N3",
  rdf: "RDF",
  "text/csv": "CSV", csv: "CSV",
  "text/tab-separated-values": "TSV", tsv: "TSV",
  "application/json": "JSON", json: "JSON",
  "application/geo+json": "GeoJSON", "application/vnd.geo+json": "GeoJSON", geojson: "GeoJSON",
  "application/xml": "XML", "text/xml": "XML", xml: "XML",
  "text/html": "HTML", html: "HTML",
  "application/pdf": "PDF", pdf: "PDF",
  "application/zip": "ZIP", zip: "ZIP",
  "application/vnd.ms-excel": "XLS", xls: "XLS",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX", xlsx: "XLSX",
  "application/vnd.oasis.opendocument.spreadsheet": "ODS", ods: "ODS",
  "application/vnd.google-earth.kml+xml": "KML", kml: "KML",
  "application/gml+xml": "GML", gml: "GML",
  shp: "Shapefile", gtfs: "GTFS", netex: "NeTEx", siri: "SIRI", datex2: "DATEX II", datexii: "DATEX II",
  "application/sparql-query": "SPARQL", sparql: "SPARQL", sparqlq: "SPARQL",
}));

/** The format names above that are RDF serializations. */
export const RDF_FORMAT_NAMES = new Set(["Turtle", "JSON-LD", "N-Triples", "N-Quads", "TriG", "RDF/XML", "N3", "RDF"]);

/** The part of a stated format that names it: the media type in an IANA IRI, the last segment of another IRI, or the text itself. */
function formatTerm(stated: string): string {
  const iana = stated.match(/^https?:\/\/(?:www\.)?iana\.org\/assignments\/media-types\/([^?#]+)/i);
  if (iana) return iana[1].replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(stated)) return stated;
  return stated.replace(/[\/#]+$/, "").split(/[\/#]/).pop() || stated;
}

/** "Turtle" for text/turtle, RDF_TURTLE, .../formats/Turtle and the like; undefined for a format the hub has no name for. */
function knownFormatName(term: string): string | undefined {
  const key = term.split(";")[0].trim().toLowerCase();
  return FORMAT_NAMES.get(key) ?? FORMAT_NAMES.get(key.replace(/[\s._-]/g, ""));
}

/**
 * The texts that can say what a format value is: the value itself, or for a described format,
 * its IRI, dct:identifier and label. A blank node's ID says nothing.
 */
function formatTexts(value: CompactValue): string[] {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object" || Array.isArray(value) || value instanceof Date) return [];
  const iri = typeof value.id === "string" && /^https?:\/\//i.test(value.id) ? [value.id] : [];
  return [...iri, ...textList(value.identifier), ...textList(value.prefLabel), ...textList(value.label)];
}

/**
 * The distribution's format, from dct:format, else dcat:mediaType. A format the hub has a name for
 * wins over one it hasn't, which keeps the stated term. Undefined when the catalog states no format.
 */
function distributionFormat(distribution: CompactObject): { name: string; value: string } | undefined {
  const stated = [...asList(distribution.format), ...asList(distribution.mediaType)]
    .flatMap((value) => formatTexts(value))
    .map((text) => text.trim())
    .filter((text) => text !== "");
  for (const value of stated) {
    const name = knownFormatName(formatTerm(value));
    if (name) return { name, value };
  }
  return stated.length > 0 ? { name: formatTerm(stated[0]), value: stated[0] } : undefined;
}

/**
 * The distribution's access service (dcat:accessService) when that offers it through a data space: a data
 * service with the provider's dspace:participantId. Compaction keeps the local names of the properties.
 */
function dataspaceService(distribution: CompactObject): DatasetDistribution["dataspaceService"] {
  for (const service of asList(distribution.accessService)) {
    if (!service || typeof service !== "object" || Array.isArray(service) || service instanceof Date) continue;
    const participantId = firstText(service.participantId);
    if (participantId) return { participantId, endpointURL: iriOf(service.endpointURL) };
  }
  return undefined;
}

function toDistribution(value: CompactValue): DatasetDistribution | undefined {
  // A distribution IRI the catalog says nothing more about: the IRI is the only link there is.
  if (typeof value === "string") return /^https?:\/\//i.test(value) ? { accessURL: value } : undefined;
  if (!value || typeof value !== "object" || Array.isArray(value) || value instanceof Date) return undefined;
  const accessURL = iriOf(value.accessURL);
  const downloadURL = iriOf(value.downloadURL);
  // A distribution offered through a data space needs no URL of its own: it is reached through the provider's connector.
  const service = dataspaceService(value);
  if (!accessURL && !downloadURL && !service) return undefined;
  const format = distributionFormat(value);
  return { ...value, accessURL, downloadURL, formatName: format?.name, formatValue: format?.value, dataspaceService: service };
}

/** Where to fetch a distribution's data from: its download URL, else its access URL. */
export function dataUrl(distribution: DatasetDistribution | undefined): string | undefined {
  return distribution?.downloadURL ?? distribution?.accessURL;
}

/** Coerces the fields the UI renders into the shapes it expects. */
export function toDisplayableDataset(dataset: Dataset): Dataset {
  const distributions = asList(dataset.distribution as unknown as CompactValue);

  return {
    ...dataset,
    title: firstText(dataset.title) ?? dataset.id,
    description: firstText(dataset.description),
    publisher: firstText(dataset.publisher),
    keyword: textList(dataset.keyword),
    modified: firstText(dataset.modified),
    issued: firstScalar(dataset.issued),
    distribution: distributions
      .map((distribution) => toDistribution(distribution))
      .filter((distribution): distribution is DatasetDistribution => !!distribution),
  };
}

/** Distributions are the same when they have the same links, format and data space provider and connector. */
function distributionKey(distribution: DatasetDistribution): string {
  const { accessURL, downloadURL, formatName, dataspaceService: service } = distribution;
  return [accessURL, downloadURL, formatName, service?.participantId, service?.endpointURL].join("\n");
}

/**
 * Adds freshly loaded datasets to the known ones. A dataset that is already
 * known gains the new distributions; its metadata is replaced only when the
 * same catalog source delivered it again.
 */
export function mergeDatasets(existing: Dataset[], incoming: Dataset[]): Dataset[] {
  const merged = new Map(existing.map((dataset) => [dataset.id, dataset]));
  for (const dataset of incoming) {
    const known = merged.get(dataset.id);
    if (!known) {
      merged.set(dataset.id, dataset);
      continue;
    }
    const base = dataset.feedId === known.feedId ? dataset : known;
    const knownKeys = new Set((known.distribution ?? []).map((distribution) => distributionKey(distribution)));
    const added = (dataset.distribution ?? []).filter((distribution) => !knownKeys.has(distributionKey(distribution)));
    merged.set(dataset.id, { ...base, distribution: [...(known.distribution ?? []), ...added] });
  }
  return [...merged.values()];
}

/** Keeps the first item for every ID. */
export function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
