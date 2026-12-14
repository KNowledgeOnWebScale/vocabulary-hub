/**
 * Loader for DCAT-AP feeds: Linked Data Event Streams (LDES) of DCAT-AP catalog changes, as SEMIC's
 * LDES DCAT-AP feeds specification describes them (https://semiceu.github.io/LDES-DCAT-AP-feeds/).
 *
 * ldes-client replicates the stream: it finds the stream's view, follows every tree:relation and
 * extracts the members of every page. Each member is an activity (as:Create, as:Update or as:Delete)
 * about one entity, its as:object: the catalog, a dataset, a distribution, an agent, ... For a create
 * or an update, the entity's new state is in the named graph that has the activity's IRI.
 *
 * The loader keeps the latest state of every entity, by the member's timestamp (the stream's
 * ldes:timestampPath, usually as:published), whatever order the members come in. It builds the
 * datasets from those states: a dataset's distributions and its publisher can be entities of their
 * own, in other members. A member that is not an activity is taken as the state of the entity that
 * it is a version of (ldes:versionOfPath), or else of itself.
 *
 * Feeds can be large, so the datasets read so far are reported while the feed loads, and only the
 * dataset and distribution properties that the hub uses are kept. A load can also stop after a
 * maximum number of members. It then shows the datasets as those members describe them: later
 * members can update or delete them, or describe their distributions and publishers.
 */

import type { Quad, Term } from "@rdfjs/types";
import { DataFactory, createStore, getObjects, type QuadStore } from "./rdf";
import { extractObject } from "./util";
import { agentName, buildDataset, datasetsProfiles, pickLiteral } from "./DcatCatalogLoader";
import { preferredLanguages, toDisplayableDataset, uniqueById } from "./datasetNormalization";
import type { CatalogLoadOptions, CompactObject, Dataset, DatasetDistribution, LoadedCatalogSource, Profile } from "./types";

const AS = "https://www.w3.org/ns/activitystreams#";
const DCAT = "http://www.w3.org/ns/dcat#";
const DCT = "http://purl.org/dc/terms/";

const RDF_TYPE = DataFactory.namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
const AS_OBJECT = DataFactory.namedNode(`${AS}object`);
const AS_PUBLISHED = DataFactory.namedNode(`${AS}published`);
const DCT_PUBLISHER = DataFactory.namedNode(`${DCT}publisher`);
const DCAT_DISTRIBUTION = DataFactory.namedNode(`${DCAT}distribution`);
const DELETE_ACTIVITIES = new Set([`${AS}Delete`, `${AS}Remove`]);

/** The dataset properties that the hub shows, searches or links profiles with. */
const DATASET_FIELDS = ["title", "description", "publisher", "keyword", "issued", "modified", "conformsTo", "profile", "shapeId", "ontologies"];

/** The distribution properties that the dataset cards show. */
const DISTRIBUTION_FIELDS = ["accessURL", "downloadURL", "format", "mediaType"];

/** How often the datasets read so far are reported while a feed loads. */
const PROGRESS_INTERVAL_MS = 1000;

/**
 * Browsers send a cross-origin request without asking the server first (a CORS preflight) only when
 * its Accept header is at most 128 bytes long. ldes-client asks for seven RDF formats in 161 bytes, so
 * browsers sent an OPTIONS request first, which static hosts such as GitHub Pages refuse (HTTP 405,
 * without CORS headers), and the feed could not be read. A longer Accept header is replaced with this
 * one: the formats that LDES servers publish in, without RDF/XML and N3.
 */
const FEED_ACCEPT = "application/trig, application/n-quads;q=0.95, application/ld+json;q=0.9, text/turtle;q=0.9, application/n-triples;q=0.8";
const MAX_SAFELISTED_ACCEPT_LENGTH = 128;

const preflightFreeFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if ((headers.get("accept")?.length ?? 0) > MAX_SAFELISTED_ACCEPT_LENGTH) headers.set("accept", FEED_ACCEPT);
  return fetch(input, { ...init, headers });
};

/** What the loader reads from an ldes-client member. */
export interface FeedMember {
  id: Term;
  quads: Quad[];
  /** The value of the stream's ldes:timestampPath. */
  timestamp?: unknown;
  /** The value of the stream's ldes:versionOfPath. */
  isVersionOf?: string;
}

type DatasetState = {
  kind: "dataset";
  time: number;
  /** The kept properties, as read from the dataset's own description. */
  dataset: Dataset;
  /** dcat:distribution values: IRIs, or distributions that the dataset's description describes. */
  distributions: (string | CompactObject)[];
  /** The publisher's IRI, which can be described in a member of its own. */
  publisherIri?: string;
};

type EntityState =
  | DatasetState
  | { kind: "distribution"; time: number; distribution: CompactObject }
  | { kind: "catalog"; time: number; title?: string }
  /** An agent, or another entity with a name, that a dataset can refer to. */
  | { kind: "named"; time: number; name: string }
  | { kind: "other"; time: number }
  | { kind: "deleted"; time: number };

/** Builds the current datasets of a DCAT-AP feed from its members, read in any order. */
export class DcatApFeedMaterializer {
  /** Number of members read. */
  members = 0;
  /** The latest state of every entity, by IRI. */
  private readonly entities = new Map<string, EntityState>();
  /** For a distribution or agent IRI: the datasets that refer to it. */
  private readonly referrers = new Map<string, Set<string>>();
  /** The datasets whose displayed form is out of date. */
  private readonly changed = new Set<string>();
  private readonly displayed = new Map<string, Dataset>();
  /** For displayed datasets: how many of their distribution links point to distributions the feed has not described. */
  private readonly missing = new Map<string, number>();

  constructor(private readonly feedId: string, private readonly languages: string[] = preferredLanguages()) {}

  add(member: FeedMember): void {
    this.members++;
    const { id: activity, quads } = member;
    const aboutActivity = (quad: Quad) => quad.subject.equals(activity);
    const object = quads.find((quad) => aboutActivity(quad) && quad.predicate.equals(AS_OBJECT))?.object;
    const time = toMillis(member.timestamp)
      ?? toMillis(quads.find((quad) => aboutActivity(quad) && quad.predicate.equals(AS_PUBLISHED))?.object.value)
      ?? Number.NaN;

    const key = object?.value ?? member.isVersionOf ?? activity.value;
    const previous = this.entities.get(key);
    // A state with an earlier timestamp than the known one is outdated; for equal or missing timestamps the last one read wins.
    if (previous && time < previous.time) return;

    let state: EntityState;
    const activityTypes = quads.filter((quad) => aboutActivity(quad) && quad.predicate.equals(RDF_TYPE));
    if (object && activityTypes.some((quad) => DELETE_ACTIVITIES.has(quad.object.value))) {
      state = { kind: "deleted", time };
    } else {
      // The entity's state is in the activity's named graph, else in the rest of the member; a member that is no activity is the state itself.
      const named = quads.filter((quad) => quad.graph.equals(activity));
      const description = !object ? quads : named.length > 0 ? named : quads.filter((quad) => !aboutActivity(quad));
      state = this.describe(key, object ?? activity, createStore(description), time);
    }

    this.entities.set(key, state);
    if (state.kind === "dataset" || previous?.kind === "dataset") this.changed.add(key);
    for (const dataset of this.referrers.get(key) ?? []) this.changed.add(dataset);
    if (state.kind === "dataset") {
      for (const distribution of state.distributions) {
        const iri = typeof distribution === "string" ? distribution : idOf(distribution);
        if (iri) this.refer(iri, key);
      }
      if (state.publisherIri) this.refer(state.publisherIri, key);
    }
  }

  /** The datasets as the cards show them, from the members read so far. */
  datasets(): Dataset[] {
    for (const key of this.changed) {
      const state = this.entities.get(key);
      if (state?.kind === "dataset") {
        this.displayed.set(key, this.display(key, state));
      } else {
        this.displayed.delete(key);
        this.missing.delete(key);
      }
    }
    this.changed.clear();
    return [...this.displayed.values()];
  }

  /** Links from the displayed datasets to distributions that the feed has not described (so far). */
  missingDistributions(): number {
    let total = 0;
    for (const count of this.missing.values()) total += count;
    return total;
  }

  /** The catalog's title, when the feed describes one catalog. */
  catalogTitle(): string | undefined {
    const catalogs = [...this.entities.values()].filter((state) => state.kind === "catalog");
    return catalogs.length === 1 ? catalogs[0].title : undefined;
  }

  private describe(key: string, node: Term, store: QuadStore, time: number): EntityState {
    const types = new Set(getObjects(store, node, RDF_TYPE).map((type) => type.value));
    if (types.has(`${DCAT}Dataset`)) {
      const built = buildDataset(store, node, this.languages, []);
      const publisher = getObjects(store, node, DCT_PUBLISHER)[0];
      return {
        kind: "dataset",
        time,
        dataset: { ...pick(built, DATASET_FIELDS), id: key } as Dataset,
        // A distribution IRI that this member does not describe is looked up among the other entities.
        // Blank nodes have no identity beyond this member, so only IRIs are ever looked up.
        distributions: getObjects(store, node, DCAT_DISTRIBUTION).flatMap((term): (string | CompactObject)[] => {
          if (term.termType !== "NamedNode" && term.termType !== "BlankNode") return [];
          const described = store.getQuads(term, null, null, null).length > 0;
          if (!described) return term.termType === "NamedNode" ? [term.value] : [];
          const distribution = pick(extractObject(term, store), DISTRIBUTION_FIELDS);
          return [term.termType === "NamedNode" ? { ...distribution, id: term.value } : distribution];
        }),
        publisherIri: publisher?.termType === "NamedNode" ? publisher.value : undefined,
      };
    }
    if (types.has(`${DCAT}Distribution`)) {
      return { kind: "distribution", time, distribution: { ...pick(extractObject(node, store), DISTRIBUTION_FIELDS), id: key } };
    }
    if (types.has(`${DCAT}Catalog`)) {
      return { kind: "catalog", time, title: pickLiteral(store, node, `${DCT}title`, this.languages) };
    }
    const name = agentName(store, node, this.languages);
    return name ? { kind: "named", time, name } : { kind: "other", time };
  }

  private display(key: string, state: DatasetState): Dataset {
    const distributions: CompactObject[] = [];
    let missing = 0;
    for (const value of state.distributions) {
      const iri = typeof value === "string" ? value : idOf(value);
      const target = iri ? this.entities.get(iri) : undefined;
      if (target?.kind === "distribution") distributions.push(target.distribution);
      else if (typeof value !== "string") distributions.push(value);
      // A link to a distribution that is not described (yet) is left out rather than shown as an access URL.
      else if (target?.kind !== "deleted") missing++;
    }
    if (missing > 0) this.missing.set(key, missing);
    else this.missing.delete(key);

    // The publisher's name, when its own member describes it and the dataset's description did not name it.
    const publisher = state.publisherIri && state.dataset.publisher === state.publisherIri
      ? this.nameOf(state.publisherIri) ?? state.publisherIri
      : state.dataset.publisher;

    return toDisplayableDataset({
      ...state.dataset,
      publisher,
      distribution: distributions as DatasetDistribution[],
      feedId: this.feedId,
    });
  }

  private nameOf(iri: string): string | undefined {
    const state = this.entities.get(iri);
    return state?.kind === "named" ? state.name : undefined;
  }

  private refer(iri: string, dataset: string): void {
    let datasets = this.referrers.get(iri);
    if (!datasets) this.referrers.set(iri, (datasets = new Set()));
    datasets.add(dataset);
  }
}

/** How a DCAT-AP feed is read. */
export interface FeedLoadOptions extends CatalogLoadOptions {
  /** The most members to read, a whole number above 0. Unset: all members. */
  maxMembers?: number;
}

/**
 * Reads a DCAT-AP feed with ldes-client, following all its pages, or until it has read `maxMembers`
 * members. `onProgress` receives the datasets read so far about every second; aborting `signal`
 * stops reading the feed.
 */
export async function loadDcatApFeed(url: string, { maxMembers, signal, onProgress }: FeedLoadOptions = {}): Promise<LoadedCatalogSource> {
  if (maxMembers !== undefined && !(Number.isSafeInteger(maxMembers) && maxMembers > 0)) {
    throw new Error("The maximum number of members must be a whole number above 0. Leave it empty to read the whole feed.");
  }
  signal?.throwIfAborted();
  const { replicateLDES, MaxCountCondition } = await loadLdesClient();
  signal?.throwIfAborted();

  const materializer = new DcatApFeedMaterializer(url);
  const client = replicateLDES({
    url,
    // ldes-client wraps this fetch with its retries and its limit on concurrent requests.
    fetch: preflightFreeFetch,
    // With this condition, ldes-client emits at most maxMembers members, and stops following relations to more pages once it has.
    ...(maxMembers === undefined ? {} : { condition: new MaxCountCondition({ count: maxMembers }) }),
  });
  let streamTitle: string | undefined;
  client.on("description", (info) => {
    const stream = client.streamId;
    if (stream && info.contextQuads) streamTitle = pickLiteral(createStore(info.contextQuads), stream, `${DCT}title`, preferredLanguages());
  });

  /** Set when reading stopped at maxMembers. Whether the feed has more members is then unknown. */
  let limitReached = false;

  const result = (done: boolean): LoadedCatalogSource => {
    const datasets = materializer.datasets();
    const missing = done ? materializer.missingDistributions() : 0;
    const links = `${missing} ${missing === 1 ? "link points" : "links point"} from datasets to distributions`;
    return {
      source: {
        id: url,
        name: streamTitle || materializer.catalogTitle() || url,
        url,
        type: "dcat-ap-feed",
        active: true,
        isLdesFeed: true,
        membersRead: materializer.members,
        maxMembers,
        memberLimitReached: done && limitReached,
        datasetCount: datasets.length,
        warning: missing === 0
          ? undefined
          : limitReached
          ? `${links} that the members read do not describe; the dataset cards leave them out. Members after the limit can describe them.`
          : `${links} that the feed does not describe; the dataset cards leave them out.`,
      },
      datasets,
      profiles: datasetsProfiles(datasets),
    };
  };

  const reader = client.stream({ highWaterMark: 100 }).getReader();
  const stop = () => void reader.cancel().catch(() => undefined);
  signal?.addEventListener("abort", stop, { once: true });
  /** Set when ldes-client ended the stream: the hub read every member it emitted. */
  let ended = false;
  try {
    let reported = Date.now();
    for (;;) {
      if (maxMembers !== undefined && materializer.members >= maxMembers) {
        limitReached = true;
        break;
      }
      const { done, value } = await reader.read();
      if (done) {
        ended = true;
        break;
      }
      materializer.add(value);
      if (onProgress && Date.now() - reported >= PROGRESS_INTERVAL_MS) {
        reported = Date.now();
        onProgress(result(false));
      }
    }
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error(feedErrorMessage(error), { cause: error });
  } finally {
    signal?.removeEventListener("abort", stop);
    // A load that stops early (at its member limit, on an error or when it is stopped) stops reading the
    // feed, which also stops the pages that ldes-client is still fetching.
    if (!ended) stop();
  }
  signal?.throwIfAborted();

  if (materializer.members === 0) {
    throw new Error("The feed has no members. Check that the URL is that of an LDES (an ldes:EventStream) or one of its views.");
  }
  return result(true);
}

/**
 * ldes-client and its parsers are loaded on first use, like rdf-dereference (see src/util/rdf.ts).
 * They use Node's global Buffer, which browsers do not have, so its browser version (the buffer
 * package) is made global first. The `stream` module they also use is aliased in vite.config.ts.
 */
async function loadLdesClient(): Promise<typeof import("ldes-client")> {
  const global = globalThis as { Buffer?: unknown };
  if (global.Buffer === undefined) global.Buffer = (await import("buffer")).Buffer;
  return import("ldes-client");
}

/** Says what went wrong in words for the source list; browsers report blocked cross-origin requests as network errors. */
function feedErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof TypeError && /fetch|network/i.test(message)) {
    return "Could not reach the feed. Check its URL, and that it accepts requests from other websites (CORS).";
  }
  if (/tree:view/.test(message)) {
    return `No LDES found at this URL: ldes-client needs an ldes:EventStream with exactly one tree:view, and says "${message}".`;
  }
  return message;
}

/** A timestamp in milliseconds, or undefined when there is none. */
function toMillis(value: unknown): number | undefined {
  if (value instanceof Date) return valid(value.getTime());
  if (typeof value === "number") return valid(value);
  if (typeof value === "string") return valid(Date.parse(value));
  // ldes-client gives timestamps that are no dates as { type: "numeric", value }.
  if (value && typeof value === "object" && "value" in value) return valid(Number((value as { value: unknown }).value));
  return undefined;
}

function valid(time: number): number | undefined {
  return Number.isFinite(time) ? time : undefined;
}

function pick(object: CompactObject, fields: string[]): CompactObject {
  const picked: CompactObject = {};
  for (const field of fields) {
    if (object[field] !== undefined) picked[field] = object[field];
  }
  return picked;
}

function idOf(object: CompactObject): string | undefined {
  return typeof object.id === "string" ? object.id : undefined;
}
