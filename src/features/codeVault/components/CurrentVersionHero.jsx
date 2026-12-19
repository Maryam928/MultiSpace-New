import { useState } from 'react';
import { Archive, Download, Upload, Calendar, CheckCircle2, RotateCcw, Sparkles, FileCode, Tag, Copy, Check } from 'lucide-react';
import Badge from '../../../components/ui/Badge';
import Button from '../../../components/ui/Button';
import { formatBytes, formatRelative, formatShortDate } from '../../../utils/format';
import { getSignedVersionDownloadUrl } from '../../../services/codeVault.service';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';

/**
 * Prominent Hero Card displaying the Current Active Version of the project.
 * Shows version tag, release date, download action via signed URL,
 * notes/changelog, and an indicator if an older version has been restored.
 */
export default function CurrentVersionHero({
  project,
  currentVersion,
  latestVersion,
  onUploadClick,
  readOnly = false,
}) {
  const { t, lang } = useT();
  const { toast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const isRestored =
    currentVersion &&
    latestVersion &&
    currentVersion.id !== latestVersion.id;

  const handleDownload = async () => {
    if (!currentVersion) return;

    if (!currentVersion.storage_path) {
      toast({
        title: t('ui.demo_version'),
        description: t('ui.this_sample_version_does_not_have_a_real_storage'),
        type: 'info',
      });
      return;
    }

    setDownloading(true);
    try {
      const fileName = `${project.name || 'project'}-${currentVersion.version_label || currentVersion.version_name || 'archive'}.zip`;
      const { signedUrl, error } = await getSignedVersionDownloadUrl(currentVersion.storage_path, {
        fileName,
      });

      if (error || !signedUrl) {
        toast({
          title: t('ui.download_failed'),
          description: error?.message || 'Could not generate download link.',
          type: 'error',
        });
        return;
      }

      // Trigger browser download via anchor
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
        description: err.message || 'Failed to download version archive.',
        type: 'error',
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleCopySnippet = async () => {
    if (!currentVersion?.snippet) return;
    try {
      await navigator.clipboard.writeText(currentVersion.snippet);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
      toast({ title: t('ui.snippet_copied'), type: 'success' });
    } catch {
      /* ignore */
    }
  };

  if (!currentVersion) {
    return (
      <div className="rounded-3xl border border-dashed border-brand-200 bg-brand-50/40 p-6 text-center dark:border-brand-500/30 dark:bg-brand-950/10">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand-100 text-brand-600 dark:bg-brand-900/40 dark:text-brand-300">
          <Upload className="size-6" />
        </div>
        <h3 className="mt-3 text-base font-bold text-ink-900 dark:text-white">
          {t('ui.no_version_uploaded_yet')}
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-ink-500 dark:text-ink-400">
          {t('ui.upload_your_project_zip_file_as_the_initial_vers')}
        </p>
        {!readOnly && (
          <Button
            variant="primary"
            icon={Upload}
            onClick={onUploadClick}
            className="mt-4"
          >
            {t('ui.upload_initial_version')}
          </Button>
        )}
      </div>
    );
  }

  const versionLabel =
    currentVersion.version_label || currentVersion.version_name || 'v1.0.0';
  const notes =
    currentVersion.changelog || currentVersion.version_notes || 'No release notes provided.';
  const size =
    currentVersion.file_size !== undefined
      ? currentVersion.file_size
      : currentVersion.size_bytes || 0;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-brand-500/25 bg-gradient-to-br from-white via-brand-50/30 to-brand-50/20 p-5 shadow-soft sm:p-6 dark:border-brand-500/35 dark:from-ink-900 dark:via-ink-900 dark:to-brand-950/20">
      {/* Accent gradient bar */}
      <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-brand-400 via-brand-500 to-brand-700" />

      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          {/* Header Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="brand" icon={CheckCircle2} className="px-3 py-1 font-semibold text-xs">
              {t('ui.current_active_version')}
            </Badge>

            {isRestored ? (
              <Badge tone="peach" icon={RotateCcw} className="px-2.5 py-0.5 text-xs">
                {t('ui.restored_previous_version')}
              </Badge>
            ) : (
              <Badge tone="mint" icon={Sparkles} className="px-2.5 py-0.5 text-xs">
                {t('ui.latest_release')}
              </Badge>
            )}
          </div>

          {/* Version Heading & Metadata */}
          <div className="mt-3 flex flex-wrap items-baseline gap-3">
            <h3 className="font-mono text-3xl font-extrabold tracking-tight text-ink-900 dark:text-white">
              {versionLabel}
            </h3>
            {size > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-ink-100 px-2.5 py-1 text-xs font-medium text-ink-700 dark:bg-ink-800 dark:text-ink-300">
                <Archive className="size-3.5 text-brand-500" />
                {formatBytes(size)}
              </span>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-ink-500 dark:text-ink-400">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="size-3.5 text-ink-400" />
              Uploaded {formatShortDate(currentVersion.created_at)} ({formatRelative(currentVersion.created_at)})
            </span>
            {currentVersion.file_name && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                <Tag className="size-3 text-ink-400" /> {currentVersion.file_name}
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {currentVersion.storage_path ? (
            <Button
              variant="primary"
              icon={Download}
              loading={downloading}
              onClick={handleDownload}
            >
              Download ZIP ({formatBytes(size)})
            </Button>
          ) : (
            <Button
              variant="secondary"
              icon={Download}
              onClick={handleDownload}
            >
              {t('ui.download_sample')}
            </Button>
          )}

          {!readOnly && (
            <Button
              variant="secondary"
              icon={Upload}
              onClick={onUploadClick}
            >
              {t('ui.upload_new_version')}
            </Button>
          )}
        </div>
      </div>

      {/* Restored Version Notice */}
      {isRestored && (
        <div className="mt-4 rounded-2xl border border-peach-200 bg-peach-50/70 p-3 text-xs text-peach-900 dark:border-peach-900/50 dark:bg-peach-950/20 dark:text-peach-200">
          <span className="font-semibold">{t('ui.notice')}</span> You have restored version{' '}
          <strong className="font-mono">{versionLabel}</strong> as current. The latest uploaded version is{' '}
          <strong className="font-mono">{latestVersion.version_label || latestVersion.version_name}</strong>.
          {t('ui.all_historical_versions_are_safely_preserved_in')}
        </div>
      )}

      {/* Version Notes / Changelog */}
      <div className="mt-4 rounded-2xl border border-ink-100 bg-white/70 p-4 dark:border-ink-800 dark:bg-ink-850/60">
        <h4 className="text-xs font-bold text-ink-400">
          {t('ui.release_notes_changelog')}
        </h4>
        <p className="mt-1 text-sm leading-relaxed text-ink-700 dark:text-ink-200 whitespace-pre-line">
          {notes}
        </p>
      </div>

      {/* Key Code Snippet (if available) */}
      {currentVersion.snippet && (
        <div className="mt-4 overflow-hidden rounded-2xl bg-ink-900 ring-1 ring-ink-800 dark:bg-ink-950">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
            <span className="flex items-center gap-1.5 font-mono text-xs text-ink-400">
              <FileCode className="size-3.5 text-brand-400" />
              {lang === 'ar' ? 'مقتطف' : 'Snippet'} ({currentVersion.snippet_language || 'code'})
            </span>
            <button
              type="button"
              onClick={handleCopySnippet}
              className="inline-flex items-center gap-1 text-xs text-ink-300 transition hover:text-white"
            >
              {copiedSnippet ? <Check className="size-3 text-mint-400" /> : <Copy className="size-3" />}
              {copiedSnippet ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : (lang === 'ar' ? 'نسخ' : 'Copy')}
            </button>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs text-lavender-200" dir="ltr">
            <code>{currentVersion.snippet}</code>
          </pre>
        </div>
      )}
    </div>
  );
}
