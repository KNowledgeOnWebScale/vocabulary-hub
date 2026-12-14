import { useMemo, useState } from 'react';
import { AlignmentRegistryPanel, type ProfileOption } from './AlignmentRegistryPanel';
import { PipelineBrowser } from './PipelineBrowser';
import type { AlignmentRegistryState, NewAlignment } from '../util/alignmentRegistry';
import type { Pipeline, Profile } from '../util/types';

interface SemanticAlignmentsPageProps {
  registry: AlignmentRegistryState;
  /** The registry's pipelines: from the registry file and from this browser. */
  pipelines: Pipeline[];
  profiles: Profile[];
  onAddAlignment: (input: NewAlignment) => Promise<void>;
  /** Keeps an edit of a registry pipeline in this browser, or throws an Error that says what to fix. */
  onEditAlignment: (id: string, input: NewAlignment) => Promise<void>;
  /** Removes a pipeline that was added in this browser, or discards the edits of one that was edited in it. */
  onRemoveAlignment: (id: string) => void;
  onNavigateToProfile: (profileId: string) => void;
}

export function SemanticAlignmentsPage({
  registry,
  pipelines,
  profiles,
  onAddAlignment,
  onEditAlignment,
  onRemoveAlignment,
  onNavigateToProfile,
}: SemanticAlignmentsPageProps) {
  // The registry pipeline being edited in the panel's form.
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = pipelines.find(pipeline => pipeline.id === editingId);

  // Pipelines can align the profiles the hub knows (the profile registry's and the loaded catalogs'),
  // and the profiles the alignment registry already names.
  const profileOptions = useMemo<ProfileOption[]>(() => {
    const titles = new Map<string, string>();
    for (const profile of profiles) titles.set(profile.id, typeof profile.title === 'string' && profile.title ? profile.title : profile.id);
    for (const pipeline of pipelines) {
      if (!titles.has(pipeline.sourceProfile)) titles.set(pipeline.sourceProfile, pipeline.sourceProfileTitle || pipeline.sourceProfile);
      if (!titles.has(pipeline.targetProfile)) titles.set(pipeline.targetProfile, pipeline.targetProfileTitle || pipeline.targetProfile);
    }
    return [...titles].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title));
  }, [profiles, pipelines]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div>
        <AlignmentRegistryPanel
          registry={registry}
          profileOptions={profileOptions}
          onAddAlignment={onAddAlignment}
          editing={editing}
          onEditAlignment={onEditAlignment}
          onEndEdit={() => setEditingId(null)}
        />
      </div>

      <div className="lg:col-span-2">
        <PipelineBrowser
          pipelines={pipelines}
          profiles={profiles}
          onNavigateToProfile={onNavigateToProfile}
          onRemovePipeline={onRemoveAlignment}
          onEditPipeline={setEditingId}
        />
      </div>
    </div>
  );
}
