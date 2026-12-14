import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Code, Database, GitBranch, PencilLine, RotateCcw, Search, Shapes, Trash2 } from 'lucide-react';
import { ProfileForm } from './ProfileForm';
import { ProfileRegistryPanel } from './ProfileRegistryPanel';
import {
  EDITOR_LANGUAGES,
  VALIDATION_LANGUAGES,
  validationResources,
  type NewProfile,
  type ProfileRegistryState,
  type ValidationResource,
} from '../util/profileRegistry';
import type { CompactObject, Dataset, Pipeline, Profile } from '../util/types';
import { datasetProfileIds } from '../util/assetOverview';

// The code editor that shows validation resources is loaded with the first one shown.
const CodeEditor = lazy(() => import('./CodeEditor'));

interface ShapeRegistryPageProps {
  datasets: Dataset[];
  /** The profiles the hub knows: the profile registry's, then those that the loaded catalogs describe. */
  profiles: Profile[];
  pipelines: Pipeline[];
  registry: ProfileRegistryState;
  selectedProfileId: string | null;
  /** Adds a profile to the registry, or throws an Error that says what to fix. */
  onAddProfile: (input: NewProfile) => Promise<void>;
  /** Keeps an edit of a registry profile in this browser, or throws an Error that says what to fix. Profiles are edited in their card. */
  onEditProfile: (id: string, input: NewProfile) => Promise<void>;
  /** Removes a profile that was added in this browser, or discards the edits of a profile that was edited in it. */
  onRemoveProfile: (id: string) => void;
  onClearSelection: () => void;
}

const VOCABULARY_ROLE = 'http://www.w3.org/ns/dx/prof/role/vocabulary';

const ORIGIN_LABELS: Record<NonNullable<Profile['origin']> | 'catalog', string> = {
  registry: 'In the registry file',
  browser: 'Added in this browser',
  edited: 'In the registry file, edited in this browser',
  catalog: 'Described by a loaded catalog',
};

export function ShapeRegistryPage({
  profiles,
  datasets,
  pipelines,
  registry,
  selectedProfileId,
  onAddProfile,
  onEditProfile,
  onRemoveProfile,
}: ShapeRegistryPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  // The registry profiles whose card shows the form to edit them, in place of their details.
  const [editingIds, setEditingIds] = useState<ReadonlySet<string>>(new Set());
  // The profile whose Edit button takes the focus back when its form closes.
  const focusAfterEdit = useRef<string | null>(null);
  const startEdit = (id: string) => setEditingIds(ids => new Set(ids).add(id));
  const endEdit = (id: string) => {
    focusAfterEdit.current = id;
    setEditingIds(ids => {
      const rest = new Set(ids);
      rest.delete(id);
      return rest;
    });
  };
  const [selectedNamespace, setSelectedNamespace] = useState<string | null>(null);
  const selectedShapeRef = useRef<HTMLElement>(null);

  // Scroll to the selected profile when selectedProfileId changes
  useEffect(() => {
    if (selectedProfileId && selectedShapeRef.current) {
      selectedShapeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selectedProfileId]);

  // The datasets that conform to each profile, by profile IRI.
  const datasetsByProfile = useMemo(() => {
    const byProfile = new Map<string, Dataset[]>();
    for (const dataset of datasets) {
      for (const id of datasetProfileIds(dataset)) byProfile.set(id, [...(byProfile.get(id) ?? []), dataset]);
    }
    return byProfile;
  }, [datasets]);

  const term = searchTerm.trim().toLowerCase();
  const filteredProfiles = profiles.filter(profile => {
    const texts = [profileTitle(profile), profile.id, textOf(profile.description), ...asArray(profile.type).map(idOf)];
    const matchesSearch = term === '' || texts.some(text => text?.toLowerCase().includes(term));
    const matchesNamespace = !selectedNamespace || profileVocabularies(profile).includes(selectedNamespace);
    // A card being edited stays, so that searching meanwhile does not lose the edit.
    return (matchesSearch && matchesNamespace) || editingIds.has(profile.id);
  });

  const namespaces = [...new Set(profiles.flatMap(profileVocabularies))].sort();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div>
        <ProfileRegistryPanel registry={registry} onAddProfile={onAddProfile} />
      </div>

      <div className="lg:col-span-2 bg-white rounded-lg shadow-sm border border-gray-200">
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center gap-2 mb-4">
            <Shapes className="w-5 h-5 text-blue-600" />
            <h2 className="text-gray-900">Dataset Profiles</h2>
            <span className="ml-auto text-gray-600">
              {filteredProfiles.length} {filteredProfiles.length === 1 ? 'profile' : 'profiles'}
            </span>
          </div>

          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder="Search profiles..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <p className="text-gray-700 mb-2">Filter by namespace:</p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setSelectedNamespace(null)}
                className={`px-3 py-1 rounded-full text-sm transition-colors ${
                  selectedNamespace === null
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                All
              </button>
              {namespaces.map(namespace => (
                <button
                  key={namespace}
                  onClick={() => setSelectedNamespace(namespace)}
                  className={`px-3 py-1 rounded-full text-sm transition-colors ${
                    selectedNamespace === namespace
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {namespace}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="max-h-[calc(100vh-20rem)] overflow-y-auto">
          {filteredProfiles.length === 0 ? (
            <div className="p-12 text-center">
              <Shapes className="w-12 h-12 text-gray-300 mx-auto mb-4" />
              <p className="text-gray-500">
                {profiles.length === 0
                  ? 'No profiles yet. Define one with New profile, or add a catalog on the Catalogs page: the profiles it describes appear here.'
                  : 'No profiles found matching your criteria.'}
              </p>
            </div>
          ) : (
            <div className="p-6 space-y-4">
              {filteredProfiles.map((profile) => {
                const title = profileTitle(profile);
                const description = textOf(profile.description);
                const validation = validationResources(profile);
                const profileDatasets = datasetsByProfile.get(profile.id) ?? [];
                const profilePipelines = pipelines.filter(p => p.sourceProfile === profile.id || p.targetProfile === profile.id);
                const isSelected = profile.id === selectedProfileId;
                // Registry profiles can be edited; profiles that catalogs describe belong to their catalog.
                const isEditing = !!profile.origin && editingIds.has(profile.id);

                return (
                  <article
                    key={profile.id}
                    ref={isSelected ? selectedShapeRef : null}
                    className={`p-5 border rounded-lg transition-all ${
                      isEditing
                        ? 'border-blue-400 ring-2 ring-blue-100'
                        : isSelected
                        ? 'border-blue-500 bg-blue-50 shadow-lg ring-2 ring-blue-200'
                        : 'border-gray-200 hover:border-blue-300 hover:shadow-md'
                    }`}
                  >
                    {isEditing ? (
                      <div className="mb-3">
                        <ProfileForm
                          profile={profile}
                          onSave={async input => {
                            await onEditProfile(profile.id, input);
                            endEdit(profile.id);
                          }}
                          onCancel={() => endEdit(profile.id)}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="mb-3">
                          <div className="flex items-start justify-between gap-3 mb-2">
                            <h3 className="text-lg font-semibold text-gray-900 min-w-0 break-words">{title}</h3>
                            <div className="flex flex-wrap items-start justify-end gap-2">
                              {profileVocabularies(profile).map(vocabulary => (
                                <span key={vocabulary} className="px-2 py-1 bg-purple-100 text-purple-700 rounded text-sm border border-purple-200">
                                  {vocabulary}
                                </span>
                              ))}
                              {profile.origin && (
                                <button
                                  ref={button => {
                                    if (button && focusAfterEdit.current === profile.id) {
                                      focusAfterEdit.current = null;
                                      button.focus();
                                    }
                                  }}
                                  onClick={() => startEdit(profile.id)}
                                  className="p-1.5 text-gray-600 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                                  title="Edit this profile here; the edit is kept in this browser"
                                  aria-label={`Edit ${title}`}
                                >
                                  <PencilLine className="w-4 h-4" />
                                </button>
                              )}
                              {profile.origin === 'browser' && (
                                <button
                                  onClick={() => onRemoveProfile(profile.id)}
                                  className="p-1.5 text-gray-600 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                  title="Remove this profile from this browser"
                                  aria-label={`Remove ${title}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                              {profile.origin === 'edited' && (
                                <button
                                  onClick={() => onRemoveProfile(profile.id)}
                                  className="p-1.5 text-gray-600 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                  title="Discard the edits made in this browser: back to the registry file's version"
                                  aria-label={`Discard the edits of ${title}`}
                                >
                                  <RotateCcw className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-gray-600 break-all">{profile.id}</p>
                          <p className="text-sm text-gray-500 mt-1">{ORIGIN_LABELS[profile.origin ?? 'catalog']}</p>
                          {description && <p className="text-gray-700 mt-2">{description}</p>}
                        </div>

                        <div className="mb-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
                          {validation.length === 0 ? (
                            <div className="flex items-center gap-2">
                              <Code className="w-4 h-4 text-gray-500" aria-hidden="true" />
                              <span className="text-sm text-gray-500">No validation resource</span>
                            </div>
                          ) : (
                            validation.map((resource, index) => (
                              <div key={index} className={index > 0 ? 'mt-3 pt-3 border-t border-gray-200' : undefined}>
                                <div className="flex items-center gap-2 mb-2">
                                  <Code className="w-4 h-4 text-gray-500" aria-hidden="true" />
                                  <span className="text-sm text-gray-700">Validation resource</span>
                                  {resource.language && (
                                    <span className="px-1.5 py-0.5 rounded border border-gray-300 bg-white text-xs font-medium text-gray-700">
                                      {VALIDATION_LANGUAGES[resource.language].label}
                                    </span>
                                  )}
                                </div>
                                {resource.isLink && (
                                  <a
                                    href={resource.artifact}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block text-sm text-blue-700 truncate mb-1 hover:underline"
                                    title={resource.artifact}
                                  >
                                    {resource.artifact}
                                  </a>
                                )}
                                <ValidationResourceView resource={resource} profileTitle={title} />
                              </div>
                            ))
                          )}
                        </div>
                      </>
                    )}

                    <div className="pt-3 border-t border-gray-200">
                      <p className="text-sm text-gray-700 mb-2">Usage:</p>
                      <div className="flex gap-4 text-sm">
                        <div className="flex items-center gap-1.5">
                          <Database className="w-4 h-4 text-blue-600" />
                          <span className="text-gray-600">
                            {profileDatasets.length} {profileDatasets.length === 1 ? 'dataset' : 'datasets'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <GitBranch className="w-4 h-4 text-green-600" />
                          <span className="text-gray-600">
                            {profilePipelines.length} {profilePipelines.length === 1 ? 'pipeline' : 'pipelines'}
                          </span>
                        </div>
                      </div>

                      {profileDatasets.length > 0 && (
                        <div className="mt-3">
                          <p className="text-sm text-gray-600 mb-2">Datasets using this profile:</p>
                          <div className="space-y-1">
                            {profileDatasets.slice(0, 3).map(dataset => (
                              <div key={dataset.id} className="text-sm text-gray-700 pl-3">
                                • {dataset.title}
                              </div>
                            ))}
                            {profileDatasets.length > 3 && (
                              <div className="text-sm text-gray-500 pl-3">
                                ... and {profileDatasets.length - 3} more
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {profilePipelines.length > 0 && (
                        <div className="mt-3">
                          <p className="text-sm text-gray-600 mb-2">Pipelines using this profile:</p>
                          <div className="space-y-1">
                            {profilePipelines.map(pipeline => (
                              <div key={pipeline.id} className="text-sm text-gray-700 pl-3">
                                • {pipeline.name}
                                <span className="text-gray-500 ml-2">
                                  ({pipeline.sourceProfile === profile.id ? 'source' : 'target'})
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A profile's title, or its IRI when it has none. */
function profileTitle(profile: Profile): string {
  return textOf(profile.title) || profile.id;
}

/** The vocabularies a profile names: the artifacts of its resources with prof:hasRole role:vocabulary. */
function profileVocabularies(profile: Profile): string[] {
  return asArray(profile.hasResource).flatMap(resource => {
    if (!isObject(resource) || !asArray(resource.hasRole).some(role => idOf(role) === VOCABULARY_ROLE)) return [];
    const artifact = idOf(asArray(resource.hasArtifact)[0]);
    return artifact ? [artifact] : [];
  });
}

/** The first text in a value: the value itself, or its first item. */
function textOf(value: unknown): string | undefined {
  const first = asArray(value)[0];
  return typeof first === 'string' && first ? first : undefined;
}

/** A value's IRI: the value itself when it is a string, or the id of the object it is. */
function idOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (isObject(value) && typeof value.id === 'string') return value.id;
  return undefined;
}

function asArray(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function isObject(value: unknown): value is CompactObject {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
}

/** The text of a validation resource, or why it is not there (yet). */
type ResourceText = { loaded: true; text: string } | { loaded: false; message: string };

/** The most a validation resource's viewer grows to, in pixels: about twelve lines. */
const VIEWER_MAX_HEIGHT = 240;

/**
 * Shows a profile's validation resource, read-only, in the code editor with the highlighting of its language,
 * and with Expand to read it in a wide window. The resource is fetched, and the editor made, only when the card
 * comes into view: a code editor per card would cost much memory with many profiles.
 */
function ValidationResourceView({ resource, profileTitle }: { resource: ValidationResource; profileTitle: string }) {
  const [inView, setInView] = useState(false);
  const placeholder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = placeholder.current;
    if (inView || !element) return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setInView(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [inView]);

  if (!inView) return <div ref={placeholder} style={{ height: VIEWER_MAX_HEIGHT + 2 }} />;
  return <ValidationResourceText resource={resource} profileTitle={profileTitle} />;
}

/**
 * A validation resource in the code editor. A resource whose language the hub does not know shows as JSON when
 * it parses as JSON (a CSVW table schema, for one), else as plain text.
 */
function ValidationResourceText({ resource, profileTitle }: { resource: ValidationResource; profileTitle: string }) {
  const fetched = useFetchedText(resource.isLink ? resource.artifact : undefined);
  const resourceText: ResourceText = resource.isLink ? fetched : { loaded: true, text: resource.artifact };
  if (!resourceText.loaded) return <p className="text-xs text-gray-600">{resourceText.message}</p>;

  const { text } = resourceText;
  const language = resource.language ? EDITOR_LANGUAGES[resource.language] : parsesAsJson(text) ? 'json' : undefined;
  if (!language) {
    return <pre className="max-h-60 overflow-auto text-xs text-gray-600 whitespace-pre-wrap">{text}</pre>;
  }
  const name = resource.language ? VALIDATION_LANGUAGES[resource.language].resource : 'Validation resource';
  return (
    <Suspense
      fallback={
        <p
          style={{ height: VIEWER_MAX_HEIGHT + 2 }}
          className="flex items-center justify-center rounded-md border border-gray-300 bg-white text-gray-500 text-sm"
        >
          Loading the viewer…
        </p>
      }
    >
      <CodeEditor language={language} value={text} readOnly maxHeight={VIEWER_MAX_HEIGHT} ariaLabel={`${name} of ${profileTitle}`} />
    </Suspense>
  );
}

function parsesAsJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The text fetched from `url`; while it loads, or when it cannot be loaded, a message that says so. */
function useFetchedText(url: string | undefined): ResourceText {
  const [fetched, setFetched] = useState<{ url: string; result: ResourceText }>();

  useEffect(() => {
    if (!url) return;
    let current = true;
    fetch(url)
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`);
        return response.text();
      })
      .then(
        text => {
          if (current) setFetched({ url, result: { loaded: true, text } });
        },
        error => {
          if (!current) return;
          // Browsers report a refused cross-origin read (CORS) as a network error, without details.
          const reason = error instanceof TypeError
            ? 'the server could not be reached, or does not let other websites read it (CORS)'
            : error instanceof Error ? error.message : String(error);
          setFetched({ url, result: { loaded: false, message: `Could not load ${url}: ${reason}.` } });
        },
      );
    return () => {
      current = false;
    };
  }, [url]);

  return fetched && fetched.url === url ? fetched.result : { loaded: false, message: 'Loading resource ...' };
}

/** Shows a text resource: `content`, or the text fetched from `url`. */
export function ResourceFetcherDisplay({ url, content }: { url?: string; content?: string }) {
  const fetched = useFetchedText(url);
  const text = url ? (fetched.loaded ? fetched.text : fetched.message) : content ?? '';
  return (
    <pre className="text-xs text-gray-600 overflow-x-auto whitespace-pre-wrap">
      <div style={{ maxHeight: '8em' }}>
        {text}
      </div>
    </pre>
  );
}
