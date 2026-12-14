/**
 * Loader for data space catalogs served by Eclipse EDC connectors (0.10, as
 * deployed in deployEMDS):
 *  - connector mode asks the Management API of a connector to fetch one
 *    provider's catalog over the Dataspace Protocol
 *    (POST {management}/v3/catalog/request);
 *  - federated mode reads every catalog a federated catalogue node has crawled
 *    (GET {catalogue API}/v1alpha/full-catalog).
 *
 * Both answer with JSON-LD, in different shapes: prefixed and @vocab terms from
 * the Management API, full IRIs from full-catalog. Keys are therefore reduced
 * to their local names ("dcat:dataset", "http://www.w3.org/ns/dcat#dataset"
 * and "dataset" all become "dataset"), the convention `extractObject` uses for
 * RDF too. Unlike a round trip through RDF, this keeps EDC's asset and offer
 * IDs, which are not always valid IRIs.
 *
 * The API key goes to the configured endpoint only and is not kept.
 */

import type { CompactObject, Dataset, DataspaceAsset, DataspaceCatalogMode, DataspaceCatalogSettings, Feed, LoadedCatalogSource } from "./types";
import { preferredLanguages, primaryLanguage, toDisplayableDataset, uniqueById } from "./datasetNormalization";

const EDC_MANAGEMENT_CONTEXT = "https://w3id.org/edc/connector/management/v0.0.1";
const DSP_PROTOCOL = "dataspace-protocol-http";
/** Assets asked for per provider catalog; without a limit EDC returns 50. */
const CATALOG_LIMIT = 1000;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Value = string | number | boolean | Node | Value[];
type Node = { [key: string]: Value };

/** Keys that describe the offer rather than the asset, or that are mapped explicitly. */
const MAPPED_KEYS = new Set([
  "@id", "@type", "id", "hasPolicy", "distribution", "dataset", "catalog", "service",
  "participantId", "title", "name", "description", "keyword", "publisher",
]);

interface OfferedAsset {
  node: Node;
  participantId?: string;
  counterPartyAddress?: string;
}

/** ID, name and URL of a data space catalog source, derived from its settings. */
export function describeDataspaceSource(settings: DataspaceCatalogSettings): Pick<Feed, "id" | "name" | "url"> {
  if (settings.mode === "connector") {
    return {
      id: `dataspace:connector:${managementApiBase(settings.managementUrl)}|${settings.counterPartyAddress}`,
      name: settings.counterPartyId || settings.counterPartyAddress || "Provider catalog",
      url: settings.counterPartyAddress ?? "",
    };
  }
  return {
    id: `dataspace:federated:${fullCatalogEndpoint(settings.federatedCatalogUrl)}`,
    name: `Federated catalogue at ${hostOf(settings.federatedCatalogUrl)}`,
    url: settings.federatedCatalogUrl ?? "",
  };
}

export async function loadDataspaceCatalog(settings: DataspaceCatalogSettings, apiKey: string): Promise<LoadedCatalogSource> {
  const { id, name, url } = describeDataspaceSource(settings);
  const response = settings.mode === "connector"
    ? await requestProviderCatalog(settings, apiKey)
    : await requestFederatedCatalog(settings, apiKey);

  const languages = preferredLanguages();
  const catalogs = asArray(normalize(response))
    .flatMap((item) => (isNode(item) && item["@graph"] !== undefined ? asArray(item["@graph"]) : [item]))
    .filter(isNode);
  const datasets = uniqueById(
    catalogs
      .flatMap((catalog) => [...offeredAssets(catalog, {})])
      .map((asset) => toHubDataset(asset, settings, id, languages)),
  );
  const participantId = catalogs.map((catalog) => firstString(catalog.participantId)).find(Boolean);
  const limited = settings.mode === "connector" && datasets.length >= CATALOG_LIMIT;

  return {
    source: {
      id,
      name: settings.mode === "connector" ? participantId ?? name : name,
      url,
      type: "dataspace",
      dataspace: settings,
      active: true,
      isLdesFeed: false,
      datasetCount: datasets.length,
      warning: limited ? `Showing the first ${CATALOG_LIMIT} assets; the provider may offer more.` : undefined,
    },
    datasets,
    profiles: [],
  };
}

// --- Requests ------------------------------------------------------------------

function requestProviderCatalog(settings: DataspaceCatalogSettings, apiKey: string): Promise<Json> {
  const endpoint = `${managementApiBase(settings.managementUrl)}/v3/catalog/request`;
  return fetchJson(endpoint, apiKey, settings.mode, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      "@context": [EDC_MANAGEMENT_CONTEXT],
      counterPartyAddress: settings.counterPartyAddress,
      counterPartyId: settings.counterPartyId,
      protocol: DSP_PROTOCOL,
      querySpec: { offset: 0, limit: CATALOG_LIMIT },
    }),
  });
}

function requestFederatedCatalog(settings: DataspaceCatalogSettings, apiKey: string): Promise<Json> {
  return fetchJson(fullCatalogEndpoint(settings.federatedCatalogUrl), apiKey, settings.mode, { method: "GET" });
}

/** The Management API without its version segment, so ".../api/management" and ".../api/management/v3" both work. */
function managementApiBase(url: string | undefined): string {
  return withoutTrailingSlash(url).replace(/\/v\d+$/, "");
}

/** The full-catalog endpoint, given the catalogue API, its version path or the endpoint itself. */
function fullCatalogEndpoint(url: string | undefined): string {
  const base = withoutTrailingSlash(url);
  if (base.endsWith("/full-catalog")) return base;
  return base.endsWith("/v1alpha") ? `${base}/full-catalog` : `${base}/v1alpha/full-catalog`;
}

async function fetchJson(endpoint: string, apiKey: string, mode: DataspaceCatalogMode, init: RequestInit): Promise<Json> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      ...init,
      headers: { ...(init.headers as Record<string, string> | undefined), Accept: "application/json", "X-Api-Key": apiKey },
    });
  } catch {
    throw new Error(`Could not reach ${endpoint}. Check the URL; the server may also refuse requests from this page (CORS).`);
  }
  if (!response.ok) throw new Error(await describeFailure(endpoint, response, mode));
  try {
    return (await response.json()) as Json;
  } catch {
    throw new Error(`${endpoint} did not answer with JSON.`);
  }
}

async function describeFailure(endpoint: string, response: Response, mode: DataspaceCatalogMode): Promise<string> {
  const status = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
  if (response.status === 401) return `The API key was refused (${status}).`;
  if (response.status === 404) return `Nothing found at ${endpoint} (${status}). Check the URL.`;
  const messages = errorMessages(await response.text().catch(() => ""));
  // The connector answers 502 when the provider refused the request or could not be reached.
  if (mode === "connector" && response.status === 502) {
    const problem = messages.map(describeProviderProblem).find(Boolean);
    if (problem) return problem;
  }
  const detail = shorten(messages.join("; "));
  return detail ? `${status}: ${detail}` : `${status} from ${endpoint}.`;
}

/** The messages of an EDC error response, [{"message": "...", "type": "..."}], or the raw text if it is not one. */
function errorMessages(body: string): string[] {
  try {
    const parsed = JSON.parse(body) as Json;
    const messages = (Array.isArray(parsed) ? parsed : [parsed])
      .map((entry) => (entry && typeof entry === "object" && !Array.isArray(entry) ? entry.message : undefined))
      .filter((message): message is string => typeof message === "string");
    if (messages.length > 0) return messages;
  } catch {
    // Not JSON: fall back to the raw text.
  }
  return body.trim() ? [body.trim()] : [];
}

/** What went wrong between the connector and the provider, from the message the connector passes on. */
function describeProviderProblem(message: string): string | undefined {
  // The provider's own Dataspace Protocol error, e.g. {"@type": "dspace:CatalogError", "dspace:code": "401", ...}.
  const providerError = dataspaceProtocolError(message);
  if (providerError) {
    const answer = [providerError.code, providerError.reason].filter(Boolean).join(" ") || "no details";
    return providerError.code === "401" || providerError.code === "403"
      ? `The provider refused the request (${answer}). Check the provider participant ID: it must be the provider's own DID. If it is correct, the provider does not accept your connector's credentials.`
      : `The provider answered with an error (${answer}).`;
  }
  // A web server's error page: there is no connector at this address.
  if (/^\s*</.test(message)) {
    const title = /<title>([^<]*)<\/title>/i.exec(message)?.[1]?.trim();
    return `No connector answered at the provider DSP address${title ? ` (${title})` : ""}. Check the address; deployEMDS connectors use https://<host>/api/dsp.`;
  }
  // A connection failure, reported as a Java exception.
  if (/Exception\b/.test(message)) {
    const reason = CONNECTION_PROBLEMS.find(([pattern]) => pattern.test(message))?.[1] ?? shorten(withoutJavaClassNames(message), 160);
    return `Your connector could not reach the provider DSP address (${reason}). Check the address.`;
  }
  return undefined;
}

const CONNECTION_PROBLEMS: Array<[RegExp, string]> = [
  [/UnknownHost|Name or service not known|No address associated/i, "unknown host"],
  [/PKIX|certificate|SSLHandshake/i, "TLS certificate not valid for this host"],
  [/Connection refused|ConnectException/i, "connection refused"],
  [/timed out|Timeout/i, "no answer in time"],
];

/** Code and reason of a Dataspace Protocol error message. */
function dataspaceProtocolError(message: string): { code?: string; reason?: string } | undefined {
  let parsed: Json;
  try {
    parsed = JSON.parse(message) as Json;
  } catch {
    return undefined;
  }
  const node = normalize(parsed);
  if (!isNode(node) || (node.code === undefined && node.reason === undefined)) return undefined;
  return { code: firstString(node.code), reason: firstString(node.reason) };
}

/** "org.eclipse.edc.http.spi.EdcHttpClientException: (certificate_unknown) PKIX ..." without the class names. */
function withoutJavaClassNames(message: string): string {
  return message.replace(/\b(?:[a-z_$][\w$]*\.)+[A-Z][\w$]*(?:Exception|Error):\s*/g, "");
}

function shorten(text: string, max = 300): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

function withoutTrailingSlash(url: string | undefined): string {
  return (url ?? "").trim().replace(/\/+$/, "");
}

function hostOf(url: string | undefined): string {
  try {
    return new URL(url ?? "").host;
  } catch {
    return url ?? "";
  }
}

// --- JSON-LD reading -------------------------------------------------------------

/** A JSON-LD key reduced to its local name; keywords such as @id stay as they are. */
function localName(key: string): string {
  if (key.startsWith("@")) return key;
  const cut = Math.max(key.lastIndexOf("#"), key.lastIndexOf("/"), key.lastIndexOf(":"));
  return cut >= 0 && cut < key.length - 1 ? key.slice(cut + 1) : key;
}

/** Drops nulls and @context, renames keys to local names and turns bare {"@id": x} references into x. */
function normalize(value: Json): Value | undefined {
  if (value === null) return undefined;
  if (Array.isArray(value)) return value.map(normalize).filter((item): item is Value => item !== undefined);
  if (typeof value !== "object") return value;

  const node: Node = {};
  for (const [key, raw] of Object.entries(value)) {
    if (key === "@context") continue;
    const normalized = normalize(raw);
    if (normalized === undefined) continue;
    const name = localName(key);
    node[name] = name in node ? [...asArray(node[name]), ...asArray(normalized)] : normalized;
  }
  const keys = Object.keys(node);
  return keys.length === 1 && keys[0] === "@id" ? node["@id"] : node;
}

function asArray(value: Value | undefined): Value[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function isNode(value: Value | undefined): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasType(node: Node, type: string): boolean {
  return asArray(node["@type"]).some((candidate) => typeof candidate === "string" && localName(candidate) === type);
}

/** Plain text of a literal, value object or reference. */
function firstString(value: Value | undefined): string | undefined {
  for (const item of asArray(value)) {
    if (typeof item === "string") return item;
    if (typeof item === "number" || typeof item === "boolean") return String(item);
    const inner = Array.isArray(item) ? item : item["@value"] ?? item["@id"];
    const text = inner === undefined ? undefined : firstString(inner);
    if (text) return text;
  }
  return undefined;
}

function languageTexts(value: Value | undefined): Array<{ text: string; language?: string }> {
  return asArray(value).flatMap((item) => {
    if (typeof item === "string" || typeof item === "number") return [{ text: String(item) }];
    if (isNode(item) && item["@value"] !== undefined) {
      const language = typeof item["@language"] === "string" ? item["@language"] : undefined;
      return [{ text: firstString(item["@value"]) ?? "", language }];
    }
    return [];
  });
}

/** The text in the most preferred language, else an untagged one, else any. */
function pickText(value: Value | undefined, languages: string[]): string | undefined {
  const texts = languageTexts(value).filter((entry) => entry.text);
  for (const language of languages) {
    const match = texts.find((entry) => entry.language && primaryLanguage(entry.language) === language);
    if (match) return match.text;
  }
  return (texts.find((entry) => !entry.language) ?? texts[0])?.text;
}

function agentName(value: Value | undefined, languages: string[]): string | undefined {
  for (const item of asArray(value)) {
    if (!isNode(item) || item["@value"] !== undefined) {
      const text = pickText(item, languages);
      if (text) return text;
      continue;
    }
    const name = pickText(item.name ?? item.prefLabel ?? item.label ?? item.fn, languages) ?? firstString(item["@id"]);
    if (name) return name;
  }
  return undefined;
}

function endpointOf(services: Value | undefined): string | undefined {
  for (const service of asArray(services)) {
    if (!isNode(service)) continue;
    const endpoint = firstString(service.endpointURL ?? service.endpointUrl);
    if (endpoint) return endpoint;
  }
  return undefined;
}

/** The datasets of a catalog and of the catalogs nested in it, with the provider they come from. */
function* offeredAssets(catalog: Node, parent: Omit<OfferedAsset, "node">): Generator<OfferedAsset> {
  const provider = {
    participantId: firstString(catalog.participantId) ?? parent.participantId,
    // The federated catalogue records where it crawled a catalog as edc:originator.
    counterPartyAddress: firstString(catalog.originator) ?? endpointOf(catalog.service) ?? parent.counterPartyAddress,
  };
  for (const entry of [...asArray(catalog.dataset), ...asArray(catalog.catalog)]) {
    if (!isNode(entry)) continue;
    if (hasType(entry, "Catalog")) yield* offeredAssets(entry, provider);
    else yield { node: entry, ...provider };
  }
}

// --- Mapping to hub datasets -----------------------------------------------------

function toHubDataset(asset: OfferedAsset, settings: DataspaceCatalogSettings, sourceId: string, languages: string[]): Dataset {
  const { node, participantId } = asset;
  const assetId = firstString(node["@id"]) ?? firstString(node.id) ?? "unknown-asset";
  // Contract negotiation goes to the provider the same way the catalog came in.
  const counterPartyAddress = settings.mode === "connector" ? settings.counterPartyAddress : asset.counterPartyAddress;

  const dataspace: DataspaceAsset = {
    assetId,
    participantId,
    counterPartyAddress,
    offerIds: unique(asArray(node.hasPolicy).map((policy) => firstString(isNode(policy) ? policy["@id"] : policy))),
    transferTypes: unique(asArray(node.distribution).map((distribution) => (isNode(distribution) ? firstString(distribution.format) : undefined))),
    contentType: firstString(node.contenttype ?? node.contentType ?? node.mediaType),
  };

  return toDisplayableDataset({
    ...compactProperties(node),
    id: `${participantId ?? counterPartyAddress ?? sourceId}::${assetId}`,
    title: pickText(node.title, languages) ?? pickText(node.name, languages) ?? assetId,
    description: pickText(node.description, languages),
    publisher: agentName(node.publisher, languages) ?? participantId,
    keyword: unique(languageTexts(node.keyword).map((entry) => entry.text)),
    // The data is not directly downloadable: it takes a contract negotiation and a transfer.
    distribution: [],
    feedId: sourceId,
    dataspace,
  });
}

/** The asset's other properties, in the compact shape used for RDF-loaded datasets (`id`, `type`, plain values). */
function compactProperties(node: Node): CompactObject {
  const properties: CompactObject = {};
  for (const [key, value] of Object.entries(node)) {
    if (!MAPPED_KEYS.has(key)) properties[key] = toCompact(value);
  }
  return properties;
}

function toCompact(value: Value): CompactObject[string] {
  if (Array.isArray(value)) return value.map(toCompact) as unknown as CompactObject[string];
  if (!isNode(value)) return value;
  if (value["@value"] !== undefined) return toCompact(value["@value"]);
  const object: CompactObject = {};
  for (const [key, inner] of Object.entries(value)) {
    object[key === "@id" ? "id" : key === "@type" ? "type" : key] = toCompact(inner);
  }
  return object;
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => !!value))];
}
