// Takes a snapshot of the KCONG federated catalogue (https://kcong.cefriel.com:8095/catalogue/) and writes it as
// the hub's data asset registry, public/registry/data-assets.ttl: a DCAT catalog the hub loads at startup.
//
// KCONG's API does not allow requests from other websites (no CORS headers), so the hub cannot read it from
// the browser. This script reads it once, offline, with a KCONG account:
//
//   node data/generate_kcong_registry.mjs [--out <file.ttl>] [--raw-out <raw.json>] [--from <raw.json>]
//
// --from converts a raw snapshot saved earlier with --raw-out, without contacting KCONG.
//
// The account comes from the environment variables KCONG_USERNAME and KCONG_PASSWORD, or else from the
// .env file in the current directory, as KCONG_USERNAME=… and KCONG_PASSWORD=… lines or username: … and
// password: … lines. The credentials and the token are only sent to KCONG; nothing prints or stores them.
//
// What the registry keeps, per asset:
//  - from the asset list: the asset's IRI, its KCONG asset type (dct:type), provider (cef:provider_name) and
//    KCONG page (foaf:page);
//  - from the asset's details: title, description, publisher (the owning organization), dates, version,
//    keywords, languages, landing page, and the mobilityDCAT-AP terms KCONG gives;
//  - national access point datasets: one distribution per linked resource, with KCONG's serialisation format
//    as an EU file type;
//  - data space products: the EDC asset ID (dct:identifier), the offer ID (odrl:hasPolicy) and the provider's
//    connector (DSP address and participant ID), as an access service of a distribution.
// Left out: the people KCONG lists (asset owners' user names, contact names and e-mail addresses), and the
// constraints and pricing of the offers.
//
// Added by the hub, after the assets: the profiles that PROFILE_LINKS links assets to, as dct:conformsTo. KCONG
// does not give them.

import { readFileSync, writeFileSync } from "node:fs";

const HOST = "https://kcong.cefriel.com:8095";
const CATALOGUE = `${HOST}/catalogue/`;
const TOKEN_ENDPOINT = `${HOST}/keycloak/realms/kcong/protocol/openid-connect/token`;
const REGISTRY_IRI = "urn:projects:deployEMDS:data-asset-registry:kcong";
const EU_FILE_TYPE = "http://publications.europa.eu/resource/authority/file-type/";
/** KCONG resolves relative asset and offer IDs against this base. */
const KCONG_BASE = "file:///app/";
const PAUSE_MS = 100;

const OSLO_VERKEERSMETINGEN_PROFILE = "urn:projects:deployEMDS:traffic-counts-catalog:oslo-verkeersmetingen-profile";

/**
 * The profiles the hub links assets to, by asset IRI. The profiles are in the hub's profile registry,
 * public/registry/profiles.ttl. The Telraam LDES streams are RDF, so the datasets conform to the profile, not
 * their distributions: SHACL shapes check any serialization.
 */
const PROFILE_LINKS = {
  "urn:projects:deployEMDS:data-asset:be.telraam.asset.ldes.measurements": [OSLO_VERKEERSMETINGEN_PROFILE],
  "urn:projects:deployEMDS:data-asset:be.telraam.asset.ldes.measurements.bypage": [OSLO_VERKEERSMETINGEN_PROFILE],
  "urn:projects:deployEMDS:data-asset:be.telraam.asset.ldes.measurements.bytime": [OSLO_VERKEERSMETINGEN_PROFILE],
};

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, arg, i, all) => (arg.startsWith("--") ? [...pairs, [arg.slice(2), all[i + 1]]] : pairs), []),
);
const out = args.out ?? "public/registry/data-assets.ttl";

const snapshot = args.from ? JSON.parse(readFileSync(args.from, "utf8")) : await fetchSnapshot();
if (args["raw-out"]) writeFileSync(args["raw-out"], JSON.stringify(snapshot));
const turtle = toTurtle(snapshot);
writeFileSync(out, turtle);
console.log(`Wrote ${snapshot.list["@graph"].length} assets to ${out}.`);

// ---------------------------------------------------------------------------------------------------------
// Reading KCONG

function credentials() {
  let username = process.env.KCONG_USERNAME;
  let password = process.env.KCONG_PASSWORD;
  if (!username || !password) {
    let env = "";
    try {
      env = readFileSync(".env", "utf8");
    } catch {
      // No .env file.
    }
    for (const line of env.split(/\r?\n/)) {
      const match = /^\s*(KCONG_USERNAME|KCONG_PASSWORD|username|password)\s*[=:]\s*(.*?)\s*$/i.exec(line);
      if (!match) continue;
      if (/username/i.test(match[1])) username ??= match[2];
      else password ??= match[2];
    }
  }
  if (!username || !password) throw new Error("Set KCONG_USERNAME and KCONG_PASSWORD, or put them in .env.");
  return { username, password };
}

async function fetchSnapshot() {
  const { username, password } = credentials();
  // The API answers 500 to tokens without the openid scope.
  const tokenResponse = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "password", client_id: "NonConfidential", username, password, scope: "openid profile email" }),
  });
  if (!tokenResponse.ok) throw new Error(`KCONG login failed: HTTP ${tokenResponse.status}.`);
  const { access_token: token } = await tokenResponse.json();

  const get = async (path) => {
    const response = await fetch(HOST + path, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}.`);
    return response.json();
  };

  const list = await get("/api/exploration_api/list_assets/execute");
  const details = {};
  for (const [index, item] of list["@graph"].entries()) {
    // The KCONG page of an asset is /catalogue/remote_assets/{provider}/{type}/{name}; its API path is the same under /api.
    const page = String(item.url).split("/catalogue/remote_assets/")[1];
    const path = page.split("/").map((part) => encodeURIComponent(decodeURIComponent(part))).join("/");
    details[item["@id"]] = await get(`/api/remote_assets/${path}`);
    if ((index + 1) % 50 === 0) console.log(`Read ${index + 1} of ${list["@graph"].length} assets.`);
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
  return { fetched: new Date().toISOString(), list, details };
}

// ---------------------------------------------------------------------------------------------------------
// Writing Turtle

function toTurtle({ fetched, list, details }) {
  const assets = list["@graph"];
  const day = fetched.slice(0, 10);
  const lines = [
    `# The hub's data asset registry: a snapshot of the KCONG federated catalogue (${CATALOGUE}),`,
    `# taken on ${day} by data/generate_kcong_registry.mjs. Run that script again to refresh it.`,
    "",
    "@prefix cef: <http://www.cefriel.com/knowledgetech/> .",
    "@prefix dcat: <http://www.w3.org/ns/dcat#> .",
    "@prefix dct: <http://purl.org/dc/terms/> .",
    "@prefix dspace: <https://w3id.org/dspace/v0.8/> .",
    "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
    "@prefix mobilitydcatap: <https://w3id.org/mobilitydcat-ap#> .",
    "@prefix odrl: <http://www.w3.org/ns/odrl/2/> .",
    "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
    "",
    `${iri(REGISTRY_IRI)} a dcat:Catalog ;`,
    `  dct:title ${literal("KCONG federated catalogue (snapshot)")}@en ;`,
    `  dct:description ${literal(
      `The assets that the KCONG federated catalogue of Cefriel listed on ${day}: datasets of national access points and data products offered in data spaces.`,
    )}@en ;`,
    `  dct:source ${iri(CATALOGUE)} ;`,
    `  dct:issued ${typed(day, "date")} ;`,
    `  dcat:dataset ${assets.map((asset) => iri(asset["@id"])).join(",\n    ")} .`,
    "",
  ];
  for (const asset of assets) lines.push(datasetTurtle(asset, details[asset["@id"]]?.data ?? {}), "");
  lines.push(...profileLinksTurtle(new Set(assets.map((asset) => asset["@id"]))));
  return lines.join("\n");
}

/** The section with the profile links that the hub adds, for the assets in the snapshot. */
function profileLinksTurtle(assetIds) {
  const links = Object.entries(PROFILE_LINKS).filter(([assetId]) => assetIds.has(assetId));
  for (const assetId of Object.keys(PROFILE_LINKS)) {
    if (!assetIds.has(assetId)) console.warn(`Not in the snapshot, so not linked to its profile: ${assetId}`);
  }
  if (links.length === 0) return [];
  return [
    "# Added by the hub, not by KCONG: the profiles that these assets conform to. The profiles are in the hub's",
    "# profile registry, profiles.ttl, next to this file. The links are set in PROFILE_LINKS in",
    "# data/generate_kcong_registry.mjs.",
    "",
    ...links.map(([assetId, profiles]) => `${iri(assetId)} dct:conformsTo ${profiles.map(iri).join(", ")} .`),
    "",
  ];
}

function datasetTurtle(asset, { header = {}, content = {} }) {
  const properties = [
    ["a", ["dcat:Dataset"]],
    ["dct:title", [literal(header.name ?? asset.asset_name)]],
    ["dct:description", optional(header.description ?? asset.description, literal)],
    ["dct:type", [literal(asset.asset_type)]],
    ["cef:provider_name", [literal(asset.provider_name)]],
    ["dct:publisher", header.owner?.name ? [`[ a foaf:Agent ; foaf:name ${literal(header.owner.name)} ]`] : []],
    ["dct:issued", optional(header.creation_time, (value) => typed(value, "dateTime"))],
    ["dct:modified", optional(header.last_updated ?? content.last_updated, (value) => typed(value, "dateTime"))],
    ["dcat:version", optional(header.version, literal)],
    ["dcat:keyword", list(header["dcat:keywords"]).map(literal)],
    ["dct:language", list(header["dcterms:language"]).map(term)],
    ["dcat:landingPage", list(header.access_url).filter(isHttp).map(iri)],
    ["foaf:page", [...new Set([asset.url, ...list(header["foaf:page"]), ...list(content["foaf:page"])])].filter(isHttp).map(iri)],
    ["dct:spatial", list(content["dct:spatial"]).map(term)],
    ["dct:accrualPeriodicity", list(content["dct:accrualPeriodicity"]).map(term)],
    ["mobilitydcatap:mobilityTheme", list(content["mobilitydcatap:mobilityTheme"]).map(term)],
    ["mobilitydcatap:networkCoverage", list(content["mobilitydcatap:networkCoverage"]).map(term)],
    ["mobilitydcatap:georeferencingMethod", list(content["mobilitydcatap:georeferencingMethod"]).map(term)],
    ["cef:transient_nature", optional(content.transient_nature, literal)],
  ];

  // A national access point dataset links resources, which share the dataset's serialisation format.
  const format = /^[A-Z0-9_]+$/.test(content.serialisation_format ?? "") ? iri(EU_FILE_TYPE + content.serialisation_format) : undefined;
  const distributions = list(content.dataset_content)
    .filter((resource) => isHttp(resource.remote_url))
    .map((resource) => `[ a dcat:Distribution ; dcat:accessURL ${iri(resource.remote_url)}${format ? ` ; dct:format ${format}` : ""} ]`);

  // A data space product: its EDC asset ID, its offer, and the provider's connector.
  if (content["dspace:connector_ep"] || content["odrl:hasPolicy"]) {
    properties.push(["dct:identifier", optional(withoutKcongBase(content["@id"]), literal)]);
    properties.push(["odrl:hasPolicy", list(content["odrl:hasPolicy"]).filter((offer) => offer?.["@id"])
      .map((offer) => `[ a odrl:Offer ; dct:identifier ${literal(withoutKcongBase(offer["@id"]))} ]`)]);
    const service = [
      "a dcat:DataService",
      ...list(content["dspace:connector_ep"]).filter(isHttp).map((endpoint) => `dcat:endpointURL ${iri(endpoint)}`),
      ...list(content["dspace:participantId"]).map((id) => `dspace:participantId ${literal(id)}`),
    ];
    distributions.push(`[ a dcat:Distribution ; dcat:accessService [ ${service.join(" ; ")} ] ]`);
  }
  properties.push(["dcat:distribution", distributions]);

  const body = properties
    .filter(([, values]) => values.length > 0)
    .map(([predicate, values]) => `  ${predicate} ${values.join(",\n    ")}`)
    .join(" ;\n");
  return `${iri(asset["@id"])}\n${body} .`;
}

function list(value) {
  if (value === undefined || value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
}

function optional(value, write) {
  return value === undefined || value === null || value === "" ? [] : [write(value)];
}

function isHttp(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value);
}

function withoutKcongBase(value) {
  return typeof value === "string" && value.startsWith(KCONG_BASE) ? value.slice(KCONG_BASE.length) : value;
}

/** An IRI for a value that is one (http, https, urn, did, file), else a literal: KCONG gives places such as "Stockholm" as text. */
function term(value) {
  return /^(https?|urn|file):/i.test(String(value)) ? iri(String(value)) : literal(String(value));
}

/** A Turtle IRI, with the characters Turtle does not allow in one percent-encoded. */
function iri(value) {
  return `<${String(value).replace(/[\u0000- <>"{}|^`\\]/g, (character) => encodeURIComponent(character))}>`;
}

function literal(value) {
  return `"${String(value)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")}"`;
}

function typed(value, type) {
  return `${literal(value)}^^xsd:${type}`;
}
