import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Braces, Download, FileCode, GitBranch, PencilLine, Plus, Workflow, type LucideIcon } from 'lucide-react';
import { alignmentFormValues, registryDownloadText, type AlignmentRegistryState, type NewAlignment } from '../util/alignmentRegistry';
import type { EditorLanguage } from '../util/monacoEditor';
import type { AlignmentKind, MappingSyntax, Pipeline } from '../util/types';

// The code editor and its language server are several megabytes: they load when the form is first shown.
const CodeEditor = lazy(() => import('./CodeEditor'));

/** A dataset profile that a pipeline can align from or to. */
export interface ProfileOption {
  id: string;
  title: string;
}

interface AlignmentRegistryPanelProps {
  registry: AlignmentRegistryState;
  profileOptions: ProfileOption[];
  /** Adds the pipeline to the registry, or throws an Error that says what to fix. */
  onAddAlignment: (input: NewAlignment) => Promise<void>;
  /** The registry pipeline to edit in the form, if any. */
  editing?: Pipeline;
  /** Keeps the edit of a pipeline in this browser, or throws an Error that says what to fix. */
  onEditAlignment: (id: string, input: NewAlignment) => Promise<void>;
  /** Called when the form stops editing: saved, cancelled, or switched to a new pipeline. */
  onEndEdit: () => void;
}

const ALIGNMENT_KINDS: Array<{
  kind: AlignmentKind;
  label: string;
  description: string;
  icon: LucideIcon;
}> = [
  {
    kind: 'sparql',
    label: 'SPARQL-based',
    description: 'A CONSTRUCT query over source data in RDF.',
    icon: Braces,
  },
  {
    kind: 'rml',
    label: 'RML-based',
    description: 'An RML mapping, in Turtle or in YARRRML, for example from JSON or CSV data.',
    icon: Workflow,
  },
];

/** What the editor holds: the query of a SPARQL-based pipeline, or the mapping of an RML-based one, per syntax. */
type ArtifactSlot = 'sparql' | MappingSyntax;

const EMPTY_ARTIFACTS: Record<ArtifactSlot, string> = { sparql: '', turtle: '', yarrrml: '' };

const ARTIFACT_EDITORS: Record<ArtifactSlot, {
  label: string;
  /** The language of the query or mapping, in the editor. */
  editorLanguage: EditorLanguage;
  placeholder: string;
}> = {
  sparql: {
    label: 'SPARQL CONSTRUCT query',
    editorLanguage: 'sparql',
    placeholder: `PREFIX sosa: <http://www.w3.org/ns/sosa/>

CONSTRUCT {
  ?observation a sosa:Observation .
}
WHERE {
  ...
}`,
  },
  turtle: {
    label: 'RML mapping (Turtle)',
    editorLanguage: 'turtle',
    placeholder: `@prefix rml: <http://w3id.org/rml/> .

<#TriplesMap> a rml:TriplesMap ;
  rml:logicalSource [ ... ] ;
  rml:subjectMap [ ... ] ;
  rml:predicateObjectMap [ ... ] .`,
  },
  yarrrml: {
    label: 'RML mapping (YARRRML)',
    editorLanguage: 'yaml',
    placeholder: `prefixes:
  sosa: http://www.w3.org/ns/sosa/

mappings:
  observation:
    sources:
      - [data.json~jsonpath, '$.observations[*]']
    s: http://example.org/observation/$(id)
    po:
      - [a, sosa:Observation]
      - [sosa:hasSimpleResult, $(value)]`,
  },
};

const MAPPING_SYNTAXES: Array<{ syntax: MappingSyntax; label: string; description: string }> = [
  { syntax: 'turtle', label: 'RML (Turtle)', description: "RML's own syntax." },
  { syntax: 'yarrrml', label: 'YARRRML (YAML)', description: 'A YAML syntax for RML; the hub converts it to RML to check it.' },
];

const inputClassName = 'w-full px-3 py-2 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500';

const optionClassName = (selected: boolean) =>
  `flex items-start gap-3 p-3 border rounded-md cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-blue-500 ${
    selected ? 'border-blue-500 bg-blue-50' : 'border-gray-300 bg-white hover:border-gray-400'
  }`;

function downloadRegistry(registry: AlignmentRegistryState) {
  const url = URL.createObjectURL(new Blob([registryDownloadText(registry)], { type: 'text/turtle' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'alignments.ttl';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function AlignmentRegistryPanel({ registry, profileOptions, onAddAlignment, editing, onEditAlignment, onEndEdit }: AlignmentRegistryPanelProps) {
  const [showForm, setShowForm] = useState(false);
  const [kind, setKind] = useState<AlignmentKind>('sparql');
  const [name, setName] = useState('');
  const [sourceProfile, setSourceProfile] = useState('');
  const [targetProfile, setTargetProfile] = useState('');
  const [keywords, setKeywords] = useState('');
  const [mappingSyntax, setMappingSyntax] = useState<MappingSyntax>('turtle');
  // Kept per kind and syntax, so switching between SPARQL, RML and YARRRML does not lose what was typed.
  const [artifacts, setArtifacts] = useState<Record<ArtifactSlot, string>>(EMPTY_ARTIFACTS);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  const slot: ArtifactSlot = kind === 'sparql' ? 'sparql' : mappingSyntax;
  const artifactEditor = ARTIFACT_EDITORS[slot];
  const noProfiles = profileOptions.length === 0;

  const inFile = new Set(registry.filePipelines.map((pipeline) => pipeline.id));
  const browserCount = registry.browserPipelines.filter((pipeline) => !inFile.has(pipeline.id)).length;
  const editedCount = registry.browserPipelines.length - browserCount;
  const fileCount = registry.filePipelines.length;

  const resetForm = () => {
    setKind('sparql');
    setName('');
    setSourceProfile('');
    setTargetProfile('');
    setKeywords('');
    setMappingSyntax('turtle');
    setArtifacts(EMPTY_ARTIFACTS);
    setError(null);
  };

  // Editing a pipeline fills the form with it.
  const editingId = editing?.id;
  useEffect(() => {
    if (!editing) return;
    const values = alignmentFormValues(editing);
    setKind(values.kind);
    setName(values.name);
    setSourceProfile(values.sourceProfile.id);
    setTargetProfile(values.targetProfile.id);
    setKeywords(values.keywords.join(', '));
    const syntax = values.mappingSyntax ?? 'turtle';
    setMappingSyntax(syntax);
    setArtifacts({ ...EMPTY_ARTIFACTS, [values.kind === 'sparql' ? 'sparql' : syntax]: values.artifact });
    setError(null);
    setShowForm(true);
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    // Only another pipeline to edit refills the form: the pipeline's own updates while it is edited do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  const closeForm = () => {
    setShowForm(false);
    setError(null);
    if (editing) {
      resetForm();
      onEndEdit();
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const titleOf = (id: string) => profileOptions.find((option) => option.id === id)?.title;
    try {
      const input: NewAlignment = {
        kind,
        name,
        sourceProfile: { id: sourceProfile, title: titleOf(sourceProfile) },
        targetProfile: { id: targetProfile, title: titleOf(targetProfile) },
        keywords: [...new Set(keywords.split(',').map((keyword) => keyword.trim()).filter(Boolean))],
        artifact: artifacts[slot],
        ...(kind === 'rml' ? { mappingSyntax } : {}),
      };
      if (editing) await onEditAlignment(editing.id, input);
      else await onAddAlignment(input);
      resetForm();
      setShowForm(false);
      if (editing) onEndEdit();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const profileSelect = (id: string, label: string, value: string, onChange: (value: string) => void) => (
    <div>
      <label htmlFor={id} className="block text-gray-700 mb-1.5">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClassName} required disabled={noProfiles}>
        <option value="">Select a dataset profile…</option>
        {profileOptions.map((option) => (
          <option key={option.id} value={option.id}>
            {option.title}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200">
      <div className="p-6 border-b border-gray-200">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-blue-600" />
            <h2 className="text-gray-900">Alignment registry</h2>
          </div>
          <button
            onClick={() => {
              // While a pipeline is edited, the button switches the form to a new pipeline.
              if (editing) {
                resetForm();
                onEndEdit();
                setShowForm(true);
              } else setShowForm(!showForm);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            New pipeline
          </button>
        </div>
      </div>

      {showForm && (
        <div ref={formRef} className="p-6 bg-gray-50 border-b border-gray-200 scroll-mt-4">
          {editing && (
            <div className="mb-4">
              <h3 className="flex items-center gap-2 text-gray-900">
                <PencilLine className="w-4 h-4 text-blue-600" aria-hidden="true" />
                Edit pipeline
              </h3>
              <p className="text-gray-600 text-sm mt-1">
                Your edit is kept in this browser and shown instead of the registry's version. Only what you change
                changes: the pipeline's other statements stay as they are.
              </p>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <fieldset>
              <legend className="block text-gray-700 mb-1.5">Pipeline type</legend>
              {editing && <p className="text-gray-500 text-sm mb-1.5">An edit keeps the pipeline's type.</p>}
              <div className="space-y-2">
                {ALIGNMENT_KINDS.filter(({ kind: option }) => !editing || option === kind).map(({ kind: option, label, description, icon: Icon }) => (
                  <label key={option} className={optionClassName(kind === option)}>
                    <input
                      type="radio"
                      name="alignmentKind"
                      value={option}
                      checked={kind === option}
                      onChange={() => setKind(option)}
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

            <div>
              <label htmlFor="alignmentName" className="block text-gray-700 mb-1.5">
                Name
              </label>
              <input
                id="alignmentName"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Telraam traffic counts to SOSA/SSN"
                className={inputClassName}
                required
              />
            </div>

            {noProfiles && (
              <p className="text-amber-700 text-sm">
                No dataset profiles to choose from yet. Define one on the Dataset Profiles page, or add a catalog on the
                Catalogs page: the profiles of its datasets appear here.
              </p>
            )}
            {profileSelect('alignmentSource', 'Source dataset profile', sourceProfile, setSourceProfile)}
            {profileSelect('alignmentTarget', 'Target dataset profile', targetProfile, setTargetProfile)}

            <div>
              <label htmlFor="alignmentKeywords" className="block text-gray-700 mb-1.5">
                Keywords <span className="text-gray-500 text-sm">(optional, comma-separated)</span>
              </label>
              <input
                id="alignmentKeywords"
                type="text"
                value={keywords}
                onChange={(e) => setKeywords(e.target.value)}
                placeholder="e.g., mobility, traffic"
                className={inputClassName}
              />
            </div>

            {kind === 'rml' && (
              <fieldset>
                <legend className="block text-gray-700 mb-1.5">Mapping syntax</legend>
                <div className="space-y-2">
                  {MAPPING_SYNTAXES.map(({ syntax, label, description }) => (
                    <label key={syntax} className={optionClassName(mappingSyntax === syntax)}>
                      <input
                        type="radio"
                        name="mappingSyntax"
                        value={syntax}
                        checked={mappingSyntax === syntax}
                        onChange={() => setMappingSyntax(syntax)}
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
            )}

            <div>
              <p className="block text-gray-700 mb-1.5">{artifactEditor.label}</p>
              <Suspense
                fallback={
                  <p className="h-72 flex items-center justify-center rounded-md border border-gray-300 bg-white text-gray-500 text-sm">
                    Loading the editor…
                  </p>
                }
              >
                {/* One editor for every kind and syntax: it shows the text of each, in its language. */}
                <CodeEditor
                  language={artifactEditor.editorLanguage}
                  value={artifacts[slot]}
                  onChange={(text) => setArtifacts((current) => ({ ...current, [slot]: text }))}
                  placeholder={artifactEditor.placeholder}
                  ariaLabel={artifactEditor.label}
                />
              </Suspense>
            </div>

            {error && (
              <p role="alert" className="text-red-700 text-sm break-words">
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving || noProfiles}
                className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? 'Checking…' : editing ? 'Save changes' : 'Add pipeline'}
              </button>
              <button
                type="button"
                onClick={closeForm}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300 transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="p-6 space-y-4">
        <div
          className={`p-4 border rounded-lg ${
            registry.status === 'error' ? 'border-red-200 bg-red-50' : 'border-blue-200 bg-blue-50'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <FileCode className="w-4 h-4 mt-1 flex-shrink-0 text-blue-600" aria-hidden="true" />
            <h3 className="text-gray-900 min-w-0 break-words">{registry.title ?? 'Alignment registry'}</h3>
          </div>
          <a
            href={registry.fileUrl}
            target="_blank"
            rel="noreferrer"
            className="block text-blue-700 text-sm truncate mt-1 hover:underline"
            title={registry.fileUrl}
          >
            {registry.fileUrl}
          </a>
          <p className="text-gray-600 text-sm mt-2">
            {registry.status === 'loading'
              ? 'Loading the registry file…'
              : registry.status === 'error'
              ? 'The registry file could not be loaded.'
              : `${fileCount} ${fileCount === 1 ? 'pipeline' : 'pipelines'} in the registry file`}
          </p>
          {registry.error && (
            <p role="alert" className="text-red-700 text-sm mt-1 break-words">
              {registry.error}
            </p>
          )}
          <p className="text-gray-600 text-sm">
            {browserCount} added in this browser{editedCount > 0 ? ` · ${editedCount} edited in this browser` : ''}
          </p>
        </div>

        <p className="text-gray-500 text-sm">
          Pipelines you add or edit are kept in this browser only. Download the registry to keep them, or to replace
          the registry file in the repository with it.
        </p>

        <button
          type="button"
          onClick={() => downloadRegistry(registry)}
          disabled={registry.status === 'loading'}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Download className="w-4 h-4" />
          Download registry
        </button>
      </div>
    </div>
  );
}
