// Core type definitions for the Data Management Portal

// ============================================================================
// Pipeline Types
// ============================================================================

// export interface Pipeline {
//   id: string;
//   name: string;
//   endpoint: string;
//   sourceShape: string;
//   targetShape: string;
// }

// export interface PipelineConfig {
//   id: string;
//   name: string;
//   description: string;
//   type: string;
//   modified: string;
//   tags: string[];
//   pipelineName: string;
//   sourceShape: string;
//   targetShape: string;
//   status: 'active' | 'pending' | 'completed';
//   configUrl: string;
// }

// ============================================================================
// SHACL Shape Types
// ============================================================================

export interface ShaclShape {
  id: string; // URI/IRI of the shape
  name: string; // sh:name
  description: string;
  targetClass?: string; // sh:targetClass
  namespace: string;
  created: string;
  modified: string;
  definition: string; // The actual SHACL definition
}

// ============================================================================
// Feed Types
// ============================================================================

export interface Feed {
  id: string;
  name: string;
  url: string;
  active: boolean;
  isLdesFeed: boolean;
  /** Set on catalog sources; pipeline feeds leave it unset. */
  type?: CatalogType;
  /** Connection settings of a data space catalog. Never holds credentials. */
  dataspace?: DataspaceCatalogSettings;
  /** The endpoint and query of a DCAT catalog read through SPARQL. */
  sparql?: SparqlCatalogSettings;
  loading?: boolean;
  /** Why the last load failed. */
  error?: string;
  /** Non-fatal remark about the last load, such as a truncated catalog. */
  warning?: string;
  /** Number of datasets the last load returned. */
  datasetCount?: number;
  /** DCAT-AP feeds: number of LDES members read. */
  membersRead?: number;
  /** DCAT-AP feeds: the most members the hub reads. Unset: the hub reads the whole feed. */
  maxMembers?: number;
  /** DCAT-AP feeds: the hub stopped reading at maxMembers, so the feed can have more members. */
  memberLimitReached?: boolean;
  /**
   * The keys under which this browser remembers the source, if it does (see catalogSourceStore). Usually
   * one; more when sources added under different keys turned out to be the same catalog, listed once.
   */
  sourceKeys?: string[];
  /** A remembered data space source that waits for its API key, which is never stored, before it loads. */
  needsApiKey?: boolean;
  /** Why this browser does not remember the source, when it tried and could not. */
  rememberNote?: string;
}

// ============================================================================
// Catalog Source Types
// ============================================================================

/**
 * The kinds of catalog the Catalogs tab can load. 'dcat-sparql' is a DCAT catalog read through a
 * SPARQL endpoint and 'dcat-file' one read from a file on the user's computer; the Add Catalog
 * form offers both under 'dcat'.
 */
export type CatalogType = 'dcat' | 'dcat-sparql' | 'dcat-file' | 'dcat-ap-feed' | 'dataspace';

/** A public DCAT catalog read through SPARQL: the query returns the catalog's RDF. */
export interface SparqlCatalogSettings {
  endpoint: string;
  /** A CONSTRUCT or DESCRIBE query. */
  query: string;
}

/** How a data space catalog is reached. */
export type DataspaceCatalogMode = 'connector' | 'federated';

/** Where a data space catalog comes from. The API key is deliberately not part of it. */
export interface DataspaceCatalogSettings {
  mode: DataspaceCatalogMode;
  /** connector mode: Management API base URL of the connector that requests the catalog. */
  managementUrl?: string;
  /** connector mode: DSP address of the provider whose catalog is requested. */
  counterPartyAddress?: string;
  /** connector mode: participant ID of that provider, e.g. did:web:provider.example.org. */
  counterPartyId?: string;
  /** federated mode: base URL of a federated catalogue API, e.g. https://node.example.org/api/catalog. */
  federatedCatalogUrl?: string;
}

/** What the Add Catalog form submits. The API key is only passed along for the request. */
export type CatalogSourceInput =
  | { type: 'dcat'; url: string }
  | { type: 'dcat-sparql'; sparql: SparqlCatalogSettings }
  /** A catalog file the user picked. The browser reads it; it is not uploaded. */
  | { type: 'dcat-file'; file: File }
  /** A DCAT-AP feed. Without maxMembers, the hub reads all of its members. */
  | { type: 'dcat-ap-feed'; url: string; maxMembers?: number }
  | { type: 'dataspace'; settings: DataspaceCatalogSettings; apiKey: string };

/** The result of loading one catalog source. */
export interface LoadedCatalogSource {
  source: Feed;
  datasets: Dataset[];
  profiles: Profile[];
}

/** How a catalog source load can be followed and stopped. Only DCAT-AP feeds, which can be large, use these. */
export interface CatalogLoadOptions {
  /** Stops the load, which then fails with the signal's reason. */
  signal?: AbortSignal;
  /** Receives what was loaded so far, while the source loads. */
  onProgress?: (loaded: LoadedCatalogSource) => void;
}

// ============================================================================
// Dataset Types
// ============================================================================

// export interface Dataset {
//   id: string;
//   title: string;
//   description: string;
//   publisher: string;
//   modified: string;
//   keywords: string[];
//   shapeId: string; // Shape this dataset conforms to
//   feedName: string;
//   accessURL: string;
//   ontologies?: string[];
// }

// ============================================================================
// DCAT Compaction Types (for RDF processing)
// ============================================================================

export type Scalar = string | number | Date;

export interface CompactObject {
  [key: string]: Scalar | Scalar[] | CompactObject | CompactObject[] | boolean | undefined;
}

export interface CompactDatasetJSON extends CompactObject {
  id: string;
}

// SHACL Shape interface
export interface ShaclShape {
  id: string; // URI/IRI of the shape
  name: string; // sh:name
  description: string;
  targetClass?: string; // sh:targetClass
  namespace: string;
  created: string;
  modified: string;
  definition: string; // The actual SHACL definition
}

// Dataset interface (now using shape IDs)
export interface Dataset extends CompactObject{
  id: string;
  title: string;
  description?: string;
  publisher?: string;
  modified?: string;
  keyword?: string | string[];
  // shapeId?: string; // Shape this dataset conforms to
  feedId?: string;
  // accessURL?: string;
  ontologies?: string[]
  profile?: Profile;
  distribution: DatasetDistribution[];
  /** Set when the dataset is an asset offered through a data space connector. */
  dataspace?: DataspaceAsset;
  /**
   * For a data space asset from a source other than the hub's data asset registry: the IRIs that the registry's
   * dct:conformsTo links the same asset to, besides the dataset's own (see registryProfileLinks.ts). The source
   * does not state them.
   */
  registryProfileIds?: string[];
}

/** How to obtain an asset that a data space participant offers through its connector. */
export interface DataspaceAsset extends CompactObject {
  assetId: string;
  /** Participant ID of the provider, e.g. did:web:provider.example.org. */
  participantId?: string;
  /** DSP address of the provider's connector. */
  counterPartyAddress?: string;
  /** IDs of the contract offers (odrl:hasPolicy) for the asset. */
  offerIds: string[];
  /** Transfer types the provider supports, e.g. HttpData-PULL. */
  transferTypes: string[];
  contentType?: string;
}

export interface DatasetDistribution extends CompactObject {
  /** dcat:accessURL. For a distribution the catalog only names, its IRI. */
  accessURL?: string;
  /** dcat:downloadURL. */
  downloadURL?: string;
  /** The data format's name, such as "Turtle", from dct:format or dcat:mediaType. Unset when the catalog states none. */
  formatName?: string;
  /** The dct:format or dcat:mediaType value that formatName comes from. */
  formatValue?: string;
  contentType?: string;
  isRDF?: boolean;
  /**
   * Set when the distribution is offered through a data space: its dcat:accessService is a data service with
   * the provider's dspace:participantId and, usually, the DSP address of the provider's connector (dcat:endpointURL).
   */
  dataspaceService?: { participantId: string; endpointURL?: string };
  /**
   * The profile the distribution conforms to: a prof:Profile that the catalog describes, linked through the
   * distribution's mobilitydcatap:mobilityDataStandard or dct:conformsTo. Data that is not RDF has a profile
   * per format, since a validation resource such as a JSON Schema checks one format only.
   */
  profile?: Profile;
}

export interface DatasetItem {
  dataset: Dataset,
  distribution: Distribution,
}

export interface Distribution {
    id: string;
    accessURL: string[];
    downloadURL: string[];
    mediaType: string[];
    format: string[];
    license: string[];
    rights: string[];
}

// Pipeline configuration interface and templates
export interface PipelineConfig {
  id: string;
  name: string;
  description: string;
  type: string;
  modified: string;
  tags: string[];
  pipelineName: string;
  sourceProfile: string;
  targetProfile: string;
  configUrl: string;
}

/** How an alignment pipeline turns data in its source profile into its target profile. */
export type AlignmentKind = 'sparql' | 'rml';

/** The syntax of an RML mapping: RML's own, in Turtle, or YARRRML, in YAML (https://w3id.org/yarrrml/spec/). */
export type MappingSyntax = 'turtle' | 'yarrrml';

export interface Pipeline extends CompactObject {
  id: string;
  name: string;
  /** Docker image that runs the pipeline (smap:hasImplementation). */
  endpoint?: string;
  keyword: string[];
  sourceProfile: string;
  targetProfile: string;
  /** Profile titles recorded in the registry, for when no loaded catalog describes the profile. */
  sourceProfileTitle?: string;
  targetProfileTitle?: string;
  active: boolean;
  usesMappingProfile: Profile;
  kind?: AlignmentKind;
  /** The SPARQL CONSTRUCT query of a SPARQL-based pipeline. */
  query?: string;
  /** The RML mapping of an RML-based pipeline, as the registry gives it: in Turtle or in YARRRML (see mappingSyntax). */
  mapping?: string;
  /** The syntax of the RML mapping. */
  mappingSyntax?: MappingSyntax;
  /** 'registry': listed in the registry file; 'browser': added in this browser; 'edited': in the registry file, edited in this browser. */
  origin?: 'registry' | 'browser' | 'edited';
}

export interface Profile extends CompactObject  {
    id: string,
    type?: string,
    title?: string,
    /** dct:description. */
    description?: string,
    isProfileOf?: string[]
    hasResource: Resource[]
    /**
     * 'registry': listed in the profile registry file; 'browser': added in this browser; 'edited': in the registry
     * file, edited in this browser. Unset: a loaded catalog describes it.
     */
    origin?: 'registry' | 'browser' | 'edited'
}

export interface Resource extends CompactObject  {
    type: string,
    hasRole: string,
    hasArtifact: string
}