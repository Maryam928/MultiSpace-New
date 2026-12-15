import { useState, useId, useEffect } from 'react';
import {
  Upload,
  Archive,
  FileCode,
  CheckCircle,
  X,
  Code,
  FileUp,
} from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select, Switch } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import { validateVersionZip } from '../../../services/codeVault.service';
import { formatBytes } from '../../../utils/format';
import { useT } from '../../../contexts/LanguageContext';

const SNIPPET_LANGUAGES = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'json', label: 'JSON' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'sql', label: 'SQL' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'bash', label: 'Shell / Bash' },
];

/**
 * Suggests the next semantic version string based on existing versions.
 */
function suggestNextVersion(existingVersions = []) {
  if (!existingVersions.length) return 'v1.0.0';
  const latest = existingVersions[0]?.version_label || existingVersions[0]?.version_name;
  if (!latest) return 'v1.0.0';

  const match = latest.match(/^v?(\d+)\.(\d+)(?:\.(\d+))?$/);
  if (match) {
    const major = parseInt(match[1], 10);
    const minor = parseInt(match[2], 10);
    const patch = match[3] !== undefined ? parseInt(match[3], 10) + 1 : 1;
    return `v${major}.${minor}.${patch}`;
  }
  return `${latest}.1`;
}

/**
 * Modal to upload a project ZIP file as a new immutable version in the Code Vault.
 */
export default function UploadVersionModal({
  open,
  onClose,
  project,
  existingVersions = [],
  onUpload,
}) {
  const { t } = useT();
  const [selectedFile, setSelectedFile] = useState(null);
  const [versionName, setVersionName] = useState('');
  const [versionNotes, setVersionNotes] = useState('');
  const [snippet, setSnippet] = useState('');
  const [snippetLanguage, setSnippetLanguage] = useState('javascript');
  const [makeCurrent, setMakeCurrent] = useState(true);
  const [showSnippetField, setShowSnippetField] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);

  const verId = useId();
  const notesId = useId();
  const snipLangId = useId();

  useEffect(() => {
    if (open) {
      setSelectedFile(null);
      setVersionName(suggestNextVersion(existingVersions));
      setVersionNotes('');
      setSnippet('');
      setSnippetLanguage('javascript');
      setMakeCurrent(true);
      setShowSnippetField(false);
      setError(null);
      setUploading(false);
    }
  }, [open, existingVersions]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateVersionZip(file);
    if (!validation.valid) {
      setError(validation.error);
      setSelectedFile(null);
      return;
    }

    setError(null);
    setSelectedFile(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    const validation = validateVersionZip(file);
    if (!validation.valid) {
      setError(validation.error);
      setSelectedFile(null);
      return;
    }

    setError(null);
    setSelectedFile(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError(t('ui.please_select_a_project_zip_file_to_upload'));
      return;
    }

    const trimmedVersion = versionName.trim();
    if (!trimmedVersion) {
      setError(t('ui.please_provide_a_version_tag_eg_v100'));
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const res = await onUpload({
        file: selectedFile,
        projectId: project.id,
        versionName: trimmedVersion,
        changelog: versionNotes.trim(),
        versionNotes: versionNotes.trim(),
        snippet: snippet.trim() || null,
        snippetLanguage,
        makeCurrent,
      });

      if (res?.error) {
        setError(res.error.message || 'Failed to upload version.');
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || 'An unexpected error occurred during upload.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ui.upload_project_version')}
      description={`Record an immutable version for “${project?.name || 'Project'}”. Previous versions are never overwritten.`}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={uploading}>
            {t('ui.cancel')}
          </Button>
          <Button
            variant="primary"
            icon={Upload}
            loading={uploading}
            disabled={!selectedFile || !versionName.trim()}
            onClick={handleSubmit}
          >
            {t('ui.upload_version')}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        {/* File Dropzone */}
        <div>
          <label className="block text-sm font-semibold text-ink-700 dark:text-ink-200 mb-1.5">
            {t('ui.project_zip_file')}
          </label>
          {selectedFile ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-500/30 dark:bg-brand-950/20">
              <div className="flex items-center gap-3 min-w-0">
                <div className="grid size-10 place-items-center rounded-xl bg-brand-500 text-white shrink-0">
                  <Archive className="size-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-ink-500 dark:text-ink-400">
                    {formatBytes(selectedFile.size)} · ZIP Archive
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                className="rounded-lg p-1 text-ink-400 hover:bg-white hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                aria-label={t('ui.remove_selected_file')}
              >
                <X className="size-5" />
              </button>
            </div>
          ) : (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              className="group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-ink-200 bg-ink-50/40 p-6 text-center transition hover:border-brand-400 hover:bg-brand-50/20 dark:border-ink-700 dark:bg-ink-850/40 dark:hover:border-brand-500"
            >
              <input
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                onChange={handleFileChange}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
              <div className="grid size-12 place-items-center rounded-2xl bg-white shadow-soft transition group-hover:scale-105 group-hover:text-brand-600 dark:bg-ink-800">
                <FileUp className="size-6 text-brand-500" />
              </div>
              <p className="mt-3 text-sm font-semibold text-ink-800 dark:text-ink-100">
                {t('ui.click_to_browse_or_drag_and_drop_your_project_zi')}
              </p>
              <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
                {t('ui.zip_archives_up_to_50_mb_are_securely_stored_in')}
              </p>
            </div>
          )}
        </div>

        {/* Version Label */}
        <Field
          label={t('ui.version_label_tag')}
          htmlFor={verId}
          hint="e.g. v1.0.0, v1.1.0, 2026.11"
        >
          <div className="relative">
            <Input
              id={verId}
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              placeholder="v1.0.0"
              required
              className="font-mono text-sm"
            />
          </div>
        </Field>

        {/* Version Notes / Changelog */}
        <Field
          label={t('ui.version_notes_changelog')}
          htmlFor={notesId}
          hint={t('ui.describe_what_was_added_changed_or_fixed_in_this')}
        >
          <textarea
            id={notesId}
            rows={3}
            value={versionNotes}
            onChange={(e) => setVersionNotes(e.target.value)}
            placeholder="• Added new features…&#10;• Refactored API client…&#10;• Bug fixes and improvements."
            className="w-full rounded-xl border border-ink-200 bg-white p-3 text-sm text-ink-800 placeholder:text-ink-400 transition focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100"
          />
        </Field>

        {/* Mark as Current switch */}
        <div className="flex items-center justify-between rounded-2xl border border-ink-100 bg-ink-50/50 p-3.5 dark:border-ink-800 dark:bg-ink-850/50">
          <div>
            <p className="text-sm font-semibold text-ink-800 dark:text-ink-100">
              {t('ui.set_as_current_active_version')}
            </p>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {t('ui.immediately_highlights_this_version_as_the_prima')}
            </p>
          </div>
          <Switch
            checked={makeCurrent}
            onChange={setMakeCurrent}
            label={t('ui.set_as_current_active_version')}
          />
        </div>

        {/* Optional Snippet Toggle */}
        <div>
          <button
            type="button"
            onClick={() => setShowSnippetField((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300"
          >
            <Code className="size-3.5" />
            {showSnippetField ? 'Hide highlight snippet' : '+ Add code snippet highlight'}
          </button>

          {showSnippetField && (
            <div className="mt-3 space-y-3 rounded-2xl border border-ink-100 bg-ink-50/50 p-4 dark:border-ink-800 dark:bg-ink-850/50">
              <Field label={t('ui.snippet_language')} htmlFor={snipLangId}>
                <Select
                  id={snipLangId}
                  value={snippetLanguage}
                  onChange={(e) => setSnippetLanguage(e.target.value)}
                  options={SNIPPET_LANGUAGES}
                />
              </Field>

              <Field label={t('ui.code_snippet')} hint={t('ui.key_architectural_snippet_or_usage_example')}>
                <textarea
                  rows={4}
                  value={snippet}
                  onChange={(e) => setSnippet(e.target.value)}
                  placeholder="export function myFeature() { ... }"
                  className="font-mono text-xs w-full rounded-xl border border-ink-200 bg-ink-900 p-3 text-lavender-200 placeholder:text-ink-600 transition focus:outline-none"
                  dir="ltr"
                />
              </Field>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}
