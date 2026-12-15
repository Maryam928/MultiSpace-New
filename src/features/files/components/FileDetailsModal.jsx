import { useState, useEffect } from 'react';
import { Download, Eye, Pencil, Trash2, ListTodo } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import FileTypeIcon, { fileKind } from './FileTypeIcon';
import { FILE_CATEGORIES } from '../../../services/files.service';
import { PRIORITY_SELECT_OPTIONS } from '../../tasks/components/TaskModal';
import { TASK_STATUSES } from '../../../lib/constants';
import { formatBytes } from '../../../utils/format';
import { useT } from '../../../contexts/LanguageContext';

export default function FileDetailsModal({
  file,
  onClose,
  spaceName = 'Space',
  onPreview,
  onDownload,
  onDelete,
  onUpdateMetadata,
  onConvertToTask,
  readOnly = false,
  folderOptions = null,
  folderLabel = 'Folder',
  onMove,
}) {
  const { t } = useT();
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [personalNote, setPersonalNote] = useState('');
  const [showConvertOptions, setShowConvertOptions] = useState(false);
  const [convertPriority, setConvertPriority] = useState('');
  const [convertStatus, setConvertStatus] = useState('');
  const [convertDeadline, setConvertDeadline] = useState('');
  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState(false);

  useEffect(() => {
    if (file) {
      setTitle(file.title || file.name || file.file_name || '');
      setCategory(file.category || 'General');
      setPersonalNote(file.personal_note || file.personalNote || '');
      setShowConvertOptions(false);
      setConvertPriority('');
      setConvertStatus('');
      setConvertDeadline('');
      setIsEditing(false);
    }
  }, [file]);

  useEffect(() => {
    if (readOnly) setIsEditing(false);
  }, [readOnly]);

  if (!file) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateMetadata?.(file.id, {
        title: title.trim(),
        category,
        personalNote: personalNote.trim() || null,
      });
      setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleConvert = async () => {
    if (!convertStatus || !convertPriority || !convertDeadline) return;
    setConverting(true);
    try {
      await onConvertToTask?.(file, {
        status: convertStatus,
        priority: Number(convertPriority),
        deadline: convertDeadline ? new Date(convertDeadline).toISOString() : null,
      });
    } finally {
      setConverting(false);
    }
  };

  return (
    <Modal
      open={Boolean(file)}
      onClose={onClose}
      title={isEditing ? 'Edit File Details' : (file.title || file.name || file.file_name)}
      description={isEditing ? 'Update file details and metadata.' : `${fileKind(file.mime_type).label} · ${formatBytes(file.file_size || file.size_bytes)}`}
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {isEditing ? (
            <>
              <Button variant="ghost" type="button" onClick={() => setIsEditing(false)} disabled={saving}>
                {t('ui.cancel')}
              </Button>
              <Button type="submit" form="edit-file-form" loading={saving}>
                {t('ui.save_changes')}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                icon={Trash2}
                onClick={() => onDelete?.(file)}
                disabled={readOnly || !onDelete}
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10"
              >
                {t('ui.delete')}
              </Button>

              <div className="flex items-center gap-2 ms-auto">
                <Button
                  variant="secondary"
                  icon={Pencil}
                  onClick={() => setIsEditing(true)}
                  disabled={readOnly || !onUpdateMetadata}
                >
                  {t('ui.edit')}
                </Button>
                <Button
                  variant="secondary"
                  icon={Eye}
                  onClick={() => onPreview?.(file)}
                >
                  {t('ui.preview')}
                </Button>
                <Button
                  icon={Download}
                  onClick={() => onDownload?.(file)}
                >
                  {t('ui.download')}
                </Button>
              </div>
            </>
          )}
        </div>
      }
    >
      {isEditing ? (
        <form id="edit-file-form" onSubmit={handleSave} className="space-y-4">
          <Field label={t('ui.title_label')}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('ui.file_title')}
              required
            />
          </Field>

          <Field label={t('ui.category_subject')}>
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={FILE_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </Field>

          <Field label={t('ui.personal_note')}>
            <Input
              value={personalNote}
              onChange={(e) => setPersonalNote(e.target.value)}
              placeholder={t('ui.add_key_notes_reminders_or_chapter_info')}
            />
          </Field>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-4">
            <FileTypeIcon mime={file.mime_type} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink-900 dark:text-white truncate">
                {file.file_name || file.name}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs text-ink-600 dark:bg-ink-800 dark:text-ink-300 font-medium">
                  {file.category || 'General'}
                </span>
              </div>
            </div>
          </div>

          <dl className="divide-y divide-ink-100 rounded-2xl border border-ink-100 bg-ink-50/50 px-4 text-xs dark:divide-ink-800 dark:border-ink-800 dark:bg-ink-850/50">
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-500">{t('ui.file_type')}</dt>
              <dd className="font-medium text-ink-800 dark:text-ink-200">
                {fileKind(file.mime_type).label} ({file.mime_type || 'binary'})
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-500">{t('ui.file_size')}</dt>
              <dd className="font-medium text-ink-800 dark:text-ink-200">
                {formatBytes(file.file_size || file.size_bytes)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-500">Space</dt>
              <dd className="font-medium text-ink-800 dark:text-ink-200">{spaceName}</dd>
            </div>
            {folderOptions && onMove && (
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="text-ink-500">{folderLabel}</dt>
                <dd className="min-w-0">
                  <Select
                    aria-label={folderLabel}
                    value={file.folder_id || ''}
                    onChange={(e) => onMove(file, e.target.value || null)}
                    options={folderOptions}
                    className="w-auto max-w-[14rem] py-1 text-xs"
                  />
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-500">{t('ui.uploaded')}</dt>
              <dd className="font-medium text-ink-800 dark:text-ink-200">
                {new Date(file.created_at).toLocaleString()}
              </dd>
            </div>
          </dl>

          {/* Personal Note */}
          {file.personal_note && (
            <div className="rounded-2xl border border-ink-200/60 bg-ink-50/60 p-3 dark:border-ink-800 dark:bg-ink-850">
              <span className="text-[11px] font-semibold text-ink-500 uppercase tracking-wider block mb-1">
                {t('ui.personal_note')}
              </span>
              <p className="text-xs text-ink-700 dark:text-ink-200 whitespace-pre-wrap">
                {file.personal_note}
              </p>
            </div>
          )}

          {/* Task Integration Box */}
          <div className="rounded-2xl border border-brand-200/80 bg-brand-50/50 p-3.5 dark:border-brand-500/20 dark:bg-brand-500/5">
            <div className="flex items-center justify-between gap-2.5">
              <ListTodo className="size-5 text-brand-600 dark:text-brand-400" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-ink-900 dark:text-white">
                  {file.linked_task_id ? 'Task Linked' : 'Task Integration'}
                </p>
                <p className="text-[11px] text-ink-500 dark:text-ink-400">
                  {file.linked_task_id
                    ? 'This document is connected to an active space task.'
                    : 'Convert this file into a task and choose its required priority and status.'}
                </p>
              </div>
            </div>
            {!file.linked_task_id && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setShowConvertOptions((visible) => !visible)}
                disabled={readOnly || !onConvertToTask}
                className="mt-3 ms-7"
              >
                {showConvertOptions ? 'Cancel conversion' : 'Convert to Task'}
              </Button>
            )}
            {!file.linked_task_id && showConvertOptions && (
              <div className="mt-3 grid grid-cols-1 gap-3 border-t border-brand-200/70 pt-3 dark:border-brand-500/20 sm:grid-cols-2">
                <Field label={t('ui.task_priority_required')}>
                  <Select
                    required
                    value={convertPriority}
                    onChange={(e) => setConvertPriority(e.target.value)}
                    options={[{ value: '', label: t('ui.choose_priority') }, ...PRIORITY_SELECT_OPTIONS]}
                  />
                </Field>
                <Field label={t('ui.task_status_required')}>
                  <Select
                    required
                    value={convertStatus}
                    onChange={(e) => setConvertStatus(e.target.value)}
                    options={[{ value: '', label: t('ui.choose_status') }, ...TASK_STATUSES]}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t('ui.task_deadline_required')}>
                    <Input
                      type="datetime-local"
                      required
                      value={convertDeadline}
                      onChange={(e) => setConvertDeadline(e.target.value)}
                    />
                  </Field>
                </div>
                <div className="flex justify-end gap-2 sm:col-span-2">
                  <Button
                    size="sm"
                    loading={converting}
                    disabled={!convertPriority || !convertStatus || !convertDeadline}
                    onClick={handleConvert}
                  >
                    {t('ui.create_task')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
