import { useState, useId, useEffect, useCallback } from 'react';
import { Upload, FileUp, X, CheckCircle, AlertCircle, FileText } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import ProgressBar from '../../../components/ui/ProgressBar';
import FileTypeIcon from './FileTypeIcon';
import { FILE_CATEGORIES, validateFile } from '../../../services/files.service';
import { TASK_STATUSES } from '../../../lib/constants';
import { PRIORITY_SELECT_OPTIONS } from '../../tasks/components/TaskModal';
import { formatBytes } from '../../../utils/format';
import { useT } from '../../../contexts/LanguageContext';
import { fileCategoryLabel } from '../../../lib/fileLabels';
import { workspaceChoiceLabel } from '../../../lib/workspaceLabels';

export default function FileUploadModal({
  open,
  onClose,
  initialFile = null,
  workspaceId,
  workspaces = [],
  onUpload,
}) {
  const { t } = useT();
  const [selectedFile, setSelectedFile] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [priority, setPriority] = useState('');
  const [personalNote, setPersonalNote] = useState('');
  const [deadline, setDeadline] = useState('');
  const [status, setStatus] = useState('');
  const [createLinkedTask, setCreateLinkedTask] = useState(false);
  const [selectedWorkspace, setSelectedWorkspace] = useState('');
  const [error, setError] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const titleId = useId();
  const catId = useId();
  const priorityId = useId();
  const noteId = useId();
  const dueId = useId();
  const statusId = useId();
  const spaceId = useId();

  // Takes a picked or dropped file, or says why it can't be uploaded.
  const chooseFile = useCallback((file) => {
    if (!file) return;
    const { valid, code, error: reason } = validateFile(file);
    if (!valid) {
      const messages = {
        empty: () => t('files.err.empty'),
        too_big: () => t('files.err.tooBig', { size: formatBytes(file.size) }),
      };
      setError(messages[code]?.() || reason);
      setSelectedFile(null);
      return;
    }
    setError(null);
    setSelectedFile(file);
    setTitle((current) => current || file.name.replace(/\.[^/.]+$/, ''));
  }, [t]);

  // Start clean only when the window opens. The Spaces list is refreshed in the background
  // (e.g. on coming back to the tab); that must never clear a file that was already chosen.
  useEffect(() => {
    if (open) {
      setSelectedFile(null);
      setTitle('');
      setCategory('General');
      setPriority('');
      setPersonalNote('');
      setDeadline('');
      setStatus('');
      setCreateLinkedTask(false);
      setSelectedWorkspace('');
      setError(null);
      setUploading(false);
      chooseFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

  // The picked Space while it is still in the list, otherwise the page's Space or the first one.
  const targetSpace = workspaces.some((w) => w.id === selectedWorkspace)
    ? selectedWorkspace
    : workspaceId || workspaces[0]?.id || '';

  const handleFileChange = (e) => {
    chooseFile(e.target.files?.[0]);
    e.target.value = ''; // the same file can be picked again after an error
  };

  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const handleDrop = (e) => {
    if (!hasFiles(e)) return; // text dragged into a field
    e.preventDefault();
    if (!uploading) chooseFile(e.dataTransfer?.files?.[0]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError(t('files.upload.errNoFile'));
      return;
    }

    if (!targetSpace) {
      setError(t('files.upload.errNoSpace'));
      return;
    }
    if (createLinkedTask && (!priority || !status || !deadline)) {
      setError(t('files.upload.errTask'));
      return;
    }

    setUploading(true);
    setProgress(0);
    setError(null);

    // A dropped folder, or a file that was moved or deleted since it was chosen.
    try {
      await selectedFile.slice(0, 1).arrayBuffer();
    } catch {
      setError(t('files.err.unreadable'));
      setSelectedFile(null);
      setUploading(false);
      return;
    }

    try {
      const res = await onUpload({
        file: selectedFile,
        workspaceId: targetSpace,
        title: title.trim() || selectedFile.name,
        category,
        priority: createLinkedTask ? Number(priority) : null,
        personalNote: personalNote.trim() || null,
        deadline: createLinkedTask && deadline ? new Date(deadline).toISOString() : null,
        status: createLinkedTask ? status : null,
        createLinkedTask,
        onProgress: setProgress,
      });

      if (res?.error) {
        setError(res.error.code === 'space_suspended' ? t('spacePrefs.frozenError') : res.error.code === 'network' ? t('files.err.network') : (res.error.message || t('files.upload.errGeneric')));
        setUploading(false);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('files.upload.errUnexpected'));
      setUploading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('files.upload.title')}
      description={t('files.upload.description')}
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" type="button" onClick={onClose} disabled={uploading}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            form="file-upload-form"
            loading={uploading}
            disabled={!selectedFile || (createLinkedTask && (!priority || !status))}
            icon={Upload}
          >
            {t('files.upload.title')}
          </Button>
        </div>
      }
    >
      <form id="file-upload-form" onSubmit={handleSubmit} onDragOver={(e) => { if (hasFiles(e)) e.preventDefault(); }} onDrop={handleDrop} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        {/* File Select Area */}
        {!selectedFile ? (
          <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 p-6 text-center cursor-pointer transition hover:border-brand-400 hover:bg-brand-50/70 dark:border-brand-500/30 dark:bg-brand-500/5">
            <input
              type="file"
              onChange={handleFileChange}
              className="sr-only"
            />
            <span className="grid size-11 place-items-center rounded-xl bg-white text-brand-600 shadow-soft dark:bg-ink-800 dark:text-brand-300">
              <FileUp className="size-5" />
            </span>
            <span className="text-xs font-semibold text-ink-800 dark:text-ink-100">
              {t('files.upload.browse')}
            </span>
            <span className="text-[11px] text-ink-400">
              {t('files.drop.hint')}
            </span>
          </label>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-ink-200/80 bg-ink-50/60 p-3.5 dark:border-ink-700 dark:bg-ink-800/50">
            <div className="flex items-center gap-3 min-w-0">
              <FileTypeIcon mime={selectedFile.type} size="md" />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-ink-900 dark:text-white">
                  {selectedFile.name}
                </p>
                <p className="text-[11px] text-ink-400">
                  {formatBytes(selectedFile.size)} · {selectedFile.type || t('files.kind.document')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedFile(null)}
              disabled={uploading}
              className="rounded-lg p-1 text-ink-400 hover:bg-ink-200/60 hover:text-ink-700 dark:hover:bg-ink-700"
              title={t('files.upload.changeFile')}
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {uploading && (
          <div className="space-y-1.5" role="status">
            <p className="text-xs font-semibold text-ink-700 dark:text-ink-200">
              {progress < 100 ? t('files.upload.progress', { pct: progress }) : t('files.upload.finishing')}
            </p>
            <ProgressBar value={progress} size="sm" label={t('files.upload.title')} />
          </div>
        )}

        {workspaces.length > 0 && !workspaceId && (
          <Field label={t('files.upload.space')} htmlFor={spaceId}>
            <Select
              id={spaceId}
              value={targetSpace}
              onChange={(e) => setSelectedWorkspace(e.target.value)}
              options={workspaces.map((w) => ({ value: w.id, label: workspaceChoiceLabel(w, t('invites.shared')) }))}
            />
          </Field>
        )}

        <Field label={t('files.upload.fileTitle')} htmlFor={titleId}>
          <Input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('files.upload.fileTitlePh')}
            required
          />
        </Field>

        <Field label={t('files.upload.category')} htmlFor={catId}>
          <Select
            id={catId}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={FILE_CATEGORIES.map((c) => ({ value: c, label: fileCategoryLabel(c, t) }))}
          />
        </Field>

        <Field label={t('files.upload.note')} htmlFor={noteId}>
          <Input
            id={noteId}
            value={personalNote}
            onChange={(e) => setPersonalNote(e.target.value)}
            placeholder={t('files.upload.notePh')}
          />
        </Field>

        {/* Task Integration Checkbox */}
        <div className="pt-2 border-t border-ink-100 dark:border-ink-800">
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={createLinkedTask}
              onChange={(e) => setCreateLinkedTask(e.target.checked)}
              className="mt-0.5 size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-500/20"
            />
            <div className="text-xs">
              <span className="font-semibold text-ink-800 dark:text-ink-200">
                {t('files.upload.linkTask')}
              </span>
              <p className="text-[11px] text-ink-500 dark:text-ink-400">
                {t('files.upload.linkTaskHint')}
              </p>
            </div>
          </label>
          {createLinkedTask && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t('files.upload.priority')} htmlFor={priorityId}>
                <Select
                  id={priorityId}
                  required
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  options={[{ value: '', label: t('files.upload.choosePriority') }, ...PRIORITY_SELECT_OPTIONS.map((o) => ({ value: o.value, label: t(`tasks.prioritySelect.${o.value}`) }))]}
                />
              </Field>
              <Field label={t('files.upload.status')} htmlFor={statusId}>
                <Select
                  id={statusId}
                  required
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  options={[{ value: '', label: t('files.upload.chooseStatus') }, ...TASK_STATUSES.map((o) => ({ value: o.value, label: t(`tasks.status.${o.value}`) }))]}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label={t('files.upload.deadline')} htmlFor={dueId}>
                  <Input
                    id={dueId}
                    type="datetime-local"
                    required
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                  />
                </Field>
              </div>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}
