import { useState, useEffect } from 'react';
import { Download, Eye, Pencil, Trash2, CheckCircle2, ListTodo, Calendar, Tag, FileText } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import { PriorityBadge, StatusBadge } from '../../../components/ui/Badge';
import DueLabel from '../../tasks/components/DueLabel';
import FileTypeIcon, { fileKind } from './FileTypeIcon';
import { FILE_CATEGORIES } from '../../../services/files.service';
import { TASK_STATUSES } from '../../../lib/constants';
import { PRIORITY_SELECT_OPTIONS } from '../../tasks/components/TaskModal';
import { formatBytes } from '../../../utils/format';

export default function FileDetailsModal({
  file,
  onClose,
  spaceName = 'Space',
  onPreview,
  onDownload,
  onDelete,
  onUpdateMetadata,
  onConvertToTask,
  folderOptions = null,
  folderLabel = 'Folder',
  onMove,
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [priority, setPriority] = useState(2);
  const [personalNote, setPersonalNote] = useState('');
  const [deadline, setDeadline] = useState('');
  const [status, setStatus] = useState('todo');
  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState(false);

  useEffect(() => {
    if (file) {
      setTitle(file.title || file.name || file.file_name || '');
      setCategory(file.category || 'General');
      setPriority(Number(file.priority) || 2);
      setPersonalNote(file.personal_note || file.personalNote || '');
      setDeadline(file.deadline ? file.deadline.slice(0, 16) : '');
      setStatus(file.status || 'todo');
      setIsEditing(false);
    }
  }, [file]);

  if (!file) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateMetadata?.(file.id, {
        title: title.trim(),
        category,
        priority: Number(priority),
        personalNote: personalNote.trim() || null,
        deadline: deadline ? new Date(deadline).toISOString() : null,
        status,
      });
      setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleConvert = async () => {
    setConverting(true);
    try {
      await onConvertToTask?.(file);
    } finally {
      setConverting(false);
    }
  };

  return (
    <Modal
      open={Boolean(file)}
      onClose={onClose}
      title={isEditing ? 'Edit File Details' : (file.title || file.name || file.file_name)}
      description={isEditing ? 'Update metadata, category, and task parameters.' : `${fileKind(file.mime_type).label} · ${formatBytes(file.file_size || file.size_bytes)}`}
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {isEditing ? (
            <>
              <Button variant="ghost" type="button" onClick={() => setIsEditing(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" form="edit-file-form" loading={saving}>
                Save Changes
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                icon={Trash2}
                onClick={() => onDelete?.(file)}
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10"
              >
                Delete
              </Button>

              <div className="flex items-center gap-2 ms-auto">
                <Button
                  variant="secondary"
                  icon={Pencil}
                  onClick={() => setIsEditing(true)}
                >
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  icon={Eye}
                  onClick={() => onPreview?.(file)}
                >
                  Preview
                </Button>
                <Button
                  icon={Download}
                  onClick={() => onDownload?.(file)}
                >
                  Download
                </Button>
              </div>
            </>
          )}
        </div>
      }
    >
      {isEditing ? (
        <form id="edit-file-form" onSubmit={handleSave} className="space-y-4">
          <Field label="Title / Label">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="File title"
              required
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Category / Subject">
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                options={FILE_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </Field>

            <Field label="Priority">
              <Select
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
                options={PRIORITY_SELECT_OPTIONS}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Status">
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                options={TASK_STATUSES}
              />
            </Field>

            <Field label="Deadline">
              <Input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Personal Note">
            <Input
              value={personalNote}
              onChange={(e) => setPersonalNote(e.target.value)}
              placeholder="Add key notes, reminders, or chapter info"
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
                <StatusBadge status={file.status || 'todo'} />
                <PriorityBadge priority={file.priority || 2} compact />
                <span className="rounded-md bg-ink-100 px-2 py-0.5 text-xs text-ink-600 dark:bg-ink-800 dark:text-ink-300 font-medium">
                  {file.category || 'General'}
                </span>
              </div>
            </div>
          </div>

          <dl className="divide-y divide-ink-100 rounded-2xl border border-ink-100 bg-ink-50/50 px-4 text-xs dark:divide-ink-800 dark:border-ink-800 dark:bg-ink-850/50">
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-500">File Type</dt>
              <dd className="font-medium text-ink-800 dark:text-ink-200">
                {fileKind(file.mime_type).label} ({file.mime_type || 'binary'})
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-ink-500">File Size</dt>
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
              <dt className="text-ink-500">Uploaded</dt>
              <dd className="font-medium text-ink-800 dark:text-ink-200">
                {new Date(file.created_at).toLocaleString()}
              </dd>
            </div>
            {file.deadline && (
              <div className="flex items-center justify-between py-2">
                <dt className="text-ink-500">Deadline</dt>
                <dd>
                  <DueLabel date={file.deadline} />
                </dd>
              </div>
            )}
          </dl>

          {/* Personal Note */}
          {file.personal_note && (
            <div className="rounded-2xl border border-ink-200/60 bg-ink-50/60 p-3 dark:border-ink-800 dark:bg-ink-850">
              <span className="text-[11px] font-semibold text-ink-500 uppercase tracking-wider block mb-1">
                Personal Note
              </span>
              <p className="text-xs text-ink-700 dark:text-ink-200 whitespace-pre-wrap">
                {file.personal_note}
              </p>
            </div>
          )}

          {/* Task Integration Box */}
          <div className="flex items-center justify-between rounded-2xl border border-brand-200/80 bg-brand-50/50 p-3.5 dark:border-brand-500/20 dark:bg-brand-500/5">
            <div className="flex items-center gap-2.5">
              <ListTodo className="size-5 text-brand-600 dark:text-brand-400" />
              <div>
                <p className="text-xs font-bold text-ink-900 dark:text-white">
                  {file.linked_task_id ? 'Task Linked' : 'Task Integration'}
                </p>
                <p className="text-[11px] text-ink-500 dark:text-ink-400">
                  {file.linked_task_id
                    ? 'This document is connected to an active space task.'
                    : 'Optionally convert this document into a trackable space task.'}
                </p>
              </div>
            </div>
            {!file.linked_task_id && (
              <Button
                size="sm"
                variant="secondary"
                loading={converting}
                onClick={handleConvert}
              >
                Convert to Task
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
