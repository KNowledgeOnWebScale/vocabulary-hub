import { useEffect, useMemo, useRef, useState } from 'react';
import { Database, GitBranch, Shapes, BookOpen, House, Workflow } from 'lucide-react';
import { CatalogsPage } from './components/CatalogsPage';
import { SemanticAlignmentsPage } from './components/SemanticAlignmentsPage';
import { ShapeRegistryPage } from './components/ShapeRegistryPage';
import { DocumentationPage } from './components/DocumentationPage';
import { HomePage } from './components/HomePage';
import CatalogFileDrop from './components/CatalogFileDrop';
import type { CatalogSourceInput, Dataset, Feed, LoadedCatalogSource, Profile } from './util/types';
import { DATA_ASSET_REGISTRY_URL, loadCatalogSource, pendingCatalogSource } from './util/catalogSources';
import { mergeDatasets, uniqueById } from './util/datasetNormalization';
import { withRegistryProfileLinks } from './util/registryProfileLinks';
import {
  forgetCatalogSource,
  readRememberedSources,
  rememberCatalogSource,
  rememberedSourceInput,
  rememberVisibility,
} from './util/catalogSourceStore';
import {
  INITIAL_REGISTRY_STATE,
  loadAlignmentRegistry,
  prepareAlignmentEdit,
  prepareBrowserAddition,
  registryPipelines,
  saveBrowserAdditions,
  type NewAlignment,
} from './util/alignmentRegistry';
import {
  INITIAL_PROFILE_REGISTRY_STATE,
  loadProfileRegistry,
  prepareProfileAddition,
  prepareProfileEdit,
  registryProfiles,
  saveProfileAdditions,
  type NewProfile,
} from './util/profileRegistry';

type Page = 'home' | 'catalogs' | 'dataset-profiles' | /*'mapping-pipelines' |*/ 'semantic-alignments' | 'documentation';

/**
 * Puts a loaded source where its loading placeholder, or an earlier load of
 * the same source, was. A reload keeps the source's visibility, and so does a
 * load that replaces its placeholder.
 */
function placeCatalogSource(sources: Feed[], pendingId: string, source: Feed): Feed[] {
  const index = sources.findIndex(feed => feed.id === pendingId || feed.id === source.id)
  const existing = sources.find(feed => feed.id === source.id) ?? sources.find(feed => feed.id === pendingId)
  // The entry stands for every remembered source it replaces, so that removing it forgets them all.
  const sourceKeys = [...new Set([...(existing?.sourceKeys ?? []), ...(source.sourceKeys ?? [])])]
  const placed = existing ? { ...source, active: existing.active, sourceKeys: sourceKeys.length ? sourceKeys : undefined } : source
  const rest = sources.filter(feed => feed.id !== pendingId && feed.id !== source.id)
  if (index === -1) return [...rest, placed]
  return [...rest.slice(0, index), placed, ...rest.slice(index)]
}

/**
 * Where a catalog source comes from: the data asset registry, which the hub always loads and does not
 * remember; a user who adds it, which the browser remembers; or the browser, which remembered it.
 */
type CatalogSourceOrigin = { kind: 'built-in' } | { kind: 'added' } | { kind: 'remembered'; active: boolean }

/** The list with the item that has the same ID replaced by the given one, or the given one appended. */
function replaceById<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some(existing => existing.id === item.id)
    ? items.map(existing => (existing.id === item.id ? item : existing))
    : [...items, item]
}

export default function App() {
  const [currentPage, setCurrentPage] = useState<Page>('home');

  // The profiles that the loaded catalogs describe.
  const [profiles, setProfiles] = useState<Profile[]>([])

  const [profileRegistry, setProfileRegistry] = useState(INITIAL_PROFILE_REGISTRY_STATE)
  // The profiles the hub knows: the profile registry's, then the catalogs'. When the registry
  // describes a profile that a catalog describes too, the hub shows the registry's description.
  const knownProfiles = useMemo(
    () => uniqueById([...registryProfiles(profileRegistry), ...profiles]),
    [profileRegistry, profiles]
  )

  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);

  const [registry, setRegistry] = useState(INITIAL_REGISTRY_STATE)
  const pipelines = useMemo(() => registryPipelines(registry), [registry])

  const [dcatApFeeds, setDcatApFeeds] = useState<Feed[]>([])

  const [datasets, setDatasets] = useState<Dataset[]>([]);
  // The data space assets that other sources offer too get the profile links of the data asset registry.
  const shownDatasets = useMemo(
    () => withRegistryProfileLinks(datasets, new Set(dcatApFeeds.filter(feed => feed.url === DATA_ASSET_REGISTRY_URL).map(feed => feed.id))),
    [datasets, dcatApFeeds]
  )

  useEffect(() => {
    // The data asset registry (a snapshot of the KCONG federated catalogue) is listed as a catalog source;
    // users add their own catalogs on the Catalogs page, and this browser remembers them.
    // The alignment and profile registries are: their file, plus what was added or edited in this browser.
    addCatalogSource({ type: 'dcat', url: DATA_ASSET_REGISTRY_URL }, { kind: 'built-in' })
    for (const remembered of readRememberedSources()) {
      const input = rememberedSourceInput(remembered)
      if (input) {
        addCatalogSource(input, { kind: 'remembered', active: remembered.active })
      } else if (remembered.source.type === 'dataspace') {
        // The API key is never stored: the source waits for it in the list.
        const pending = pendingCatalogSource({ type: 'dataspace', settings: remembered.source.settings, apiKey: '' })
        const waiting: Feed = { ...pending, loading: false, needsApiKey: true, sourceKeys: [remembered.key], active: remembered.active }
        setDcatApFeeds(prev => placeCatalogSource(prev, waiting.id, waiting))
      }
    }
    loadAlignmentRegistry().then(setRegistry)
    loadProfileRegistry().then(setProfileRegistry)
    return () => {
      // connection.disconnect();
    };
  }, []);

  /**
   * The loads that are running, by the ID of their placeholder, with the ID their source is listed
   * under (the placeholder's, until the load reports its source), so that removing a source stops its load.
   */
  const runningLoads = useRef(new Map<string, { controller: AbortController; listedId: string }>())

  /**
   * Loads a catalog source of any type, showing a placeholder while it loads and the error if it fails.
   * Sources that report progress (DCAT-AP feeds) show their datasets while they load. Sources that users
   * add are remembered in this browser, under the ID of their placeholder, and loaded again on their next visit.
   */
  const addCatalogSource = async (input: CatalogSourceInput, origin: CatalogSourceOrigin = { kind: 'added' }) => {
    const pending = pendingCatalogSource(input)
    const sourceKey = origin.kind === 'built-in' || (input.type === 'dcat' && input.url === DATA_ASSET_REGISTRY_URL) ? undefined : pending.id
    const sourceKeys = sourceKey ? [sourceKey] : undefined
    const placeholder: Feed = { ...pending, sourceKeys, active: origin.kind === 'remembered' ? origin.active : true }
    // Why the browser could not remember the source, if it could not.
    let rememberNote: string | undefined
    // Adding a source again while it loads restarts its load, in the same place in the list.
    const previous = runningLoads.current.get(pending.id)
    previous?.controller.abort()
    const load = { controller: new AbortController(), listedId: pending.id }
    runningLoads.current.set(pending.id, load)
    setDcatApFeeds(prev => placeCatalogSource(prev, previous?.listedId ?? pending.id, placeholder))

    if (origin.kind === 'added' && sourceKey) {
      rememberCatalogSource(sourceKey, input).then(note => {
        if (!note || load.controller.signal.aborted) return
        rememberNote = note
        setDcatApFeeds(prev => prev.map(feed => (feed.id === load.listedId ? { ...feed, rememberNote: note } : feed)))
      })
    }

    const show = ({ source, datasets: loadedDatasets, profiles: loadedProfiles }: LoadedCatalogSource, loading: boolean) => {
      if (load.controller.signal.aborted) return
      const listedId = load.listedId
      load.listedId = source.id
      // What a load shows replaces the source's datasets: those it showed before (a feed's progress shows all datasets
      // read so far), and those of an earlier load of the same source, such as a feed added again with another member limit.
      setDcatApFeeds(prev => placeCatalogSource(prev, listedId, { ...source, loading, sourceKeys, rememberNote }))
      setDatasets(prev => mergeDatasets(prev.filter(dataset => dataset.feedId !== source.id), loadedDatasets))
      setProfiles(prev => uniqueById(prev.concat(loadedProfiles)))
    }

    try {
      const loaded = await loadCatalogSource(input, {
        signal: load.controller.signal,
        onProgress: partial => show(partial, true),
      })
      show(loaded, false)
    } catch (error) {
      if (load.controller.signal.aborted) return
      console.error('Could not load catalog source', input.type, error)
      // rdf-dereference ends its HTTP errors with a colon and the (often empty) response body.
      const message = (error instanceof Error ? error.message : String(error)).trim().replace(/:$/, '')
      // A feed that fails part-way keeps the datasets it showed, with the error. A data space source can
      // be loaded again with its API key, which may be what was wrong.
      setDcatApFeeds(prev => prev.map(feed =>
        feed.id === load.listedId ? { ...feed, loading: false, error: message, needsApiKey: input.type === 'dataspace' } : feed
      ))
    } finally {
      if (runningLoads.current.get(pending.id) === load) runningLoads.current.delete(pending.id)
    }
  }

  /** Adds each RDF file dropped onto the hub as a catalog source, and shows the Catalogs page, where it loads. */
  const addCatalogFiles = (files: File[]) => {
    for (const file of files) addCatalogSource({ type: 'dcat-file', file })
    setCurrentPage('catalogs')
  }

  /** Loads a data space source that waits for its API key: a remembered one, or one whose load failed. */
  const loadWithApiKey = (id: string, apiKey: string) => {
    const feed = dcatApFeeds.find(source => source.id === id)
    if (!feed?.dataspace) return
    addCatalogSource({ type: 'dataspace', settings: feed.dataspace, apiKey }, { kind: 'remembered', active: feed.active })
  }

  const onRemoveCatalog = (id: string) => {
    // A removed source is forgotten too.
    const removed = dcatApFeeds.find(feed => feed.id === id)
    for (const key of removed?.sourceKeys ?? []) forgetCatalogSource(key)
    // Removing a source that is still loading stops its load.
    for (const [pendingId, load] of runningLoads.current) {
      if (load.listedId !== id) continue
      load.controller.abort()
      runningLoads.current.delete(pendingId)
    }
    setDcatApFeeds(prev => prev.filter(feed => feed.id !== id))
    setDatasets(prev => prev.filter(dataset => dataset.feedId !== id))
  }

  /** Checks a new pipeline and keeps it in this browser. Throws an Error that says what to fix. */
  const handleAddAlignment = async (input: NewAlignment) => {
    if (registry.status === 'loading') throw new Error('The registry is still loading. Try again in a moment.')
    const { addition, pipeline } = await prepareBrowserAddition(input)
    setRegistry(prev => {
      const browserAdditions = [...prev.browserAdditions, addition]
      saveBrowserAdditions(browserAdditions)
      return { ...prev, browserAdditions, browserPipelines: [...prev.browserPipelines, pipeline] }
    })
  };

  /**
   * Checks an edit of a registry pipeline and keeps it in this browser, in place of the pipeline's
   * earlier edit, if any. Throws an Error that says what to fix.
   */
  const handleEditAlignment = async (id: string, input: NewAlignment) => {
    if (registry.status === 'loading') throw new Error('The registry is still loading. Try again in a moment.')
    const { addition, pipeline } = await prepareAlignmentEdit(registry, id, input)
    setRegistry(prev => {
      const browserAdditions = replaceById(prev.browserAdditions, addition)
      saveBrowserAdditions(browserAdditions)
      return { ...prev, browserAdditions, browserPipelines: replaceById(prev.browserPipelines, pipeline) }
    })
  };

  /** Removes a pipeline that was added in this browser, or discards the edits of one that was edited in it. */
  const handleRemoveAlignment = (id: string) => {
    setRegistry(prev => {
      const browserAdditions = prev.browserAdditions.filter(addition => addition.id !== id)
      saveBrowserAdditions(browserAdditions)
      return { ...prev, browserAdditions, browserPipelines: prev.browserPipelines.filter(pipeline => pipeline.id !== id) }
    })
  };

  /** Checks a new dataset profile and keeps it in this browser. Throws an Error that says what to fix. */
  const handleAddProfile = async (input: NewProfile) => {
    if (profileRegistry.status === 'loading') throw new Error('The registry is still loading. Try again in a moment.')
    const { addition, profile } = await prepareProfileAddition(input, knownProfiles)
    setProfileRegistry(prev => {
      const browserAdditions = [...prev.browserAdditions, addition]
      saveProfileAdditions(browserAdditions)
      return { ...prev, browserAdditions, browserProfiles: [...prev.browserProfiles, profile] }
    })
  };

  /**
   * Checks an edit of a registry profile and keeps it in this browser, in place of the profile's
   * earlier edit, if any. Throws an Error that says what to fix.
   */
  const handleEditProfile = async (id: string, input: NewProfile) => {
    if (profileRegistry.status === 'loading') throw new Error('The registry is still loading. Try again in a moment.')
    const { addition, profile } = await prepareProfileEdit(profileRegistry, id, input)
    setProfileRegistry(prev => {
      const browserAdditions = replaceById(prev.browserAdditions, addition)
      saveProfileAdditions(browserAdditions)
      return { ...prev, browserAdditions, browserProfiles: replaceById(prev.browserProfiles, profile) }
    })
  };

  /** Removes a dataset profile that was added in this browser, or discards the edits of one that was edited in it. */
  const handleRemoveProfile = (id: string) => {
    setProfileRegistry(prev => {
      const browserAdditions = prev.browserAdditions.filter(addition => addition.id !== id)
      saveProfileAdditions(browserAdditions)
      return { ...prev, browserAdditions, browserProfiles: prev.browserProfiles.filter(profile => profile.id !== id) }
    })
  };

  const handleNavigateToShape = (shapeId: string) => {
    setSelectedProfileId(shapeId);
    setCurrentPage('dataset-profiles');
  };

  const onToggleDatasetFeed = (id : string) => {
    const toggled = dcatApFeeds.find(feed => feed.id === id)
    for (const key of toggled?.sourceKeys ?? []) rememberVisibility(key, !toggled!.active)
    setDcatApFeeds(prev => prev.map(feed =>
      feed.id === id ? { ...feed, active: !feed.active } : feed
    ));
  }

  const onSetDcatApFeedLoadingStatus = (id: string, status: boolean) => {
    console.log('setting feed status', id, status, dcatApFeeds)
    setDcatApFeeds(dcatApFeeds.map(feed => 
      feed.id === id ? { ...feed, loading: status } : feed
    ));
  }

  const onAddMapping = (url: string) => {

  }
  
  const onAddAlignment = (url: string) => {

  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between py-6">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight text-gray-900">Semantic Assets Hub</h1>
              <p className="text-gray-600 mt-2">
                {currentPage === 'home'
                  ? 'A hub for managing data interoperability across (data space) data assets via semantic technologies'
                  : currentPage === 'catalogs'
                  ? 'Manage the DCAT catalog sources known to the hub and search their datasets'
                  : currentPage === 'semantic-alignments'
                  ? 'Define alignment pipelines between dataset profiles and browse the alignment registry'
                  : currentPage === 'dataset-profiles'
                  ? 'Define dataset profiles and browse them with the datasets and pipelines that use them'
                  : 'Documentation and guides for using the Semantic Assets Hub'}
              </p>
            </div>
          </div>
          
          <nav className="overflow-x-auto">
            <div className="flex gap-1 -mb-px min-w-max sm:min-w-0">
              <button
                onClick={() => setCurrentPage('home')}
                className={`flex items-center gap-2 px-2 sm:px-4 py-3 border-b-2 transition-colors whitespace-nowrap text-sm sm:text-base ${
                  currentPage === 'home'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
                }`}
              >
                <House className="w-4 h-4" />
                Home
              </button>
              <button
                onClick={() => setCurrentPage('catalogs')}
                className={`flex items-center gap-2 px-2 sm:px-4 py-3 border-b-2 transition-colors whitespace-nowrap text-sm sm:text-base ${
                  currentPage === 'catalogs'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
                }`}
              >
                <Database className="w-4 h-4" />
                Catalogs
              </button>
              <button
                onClick={() => {
                  setCurrentPage('dataset-profiles');
                  setSelectedProfileId(null);
                }}
                className={`flex items-center gap-2 px-2 sm:px-4 py-3 border-b-2 transition-colors whitespace-nowrap text-sm sm:text-base ${
                  currentPage === 'dataset-profiles'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
                }`}
              >
                <Shapes className="w-4 h-4" />
                Dataset Profiles
              </button>
              {/* <button
                onClick={() => setCurrentPage('mapping-pipelines')}
                className={`flex items-center gap-2 px-2 sm:px-4 py-3 border-b-2 transition-colors whitespace-nowrap text-sm sm:text-base ${
                  currentPage === 'mapping-pipelines'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
                }`}
              >
                <Workflow className="w-4 h-4" />
                Mapping Pipelines
              </button> */}
              <button
                onClick={() => setCurrentPage('semantic-alignments')}
                className={`flex items-center gap-2 px-2 sm:px-4 py-3 border-b-2 transition-colors whitespace-nowrap text-sm sm:text-base ${
                  currentPage === 'semantic-alignments'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
                }`}
              >
                <GitBranch className="w-4 h-4" />
                Semantic Alignments
              </button>
              <button
                onClick={() => setCurrentPage('documentation')}
                className={`flex items-center gap-2 px-2 sm:px-4 py-3 border-b-2 mr-0 ml-auto transition-colors whitespace-nowrap text-sm sm:text-base ${
                  currentPage === 'documentation'
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
                }`}
              >
                <BookOpen className="w-4 h-4" />
                Documentation
              </button>
            </div>
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {currentPage === 'home' ? (
          <HomePage
            feeds={dcatApFeeds}
            datasets={shownDatasets}
            profiles={knownProfiles}
            pipelines={pipelines}
            profileRegistryStatus={profileRegistry.status}
            alignmentRegistryStatus={registry.status}
            onNavigate={page => {
              if (page === 'dataset-profiles') setSelectedProfileId(null)
              setCurrentPage(page)
            }}
          />
        ) : currentPage === 'catalogs' ? (
          <CatalogsPage 
            datasets={shownDatasets}
            feeds={dcatApFeeds}
            pipelines={pipelines}
            profiles={knownProfiles}
            // shapes={shapes}
            onNavigateToProfile={handleNavigateToShape}
            onToggleDatasetFeed={onToggleDatasetFeed}
            onAddCatalog={input => addCatalogSource(input)}
            onLoadWithApiKey={loadWithApiKey}
            onRemoveCatalog={onRemoveCatalog}
            // onSetDcatApFeedLoadingStatus={onSetDcatApFeedLoadingStatus}
          />
        // ) : currentPage === 'mapping-pipelines' ? (
        //   <AlignmentPipelinesPage
        //     feeds={pipelineFeeds} 
        //     pipelines={pipelines}
        //     profiles={profiles}
        //     onAddPipeline={handleAddPipeline}
        //     onTogglePipeline={handleTogglePipeline}
        //     onRemovePipeline={handleRemovePipeline}
        //     onNavigateToProfile={handleNavigateToShape}
        //     onTogglePipelineFeed={onTogglePipelineFeed}
        //   />
        ) : currentPage === 'semantic-alignments' ? (
          <SemanticAlignmentsPage
            registry={registry}
            pipelines={pipelines}
            profiles={knownProfiles}
            onAddAlignment={handleAddAlignment}
            onEditAlignment={handleEditAlignment}
            onRemoveAlignment={handleRemoveAlignment}
            onNavigateToProfile={handleNavigateToShape}
          />
        ) : currentPage === 'dataset-profiles' ? (
          <ShapeRegistryPage
            profiles={knownProfiles}
            datasets={shownDatasets}
            pipelines={pipelines}
            registry={profileRegistry}
            selectedProfileId={selectedProfileId}
            onAddProfile={handleAddProfile}
            onEditProfile={handleEditProfile}
            onRemoveProfile={handleRemoveProfile}
            onClearSelection={() => setSelectedProfileId(null)}
          />
        ) : (
          <DocumentationPage />
        )}
      </main>

      <CatalogFileDrop onFiles={addCatalogFiles} />
    </div>
  );
}