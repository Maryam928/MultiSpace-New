import { useState } from 'react';
import { Archive, Check, Code, Copy, Download, RotateCcw, CheckCircle2, Calendar, Sparkles, Tag, Trash2 } from 'lucide-react';
import Badge from '../../../components/ui/Badge';
import Button from '../../../components/ui/Button';
import { formatBytes, formatRelative, formatShortDate } from '../../../utils/format';
import { cn } from '../../../utils/cn';
import { getSignedVersionDownloadUrl } from '../../../services/codeVault.service';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';

/** Copies code snippet text to the clipboard */
function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard access blocked */
    }
  }
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={copied ? Check : Copy}
      onClick={copy}
      className="text-ink-300 hover:bg-white/10 hover:text-white text-xs h-7"
    >
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

/**
 * Beautiful, interactive timeline displaying all versions for a code project.
 * Supports:
 *  - Prominent current active version badge.
 *  - Latest upload badge.
 *  - Secure signed ZIP download for any version.
 *  - "Mark as Current" action to restore any historical version without data loss.
 *  - Code snippet preview and copy.
 */
export default function VersionTimeline({
  versions = [],
  projectName = '',
  currentVersionId = null,
  onMarkCurrent,
  onDelete,
  canDelete = () => true,
}) {
  const { t, lang } = useT();
  const { toast } = useToast();
  const [downloadingId, setDownloadingId] = useState(null);
  const [restoringId, setRestoringId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const handleDelete = async (v) => {
    if (!onDelete) return;
    setDeletingId(v.id);
    try {
      await onDelete(v);
    } finally {
      setDeletingId(null);
      setConfirmId(null);
    }
  };

  const handleDownload = async (v) => {
    if (!v.storage_path) {
      toast({
        title: t('ui.demo_version'),
        description: t('ui.this_sample_version_does_not_have_a_real_storage'),
        type: 'info',
      });
      return;
    }

    setDownloadingId(v.id);
    try {
      const fileName = `${projectName || 'project'}-${v.version_label || v.version_name || 'archive'}.zip`;
      const { signedUrl, error } = await getSignedVersionDownloadUrl(v.storage_path, {
        fileName,
      });

      if (error || !signedUrl) {
        toast({
          title: t('ui.download_failed'),
          description: error?.message || 'Could not create signed download URL.',
          type: 'error',
        });
        return;
      }

      const a = document.createElement('a');
      a.href = signedUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      toast({
        title: t('ui.download_started'),
        description: fileName,
        type: 'success',
      });
    } catch (err) {
      toast({
        title: t('ui.download_error'),
        description: err.message || 'Failed to download version.',
        type: 'error',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleSetCurrent = async (v) => {
    if (!onMarkCurrent) return;
    setRestoringId(v.id);
    try {
      await onMarkCurrent(v.id);
    } finally {
      setRestoringId(null);
    }
  };

  if (!versions.length) {
    return (
      <div className="py-6 text-center text-sm text-ink-500 dark:text-ink-400">
        {t('ui.no_recorded_versions_in_this_project_yet')}
      </div>
    );
  }

  return (
    <ol className="relative space-y-8 border-s-2 border-brand-200 ps-7 dark:border-brand-500/20">
      {versions.map((v, i) => {
        const isCurrent =
          currentVersionId === v.id ||
          (v.is_current && !currentVersionId) ||
          (!currentVersionId && i === 0 && !versions.some((ver) => ver.is_current));
        const isLatestUpload = i === 0;
        const versionLabel = v.version_label || v.version_name || `v${versions.length - i}.0`;
        const notes = v.changelog || v.version_notes || 'No release notes recorded for this version.';
        const size = v.file_size !== undefined ? v.file_size : v.size_bytes || 0;
        const isDownloading = downloadingId === v.id;
        const isRestoring = restoringId === v.id;

        return (
          <li key={v.id} className="relative group">
            {/* Timeline Node Icon */}
            <span
              className={cn(
                'absolute -start-[38px] top-1 grid size-5 place-items-center rounded-full ring-4 ring-white dark:ring-ink-900 transition-all',
                isCurrent
                  ? 'bg-mint-500 shadow-sm ring-mint-100 dark:ring-mint-950/60'
                  : isLatestUpload
                  ? 'bg-brand-500 ring-brand-100 dark:ring-brand-950/60'
                  : 'bg-ink-300 dark:bg-ink-700',
              )}
            >
              {isCurrent ? (
                <Check className="size-3 text-white stroke-[3]" />
              ) : isLatestUpload ? (
                <Sparkles className="size-2.5 text-white" />
              ) : (
                <span className="size-1.5 rounded-full bg-white dark:bg-ink-900" />
              )}
            </span>

            {/* Version Card Box */}
            <div
              className={cn(
                'rounded-2xl border p-5 transition-all',
                isCurrent
                  ? 'border-mint-300 bg-mint-50/20 shadow-soft ring-2 ring-mint-500/10 dark:border-mint-500/40 dark:bg-mint-950/10'
                  : 'border-ink-200/80 bg-white hover:border-brand-200 dark:border-ink-800 dark:bg-ink-900/70',
              )}
            >
              {/* Header row */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-mono text-base font-bold text-ink-900 dark:text-white">
                    {versionLabel}
                  </h4>

                  {isCurrent && (
                    <Badge tone="mint" icon={CheckCircle2} className="text-xs font-semibold">
                      {t('ui.current_active')}
                    </Badge>
                  )}

                  {isLatestUpload && (
                    <Badge tone="brand" className="text-xs">
                      {t('ui.latest_upload')}
                    </Badge>
                  )}

                  <span className="inline-flex items-center gap-1 text-xs text-ink-400">
                    <Calendar className="size-3" />
                    {formatShortDate(v.created_at)} ({formatRelative(v.created_at)})
                  </span>
                </div>

                {/* Right actions */}
                <div className="flex flex-wrap items-center gap-2">
                  {!isCurrent && onMarkCurrent && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={RotateCcw}
                      loading={isRestoring}
                      onClick={() => handleSetCurrent(v)}
                      className="text-xs"
                    >
                      {t('ui.mark_as_current')}
                    </Button>
                  )}

                  {v.storage_path ? (
                    <Button
                      size="sm"
                      variant="primary"
                      icon={Download}
                      loading={isDownloading}
                      onClick={() => handleDownload(v)}
                      className="text-xs"
                    >
                      {t('ui.download_zip')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Download}
                      onClick={() => handleDownload(v)}
                      className="text-xs"
                    >
                      {t('ui.download')}
                    </Button>
                  )}

                  {onDelete && canDelete(v) && (confirmId === v.id ? (
                    <span className="inline-flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="danger"
                        loading={deletingId === v.id}
                        onClick={() => handleDelete(v)}
                        className="text-xs"
                      >
                        {t('vault.deleteVersion.confirm')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)} className="text-xs">
                        {t('ui.cancel')}
                      </Button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmId(v.id)}
                      className="grid size-8 place-items-center rounded-lg text-ink-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400"
                      aria-label={t('vault.deleteVersion', { name: v.version_label || v.version_name || '' })}
                      title={t('vault.deleteVersion', { name: v.version_label || v.version_name || '' })}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Version Notes */}
              <p className="mt-2 text-sm leading-relaxed text-ink-700 dark:text-ink-200 whitespace-pre-line">
                {notes}
              </p>

              {/* Badges / File details */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {size > 0 && (
                  <Badge tone="peach" icon={Archive} className="text-xs">
                    ZIP Archive · {formatBytes(size)}
                  </Badge>
                )}

                {v.file_name && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-400">
                    <Tag className="size-3" /> {v.file_name}
                  </span>
                )}

                {v.snippet && (
                  <Badge tone="sky" icon={Code} className="text-xs">
                    {lang === 'ar' ? 'مقتطف' : 'Snippet'} · {v.snippet_language || 'code'}
                  </Badge>
                )}
              </div>

              {/* Code Snippet Highlight */}
              {v.snippet && (
                <div className="mt-3 overflow-hidden rounded-xl bg-ink-900 ring-1 ring-ink-800 dark:bg-ink-950">
                  <div className="flex items-center justify-between border-b border-white/5 px-3 py-1.5">
                    <span className="font-mono text-[11px] text-ink-400">
                      {v.snippet_language || 'code'}
                    </span>
                    <CopyButton text={v.snippet} />
                  </div>
                  <pre
                    className="overflow-x-auto p-3 text-[12px] leading-relaxed text-lavender-200"
                    dir="ltr"
                  >
                    <code>{v.snippet}</code>
                  </pre>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
