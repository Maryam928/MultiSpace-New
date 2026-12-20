import { GitBranch, Tag, Globe, ExternalLink } from 'lucide-react';
import Badge from '../../../components/ui/Badge';
import { versionsFor } from '../../../data/sampleData';
import { formatRelative } from '../../../utils/format';
import { cn } from '../../../utils/cn';

const LANG_TONE = {
  JavaScript: 'peach',
  Python: 'sky',
  TypeScript: 'sky',
  Java: 'rose',
  Rust: 'peach',
  Go: 'sky',
  'C++': 'violet',
};

/**
 * Selectable card for a code project in the Code Vault sidebar list.
 * Supports both real Supabase projects and legacy sample data.
 */
export default function ProjectCard({ project, active, onSelect, versionsCount, latestVersion }) {
  // If versions count / latestVersion passed directly or in project, use them;
  // otherwise fallback to sampleData helper
  const sampleVersions = versionsFor(project.id);
  const count =
    versionsCount !== undefined
      ? versionsCount
      : project.versions?.length !== undefined
      ? project.versions.length
      : sampleVersions.length;

  const latest =
    latestVersion ||
    project.latest_version ||
    project.versions?.[0] ||
    sampleVersions[0] ||
    null;

  const projectName = project.project_name || project.name || 'Untitled Project';

  return (
    <button
      type="button"
      onClick={() => onSelect(project)}
      aria-pressed={active}
      className={cn(
        'w-full rounded-2xl border p-4 text-start transition-all',
        active
          ? 'border-brand-400 bg-brand-50 shadow-soft ring-4 ring-brand-500/10 dark:border-brand-500/50 dark:bg-brand-500/10'
          : 'border-ink-200/70 bg-white hover:border-brand-200 hover:shadow-soft dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/30',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate font-semibold text-ink-900 dark:text-white">
          {projectName}
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          {project.repo_url && (
            <span title="Linked to GitHub">
              <Globe className="size-3.5 text-sky-500" />
            </span>
          )}
          {project.language && (
            <Badge tone={LANG_TONE[project.language] || 'neutral'}>
              {project.language}
            </Badge>
          )}
        </div>
      </div>

      <p className="mt-1 line-clamp-2 text-xs text-ink-500 dark:text-ink-400">
        {project.description || 'No description provided.'}
      </p>

      <div className="mt-3 flex items-center justify-between text-xs text-ink-500 dark:text-ink-400">
        <span className="inline-flex items-center gap-1">
          <GitBranch className="size-3.5 text-brand-500" />
          {/* null: not known yet, so no number rather than a wrong zero */}
          {count === null ? '…' : `${count} ${count === 1 ? 'version' : 'versions'}`}
        </span>

        {latest && (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-600 dark:text-ink-300">
            <Tag className="size-3 text-ink-400" />
            {latest.version_label || latest.version_name}
            {latest.created_at && (
              <span className="text-ink-400 font-sans">
                · {formatRelative(latest.created_at)}
              </span>
            )}
          </span>
        )}
      </div>
    </button>
  );
}
