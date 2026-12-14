/**
 * The overview of the hub's assets that the Home page shows. The counts cover what the hub has loaded at that
 * moment: its catalog sources and their datasets, the dataset profiles and the alignment pipelines.
 */

import type { CompactObject, Dataset, Feed, Pipeline, Profile } from "./types";
import { RDF_FORMAT_NAMES } from "./datasetNormalization";

/**
 * The IRIs of the profiles a dataset conforms to: the profiles its catalog describes for it and for its
 * distributions (mobilityDCAT-AP links them from the distributions), and the IRIs of the dct:conformsTo of
 * the dataset and of its distributions, and of the distributions' mobilitydcatap:mobilityDataStandard. A data
 * space asset from another source also gets the profiles that the data asset registry links the same asset to.
 */
export function datasetProfileIds(dataset: Dataset): Set<string> {
  const distributions = dataset.distribution ?? [];
  const linked = [
    ...asArray(dataset.conformsTo),
    ...(dataset.registryProfileIds ?? []),
    ...distributions.flatMap((distribution) => [...asArray(distribution.conformsTo), ...asArray(distribution.mobilityDataStandard)]),
  ];
  const ids = new Set(linked.map(idOf).filter((id): id is string => !!id));
  if (dataset.profile?.id) ids.add(dataset.profile.id);
  for (const distribution of distributions) if (distribution.profile?.id) ids.add(distribution.profile.id);
  return ids;
}

/** A value's IRI: the value itself when it is a string, or the id of the object it is. */
function idOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (isObject(value) && typeof value.id === "string") return value.id;
  return undefined;
}

function asArray(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function isObject(value: unknown): value is CompactObject {
  return !!value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

export interface SourceSummary {
  feed: Feed;
  /** The datasets the hub lists for the source. */
  datasets: number;
}

export interface FormatSummary {
  /** The format's name, as the badges of the dataset cards show it. */
  name: string;
  /** The datasets with at least one distribution in the format. */
  datasets: number;
}

export interface AssetOverview {
  /** All catalog sources, in the order of the Catalogs page. */
  sources: SourceSummary[];
  hiddenSources: number;
  loadingSources: number;
  failedSources: number;
  /** Remembered data space sources that wait for their API key, which is never stored. */
  waitingSources: number;
  /** The datasets of the shown sources: those the Catalogs page lists. The counts below are of these datasets. */
  datasets: number;
  /** Datasets that conform to a dataset profile the hub knows. */
  withKnownProfile: number;
  /** Datasets that conform to the source profile of an alignment pipeline. */
  alignable: number;
  withRdfDistribution: number;
  /** Datasets offered through a data space: a data space asset, or with a distribution whose access service is a provider's connector. */
  inDataspace: number;
  /** Datasets of which no distribution states a format. */
  withoutFormat: number;
  /** The formats of the distributions, most datasets first. */
  formats: FormatSummary[];
  /** registry: in the registry file, edited or not; edited: of those, edited in this browser; browser: added in this browser. */
  profiles: { total: number; registry: number; edited: number; browser: number; catalogs: number };
  pipelines: { total: number; sparql: number; rml: number; edited: number; browser: number };
}

/** Counts the hub's assets. `profiles` are the profiles the hub knows: the profile registry's, then the catalogs'. */
export function assetOverview(feeds: Feed[], datasets: Dataset[], profiles: Profile[], pipelines: Pipeline[]): AssetOverview {
  const perSource = new Map<string, number>();
  for (const dataset of datasets) {
    if (dataset.feedId) perSource.set(dataset.feedId, (perSource.get(dataset.feedId) ?? 0) + 1);
  }
  const shownIds = new Set(feeds.filter((feed) => feed.active).map((feed) => feed.id));
  const shown = datasets.filter((dataset) => dataset.feedId !== undefined && shownIds.has(dataset.feedId));

  const knownProfileIds = new Set(profiles.map((profile) => profile.id));
  const sourceProfileIds = new Set(pipelines.map((pipeline) => pipeline.sourceProfile));
  const datasetsPerFormat = new Map<string, number>();
  let withKnownProfile = 0;
  let alignable = 0;
  let withRdfDistribution = 0;
  let inDataspace = 0;
  let withoutFormat = 0;
  for (const dataset of shown) {
    const profileIds = [...datasetProfileIds(dataset)];
    if (profileIds.some((id) => knownProfileIds.has(id))) withKnownProfile++;
    if (profileIds.some((id) => sourceProfileIds.has(id))) alignable++;
    const distributions = dataset.distribution ?? [];
    const formats = new Set(distributions.map((distribution) => distribution.formatName).filter((name): name is string => !!name));
    if (formats.size === 0) withoutFormat++;
    for (const format of formats) datasetsPerFormat.set(format, (datasetsPerFormat.get(format) ?? 0) + 1);
    if ([...formats].some((format) => RDF_FORMAT_NAMES.has(format))) withRdfDistribution++;
    if (dataset.dataspace || distributions.some((distribution) => distribution.dataspaceService)) inDataspace++;
  }

  return {
    sources: feeds.map((feed) => ({ feed, datasets: perSource.get(feed.id) ?? 0 })),
    hiddenSources: feeds.filter((feed) => !feed.active).length,
    loadingSources: feeds.filter((feed) => feed.loading).length,
    failedSources: feeds.filter((feed) => feed.error).length,
    waitingSources: feeds.filter((feed) => feed.needsApiKey && !feed.loading && !feed.error).length,
    datasets: shown.length,
    withKnownProfile,
    alignable,
    withRdfDistribution,
    inDataspace,
    withoutFormat,
    formats: [...datasetsPerFormat]
      .map(([name, count]) => ({ name, datasets: count }))
      .sort((a, b) => b.datasets - a.datasets || a.name.localeCompare(b.name)),
    profiles: {
      total: profiles.length,
      registry: profiles.filter((profile) => profile.origin === "registry" || profile.origin === "edited").length,
      edited: profiles.filter((profile) => profile.origin === "edited").length,
      browser: profiles.filter((profile) => profile.origin === "browser").length,
      catalogs: profiles.filter((profile) => !profile.origin).length,
    },
    pipelines: {
      total: pipelines.length,
      sparql: pipelines.filter((pipeline) => pipeline.kind === "sparql").length,
      rml: pipelines.filter((pipeline) => pipeline.kind === "rml").length,
      edited: pipelines.filter((pipeline) => pipeline.origin === "edited").length,
      browser: pipelines.filter((pipeline) => pipeline.origin === "browser").length,
    },
  };
}
