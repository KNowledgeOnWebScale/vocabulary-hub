import { Fragment, useState, useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { Database, Calendar, Tag, ExternalLink, Search, Shapes as ShapesIcon, Shapes, Download, Network } from 'lucide-react';
import { Feed, Pipeline, Dataset, DatasetDistribution, Profile } from '../util/types';
import { Virtuoso } from "react-virtuoso";

// import { Feed, Dataset, generateMockDatasets, getShapeName } from '../util/mock';

interface DatasetBrowserProps {
  feeds: Feed[];
  pipelines: Pipeline[];
  datasets: Dataset[];
  targetProfile?: string | null;
  profiles: Profile[];
  onNavigateToProfile: (shapeId: string) => void;
}

export function DatasetBrowser({ 
  feeds, 
  pipelines, 
  datasets,
  targetProfile,
  profiles,
  onNavigateToProfile
}: DatasetBrowserProps) {
  // const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedKeywords, setSelectedKeywords] = useState<string[]>([]);
  const [selectedShapes, setSelectedShapes] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState('');
  const [shapeInput, setShapeInput] = useState('');
  const [showKeywordDropdown, setShowKeywordDropdown] = useState(false);
  const [showShapeDropdown, setShowShapeDropdown] = useState(false);
  const profilesById = useMemo(() => new Map(profiles.map(profile => [profile.id, profile])), [profiles]);

  // useEffect(() => {
  //   const mockDatasets = generateMockDatasets(feeds);
  //   setDatasets(mockDatasets);
  // }, [feeds]);

  const activeFeedIds = feeds.filter(feed => feed.active).map(feed => feed.id)
  const filteredDatasets = datasets.filter(dataset => {
    const hasActiveFeed = activeFeedIds.includes(dataset.feedId as string)

    const matchesSearch = searchTerm === '' || 
      dataset.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      dataset.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      dataset.publisher?.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesKeywords = selectedKeywords.length === 0 ||
      selectedKeywords.some(kw => Array.isArray(dataset.keyword) && 
        (dataset.keyword as string[]).includes(kw));

    const matchesShapes = selectedShapes.length === 0 ||
      selectedShapes.some(shapeId => 
        dataset.shapeId === shapeId ||
        // Also include datasets that can be aligned to the selected shape
        pipelines.some(p => 
          p.sourceShape === dataset.shapeId && 
          p.targetProfile === shapeId
        )
      );

    return hasActiveFeed && matchesSearch && matchesKeywords && matchesShapes;
  });

  const allKeywords = Array.from(
    new Set(datasets.flatMap(d => d.keyword))
  ).sort();

  // Get unique shapes from datasets and pipeline targets
  const allShapeIds = Array.from(
    new Set([
      ...datasets.map(d => d.shapeId),
      ...pipelines.map(p => p.targetProfile)
    ])
  ).sort();

  // Filter dropdown options based on input and exclude already selected
  const filteredKeywordOptions = allKeywords.filter(kw => 
    (kw as string)?.toLowerCase().includes(keywordInput.toLowerCase()) &&
    !selectedKeywords.includes(kw as string)
  );

  // const filteredShapeOptions = allShapeIds.filter(shapeId => {
  //   const shapeName = getShapeName(shapeId as string);
  //   return (
  //     shapeName?.toLowerCase().includes(shapeInput.toLowerCase()) &&
  //     !selectedShapes.includes(shapeId as string)
  //   );
  // });

  const handleAddKeyword = (keyword: string) => {
    if (keyword && !selectedKeywords.includes(keyword)) {
      setSelectedKeywords([...selectedKeywords, keyword]);
      setKeywordInput('');
      setShowKeywordDropdown(false);
    }
  };

  const handleRemoveKeyword = (keyword: string) => {
    setSelectedKeywords(selectedKeywords.filter(kw => kw !== keyword));
  };

  // const handleAddShape = (shapeId: string) => {
  //   if (shapeId && !selectedShapes.includes(shapeId)) {
  //     setSelectedShapes([...selectedShapes, shapeId]);
  //     setShapeInput('');
  //     setShowShapeDropdown(false);
  //   }
  // };

  // const handleRemoveShape = (shapeId: string) => {
  //   setSelectedShapes(selectedShapes.filter(s => s !== shapeId));
  // };

  // Helper function to determine dataset alignment status
  const getAlignmentStatus = (dataset: Dataset): 'direct' | 'pipeline' | 'none' => {
    if (!targetProfile) return 'none';
    
    // Check if dataset is already using the target shape (direct match)
    if (dataset.shapeId === targetProfile) {
      return 'direct';
    }
    
    // Check if dataset can be aligned via a pipeline
    const canAlign = pipelines.some(p => 
      p.sourceShape === dataset.shapeId && 
      p.targetProfile === targetProfile
    );
    
    return canAlign ? 'pipeline' : 'none';
  };

  // Helper function to get the background color based on alignment
  const getCardClassName = (dataset: Dataset): string => {
    const alignmentStatus = getAlignmentStatus(dataset);

    switch (alignmentStatus) {
      case 'direct':
        return 'border-green-300 bg-green-50 hover:border-green-400 hover:shadow-md';
      case 'pipeline':
        return 'border-green-200 bg-green-50/50 hover:border-green-300 hover:shadow-md';
      default:
        return 'border-gray-200 hover:border-blue-300 hover:shadow-md';
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200">
      <div className="p-6 border-b border-gray-200">
        <div className="flex items-center gap-2 mb-4">
          <Database className="w-5 h-5 text-blue-600" />
          <h2 className="text-gray-900">Available Datasets</h2>
          <span className="ml-auto text-gray-600">
            {filteredDatasets.length} {filteredDatasets.length === 1 ? 'dataset' : 'datasets'}
          </span>
        </div>

        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            placeholder="Search datasets..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {targetProfile && (
          <div className="mb-4 p-3 bg-gray-50 border border-gray-200 rounded-lg">
            <p className="text-sm text-gray-700 mb-2">Alignment Status for {targetProfile}:</p>
            <div className="space-y-1 text-sm">
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 bg-green-50 border-2 border-green-300 rounded"></div>
                <span className="text-gray-600">Direct match (already using target profile)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 bg-green-50/50 border-2 border-green-200 rounded"></div>
                <span className="text-gray-600">Can be aligned via pipeline</span>
              </div>
            </div>
          </div>
        )}

        {/*allShapeIds.length > 0 && (
          <div className="mb-4">
            <p className="text-gray-700 mb-2">Filter by shape:</p>
            <div className="relative">
              <input
                type="text"
                placeholder="Add shape filter..."
                value={shapeInput}
                onChange={(e) => setShapeInput(e.target.value)}
                onFocus={() => setShowShapeDropdown(true)}
                onBlur={() => setTimeout(() => setShowShapeDropdown(false), 200)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
              {showShapeDropdown && filteredShapeOptions.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg max-h-48 overflow-y-auto">
                  {filteredShapeOptions.map(shapeId => (
                    <button
                      key={shapeId as string}
                      onClick={() => handleAddShape(shapeId as string)}
                      className="w-full text-left px-3 py-2 hover:bg-purple-50 transition-colors"
                    >
                      {getShapeName(shapeId as string)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {selectedShapes.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {selectedShapes.map(shapeId => (
                  <button
                    key={shapeId}
                    onClick={() => handleRemoveShape(shapeId)}
                    className="inline-flex items-center gap-1 px-3 py-1 bg-purple-600 text-white rounded-full text-sm hover:bg-purple-700 transition-colors"
                  >
                    {getShapeName(shapeId)}
                    <span className="ml-1">×</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )*/}

        {allKeywords.length > 0 && (
          <div className="mt-4">
            <p className="text-gray-700 mb-2">Filter by keyword:</p>
            <div className="relative">
              <input
                type="text"
                placeholder="Add keyword filter..."
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                onFocus={() => setShowKeywordDropdown(true)}
                onBlur={() => setTimeout(() => setShowKeywordDropdown(false), 200)}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {showKeywordDropdown && filteredKeywordOptions.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg max-h-48 overflow-y-auto">
                  {filteredKeywordOptions.map(keyword => (
                    <button
                      key={keyword as string}
                      onClick={() => handleAddKeyword(keyword as string)}
                      className="w-full text-left px-3 py-2 hover:bg-blue-50 transition-colors"
                    >
                      {keyword as string}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {selectedKeywords.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {selectedKeywords.map(keyword => (
                  <button
                    key={keyword}
                    onClick={() => handleRemoveKeyword(keyword)}
                    className="inline-flex items-center gap-1 px-3 py-1 bg-blue-600 text-white rounded-full text-sm hover:bg-blue-700 transition-colors"
                  >
                    {keyword}
                    <span className="ml-1">×</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="max-h-[calc(100vh-20rem)] overflow-y-auto">
        {filteredDatasets.length === 0 ? (
          <div className="p-12 text-center">
            <Database className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <p className="text-gray-500">
              {feeds.length === 0
                ? 'No active catalogs. Add a catalog to see its datasets.'
                : 'No datasets found matching your criteria.'}
            </p>
          </div>
        ) : (

          <div className="p-6 space-y-4">
            <DatasetListVirtualized 
                filteredDatasets={filteredDatasets}
                pipelines={pipelines}
                feeds={feeds}
                getCardClassName={getCardClassName}
                onNavigateToProfile={onNavigateToProfile}
                profilesById={profilesById}
              />
            {/* {filteredDatasets.map((dataset) => (
              
            ))} */}
          </div>
        )}
      </div>
    </div>
  );
}

interface DatasetListVirtualizedProps {
  filteredDatasets: Dataset[];
  pipelines: Pipeline[];
  feeds: Feed[];
  getCardClassName: (dataset: Dataset) => string;
  onNavigateToProfile: (shapeId: string) => void;
  /** The profiles the hub knows, by IRI: the profile registry's and those the loaded catalogs describe. */
  profilesById: Map<string, Profile>;
  [key: string]: any;
}

/** A profile's title, else its IRI. */
function profileName(profile: Profile): string {
  return typeof profile.title === 'string' && profile.title ? profile.title : profile.id;
}

/**
 * The profile that a catalog links by its IRI only, without describing it: the first linked IRI that names a
 * profile the hub knows, such as one in its profile registry.
 */
function knownProfile(linked: unknown[], profilesById: Map<string, Profile>): Profile | undefined {
  for (const value of linked) {
    const id = typeof value === 'string' ? value : (value as { id?: unknown } | null)?.id;
    const profile = typeof id === 'string' ? profilesById.get(id) : undefined;
    if (profile) return profile;
  }
  return undefined;
}

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * The profile a dataset conforms to: the one its catalog describes, else one it names that the hub knows, else,
 * for a data space asset, one that the data asset registry links the same asset to (`viaRegistry`).
 */
function datasetProfile(dataset: Dataset, profilesById: Map<string, Profile>): { profile: Profile; viaRegistry: boolean } | undefined {
  const own = dataset.profile ?? knownProfile(asArray(dataset.conformsTo), profilesById);
  if (own) return { profile: own, viaRegistry: false };
  const linked = knownProfile(dataset.registryProfileIds ?? [], profilesById);
  return linked ? { profile: linked, viaRegistry: true } : undefined;
}

/** The profile a distribution conforms to, found as for its dataset. */
function distributionProfile(distribution: DatasetDistribution, profilesById: Map<string, Profile>): Profile | undefined {
  return distribution.profile
    ?? knownProfile([...asArray(distribution.mobilityDataStandard), ...asArray(distribution.conformsTo)], profilesById);
}

/**
 * The dataset's profile, as a button that shows it in Dataset Profiles. A profile that the data asset registry
 * links, not the dataset's own source, says so.
 */
function DatasetProfileBadge({ found, onNavigateToProfile }: {
  found?: { profile: Profile; viaRegistry: boolean };
  onNavigateToProfile: (profileId: string) => void;
}) {
  if (!found) return null;
  const { profile, viaRegistry } = found;
  return (
    <div className="flex items-start gap-2 mb-3">
      <Shapes className="w-4 h-4 mt-1" />
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => onNavigateToProfile(profile.id)}
          className="px-2 py-1 bg-purple-100 text-purple-700 rounded text-sm border border-purple-200 hover:bg-purple-200 transition-colors inline-flex items-center gap-1"
          title="View this profile in Dataset Profiles"
        >
          <ShapesIcon className="w-3 h-3" />
          {profileName(profile)}
        </button>
        {viaRegistry && (
          <span className="self-center text-xs text-gray-500">linked in the hub's data asset registry</span>
        )}
      </div>
    </div>
  );
}

/** Fades out the last 3rem of a link that is cut off. */
const FADE_OUT: CSSProperties = {
  maskImage: 'linear-gradient(to right, black calc(100% - 3rem), transparent)',
  WebkitMaskImage: 'linear-gradient(to right, black calc(100% - 3rem), transparent)',
};

/**
 * A URL link that stays on one line. When it does not fit, it is cut off at the edge of its
 * container and fades out there; its tooltip shows the full URL. A download link starts with a
 * download icon.
 */
function FadingLink({ href, download = false }: { href: string; download?: boolean }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [cutOff, setCutOff] = useState(false);

  useLayoutEffect(() => {
    const link = ref.current;
    if (!link) return;
    const measure = () => setCutOff(link.scrollWidth > link.clientWidth + 1);
    measure();
    // The card's width, and with it the room for the link, changes with the window.
    const observer = new ResizeObserver(measure);
    observer.observe(link);
    return () => observer.disconnect();
  }, [href]);

  return (
    <a
      ref={ref}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={href}
      style={cutOff ? FADE_OUT : undefined}
      className="max-w-full overflow-hidden whitespace-nowrap p-1.5 font-medium text-blue-600 hover:bg-blue-100 rounded transition-colors"
    >
      {download && (
        <>
          <Download aria-hidden="true" className="mr-1 inline-block h-[1em] w-[1em] align-[-0.125em]" />
          <span className="sr-only">Download: </span>
        </>
      )}
      {href}
    </a>
  );
}

/**
 * One entry per distribution: a badge with its data format, when the catalog states one, then
 * its access URL, and below that its download URL when that is a different URL.
 *
 * A distribution offered through a data space stands out in teal. Its first row has a "Data space"
 * badge and the address of the provider's connector, its second row the format badge and the provider's
 * participant ID, and the rows after those its own URLs, if any.
 *
 * A distribution whose profile is not the dataset's own, as when each format of data that is not RDF has
 * its own profile, ends with a row that links to that profile.
 */
function DistributionList({ distributions, datasetProfileId, profilesById, onNavigateToProfile }: {
  distributions: DatasetDistribution[];
  /** The dataset's profile, which the card shows already. */
  datasetProfileId?: string;
  profilesById: Map<string, Profile>;
  onNavigateToProfile: (profileId: string) => void;
}) {
  // A column for the badges, unless no distribution has one. Rows without a badge leave their
  // cell empty, so the links stay in line. The "Data space" badge needs a wider column.
  const hasDataspace = distributions.some((distribution) => distribution.dataspaceService);
  const hasBadges = hasDataspace || distributions.some((distribution) => distribution.formatName);
  const columns = hasDataspace
    ? 'grid-cols-[6.5rem_minmax(0,1fr)]'
    : hasBadges ? 'grid-cols-[5.25rem_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)]';
  const emptyCell = <span aria-hidden="true" />;
  return (
    <ul className="space-y-1.5">
      {distributions.map((distribution, index) => {
        const { accessURL, downloadURL, formatName, formatValue, dataspaceService } = distribution;
        const profile = distributionProfile(distribution, profilesById);
        const ownProfile = profile && profile.id !== datasetProfileId ? profile : undefined;
        const links = [
          ...(accessURL ? [{ href: accessURL, download: false }] : []),
          ...(downloadURL && downloadURL !== accessURL ? [{ href: downloadURL, download: true }] : []),
        ];
        const formatBadge = formatName ? (
          <span
            title={formatValue}
            className="max-w-full truncate rounded border border-gray-300 bg-white px-1.5 py-0.5 text-xs font-medium text-gray-700"
          >
            {formatName}
          </span>
        ) : emptyCell;
        return (
          <li
            key={`${index}:${accessURL ?? ''}:${downloadURL ?? ''}:${dataspaceService?.endpointURL ?? ''}`}
            className={`grid items-center justify-items-start gap-x-1 ${columns} ${
              dataspaceService ? '-mx-2 rounded-md border border-teal-200 bg-teal-50 px-2 py-1' : ''}`}
          >
            {dataspaceService && (
              <>
                <span
                  title="Offered through a data space: the access service of this distribution is the provider's connector"
                  className="inline-flex max-w-full items-center gap-1 truncate rounded border border-teal-300 bg-white px-1.5 py-0.5 text-xs font-medium text-teal-800"
                >
                  <Network aria-hidden="true" className="h-3 w-3 flex-shrink-0" />
                  Data space
                </span>
                {dataspaceService.endpointURL
                  ? <FadingLink href={dataspaceService.endpointURL} />
                  : <span className="p-1.5 text-sm text-gray-500">The catalog gives no connector address</span>}
                {formatBadge}
                <span className="max-w-full break-all px-1.5 text-xs text-gray-600">
                  Provider <span className="text-gray-900">{dataspaceService.participantId}</span>
                </span>
              </>
            )}
            {links.map((link, row) => (
              <Fragment key={row}>
                {hasBadges && (row === 0 && !dataspaceService ? formatBadge : emptyCell)}
                <FadingLink href={link.href} download={link.download} />
              </Fragment>
            ))}
            {ownProfile && (
              <>
                {hasBadges && (links.length === 0 && !dataspaceService ? formatBadge : emptyCell)}
                <button
                  onClick={() => onNavigateToProfile(ownProfile.id)}
                  className="ml-1.5 mt-0.5 max-w-full truncate px-1.5 py-0.5 bg-purple-100 text-purple-700 rounded text-xs border border-purple-200 hover:bg-purple-200 transition-colors inline-flex items-center gap-1"
                  title="The profile of this distribution: view it in Dataset Profiles"
                >
                  <ShapesIcon className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
                  <span className="truncate">{profileName(ownProfile)}</span>
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function DatasetListVirtualized({
  filteredDatasets, getCardClassName, onNavigateToProfile, profilesById, pipelines, feeds, ...props
}: DatasetListVirtualizedProps) {

  return (
    <Virtuoso
      style={{ height: "80vh" }}
      data={filteredDatasets}
      itemContent={(_, dataset) => (
        <div className="p-6">
          <article
            className={`p-5 border rounded-lg transition-all ${getCardClassName(dataset)}`}
              >
                <div className="flex items-start gap-4 mb-3">
                  <div className="flex-1">
                    <h3 className="text-lg leading-normal font-medium text-gray-900">
                      {dataset.title}
                    </h3>
                  </div>
                  {/* <a
                    href={dataset.distribution[0].accessURL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-shrink-0 p-1.5 text-blue-600 hover:bg-blue-100 rounded transition-colors"
                    title="View dataset"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a> */}
                </div>

                <p className="text-gray-600 mb-3">
                  {dataset.description}
                </p>

                <div className="flex flex-wrap gap-4 text-sm text-gray-600 mb-3">
                  <div className="flex items-center gap-1.5">
                    <Database className="w-4 h-4" />
                    <span>{dataset.publisher}</span>
                  </div>
                  {dataset.issued && (
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-4 h-4" />
                    <span>Published: {typeof (dataset.issued as Date).getMonth === 'function' ? (dataset.issued as Date).toDateString() : dataset.issued as string}</span>
                  </div>
                  )}
                </div>

                <DatasetProfileBadge found={datasetProfile(dataset, profilesById)} onNavigateToProfile={onNavigateToProfile} />

                {(dataset.keyword as string[] || []).length > 0 && (
                <div className="flex items-start gap-2 mb-3">
                  <Tag className="w-4 h-4 mt-1" />
                  <div className="flex flex-wrap gap-2">
                    {(dataset.keyword as string[]).map(keyword => (
                      <span
                        key={keyword}
                        className="px-2 py-1 bg-gray-100 text-gray-700 rounded text-sm"
                      >
                        {keyword}
                      </span>
                    ))}
                  </div>
                </div>
                )}

                {pipelines.filter(p => dataset.shapeId && p.sourceShape === dataset.shapeId).length > 0 && (
                  <div className="mb-3">
                    <p className="text-sm text-gray-600 mb-2">Can be aligned to:</p>
                    <div className="flex flex-wrap gap-2">
                      {dataset.shapeId && pipelines
                        .filter(p => p.sourceShape === dataset.shapeId)
                        .map(pipeline => (
                          <button
                            key={pipeline.id}
                            onClick={() => onNavigateToProfile(pipeline.id as string)}
                            className="inline-flex items-center gap-1.5 px-2 py-1 bg-green-50 border border-green-200 rounded text-sm hover:bg-green-100 transition-colors"
                            title="View the target profile in Dataset Profiles"
                          >
                            <ShapesIcon className="w-3 h-3 text-green-700" />
                            <span className="text-green-700">{pipeline.id as string}</span>
                            <span className="text-gray-400">via</span>
                            <span className="text-gray-600">{pipeline.name}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {(dataset.distribution ?? []).length > 0 && (
                <div className="mb-3">
                  <p className="text-sm text-gray-600 mb-2">Distributions</p>
                  <DistributionList
                    distributions={dataset.distribution}
                    datasetProfileId={datasetProfile(dataset, profilesById)?.profile.id}
                    profilesById={profilesById}
                    onNavigateToProfile={onNavigateToProfile}
                  />
                </div>
                )}

                {dataset.dataspace && (
                  <div className="mb-3">
                    <p className="text-sm text-gray-600 mb-2">Offered in the data space</p>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                      <dt className="text-gray-500">Provider</dt>
                      <dd className="text-gray-900 break-all">{dataset.dataspace.participantId ?? 'unknown'}</dd>
                      <dt className="text-gray-500">Asset ID</dt>
                      <dd className="text-gray-900 break-all">{dataset.dataspace.assetId}</dd>
                      {dataset.dataspace.contentType && (
                        <>
                          <dt className="text-gray-500">Content type</dt>
                          <dd className="text-gray-900 break-all">{dataset.dataspace.contentType}</dd>
                        </>
                      )}
                      {dataset.dataspace.transferTypes.length > 0 && (
                        <>
                          <dt className="text-gray-500">Transfer</dt>
                          <dd className="text-gray-900 break-all">{dataset.dataspace.transferTypes.join(', ')}</dd>
                        </>
                      )}
                      <dt className="text-gray-500">Offers</dt>
                      <dd className="text-gray-900">{dataset.dataspace.offerIds.length}</dd>
                    </dl>
                  </div>
                )}

                <div className="mt-3 pt-3 border-t border-gray-100">
                  <span className="text-sm text-gray-500">
                    Source: {feeds.filter(feed => feed.id === dataset.feedId)[0]?.name}
                  </span>
                </div>
          </article>
        </div>
      )}
    />
  );
}
