import { useMemo, type ReactNode } from 'react';
import { AlertCircle, ArrowDown, ArrowRight, ChevronRight, Database, FileText, GitBranch, Loader, Shapes, type LucideIcon } from 'lucide-react';
import type { Dataset, Feed, Pipeline, Profile } from '../util/types';
import { assetOverview } from '../util/assetOverview';
import { catalogSourceKind } from './FeedManager';

type RegistryStatus = 'loading' | 'ready' | 'error';
export type HomeTarget = 'catalogs' | 'dataset-profiles' | 'semantic-alignments';

interface HomePageProps {
  feeds: Feed[];
  datasets: Dataset[];
  /** The profiles the hub knows: the profile registry's, then the catalogs'. */
  profiles: Profile[];
  pipelines: Pipeline[];
  profileRegistryStatus: RegistryStatus;
  alignmentRegistryStatus: RegistryStatus;
  onNavigate: (page: HomeTarget) => void;
}

/** How many formats the format list shows; the rest are summed up below it. */
const SHOWN_FORMATS = 8;

const count = (n: number) => n.toLocaleString('en-US');
const plural = (n: number, singular: string, pluralForm = `${singular}s`) => `${count(n)} ${n === 1 ? singular : pluralForm}`;

/** A share as a whole percentage; a share that rounds to 0 but is not 0 reads "<1%". */
function percent(part: number, whole: number): string {
  if (whole === 0) return '0%';
  const value = Math.round((part / whole) * 100);
  return value === 0 && part > 0 ? '<1%' : `${value}%`;
}

/**
 * The hub's home page: what the hub does, in a nutshell, and an overview of the assets it knows at this moment.
 * The overview follows the hub's state, so it changes while catalog sources and registries load.
 */
export function HomePage({ feeds, datasets, profiles, pipelines, profileRegistryStatus, alignmentRegistryStatus, onNavigate }: HomePageProps) {
  const overview = useMemo(() => assetOverview(feeds, datasets, profiles, pipelines), [feeds, datasets, profiles, pipelines]);
  const shownSources = feeds.length - overview.hiddenSources;

  return (
    <div className="space-y-8">
      <section aria-labelledby="home-nutshell" className="bg-white border border-gray-200 rounded-lg p-6 sm:p-8">
        <h2 id="home-nutshell" className="text-2xl font-semibold tracking-tight text-gray-900">Overview</h2>
        <p className="text-gray-700 mt-3 max-w-4xl">
          The Semantic Assets Hub is a component created as part of the deployEMDS demonstrator. It helps data space participants
          find datasets and make their data interoperable. It brings together three kinds of semantic assets:
        </p>

        <figure className="mt-6 rounded-xl border border-blue-100 bg-gradient-to-b from-blue-50 to-white px-4 py-8 sm:px-8">
          <ol
            aria-label="How the assets fit together"
            className="flex flex-col items-stretch gap-2 xl:flex-row xl:items-stretch xl:justify-center xl:gap-0"
          >
            <DiagramNode
              icon={FileText}
              title="Dataset"
              page="Catalogs"
              onOpen={() => onNavigate('catalogs')}
            >
              A data resource that a catalog describes, with its distributions.
            </DiagramNode>
            <DiagramEdge label="conforms to" detail="dct:conformsTo" />
            <DiagramNode
              icon={Shapes}
              title="Dataset profile A"
              page="Dataset Profiles"
              onOpen={() => onNavigate('dataset-profiles')}
            >
              What its data looks like: the vocabularies it uses and its validation resources.
            </DiagramNode>
            <DiagramEdge
              label="Alignment pipeline"
              detail="SPARQL or RML"
              icon={GitBranch}
              onOpen={() => onNavigate('semantic-alignments')}
            />
            <DiagramNode
              icon={Shapes}
              title="Dataset profile B"
              page="Dataset Profiles"
              onOpen={() => onNavigate('dataset-profiles')}
            >
              Another profile, such as the one an application expects.
            </DiagramNode>
          </ol>
          <figcaption className="mt-6 text-center text-gray-700 max-w-3xl mx-auto">
            A dataset conforms to a profile, and an alignment pipeline can turn data of one profile into data of another. So
            The Dataset Profiles page shows, for each profile, the datasets that conform to it and the pipelines that
            align from or to it.
          </figcaption>
        </figure>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-8">
          <BuildingBlock
            icon={Database}
            title="Catalogs"
            onOpen={() => onNavigate('catalogs')}
          >
            DCAT resources. The hub can reads DCAT catalogs, DCAT-AP feeds and data space catalogs.
          </BuildingBlock>
          <BuildingBlock
            icon={Shapes}
            title="Dataset Profiles"
            onOpen={() => onNavigate('dataset-profiles')}
          >
            What a dataset's data looks like: the vocabularies it uses and its validation resources, such as SHACL shapes,
            ShEx or JSON/XML Schemas. Datasets and distributions link to the profiles they conform to.
          </BuildingBlock>
          <BuildingBlock
            icon={GitBranch}
            title="Semantic Alignments"
            onOpen={() => onNavigate('semantic-alignments')}
          >
            Actionable pipelines that turn data of one dataset profile into data of another. 
            Transformations can be defined based on different mechanisms, for example, with SPARQL CONSTRUCT queries or with RML
            mapping rules.
          </BuildingBlock>
        </div>

        <aside role="note" aria-label="Disclaimer" className="mt-6 max-w-4xl rounded-r-md border-l-4 border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="mb-1 font-semibold">Disclaimer</p>
          This demonstrator runs in the browser. It reads the provided catalogs, and keeps created and edited
          profiles and pipelines, and the catalog sources you add, in the browser only. A proper implementation requires a backend to persist and manage these assets.
        </aside>
      </section>

      <section aria-labelledby="home-overview">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <h2 id="home-overview" className="text-2xl font-semibold tracking-tight text-gray-900">Available assets</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatTile
            icon={Database}
            label="Catalog sources"
            value={count(feeds.length)}
            onOpen={() => onNavigate('catalogs')}
          >
            <span className="block">{count(shownSources)} shown{overview.hiddenSources > 0 ? ` · ${count(overview.hiddenSources)} hidden` : ''}</span>
            {overview.loadingSources > 0 && <LoadingNote>{count(overview.loadingSources)} loading</LoadingNote>}
            {overview.failedSources > 0 && <ErrorNote>{count(overview.failedSources)} failed to load</ErrorNote>}
            {overview.waitingSources > 0 && (
              <span className="block">{count(overview.waitingSources)} {overview.waitingSources === 1 ? 'waits' : 'wait'} for an API key</span>
            )}
          </StatTile>
          <StatTile
            icon={FileText}
            label="Datasets"
            value={overview.datasets === 0 && overview.loadingSources > 0 ? '…' : count(overview.datasets)}
            onOpen={() => onNavigate('catalogs')}
          >
            <span className="block">Of the shown catalog sources</span>
            {overview.inDataspace > 0 && <span className="block">{count(overview.inDataspace)} offered through a data space</span>}
          </StatTile>
          <StatTile
            icon={Shapes}
            label="Dataset profiles"
            value={overview.profiles.total === 0 && profileRegistryStatus === 'loading' ? '…' : count(overview.profiles.total)}
            onOpen={() => onNavigate('dataset-profiles')}
          >
            <span className="block">
              {count(overview.profiles.registry)} in the profile registry · {count(overview.profiles.catalogs)} from catalogs
            </span>
            <BrowserNote added={overview.profiles.browser} edited={overview.profiles.edited} />
            <RegistryNote status={profileRegistryStatus} name="profile registry" />
          </StatTile>
          <StatTile
            icon={GitBranch}
            label="Alignment pipelines"
            value={overview.pipelines.total === 0 && alignmentRegistryStatus === 'loading' ? '…' : count(overview.pipelines.total)}
            onOpen={() => onNavigate('semantic-alignments')}
          >
            <span className="block">{count(overview.pipelines.sparql)} SPARQL-based · {count(overview.pipelines.rml)} RML-based</span>
            <BrowserNote added={overview.pipelines.browser} edited={overview.pipelines.edited} />
            <RegistryNote status={alignmentRegistryStatus} name="alignment registry" />
          </StatTile>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
          <Panel title="Datasets per catalog source">
            {overview.sources.length === 0 ? (
              <p className="text-sm text-gray-500">No catalog sources. Add one on the Catalogs page.</p>
            ) : (
              <SourceList sources={overview.sources} />
            )}
          </Panel>

          <Panel title={`Of the ${plural(overview.datasets, 'shown dataset')}`}>
            {overview.datasets === 0 ? (
              <p className="text-sm text-gray-500">No datasets shown yet.</p>
            ) : (
              <ul className="space-y-4">
                <ShareRow label="conform to a dataset profile the hub knows" part={overview.withKnownProfile} whole={overview.datasets} />
                <ShareRow label="can be aligned to another profile" part={overview.alignable} whole={overview.datasets} />
                <ShareRow label="have a distribution in an RDF format" part={overview.withRdfDistribution} whole={overview.datasets} />
                <ShareRow label="are offered through a data space" part={overview.inDataspace} whole={overview.datasets} />
              </ul>
            )}
          </Panel>

          <Panel title="Distribution formats">
            {overview.formats.length === 0 ? (
              <p className="text-sm text-gray-500">
                {overview.datasets === 0 ? 'No datasets shown yet.' : 'No distribution of the shown datasets states a format.'}
              </p>
            ) : (
              <>
                <ul className="space-y-3">
                  {overview.formats.slice(0, SHOWN_FORMATS).map((format) => (
                    <BarRow
                      key={format.name}
                      label={format.name}
                      figure={count(format.datasets)}
                      value={format.datasets}
                      max={overview.datasets}
                      title={`${format.name}: ${plural(format.datasets, 'shown dataset')} (${percent(format.datasets, overview.datasets)}) have a distribution in this format`}
                    />
                  ))}
                </ul>
                <p className="text-xs text-gray-500 mt-4">
                  Datasets with a distribution in each format, out of the {plural(overview.datasets, 'shown dataset')}; a dataset can
                  have several formats.
                  {overview.formats.length > SHOWN_FORMATS && ` ${plural(overview.formats.length - SHOWN_FORMATS, 'more format')} not listed.`}
                  {overview.withoutFormat > 0 && ` ${plural(overview.withoutFormat, 'dataset')} state no format.`}
                </p>
              </>
            )}
          </Panel>
        </div>
      </section>
    </div>
  );
}

function BuildingBlock({ icon: Icon, title, onOpen, children }: { icon: LucideIcon; title: string; onOpen: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-col p-4 border border-gray-200 rounded-lg bg-gray-50">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
        <Icon className="w-5 h-5 text-blue-600" aria-hidden="true" />
        {title}
      </h3>
      <p className="text-gray-600 text-sm mt-2 flex-1">{children}</p>
      <button
        type="button"
        onClick={onOpen}
        className="self-start mt-3 inline-flex items-center gap-1 px-2 py-1 -mx-2 text-sm text-blue-600 rounded hover:bg-blue-100 transition-colors"
      >
        Open {title}
        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** A kind of asset in the relationship diagram: a card that opens the page that lists it. */
function DiagramNode({ icon: Icon, title, page, onOpen, children }: { icon: LucideIcon; title: string; page: string; onOpen: () => void; children: ReactNode }) {
  return (
    <li className="flex xl:w-56 xl:flex-shrink-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-start gap-4 p-5 text-left bg-white border-2 border-blue-200 rounded-xl shadow-sm hover:border-blue-400 hover:shadow-md transition-all xl:flex-col xl:items-center xl:text-center"
      >
        <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
        <span className="flex flex-1 flex-col xl:items-center">
          <span className="text-lg font-semibold text-gray-900">{title}</span>
          <span className="mt-1 text-sm text-gray-600">{children}</span>
          <span className="mt-auto pt-3 inline-flex items-center gap-1 text-sm text-blue-600">
            {page}
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * A relation in the relationship diagram: a labeled arrow, pointing right on wide screens and down on narrow ones.
 * With `onOpen`, the label is a button that opens the page that lists the relation, as for alignment pipelines.
 */
function DiagramEdge({ label, detail, icon: Icon, onOpen }: { label: string; detail: string; icon?: LucideIcon; onOpen?: () => void }) {
  const text = (
    <>
      {Icon && <Icon className="h-4 w-4 text-blue-600" aria-hidden="true" />}
      {label}
    </>
  );
  return (
    <li className="flex items-center gap-3 self-center py-1 xl:min-w-40 xl:flex-1 xl:flex-col xl:gap-0 xl:px-3">
      <ArrowDown className="h-7 w-7 flex-shrink-0 text-blue-400 xl:hidden" aria-hidden="true" />
      <span className="flex flex-col xl:w-full xl:items-center">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className="self-start xl:self-center inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-blue-300 bg-white px-3 py-1 font-medium text-gray-900 shadow-sm hover:border-blue-500 hover:bg-blue-50 transition-colors"
          >
            {text}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-gray-900">{text}</span>
        )}
        <span className="hidden xl:flex w-full items-center my-2" aria-hidden="true">
          <span className="h-0.5 flex-1 rounded bg-blue-300" />
          <ChevronRight className="-ml-2.5 h-6 w-6 text-blue-400" />
        </span>
        <span className="mt-1 xl:mt-0 text-xs text-gray-500">{detail}</span>
      </span>
    </li>
  );
}

function StatTile({ icon: Icon, label, value, onOpen, children }: { icon: LucideIcon; label: string; value: string; onOpen: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex flex-col justify-start text-left p-5 bg-white border border-gray-200 rounded-lg hover:border-blue-300 hover:shadow-md transition-all"
    >
      <span className="flex items-center gap-2 text-sm text-gray-600">
        <Icon className="w-4 h-4 text-blue-600" aria-hidden="true" />
        {label}
      </span>
      <span className="block mt-2 text-3xl font-semibold text-gray-900">{value}</span>
      <span className="block mt-2 space-y-0.5 text-sm text-gray-600">{children}</span>
    </button>
  );
}

function LoadingNote({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-gray-600">
      <Loader className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
      {children}
    </span>
  );
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-red-700">
      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
      {children}
    </span>
  );
}

/** What this browser added to a registry and edited in it, if anything. */
function BrowserNote({ added, edited }: { added: number; edited: number }) {
  const parts = [added > 0 && `${count(added)} added`, edited > 0 && `${count(edited)} edited`].filter(Boolean);
  return parts.length ? <span className="block">{parts.join(' · ')} in this browser</span> : null;
}

function RegistryNote({ status, name }: { status: RegistryStatus; name: string }) {
  if (status === 'loading') return <LoadingNote>The {name} is loading</LoadingNote>;
  if (status === 'error') return <ErrorNote>The {name} could not be loaded</ErrorNote>;
  return null;
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="bg-white border border-gray-200 rounded-lg p-5">
      <h3 className="text-lg font-semibold text-gray-900 mb-4">{title}</h3>
      {children}
    </div>
  );
}

/** The catalog sources with their datasets, in the order of the Catalogs page; the bars compare their numbers of datasets. */
function SourceList({ sources }: { sources: Array<{ feed: Feed; datasets: number }> }) {
  const max = Math.max(...sources.map((source) => source.datasets));
  return (
    <ul className="space-y-3">
      {sources.map(({ feed, datasets }) => {
        const { label, icon: Icon } = catalogSourceKind(feed);
        return (
          <li key={feed.id} title={`${feed.name}: ${plural(datasets, 'dataset')}${feed.active ? '' : ' (hidden)'}`}>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <Icon className="w-4 h-4 flex-shrink-0 text-blue-600" aria-hidden="true" />
              <span className={`truncate ${feed.active ? 'text-gray-900' : 'text-gray-500'}`}>{feed.name}</span>
              <span className="ml-auto pl-2 font-medium text-gray-900 tabular-nums">{count(datasets)}</span>
            </div>
            <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-gray-500 mt-0.5 mb-1">
              <span>{label}</span>
              {!feed.active && <span>· hidden</span>}
              {feed.loading && (
                <span className="inline-flex items-center gap-1">
                  · <Loader className="w-3 h-3 animate-spin" aria-hidden="true" /> loading
                </span>
              )}
              {feed.error && (
                <span className="inline-flex items-center gap-1 text-red-700">
                  · <AlertCircle className="w-3 h-3" aria-hidden="true" /> failed to load
                </span>
              )}
            </p>
            <Bar value={datasets} max={max} muted={!feed.active} />
          </li>
        );
      })}
    </ul>
  );
}

/** A share of the shown datasets: a label, the figures and a bar against the whole. */
function ShareRow({ label, part, whole }: { label: string; part: number; whole: number }) {
  return (
    <li title={`${count(part)} of ${plural(whole, 'shown dataset')} (${percent(part, whole)}) ${label}`}>
      <div className="flex items-baseline justify-between gap-3 text-sm mb-1">
        <span className="text-gray-700">{label}</span>
        <span className="whitespace-nowrap font-medium text-gray-900 tabular-nums">
          {count(part)} <span className="font-normal text-gray-500">· {percent(part, whole)}</span>
        </span>
      </div>
      <Bar value={part} max={whole} />
    </li>
  );
}

function BarRow({ label, figure, value, max, title }: { label: string; figure: string; value: number; max: number; title: string }) {
  return (
    <li title={title}>
      <div className="flex items-baseline justify-between gap-3 text-sm mb-1">
        <span className="truncate text-gray-700">{label}</span>
        <span className="font-medium text-gray-900 tabular-nums">{figure}</span>
      </div>
      <Bar value={value} max={max} />
    </li>
  );
}

/** A thin bar of one hue on a lighter track of the same hue; gray for a hidden source. The figures beside it carry the numbers. */
function Bar({ value, max, muted = false }: { value: number; max: number; muted?: boolean }) {
  const share = max > 0 ? Math.min(value / max, 1) : 0;
  return (
    <div aria-hidden="true" className={`h-2 rounded ${muted ? 'bg-gray-100' : 'bg-blue-100'}`}>
      {value > 0 && (
        <div
          className={`h-2 rounded ${muted ? 'bg-gray-400' : 'bg-blue-600'}`}
          // A small but non-zero value keeps a visible bar.
          style={{ width: `max(0.5rem, ${share * 100}%)` }}
        />
      )}
    </div>
  );
}
