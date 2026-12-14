import { lazy, Suspense, useState, type FormEvent, type InputHTMLAttributes } from 'react';
import { Plus, Trash2, Eye, EyeOff, Rss, Loader, Globe, Network, Library, Maximize2, type LucideIcon } from 'lucide-react';
import type { CatalogSourceInput, CatalogType, DataspaceCatalogMode, DataspaceCatalogSettings, Feed } from '../util/types';
import { DEFAULT_SPARQL_CATALOG_QUERY, EXAMPLE_SPARQL_ENDPOINT, sparqlCatalogQueryProblem } from '../util/DcatCatalogLoader';
import { DATA_ASSET_REGISTRY_URL } from '../util/catalogSources';

// The query editor and its language server are loaded when a SPARQL endpoint is chosen.
const SparqlQueryEditor = lazy(() => import('./SparqlQueryEditor'));

/**
 * The catalog types the form offers; a DCAT catalog read through SPARQL is a choice within 'dcat'.
 * A catalog file is added by dropping it onto the hub (CatalogFileDrop), not through the form.
 */
type FormCatalogType = Exclude<CatalogType, 'dcat-sparql' | 'dcat-file'>;

/** Where a DCAT catalog is read from. */
type DcatReadMode = 'document' | 'sparql';

interface FeedManagerProps {
  feeds: Feed[];
  onAddCatalog: (input: CatalogSourceInput) => void;
  /** Loads a data space source that waits for its API key: a remembered one, or one whose load failed. */
  onLoadWithApiKey: (id: string, apiKey: string) => void;
  onToggleFeed: (id: string) => void;
  onRemoveFeed: (id: string) => void;
  canAddFeed: boolean
}

const CATALOG_TYPES: Array<{ type: FormCatalogType; label: string; description: string; icon: LucideIcon }> = [
  {
    type: 'dcat',
    label: 'Public DCAT catalog',
    description: 'A dcat:Catalog, read from an RDF document or a SPARQL endpoint.',
    icon: Globe,
  },
  {
    type: 'dcat-ap-feed',
    label: 'DCAT-AP feed',
    description: 'A Linked Data Event Stream (LDES) of DCAT-AP catalog changes, such as an LDES DCAT-AP feed.',
    icon: Rss,
  },
  {
    type: 'dataspace',
    label: 'Data space catalog',
    description: 'Assets offered through EDC connectors: one provider via your connector, or a federated catalogue.',
    icon: Network,
  },
];

const DCAT_MODES: Array<{ mode: DcatReadMode; label: string; description: string }> = [
  { mode: 'document', label: 'RDF document', description: 'Turtle, JSON-LD, RDF/XML, …' },
  { mode: 'sparql', label: 'SPARQL endpoint', description: 'A query returns the catalog' },
];

const DATASPACE_MODES: Array<{ mode: DataspaceCatalogMode; label: string; description: string }> = [
  { mode: 'connector', label: 'Via my connector', description: 'One provider' },
  { mode: 'federated', label: 'Federated catalogue', description: 'All crawled providers' },
];

const inputClassName = 'w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500';

const optionClassName = (selected: boolean) =>
  `flex items-start gap-3 p-3 border rounded-md cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-blue-500 ${
    selected ? 'border-blue-500 bg-blue-50' : 'border-gray-300 bg-white hover:border-gray-400'
  }`;

/** did:web identifier of the host of a DSP address, the convention deployEMDS participants follow. */
function didWebFor(address: string): string {
  try {
    return `did:web:${new URL(address).host.replace(':', '%3A')}`;
  } catch {
    return '';
  }
}

/** What kind of catalog source a source is, as the source list and the Home page show it: a label and an icon. */
export function catalogSourceKind(feed: Feed): { label: string; icon: LucideIcon } {
  // The data asset registry is read as a DCAT file, but it is a snapshot of a data space's federated catalogue:
  // it gets the data space icon and its own label.
  if (feed.url === DATA_ASSET_REGISTRY_URL) return { label: 'Federated Data Space catalog', icon: Network };
  const typeOption = CATALOG_TYPES.find((option) =>
    option.type === (feed.type === 'dcat-sparql' || feed.type === 'dcat-file' ? 'dcat' : feed.type));
  const icon = typeOption?.icon ?? Rss;
  // A local file is not a public catalog.
  if (feed.type === 'dcat-file') return { label: 'DCAT catalog · Local file', icon };
  return { label: `${typeOption?.label ?? 'Catalog'}${feed.type === 'dcat-sparql' ? ' · SPARQL' : ''}`, icon };
}

/** What the source list says about a source's load, after its type. */
function loadStatus(feed: Feed): string {
  const limit = feed.maxMembers?.toLocaleString();
  if (feed.needsApiKey && !feed.loading && !feed.error && feed.datasetCount === undefined) return ' · waits for its API key';
  if (feed.loading) {
    if (feed.membersRead === undefined) return limit ? ` · loading… at most ${limit} members` : ' · loading…';
    const members = `${feed.membersRead.toLocaleString()}${limit ? ` of at most ${limit}` : ''} members read`;
    return ` · loading… ${members}, ${(feed.datasetCount ?? 0).toLocaleString()} datasets so far`;
  }
  if (feed.datasetCount === undefined) return '';
  const datasets = ` · ${feed.datasetCount} ${feed.datasetCount === 1 ? 'dataset' : 'datasets'}`;
  // A feed read up to its member limit can have more members, and so more datasets.
  return feed.memberLimitReached ? ` · stopped at the limit of ${limit} members${datasets}` : datasets;
}

/**
 * The API key field of a data space source in the list: the key is never stored, so a remembered source
 * asks for it before it loads. The key is passed on for the request and the field is cleared.
 */
function ApiKeyForm({ feed, onLoad }: { feed: Feed; onLoad: (apiKey: string) => void }) {
  const [apiKey, setApiKey] = useState('');
  const id = `apiKey-${feed.id}`;
  return (
    <form
      className="mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!apiKey.trim()) return;
        onLoad(apiKey.trim());
        setApiKey('');
      }}
    >
      <label htmlFor={id} className="block text-gray-700 text-sm mb-1">
        {feed.error ? 'API key, to load this catalog again' : 'API key, to load this remembered catalog'}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="password"
          autoComplete="off"
          required
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          aria-describedby={`${id}-hint`}
          className="min-w-0 flex-1 px-3 py-1.5 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button type="submit" className="px-3 py-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors">
          Load
        </button>
      </div>
      <p id={`${id}-hint`} className="text-gray-500 text-sm mt-1">
        The hub remembers this catalog, but never its API key.
      </p>
    </form>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; hint?: string };

function Field({ id, label, hint, ...inputProps }: FieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div>
      <label htmlFor={id} className="block text-gray-700 mb-1.5">
        {label}
      </label>
      <input id={id} aria-describedby={hintId} className={inputClassName} {...inputProps} />
      {hint && <p id={hintId} className="text-gray-500 text-sm mt-1">{hint}</p>}
    </div>
  );
}

export function FeedManager({ feeds, onAddCatalog, onLoadWithApiKey, onToggleFeed, onRemoveFeed, canAddFeed }: FeedManagerProps) {
  const [showForm, setShowForm] = useState(false);
  const [catalogType, setCatalogType] = useState<FormCatalogType>('dcat');
  const [catalogUrl, setCatalogUrl] = useState('');
  const [dcatMode, setDcatMode] = useState<DcatReadMode>('document');
  const [sparqlEndpoint, setSparqlEndpoint] = useState('');
  const [sparqlQuery, setSparqlQuery] = useState(DEFAULT_SPARQL_CATALOG_QUERY);
  const [sparqlQueryExpanded, setSparqlQueryExpanded] = useState(false);
  // Empty: read the whole feed.
  const [maxMembers, setMaxMembers] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [dataspaceMode, setDataspaceMode] = useState<DataspaceCatalogMode>('connector');
  const [managementUrl, setManagementUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [providerAddress, setProviderAddress] = useState('');
  // null while the participant ID should follow the provider's DSP address.
  const [providerId, setProviderId] = useState<string | null>(null);
  const [federatedCatalogUrl, setFederatedCatalogUrl] = useState('');

  const effectiveProviderId = providerId ?? didWebFor(providerAddress);

  const resetForm = () => {
    setCatalogUrl('');
    setManagementUrl('');
    setApiKey('');
    setProviderAddress('');
    setProviderId(null);
    setFederatedCatalogUrl('');
    setSparqlEndpoint('');
    setSparqlQuery(DEFAULT_SPARQL_CATALOG_QUERY);
    setMaxMembers('');
    setFormError(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (catalogType === 'dataspace') {
      const settings: DataspaceCatalogSettings = dataspaceMode === 'connector'
        ? {
            mode: 'connector',
            managementUrl: managementUrl.trim(),
            counterPartyAddress: providerAddress.trim(),
            counterPartyId: effectiveProviderId.trim(),
          }
        : { mode: 'federated', federatedCatalogUrl: federatedCatalogUrl.trim() };
      onAddCatalog({ type: 'dataspace', settings, apiKey: apiKey.trim() });
      // The connector URL and key stay filled in, so more providers can be added without retyping them.
      setProviderAddress('');
      setProviderId(null);
    } else if (catalogType === 'dcat' && dcatMode === 'sparql') {
      const problem = sparqlCatalogQueryProblem(sparqlQuery);
      if (problem) {
        setFormError(problem);
        return;
      }
      // The endpoint and query stay filled in, so the query can be adjusted and loaded again.
      onAddCatalog({ type: 'dcat-sparql', sparql: { endpoint: sparqlEndpoint.trim(), query: sparqlQuery.trim() } });
    } else if (catalogType === 'dcat-ap-feed') {
      if (!catalogUrl.trim()) return;
      const limit = maxMembers.trim() === '' ? undefined : Number(maxMembers);
      if (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0)) {
        setFormError('Enter a whole number above 0 as the maximum number of members, or leave it empty to read the whole feed.');
        return;
      }
      onAddCatalog({ type: 'dcat-ap-feed', url: catalogUrl.trim(), maxMembers: limit });
      setCatalogUrl('');
      setMaxMembers('');
    } else {
      if (!catalogUrl.trim()) return;
      onAddCatalog({ type: catalogType, url: catalogUrl.trim() });
      setCatalogUrl('');
    }
    setShowForm(false);
  };

  const apiKeyField = (
    <Field
      id="apiKey"
      label="API key"
      type="password"
      autoComplete="off"
      required
      value={apiKey}
      onChange={(e) => setApiKey(e.target.value)}
      hint="Sent only to the URL above. Kept in memory while this page is open; never stored or exported."
    />
  );

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200">
      <div className="p-6 border-b border-gray-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Library className="w-5 h-5 text-blue-600" />
            <h2 className="text-gray-900">Catalog Sources</h2>
          </div>
          {canAddFeed &&
            <button
              onClick={() => setShowForm(!showForm)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Catalog
            </button>
          }
        </div>
        <p className="text-gray-500 text-sm mt-2">
          To add a catalog file, drop it anywhere on the hub: Turtle, JSON-LD, RDF/XML, N-Triples, N-Quads, TriG or N3.
          Your browser reads the file; it is not uploaded.
        </p>
      </div>

      {showForm && (
        <div className="p-6 bg-gray-50 border-b border-gray-200">
          <form onSubmit={handleSubmit} className="space-y-4">
            <fieldset>
              <legend className="block text-gray-700 mb-1.5">Catalog type</legend>
              <div className="space-y-2">
                {CATALOG_TYPES.map(({ type, label, description, icon: Icon }) => (
                  <label key={type} className={optionClassName(catalogType === type)}>
                    <input
                      type="radio"
                      name="catalogType"
                      value={type}
                      checked={catalogType === type}
                      onChange={() => setCatalogType(type)}
                      className="mt-1 accent-blue-600"
                    />
                    <Icon className="w-4 h-4 mt-1 flex-shrink-0 text-blue-600" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-gray-900">{label}</span>
                      <span className="block text-gray-500 text-sm">{description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {catalogType === 'dataspace' ? (
              <>
                <fieldset>
                  <legend className="block text-gray-700 mb-1.5">Get the catalog</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {DATASPACE_MODES.map(({ mode, label, description }) => (
                      <label key={mode} className={optionClassName(dataspaceMode === mode)}>
                        <input
                          type="radio"
                          name="dataspaceMode"
                          value={mode}
                          checked={dataspaceMode === mode}
                          onChange={() => setDataspaceMode(mode)}
                          className="mt-1 accent-blue-600"
                        />
                        <span className="min-w-0">
                          <span className="block text-gray-900">{label}</span>
                          <span className="block text-gray-500 text-sm">{description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {dataspaceMode === 'connector' ? (
                  <>
                    <Field
                      id="managementUrl"
                      label="Connector Management API"
                      type="url"
                      required
                      value={managementUrl}
                      onChange={(e) => setManagementUrl(e.target.value)}
                      placeholder="https://consumer.example.org/api/management"
                      hint="Your connector; it requests the provider's catalog for you."
                    />
                    {apiKeyField}
                    <Field
                      id="providerAddress"
                      label="Provider DSP address"
                      type="url"
                      required
                      value={providerAddress}
                      onChange={(e) => setProviderAddress(e.target.value)}
                      placeholder="https://provider.example.org/api/dsp"
                    />
                    <Field
                      id="providerId"
                      label="Provider participant ID"
                      required
                      value={effectiveProviderId}
                      onChange={(e) => setProviderId(e.target.value)}
                      placeholder="did:web:provider.example.org"
                      hint="Derived from the DSP address; change it if the provider uses another ID."
                    />
                  </>
                ) : (
                  <>
                    <Field
                      id="federatedCatalogUrl"
                      label="Federated catalogue API"
                      type="url"
                      required
                      value={federatedCatalogUrl}
                      onChange={(e) => setFederatedCatalogUrl(e.target.value)}
                      placeholder="https://catalog.example.org/api/catalog"
                      hint="The hub reads /v1alpha/full-catalog from this URL."
                    />
                    {apiKeyField}
                  </>
                )}
              </>
            ) : catalogType === 'dcat' ? (
              <>
                <fieldset>
                  <legend className="block text-gray-700 mb-1.5">Read the catalog from</legend>
                  <div className="space-y-2">
                    {DCAT_MODES.map(({ mode, label, description }) => (
                      <label key={mode} className={optionClassName(dcatMode === mode)}>
                        <input
                          type="radio"
                          name="dcatMode"
                          value={mode}
                          checked={dcatMode === mode}
                          onChange={() => {
                            setDcatMode(mode);
                            setFormError(null);
                          }}
                          className="mt-1 accent-blue-600"
                        />
                        <span className="min-w-0">
                          <span className="block text-gray-900">{label}</span>
                          <span className="block text-gray-500 text-sm">{description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {dcatMode === 'document' ? (
                  <Field
                    id="catalogUrl"
                    label="Catalog URL"
                    type="url"
                    required
                    value={catalogUrl}
                    onChange={(e) => setCatalogUrl(e.target.value)}
                    placeholder="https://example.org/catalog.ttl"
                  />
                ) : (
                  <>
                    <Field
                      id="sparqlEndpoint"
                      label="SPARQL endpoint"
                      type="url"
                      required
                      value={sparqlEndpoint}
                      onChange={(e) => setSparqlEndpoint(e.target.value)}
                      placeholder={EXAMPLE_SPARQL_ENDPOINT}
                      hint="It must accept requests from other websites (CORS)."
                    />
                    <div>
                      <div className="flex items-baseline justify-between gap-2 mb-1.5">
                        <span id="sparqlQuery-label" className="block text-gray-700">
                          SPARQL query
                        </span>
                        {sparqlQuery !== DEFAULT_SPARQL_CATALOG_QUERY && (
                          <button
                            type="button"
                            onClick={() => setSparqlQuery(DEFAULT_SPARQL_CATALOG_QUERY)}
                            className="text-sm text-blue-600 hover:underline"
                          >
                            Use the default query
                          </button>
                        )}
                      </div>
                      <Suspense
                        fallback={
                          <textarea
                            value={sparqlQuery}
                            onChange={(e) => {
                              setSparqlQuery(e.target.value);
                              setFormError(null);
                            }}
                            rows={14}
                            wrap="off"
                            spellCheck={false}
                            aria-labelledby="sparqlQuery-label"
                            aria-describedby="sparqlQuery-hint"
                            className={`${inputClassName} font-mono text-sm`}
                          />
                        }
                      >
                        <SparqlQueryEditor
                          value={sparqlQuery}
                          onChange={(query) => {
                            setSparqlQuery(query);
                            setFormError(null);
                          }}
                          expanded={sparqlQueryExpanded}
                          onExpandedChange={setSparqlQueryExpanded}
                          labelId="sparqlQuery-label"
                          describedById="sparqlQuery-hint"
                        />
                      </Suspense>
                      <div className="flex justify-end mt-1.5">
                        <button
                          type="button"
                          onClick={() => setSparqlQueryExpanded(true)}
                          title="Edit the query in a wide window"
                          className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
                        >
                          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Expand editor
                        </button>
                      </div>
                      <p id="sparqlQuery-hint" className="text-gray-500 text-sm mt-1">
                        A CONSTRUCT or DESCRIBE query. The hub reads the datasets (dcat:Dataset) from the RDF it
                        returns. The default query is for the EU data portal: 50 transport datasets with an RDF or CSV
                        distribution, in English.
                      </p>
                    </div>
                  </>
                )}
              </>
            ) : (
              <>
                <Field
                  id="catalogUrl"
                  label="Feed URL"
                  type="url"
                  required
                  value={catalogUrl}
                  onChange={(e) => setCatalogUrl(e.target.value)}
                  placeholder="https://example.org/feeds/dcat-ap-feed"
                />
                <Field
                  id="maxMembers"
                  label="Maximum members (optional)"
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={maxMembers}
                  onChange={(e) => {
                    setMaxMembers(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="All members"
                  hint="Leave empty to read the whole feed. With a number, the hub stops after reading that many members, so datasets can be missing or incomplete."
                />
              </>
            )}

            {formError && (
              <p role="alert" className="text-red-700 text-sm break-words">
                {formError}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
              >
                Add Catalog
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300 transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="p-6">
        <div className="space-y-3">
          {feeds.length === 0 ? (
            <p className="text-gray-500 text-center py-8">
              No catalogs added yet. Click "Add Catalog" to get started.
            </p>
          ) : (
            feeds.map((feed) => {
              const { label: typeLabel, icon: TypeIcon } = catalogSourceKind(feed);
              return (
                <div
                  key={feed.id}
                  className={`p-4 border rounded-lg transition-all ${
                    feed.error
                      ? 'border-red-200 bg-red-50'
                      : feed.active
                      ? 'border-blue-200 bg-blue-50'
                      : 'border-gray-200 bg-gray-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <TypeIcon className="w-4 h-4 flex-shrink-0 text-blue-600" aria-hidden="true" />
                        <h3 className="text-gray-900 truncate" title={feed.name}>
                          {feed.name}
                        </h3>
                      </div>
                      <p className="text-gray-500 text-sm mt-1">
                        {typeLabel}
                        {loadStatus(feed)}
                      </p>
                      <p className="text-gray-600 text-sm truncate mt-1" title={feed.url}>
                        {feed.url}
                      </p>
                      {feed.dataspace?.mode === 'connector' && (
                        <p className="text-gray-500 text-sm truncate" title={feed.dataspace.managementUrl}>
                          via {feed.dataspace.managementUrl}
                        </p>
                      )}
                      {feed.error && (
                        <p role="alert" className="text-red-700 text-sm mt-2 break-words">
                          {feed.error}
                        </p>
                      )}
                      {feed.warning && <p className="text-amber-700 text-sm mt-2">{feed.warning}</p>}
                      {feed.rememberNote && <p className="text-amber-700 text-sm mt-2">{feed.rememberNote}</p>}
                      {feed.needsApiKey && !feed.loading && (
                        <ApiKeyForm feed={feed} onLoad={(apiKey) => onLoadWithApiKey(feed.id, apiKey)} />
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => onToggleFeed(feed.id)}
                        disabled={feed.loading}
                        className="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-white rounded transition-colors"
                        title={feed.active ? 'Hide catalog' : 'Show catalog'}
                        aria-label={feed.active ? `Hide ${feed.name}` : `Show ${feed.name}`}
                      >
                        {
                          feed.loading
                            ? <Loader className="animate-spin w-4 h-4" />
                            : feed.active ? (
                                <Eye className="w-4 h-4" />
                              ) : (
                                <EyeOff className="w-4 h-4" />
                              )
                        }
                      </button>
                      <button
                        onClick={() => onRemoveFeed(feed.id)}
                        className="p-1.5 text-gray-600 hover:text-red-600 hover:bg-white rounded transition-colors"
                        title={feed.loading ? 'Stop loading and remove catalog' : 'Remove catalog'}
                        aria-label={feed.loading ? `Stop loading and remove ${feed.name}` : `Remove ${feed.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
