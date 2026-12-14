import { FeedManager } from './FeedManager';
import { DatasetBrowser } from './DatasetBrowser';
// import { Pipeline } from '../App';
// import { Feed, Dataset, ShaclShape, mockFeeds, generateMockDatasets } from '../util/mock';
import { CatalogSourceInput, Feed, Dataset, Pipeline, Profile } from '../util/types';

interface CatalogsPageProps {
  pipelines: Pipeline[];
  feeds: Feed[];
  datasets: Dataset[];

  profiles: Profile[];
  // shapes: ShaclShape[];
  onNavigateToProfile: (shapeId: string) => void;
  onToggleDatasetFeed: (id: string) => void;
  onAddCatalog: (input: CatalogSourceInput) => void;
  /** Loads a data space source that waits for its API key. */
  onLoadWithApiKey: (id: string, apiKey: string) => void;
  onRemoveCatalog: (id: string) => void;
  // onSetDcatApFeedLoadingStatus: (id: string, state: boolean) => void;


  // onAddAlignment: (url: string) => void
  // onAddMapping: (url: string) => void
}

export function CatalogsPage({ 
  pipelines, 
  datasets, 
  feeds, 
  profiles, 
  onNavigateToProfile, 
  onToggleDatasetFeed,
  onAddCatalog, 
  onLoadWithApiKey,
  onRemoveCatalog,
  /* onSetDcatApFeedLoadingStatus*/
}: CatalogsPageProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
    <div className="space-y-6">
    <FeedManager
    feeds={feeds} // todo: update
    onAddCatalog={onAddCatalog}
    onLoadWithApiKey={onLoadWithApiKey}
    onToggleFeed={onToggleDatasetFeed}
    onRemoveFeed={onRemoveCatalog}
    canAddFeed={true}
    />
    </div>
    
    <div className="lg:col-span-2">
    <DatasetBrowser 
    feeds={feeds.filter(f => f.active)}  // todo: reset this to feeds
    pipelines={pipelines}
    datasets={datasets}
    profiles={profiles}
    // targetShape={targetShape}
    onNavigateToProfile={onNavigateToProfile}
    />
    </div>
    </div>
  );
}
