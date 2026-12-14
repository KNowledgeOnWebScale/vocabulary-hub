import { useState } from 'react';
import { Download, FileCode, Plus, Shapes } from 'lucide-react';
import { profileRegistryDownloadText, type NewProfile, type ProfileRegistryState } from '../util/profileRegistry';
import { ProfileForm } from './ProfileForm';

interface ProfileRegistryPanelProps {
  registry: ProfileRegistryState;
  /** Adds the profile to the registry, or throws an Error that says what to fix. */
  onAddProfile: (input: NewProfile) => Promise<void>;
}

function downloadRegistry(registry: ProfileRegistryState) {
  const url = URL.createObjectURL(new Blob([profileRegistryDownloadText(registry)], { type: 'text/turtle' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'profiles.ttl';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ProfileRegistryPanel({ registry, onAddProfile }: ProfileRegistryPanelProps) {
  const [showForm, setShowForm] = useState(false);
  // The form mounts when it is first shown, and stays when hidden, so that Cancel keeps the draft. A saved
  // profile gives the next one an empty form. Profiles are edited in their card on the page, not here.
  const [formShown, setFormShown] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const inFile = new Set(registry.fileProfiles.map((profile) => profile.id));
  const browserCount = registry.browserProfiles.filter((profile) => !inFile.has(profile.id)).length;
  const editedCount = registry.browserProfiles.length - browserCount;
  const fileCount = registry.fileProfiles.length;

  const addProfile = async (input: NewProfile) => {
    await onAddProfile(input);
    setShowForm(false);
    setFormKey((key) => key + 1);
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200">
      <div className="p-6 border-b border-gray-200">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shapes className="w-5 h-5 text-blue-600" />
            <h2 className="text-gray-900">Profile registry</h2>
          </div>
          <button
            onClick={() => {
              setShowForm(!showForm);
              setFormShown(true);
            }}
            aria-expanded={showForm}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            New profile
          </button>
        </div>
      </div>

      {formShown && (
        <div hidden={!showForm} className="p-6 bg-gray-50 border-b border-gray-200">
          <ProfileForm key={formKey} onSave={addProfile} onCancel={() => setShowForm(false)} />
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
            <h3 className="text-gray-900 min-w-0 break-words">{registry.title ?? 'Profile registry'}</h3>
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
              : `${fileCount} ${fileCount === 1 ? 'profile' : 'profiles'} in the registry file`}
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
          Profiles you add or edit are kept in this browser only. Download the registry to keep them, or to replace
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
