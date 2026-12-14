/**
 * Loader for DCAT catalogs, read in one of three ways:
 *  - an RDF document in any serialisation rdf-dereference understands (Turtle,
 *    JSON-LD, RDF/XML, ...) that describes a dcat:Catalog and its datasets. Paged
 *    catalogs are followed through hydra:next, hydra:nextPage (as CKAN publishes
 *    it) and HTTP Link rel="next" headers, up to `MAX_CATALOG_PAGES` pages.
 *  - a SPARQL endpoint, with a CONSTRUCT or DESCRIBE query that returns the
 *    catalog's RDF (see `DEFAULT_SPARQL_CATALOG_QUERY`).
 *  - a file from the user's computer, in one of those serialisations. The browser
 *    reads it; it is not uploaded.
 * All three read the datasets from the resulting RDF in the same way. A dataset's
 * profile is a prof:Profile that the catalog describes, linked through the dataset's
 * dct:conformsTo or, as mobilityDCAT-AP does, through its distributions'
 * mobilitydcatap:mobilityDataStandard or dct:conformsTo.
 */

import type { Literal, Term } from "@rdfjs/types";
import { DataFactory, createStore, dereferenceQuads, getObjects, getSubjects, parseQuads, type QuadStore } from "./rdf";
import { extractObject } from "./util";
import type { CompactObject, Dataset, DataspaceAsset, LoadedCatalogSource, Profile, SparqlCatalogSettings } from "./types";
import { iriOf, preferredLanguages, primaryLanguage, toDisplayableDataset, uniqueById } from "./datasetNormalization";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const DCAT = "http://www.w3.org/ns/dcat#";
const DCT = "http://purl.org/dc/terms/";
const FOAF = "http://xmlns.com/foaf/0.1/";
const SKOS = "http://www.w3.org/2004/02/skos/core#";
const VCARD = "http://www.w3.org/2006/vcard/ns#";
const HYDRA = "http://www.w3.org/ns/hydra/core#";
const PROF = "http://www.w3.org/ns/dx/prof/";
const ODRL = "http://www.w3.org/ns/odrl/2/";
const DSPACE = "https://w3id.org/dspace/v0.8/";

const RDF_TYPE = DataFactory.namedNode(`${RDF}type`);
const DCAT_CATALOG = DataFactory.namedNode(`${DCAT}Catalog`);
const DCAT_DATASET = DataFactory.namedNode(`${DCAT}Dataset`);
const DCAT_DATASET_PROPERTY = DataFactory.namedNode(`${DCAT}dataset`);
const DCAT_CATALOG_PROPERTY = DataFactory.namedNode(`${DCAT}catalog`);

const AGENT_NAME_PREDICATES = [`${FOAF}name`, `${SKOS}prefLabel`, `${RDFS}label`, `${VCARD}fn`, `${VCARD}organization-name`];
const NEXT_PAGE_PREDICATES = [`${HYDRA}next`, `${HYDRA}nextPage`];

/** Upper bound on the pages fetched per catalog, so a large portal cannot stall the browser. */
export const MAX_CATALOG_PAGES = 20;

export async function loadDcatCatalog(url: string, maxPages = MAX_CATALOG_PAGES): Promise<LoadedCatalogSource> {
  const languages = preferredLanguages();
  const queue = [url];
  const visited = new Set<string>();
  const datasets = new Map<string, Dataset>();
  let catalog: { id: string; title?: string } | undefined;

  while (queue.length > 0 && visited.size < maxPages) {
    const pageUrl = queue.shift()!;
    if (visited.has(pageUrl)) continue;
    visited.add(pageUrl);

    const page = await dereferenceQuads(pageUrl);
    const store = createStore(page.quads);
    catalog ??= findCatalog(store, url, languages);

    // Catalog nodes are not expanded into datasets that link to them.
    const catalogIds = getSubjects(store, RDF_TYPE, DCAT_CATALOG).map((node) => node.value);
    for (const node of findDatasetNodes(store)) {
      if (!datasets.has(node.value)) datasets.set(node.value, buildDataset(store, node, languages, catalogIds));
    }
    for (const next of findNextPages(store, page.url, page.headers)) {
      if (!visited.has(next)) queue.push(next);
    }
  }

  if (!catalog && datasets.size === 0) {
    throw new Error("No dcat:Catalog or described dcat:Dataset found at this URL.");
  }

  const sourceId = catalog?.id ?? url;
  const loaded = [...datasets.values()].map((dataset) => toDisplayableDataset({ ...dataset, feedId: sourceId }));
  const truncated = queue.some((next) => !visited.has(next));

  return {
    source: {
      id: sourceId,
      name: catalog?.title || url,
      url,
      type: "dcat",
      active: true,
      isLdesFeed: false,
      datasetCount: loaded.length,
      warning: truncated ? `Stopped after ${maxPages} pages; the catalog has more.` : undefined,
    },
    datasets: loaded,
    profiles: datasetsProfiles(loaded),
  };
}

/** The SPARQL endpoint of the EU data portal (data.europa.eu), which the default query is written for. */
export const EXAMPLE_SPARQL_ENDPOINT = "https://data.europa.eu/sparql";

/**
 * The query the Add Catalog form starts with, written for the EU data portal: 50 transport datasets
 * (data theme TRAN) with an English title and a distribution in an RDF format or CSV, with those
 * distributions, their publishers and only their English text. The portal answers at most ~50,000
 * triples per query: about 200 datasets with this query.
 */
export const DEFAULT_SPARQL_CATALOG_QUERY = `PREFIX dcat: <http://www.w3.org/ns/dcat#>
PREFIX dct:  <http://purl.org/dc/terms/>
PREFIX xsd:  <http://www.w3.org/2001/XMLSchema#>

# The hub reads the datasets (dcat:Dataset) from the RDF this query returns.
CONSTRUCT {
  ?dataset ?datasetProperty ?datasetValue ;
      dcat:distribution ?distribution .
  ?distribution ?distributionProperty ?distributionValue .
  ?publisher ?publisherProperty ?publisherValue .
}
WHERE {
  {
    # N datasets with an English title and at least one distribution in RDF or CSV format
    SELECT DISTINCT ?dataset WHERE {
      VALUES ?formats {
        <http://publications.europa.eu/resource/authority/file-type/N3> 
   		  <http://publications.europa.eu/resource/authority/file-type/RDF_XML> 
    	  <http://publications.europa.eu/resource/authority/file-type/JSON_LD>
        <http://publications.europa.eu/resource/authority/file-type/RDF_TURTLE>
        #<http://publications.europa.eu/resource/authority/file-type/CSV>
      }
      ?dataset a dcat:Dataset ;
          dcat:theme <http://publications.europa.eu/resource/authority/data-theme/TRAN> ;
          dct:title ?englishTitle ;
          dcat:distribution/dct:format ?formats .
      # Untagged text can be in any language, so require a title tagged as English
      FILTER(langMatches(lang(?englishTitle), "en"))
    } LIMIT 50
  }
  {
    # The dataset's own properties, without its distribution links
    ?dataset ?datasetProperty ?datasetValue .
    FILTER(?datasetProperty != dcat:distribution)
    # Text only in English
    FILTER(!isLiteral(?datasetValue) || langMatches(lang(?datasetValue), "en")
        || (lang(?datasetValue) = "" && datatype(?datasetValue) != xsd:string))
  } UNION {
    # Only distributions in RDF and CSV format; CONSTRUCT links them back
    VALUES ?formats {
      <http://publications.europa.eu/resource/authority/file-type/N3> 
      <http://publications.europa.eu/resource/authority/file-type/RDF_XML> 
      <http://publications.europa.eu/resource/authority/file-type/JSON_LD>
      <http://publications.europa.eu/resource/authority/file-type/RDF_TURTLE>
      #<http://publications.europa.eu/resource/authority/file-type/CSV>
    }
    ?dataset dcat:distribution ?distribution .
    ?distribution dct:format ?formats ;
        ?distributionProperty ?distributionValue .
  } UNION {
    # The publisher, so the card shows its name instead of an IRI; in English, as it often has ~24 translations
    ?dataset dct:publisher ?publisher .
    ?publisher ?publisherProperty ?publisherValue .
    FILTER(!isLiteral(?publisherValue) || lang(?publisherValue) = "" || langMatches(lang(?publisherValue), "en"))
  }
}`;

/** RDF formats asked for in CONSTRUCT and DESCRIBE results, best supported first. */
const RDF_RESULT_TYPES = "text/turtle, application/n-triples;q=0.9, application/rdf+xml;q=0.8, application/ld+json;q=0.7";

/** Why the hub cannot read a catalog with this query, or undefined when it can. */
export function sparqlCatalogQueryProblem(query: string): string | undefined {
  // The query form is the first keyword outside IRIs (which may hold '#') and comments.
  const form = /\b(SELECT|CONSTRUCT|DESCRIBE|ASK)\b/i
    .exec(query.replace(/<[^<>\s]*>/g, " ").replace(/#[^\n\r]*/g, " "))?.[1]?.toUpperCase();
  if (form === "CONSTRUCT" || form === "DESCRIBE") return undefined;
  if (form) return `The hub reads the catalog from RDF, so use a CONSTRUCT or DESCRIBE query instead of ${form}.`;
  return "Enter a SPARQL CONSTRUCT or DESCRIBE query.";
}

/** The URL that runs the query with GET, per the SPARQL protocol; it also identifies the source. */
export function sparqlQueryUrl(endpoint: string, query: string): string {
  const url = new URL(endpoint);
  url.searchParams.set("query", query);
  return url.href;
}

export async function loadSparqlCatalog({ endpoint, query }: SparqlCatalogSettings): Promise<LoadedCatalogSource> {
  const problem = sparqlCatalogQueryProblem(query);
  if (problem) throw new Error(problem);

  const response = await runSparqlQuery(endpoint, query);
  const store = createStore(await parseQuads(await response.text(), endpoint, resultContentType(response)));

  const languages = preferredLanguages();
  const catalogs = getSubjects(store, RDF_TYPE, DCAT_CATALOG);
  const catalogIds = catalogs.map((node) => node.value);
  const datasets = findDatasetNodes(store).map((node) => buildDataset(store, node, languages, catalogIds));
  if (catalogs.length === 0 && datasets.length === 0) {
    throw new Error("The query returned no dcat:Catalog or described dcat:Dataset.");
  }

  const sourceId = sparqlQueryUrl(endpoint, query);
  const loaded = datasets.map((dataset) => toDisplayableDataset({ ...dataset, feedId: sourceId }));
  // Named after its catalog when the query returned exactly one, else after the endpoint.
  const title = catalogs.length === 1 ? pickLiteral(store, catalogs[0], `${DCT}title`, languages) : undefined;

  return {
    source: {
      id: sourceId,
      name: title || `SPARQL endpoint ${new URL(endpoint).host}`,
      url: endpoint,
      type: "dcat-sparql",
      sparql: { endpoint, query },
      active: true,
      isLdesFeed: false,
      datasetCount: loaded.length,
    },
    datasets: loaded,
    profiles: datasetsProfiles(loaded),
  };
}

/** Sends the query as a form POST, or as a GET to endpoints that do not take POST. */
async function runSparqlQuery(endpoint: string, query: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { accept: RDF_RESULT_TYPES, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ query }),
    });
    if (response.status === 405) response = await fetch(sparqlQueryUrl(endpoint, query), { headers: { accept: RDF_RESULT_TYPES } });
  } catch {
    throw new Error("Could not reach the SPARQL endpoint. Check its URL, and that it accepts requests from other websites (CORS).");
  }
  if (!response.ok) {
    // Endpoints explain query errors in the body; HTML error pages are left out.
    const html = /html/i.test(response.headers.get("content-type") ?? "");
    const detail = html ? "" : (await response.text().catch(() => "")).trim().slice(0, 300);
    throw new Error(`The SPARQL endpoint answered HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}${detail ? `: ${detail}` : "."}`);
  }
  return response;
}

function resultContentType(response: Response): string {
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!type) return "text/turtle";
  // Some servers label RDF/XML as plain XML, and N-Triples as plain text.
  if (type === "text/xml" || type === "application/xml") return "application/rdf+xml";
  if (type === "text/plain") return "application/n-triples";
  return type;
}

/** RDF media types by file extension, for catalog files from the user's computer. */
const RDF_FILE_TYPES = new Map<string, string>([
  ["ttl", "text/turtle"],
  ["jsonld", "application/ld+json"],
  ["json", "application/ld+json"],
  ["rdf", "application/rdf+xml"],
  ["owl", "application/rdf+xml"],
  ["xml", "application/rdf+xml"],
  ["nt", "application/n-triples"],
  ["nq", "application/n-quads"],
  ["trig", "application/trig"],
  ["n3", "text/n3"],
]);

/** The formats a catalog file can be in, with their file extensions, as messages name them. */
export const CATALOG_FILE_FORMATS =
  "Turtle (.ttl), JSON-LD (.jsonld, .json), RDF/XML (.rdf, .owl, .xml), N-Triples (.nt), N-Quads (.nq), TriG (.trig) or N3 (.n3)";

/** The RDF media type of a catalog file: from its extension, else the type the browser gives it. */
function catalogFileType(file: File): string | undefined {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  const byExtension = extension ? RDF_FILE_TYPES.get(extension) : undefined;
  if (byExtension) return byExtension;
  return [...RDF_FILE_TYPES.values()].includes(file.type) ? file.type : undefined;
}

/** Whether the hub can tell a file's RDF format, from its extension or the type the browser gives it. */
export function isCatalogFile(file: File): boolean {
  return catalogFileType(file) !== undefined;
}

/**
 * The base IRI that a catalog file's relative IRIs resolve against. A file has no web address and the
 * parsers need an http(s) base, so the file name goes under the reserved .invalid domain, which never resolves.
 */
function catalogFileBase(file: File): string {
  return `https://local-file.invalid/${encodeURIComponent(file.name)}`;
}

/** Reads a DCAT catalog from a file on the user's computer. The file is read in the browser, not uploaded. */
export async function loadDcatCatalogFile(file: File): Promise<LoadedCatalogSource> {
  const contentType = catalogFileType(file);
  if (!contentType) {
    throw new Error(`The hub cannot tell the RDF format of ${file.name}. Use a ${CATALOG_FILE_FORMATS} file.`);
  }
  const base = catalogFileBase(file);
  const store = createStore(await parseQuads(await file.text(), base, contentType));

  const languages = preferredLanguages();
  const catalog = findCatalog(store, base, languages);
  const catalogIds = getSubjects(store, RDF_TYPE, DCAT_CATALOG).map((node) => node.value);
  const datasets = findDatasetNodes(store).map((node) => buildDataset(store, node, languages, catalogIds));
  if (!catalog && datasets.length === 0) {
    throw new Error(`${file.name} describes no dcat:Catalog and no dcat:Dataset.`);
  }

  const sourceId = catalog?.id ?? base;
  const loaded = datasets.map((dataset) => toDisplayableDataset({ ...dataset, feedId: sourceId }));

  return {
    source: {
      id: sourceId,
      name: catalog?.title || file.name,
      url: file.name,
      type: "dcat-file",
      active: true,
      isLdesFeed: false,
      datasetCount: loaded.length,
    },
    datasets: loaded,
    profiles: datasetsProfiles(loaded),
  };
}

/** The top-level catalog of a page: one that no other catalog lists as a sub-catalog. */
function findCatalog(store: QuadStore, url: string, languages: string[]) {
  const catalogs = getSubjects(store, RDF_TYPE, DCAT_CATALOG);
  const node = catalogs.find((candidate) => store.getQuads(null, DCAT_CATALOG_PROPERTY, candidate, null).length === 0) ?? catalogs[0];
  if (!node) return undefined;
  return {
    id: node.termType === "NamedNode" ? node.value : url,
    title: pickLiteral(store, node, `${DCT}title`, languages),
  };
}

/** Datasets that are typed or listed as such and described on this page; catalogs are left out. */
function findDatasetNodes(store: QuadStore): Term[] {
  const typed = getSubjects(store, RDF_TYPE, DCAT_DATASET);
  const listed = getObjects(store, null, DCAT_DATASET_PROPERTY);
  const seen = new Set<string>();
  return [...typed, ...listed].filter((node) => {
    if (node.termType !== "NamedNode" && node.termType !== "BlankNode") return false;
    if (seen.has(node.value)) return false;
    seen.add(node.value);
    const described = store.getQuads(node, null, null, null).length > 0;
    const isCatalog = store.getQuads(node, RDF_TYPE, DCAT_CATALOG, null).length > 0;
    return described && !isCatalog;
  });
}

/** A dataset as the cards show it, from its description in the store; nodes in `catalogIds` are not expanded. */
export function buildDataset(store: QuadStore, node: Term, languages: string[], catalogIds: string[]): Dataset {
  const compact = extractObject(node, store, true, new Set(catalogIds)) as Dataset;
  const dataset: Dataset = {
    ...compact,
    id: node.value,
    title: pickLiteral(store, node, `${DCT}title`, languages)
      ?? (node.termType === "NamedNode" ? localName(node.value) : "Untitled dataset"),
    description: pickLiteral(store, node, `${DCT}description`, languages),
    publisher: publisherName(store, node, languages),
    keyword: pickLiterals(store, node, `${DCAT}keyword`, languages),
  };
  const asset = dataspaceAsset(store, node);
  if (asset) dataset.dataspace = asset;

  // The hub's own catalogs link the profile from the dataset. mobilityDCAT-AP links standards and profiles
  // from each distribution instead, and data that is not RDF has a profile per format. Either way the catalog
  // describes the profile, as a prof:Profile. A dataset whose distributions all have the same profile has that
  // profile too.
  const distributionProfiles: Profile[] = [];
  for (const distribution of asArray(compact.distribution)) {
    if (!distribution || typeof distribution !== "object" || Array.isArray(distribution) || distribution instanceof Date) continue;
    const distributionProfile = findProfile(distribution.mobilityDataStandard) ?? findProfile(distribution.conformsTo);
    // `profile` holds the profile the hub found, never a value of the catalog's own.
    if (distributionProfile) {
      distribution.profile = distributionProfile;
      distributionProfiles.push(distributionProfile);
    } else {
      delete distribution.profile;
    }
  }
  const sharedProfile = uniqueById(distributionProfiles).length === 1 ? distributionProfiles[0] : undefined;
  const profile = findProfile(compact.conformsTo) ?? sharedProfile;
  if (profile) {
    dataset.profile = profile;
    for (const resource of asArray(profile.hasResource as CompactObject[string])) {
      if (!resource || typeof resource !== "object" || Array.isArray(resource) || resource instanceof Date) continue;
      const role = iriOf(resource.hasRole);
      const artifact = iriOf(resource.hasArtifact);
      if (!artifact) continue;
      if (role === `${PROF}role/validation`) dataset.shapeId = artifact;
      else if (role === `${PROF}role/vocabulary`) dataset.ontologies = [...(dataset.ontologies ?? []), artifact];
    }
  }
  return dataset;
}

/**
 * A dataset with an ODRL offer is an asset offered through a data space connector, as the hub's data asset
 * registry describes the data products of the KCONG federated catalogue: the asset's EDC ID (dct:identifier),
 * its offers (odrl:hasPolicy, by their dct:identifier) and the provider's connector, as the access service of a
 * distribution (dcat:endpointURL, the DSP address, and dspace:participantId).
 */
function dataspaceAsset(store: QuadStore, node: Term): DataspaceAsset | undefined {
  const offers = getObjects(store, node, DataFactory.namedNode(`${ODRL}hasPolicy`));
  if (offers.length === 0) return undefined;
  const services = getObjects(store, node, DataFactory.namedNode(`${DCAT}distribution`))
    .flatMap((distribution) => getObjects(store, distribution, DataFactory.namedNode(`${DCAT}accessService`)));
  const endpoint = DataFactory.namedNode(`${DCAT}endpointURL`);
  const service = services.find((candidate) => getObjects(store, candidate, endpoint).length > 0);
  const identifier = (subject: Term) => literals(store, subject, `${DCT}identifier`)[0]?.value;
  return {
    assetId: identifier(node) ?? node.value,
    participantId: service ? literals(store, service, `${DSPACE}participantId`)[0]?.value : undefined,
    counterPartyAddress: service ? getObjects(store, service, endpoint)[0]?.value : undefined,
    // Offers without an ID (a blank node without dct:identifier) are left out.
    offerIds: offers.map((offer) => (offer.termType === "Literal" ? offer.value : identifier(offer) ?? (offer.termType === "NamedNode" ? offer.value : ""))).filter(Boolean),
    transferTypes: [],
  };
}

function findProfile(conformsTo: CompactObject[string]): Profile | undefined {
  for (const candidate of asArray(conformsTo)) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) || candidate instanceof Date) continue;
    const types = asArray(candidate.type).map((type) => iriOf(type));
    if (types.includes(`${PROF}Profile`)) return candidate as Profile;
  }
  return undefined;
}

/** The profiles of a source's datasets: each dataset's own, and those of its distributions. */
export function datasetsProfiles(datasets: Dataset[]): Profile[] {
  return uniqueById(datasets.flatMap((dataset) => [
    ...(dataset.profile ? [dataset.profile] : []),
    ...(dataset.distribution ?? []).flatMap((distribution) => (distribution.profile ? [distribution.profile] : [])),
  ]));
}

function publisherName(store: QuadStore, dataset: Term, languages: string[]): string | undefined {
  const publisher = getObjects(store, dataset, DataFactory.namedNode(`${DCT}publisher`))[0];
  if (!publisher) return undefined;
  if (publisher.termType === "Literal") return publisher.value;
  return agentName(store, publisher, languages) ?? (publisher.termType === "NamedNode" ? publisher.value : undefined);
}

/** The name of an agent (foaf:name, skos:prefLabel, rdfs:label or a vCard name) in the most preferred language. */
export function agentName(store: QuadStore, agent: Term, languages: string[]): string | undefined {
  for (const predicate of AGENT_NAME_PREDICATES) {
    const name = pickLiteral(store, agent, predicate, languages);
    if (name) return name;
  }
  return undefined;
}

function literals(store: QuadStore, subject: Term, predicate: string): Literal[] {
  return getObjects(store, subject, DataFactory.namedNode(predicate))
    .filter((term): term is Literal => term.termType === "Literal");
}

/** The literal in the most preferred language, else an untagged one, else any. */
export function pickLiteral(store: QuadStore, subject: Term, predicate: string, languages: string[]): string | undefined {
  const values = literals(store, subject, predicate);
  for (const language of languages) {
    const match = values.find((literal) => literal.language && primaryLanguage(literal.language) === language);
    if (match) return match.value;
  }
  return (values.find((literal) => !literal.language) ?? values[0])?.value;
}

/** The literals in the most preferred language that has any, plus the untagged ones. */
function pickLiterals(store: QuadStore, subject: Term, predicate: string, languages: string[]): string[] {
  const values = literals(store, subject, predicate);
  const untagged = values.filter((literal) => !literal.language);
  for (const language of languages) {
    const tagged = values.filter((literal) => literal.language && primaryLanguage(literal.language) === language);
    if (tagged.length > 0) return [...new Set([...tagged, ...untagged].map((literal) => literal.value))];
  }
  return [...new Set(values.map((literal) => literal.value))];
}

function findNextPages(store: QuadStore, baseUrl: string, headers?: Headers): string[] {
  const candidates: string[] = [];

  const link = headers?.get("link");
  if (link) {
    for (const [, target, parameters] of link.matchAll(/<([^>]*)>([^,]*)/g)) {
      const relations = /;\s*rel\s*=\s*"?([^";]+)"?/i.exec(parameters)?.[1]?.split(/\s+/) ?? [];
      if (relations.includes("next") || relations.includes(`${HYDRA}next`)) candidates.push(target);
    }
  }

  for (const predicate of NEXT_PAGE_PREDICATES) {
    for (const term of getObjects(store, null, DataFactory.namedNode(predicate))) {
      // CKAN publishes hydra:nextPage as a literal.
      if (term.termType === "NamedNode" || term.termType === "Literal") candidates.push(term.value);
    }
  }

  return candidates
    .map((candidate) => resolveHttpUrl(candidate, baseUrl))
    .filter((next): next is string => !!next);
}

function resolveHttpUrl(candidate: string, baseUrl: string): string | undefined {
  try {
    const resolved = new URL(candidate, baseUrl);
    return resolved.protocol === "http:" || resolved.protocol === "https:" ? resolved.href : undefined;
  } catch {
    return undefined;
  }
}

function localName(iri: string): string {
  const cut = Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/"));
  return cut >= 0 && cut < iri.length - 1 ? iri.slice(cut + 1) : iri;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}
