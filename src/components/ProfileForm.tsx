import { lazy, Suspense, useEffect, useId, useState, type FormEvent } from 'react';
import { Link, PencilLine, type LucideIcon } from 'lucide-react';
import {
  EDITOR_LANGUAGES,
  profileFormValues,
  VALIDATION_LANGUAGES,
  validationResources,
  type NewProfile,
  type ValidationLanguage,
  type ValidationSource,
} from '../util/profileRegistry';
import type { Profile } from '../util/types';
import type { EditorLanguage } from '../util/monacoEditor';

// The code editor and its language server are several megabytes: they load when a form first shows the
// field to enter a validation resource in.
const CodeEditor = lazy(() => import('./CodeEditor'));

interface ProfileFormProps {
  /** The registry profile to edit. Without one, the form defines a new profile. */
  profile?: Profile;
  /** Adds the profile, or keeps the edit of it, or throws an Error that says what to fix. */
  onSave: (input: NewProfile) => Promise<void>;
  onCancel: () => void;
}

const VALIDATION_SOURCES: Array<{ source: ValidationSource; label: string; description: string; icon: LucideIcon }> = [
  { source: 'text', label: 'Enter it here', description: 'The registry keeps it with the profile.', icon: PencilLine },
  { source: 'link', label: 'Link to a document', description: 'The URL of a document that holds it.', icon: Link },
];

/** Examples shown in the empty fields, per validation language. */
const PLACEHOLDERS: Record<ValidationLanguage, { link: string; text: string }> = {
  shacl: {
    link: 'e.g., https://example.org/profiles/traffic-observations/shapes.ttl',
    text: `@prefix sh:   <http://www.w3.org/ns/shacl#> .
@prefix sosa: <http://www.w3.org/ns/sosa/> .

<#ObservationShape> a sh:NodeShape ;
  sh:targetClass sosa:Observation ;
  sh:property [ sh:path sosa:hasSimpleResult ; sh:minCount 1 ] .`,
  },
  shex: {
    link: 'e.g., https://example.org/profiles/traffic-observations/schema.shex',
    text: `PREFIX sosa: <http://www.w3.org/ns/sosa/>

<#Observation> {
  sosa:hasSimpleResult . +
}`,
  },
  'json-schema': {
    link: 'e.g., https://example.org/profiles/traffic-counts/schema.json',
    text: `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["count"]
}`,
  },
};

const inputClassName = 'w-full px-3 py-2 border border-gray-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500';

const optionClassName = (selected: boolean) =>
  `flex items-start gap-3 p-3 border rounded-md cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-blue-500 ${
    selected ? 'border-blue-500 bg-blue-50' : 'border-gray-300 bg-white hover:border-gray-400'
  }`;

/**
 * The form to define a dataset profile, or to edit one: its name, IRI, description and validation resource.
 * The profile registry panel shows it for a new profile; a Dataset Profiles card shows it in place of its
 * details to edit its profile. An edit starts from the profile as the page lists it, and keeps its IRI.
 */
export function ProfileForm({ profile, onSave, onCancel }: ProfileFormProps) {
  // The values the form starts from: the profile's, or those of a new profile. Each edit mounts its own form.
  const [initial] = useState(() => (profile ? profileFormValues(profile) : undefined));
  const [name, setName] = useState(initial?.name ?? '');
  const [iri, setIri] = useState(initial?.iri ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  // Unset only in an edit, for a language the registry names but the hub does not know.
  const [language, setLanguage] = useState<ValidationLanguage | undefined>(initial ? initial.validation.language : 'shacl');
  const [source, setSource] = useState<ValidationSource>(initial?.validation.source ?? 'text');
  // Kept per source, so switching between entering and linking does not lose what was entered.
  const [artifacts, setArtifacts] = useState<Record<ValidationSource, string>>(() => ({
    text: initial?.validation.source === 'text' ? initial.validation.artifact : '',
    link: initial?.validation.source === 'link' ? initial.validation.artifact : '',
  }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The create form is the only one on the page and keeps plain ids; each card's edit form gets its own.
  const uid = useId();
  const fieldId = (field: string) => (profile ? `${uid}${field}` : field);

  const languageInfo = language ? VALIDATION_LANGUAGES[language] : undefined;
  const resourceName = languageInfo?.resource ?? 'validation resource';
  // The form edits a profile's first validation resource; an edit keeps the others as they are.
  const otherResources = profile ? Math.max(0, validationResources(profile).length - 1) : 0;

  // A linked validation resource is fetched, so that switching to "Enter it here" starts from its text.
  const linked = initial?.validation.source === 'link' ? initial.validation.artifact : undefined;
  useEffect(() => {
    if (!linked) return;
    let current = true;
    fetch(linked)
      .then((response) => (response.ok ? response.text() : undefined))
      .then((text) => {
        if (current && text !== undefined) setArtifacts((artifacts) => (artifacts.text ? artifacts : { ...artifacts, text }));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [linked]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onSave({ name, iri, description, validation: { language, source, artifact: artifacts[source] } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // A language the hub does not know: highlight its text as JSON when it parses as JSON, else as Turtle.
  const editorLanguage: EditorLanguage = language
    ? EDITOR_LANGUAGES[language]
    : /^\s*[[{]/.test(artifacts.text) ? 'json' : 'turtle';

  return (
    <form
      onSubmit={handleSubmit}
      aria-label={profile ? `Edit ${initial?.name || profile.id}` : 'New profile'}
      className="@container space-y-4"
    >
      {profile && (
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
            <PencilLine className="w-4 h-4 text-blue-600" aria-hidden="true" />
            Edit profile
          </h3>
          <p className="text-gray-600 text-sm mt-1">
            Your edit is kept in this browser and shown instead of the registry's version. Only what you change
            changes: the profile's other statements stay as they are.
          </p>
        </div>
      )}

      <div>
        <label htmlFor={fieldId('profileName')} className="block text-gray-700 mb-1.5">
          Name
        </label>
        <input
          id={fieldId('profileName')}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g., SOSA/SSN traffic observations"
          className={inputClassName}
          // An edit starts where the user asked for it: on the card, at its first field.
          autoFocus={!!profile}
          required
        />
      </div>

      <div>
        <label htmlFor={fieldId('profileIri')} className="block text-gray-700 mb-1.5">
          IRI {!profile && <span className="text-gray-500 text-sm">(optional)</span>}
        </label>
        <input
          id={fieldId('profileIri')}
          type="text"
          inputMode="url"
          value={iri}
          onChange={(e) => setIri(e.target.value)}
          placeholder="e.g., https://example.org/profiles/traffic-observations"
          aria-describedby={fieldId('profileIriHint')}
          className={`${inputClassName} read-only:bg-gray-100 read-only:text-gray-600`}
          readOnly={!!profile}
        />
        <p id={fieldId('profileIriHint')} className="text-gray-500 text-sm mt-1">
          {profile
            ? 'Catalogs link datasets to a profile by its IRI, so an edit keeps it.'
            : 'Catalogs link datasets to a profile by its IRI. Leave it empty and the hub makes a urn:uuid IRI.'}
        </p>
      </div>

      <div>
        <label htmlFor={fieldId('profileDescription')} className="block text-gray-700 mb-1.5">
          Description <span className="text-gray-500 text-sm">(optional)</span>
        </label>
        <textarea
          id={fieldId('profileDescription')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          className={inputClassName}
        />
      </div>

      <fieldset className="space-y-3">
        <legend className="block text-gray-700 mb-1.5">Validation resource</legend>
        {otherResources > 0 && (
          <p className="text-gray-500 text-sm">
            This edits the profile's first validation resource. Its {otherResources === 1 ? 'other one stays' : `${otherResources} others stay`} as{' '}
            {otherResources === 1 ? 'it is' : 'they are'}.
          </p>
        )}

        <div>
          <label htmlFor={fieldId('validationLanguage')} className="block text-gray-600 text-sm mb-1">
            Language
          </label>
          <select
            id={fieldId('validationLanguage')}
            value={language ?? ''}
            onChange={(e) => setLanguage((e.target.value || undefined) as ValidationLanguage | undefined)}
            className={inputClassName}
          >
            {initial && initial.validation.language === undefined && (
              <option value="">
                As the registry states it{initial.validation.standard ? `: ${initial.validation.standard}` : ''}
              </option>
            )}
            {(Object.keys(VALIDATION_LANGUAGES) as ValidationLanguage[]).map((option) => (
              <option key={option} value={option}>
                {VALIDATION_LANGUAGES[option].resource}
              </option>
            ))}
          </select>
        </div>

        <fieldset>
          <legend className="block text-gray-600 text-sm mb-1">Where it is</legend>
          {/* Side by side where the form is wide enough: in a card, not in the panel. */}
          <div className="grid gap-2 @lg:grid-cols-2">
            {VALIDATION_SOURCES.map(({ source: option, label, description: optionDescription, icon: Icon }) => (
              <label key={option} className={optionClassName(source === option)}>
                <input
                  type="radio"
                  name={fieldId('validationSource')}
                  value={option}
                  checked={source === option}
                  onChange={() => setSource(option)}
                  className="mt-1 accent-blue-600"
                />
                <Icon className="w-4 h-4 mt-1 flex-shrink-0 text-blue-600" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-gray-900">{label}</span>
                  <span className="block text-gray-500 text-sm">{optionDescription}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {source === 'link' ? (
          <div>
            <label htmlFor={fieldId('validationUrl')} className="block text-gray-600 text-sm mb-1">
              URL of the document that holds the {resourceName}
            </label>
            <input
              id={fieldId('validationUrl')}
              type="url"
              value={artifacts.link}
              onChange={(e) => setArtifacts({ ...artifacts, link: e.target.value })}
              placeholder={PLACEHOLDERS[language ?? 'shacl'].link}
              className={inputClassName}
              required
            />
          </div>
        ) : (
          <div>
            <p className="block text-gray-600 text-sm mb-1">
              {languageInfo ? `${languageInfo.resource} (${languageInfo.textFormat})` : 'Validation resource'}
            </p>
            <Suspense
              fallback={
                <p className="h-72 flex items-center justify-center rounded-md border border-gray-300 bg-white text-gray-500 text-sm">
                  Loading the editor…
                </p>
              }
            >
              <CodeEditor
                language={editorLanguage}
                value={artifacts.text}
                onChange={(text) => setArtifacts((current) => ({ ...current, text }))}
                placeholder={PLACEHOLDERS[language ?? 'shacl'].text}
                ariaLabel={languageInfo ? `${languageInfo.resource} (${languageInfo.textFormat})` : 'Validation resource'}
              />
            </Suspense>
          </div>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="text-red-700 text-sm break-words">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Checking…' : profile ? 'Save changes' : 'Add profile'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300 transition-colors"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
