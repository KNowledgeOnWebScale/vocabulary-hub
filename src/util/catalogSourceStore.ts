/**
 * The catalog sources a user added, remembered in their browser (localStorage), so that the hub loads
 * them again on the next visit. Each is remembered with whether it is shown.
 * - Data space sources are remembered without their API key: the key is never stored, so the hub asks
 *   for it again before it loads such a source.
 * - A catalog file is remembered with its text, up to MAX_FILE_CHARACTERS: the browser keeps about 5 MB
 *   for the whole hub, the registries' additions and edits included.
 * This is a proof of concept, so this storage is best effort: when the browser refuses to store a source,
 * the hub says so and goes on without remembering it.
 */

import type { CatalogSourceInput, DataspaceCatalogSettings, SparqlCatalogSettings } from "./types";

const STORAGE_KEY = "semantic-assets-hub:catalog-sources";

/** The longest catalog file the hub remembers, in characters (about 1 MB of text). */
export const MAX_FILE_CHARACTERS = 1_000_000;

/** A catalog source as the browser remembers it: what it takes to load it again, without credentials. */
export type RememberedSource =
  | { type: "dcat"; url: string }
  | { type: "dcat-sparql"; sparql: SparqlCatalogSettings }
  | { type: "dcat-ap-feed"; url: string; maxMembers?: number }
  | { type: "dataspace"; settings: DataspaceCatalogSettings }
  | { type: "dcat-file"; name: string; mediaType: string; text: string };

export interface RememberedCatalogSource {
  /** The ID the source is listed under while it loads; adding the same source again gives the same key. */
  key: string;
  source: RememberedSource;
  /** Whether the source's datasets are shown. */
  active: boolean;
}

/** The catalog sources this browser remembers, in the order they were added. */
export function readRememberedSources(): RememberedCatalogSource[] {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (stored?.version !== 1 || !Array.isArray(stored.sources)) return [];
    return stored.sources.filter(
      (entry: unknown): entry is RememberedCatalogSource =>
        typeof entry === "object" && entry !== null && typeof (entry as RememberedCatalogSource).key === "string"
        && typeof (entry as RememberedCatalogSource).source?.type === "string",
    );
  } catch {
    return [];
  }
}

/**
 * Remembers a catalog source the user added, in place of an earlier one with the same key. Returns why
 * the source is not remembered, when the browser refuses it; the source still loads.
 */
export async function rememberCatalogSource(key: string, input: CatalogSourceInput): Promise<string | undefined> {
  let source: RememberedSource;
  if (input.type === "dcat-file") {
    const text = await input.file.text();
    if (text.length > MAX_FILE_CHARACTERS) {
      return "The hub does not remember this file, as it is larger than 1 MB: drop it again on your next visit.";
    }
    source = { type: "dcat-file", name: input.file.name, mediaType: input.file.type, text };
  } else if (input.type === "dataspace") {
    // Never the API key: only the connection settings are taken, field by field.
    const { mode, managementUrl, counterPartyAddress, counterPartyId, federatedCatalogUrl } = input.settings;
    source = { type: "dataspace", settings: { mode, managementUrl, counterPartyAddress, counterPartyId, federatedCatalogUrl } };
  } else if (input.type === "dcat-sparql") {
    source = { type: "dcat-sparql", sparql: input.sparql };
  } else if (input.type === "dcat-ap-feed") {
    source = { type: "dcat-ap-feed", url: input.url, maxMembers: input.maxMembers };
  } else {
    source = { type: "dcat", url: input.url };
  }
  const sources = readRememberedSources();
  const index = sources.findIndex((entry) => entry.key === key);
  // A source added again keeps whether it is shown.
  const entry = { key, source, active: index >= 0 ? sources[index].active : true };
  const next = index >= 0 ? sources.map((existing, at) => (at === index ? entry : existing)) : [...sources, entry];
  return write(next)
    ? undefined
    : "The hub does not remember this source: this browser's storage for the hub is full. Remove other sources, or download and remove registry additions, to make room.";
}

/** Forgets a remembered catalog source. */
export function forgetCatalogSource(key: string): void {
  const sources = readRememberedSources();
  if (sources.some((entry) => entry.key === key)) write(sources.filter((entry) => entry.key !== key));
}

/** Remembers whether a remembered catalog source is shown. */
export function rememberVisibility(key: string, active: boolean): void {
  const sources = readRememberedSources();
  if (sources.some((entry) => entry.key === key && entry.active !== active)) {
    write(sources.map((entry) => (entry.key === key ? { ...entry, active } : entry)));
  }
}

/**
 * What it takes to load a remembered source again. Data space sources need their API key, which is not
 * remembered: they return undefined.
 */
export function rememberedSourceInput({ source }: RememberedCatalogSource): CatalogSourceInput | undefined {
  switch (source.type) {
    case "dataspace":
      return undefined;
    case "dcat-file":
      return { type: "dcat-file", file: new File([source.text], source.name, { type: source.mediaType }) };
    default:
      return source;
  }
}

/** Stores the sources; false when the browser refuses, as when its storage is full. */
function write(sources: RememberedCatalogSource[]): boolean {
  try {
    if (sources.length) localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, sources }));
    else localStorage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
