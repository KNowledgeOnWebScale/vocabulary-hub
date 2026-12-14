/**
 * The hub's data asset registry (public/registry/data-assets.ttl) links some data space assets to the profiles
 * they conform to, through dct:conformsTo. The hub adds these links: neither the providers nor KCONG state them.
 * A data space catalog that a user adds, such as a provider's connector, offers the same assets without them.
 * This gives such an asset the links of the same asset in the registry: the asset with the same ID, offered by
 * the same participant or, when either does not name its participant, through the same DSP address.
 */

import type { DataspaceAsset, Dataset } from "./types";

/**
 * The datasets with `registryProfileIds` set on the data space assets of other sources that the registry links
 * to profiles. `registryFeedIds` are the IDs the registry is listed under.
 */
export function withRegistryProfileLinks(datasets: Dataset[], registryFeedIds: Set<string>): Dataset[] {
  const linked = datasets.filter((dataset) => registryFeedIds.has(dataset.feedId as string) && dataset.dataspace && conformsToIds(dataset).length > 0);
  if (linked.length === 0) return datasets;
  return datasets.map((dataset) => {
    const asset = dataset.dataspace;
    if (!asset || registryFeedIds.has(dataset.feedId as string)) return dataset;
    const own = new Set(conformsToIds(dataset));
    const ids = [...new Set(linked.filter((entry) => sameAsset(entry.dataspace!, asset)).flatMap(conformsToIds))].filter((id) => !own.has(id));
    return ids.length > 0 ? { ...dataset, registryProfileIds: ids } : dataset;
  });
}

function sameAsset(a: DataspaceAsset, b: DataspaceAsset): boolean {
  if (a.assetId !== b.assetId) return false;
  if (a.participantId && b.participantId) return a.participantId === b.participantId;
  return !!a.counterPartyAddress && !!b.counterPartyAddress && withoutTrailingSlash(a.counterPartyAddress) === withoutTrailingSlash(b.counterPartyAddress);
}

/** The IRIs of a dataset's dct:conformsTo. */
function conformsToIds(dataset: Dataset): string[] {
  const values = dataset.conformsTo === undefined ? [] : Array.isArray(dataset.conformsTo) ? dataset.conformsTo : [dataset.conformsTo];
  return values.flatMap((value: unknown) => {
    const id = typeof value === "string" ? value : (value as { id?: unknown } | null)?.id;
    return typeof id === "string" ? [id] : [];
  });
}

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}
