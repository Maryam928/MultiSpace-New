import { useState, useId, useEffect } from 'react';
import { Upload, FileUp, X, CheckCircle, AlertCircle, FileText } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import FileTypeIcon from './FileTypeIcon';
import { FILE_CATEGORIES, validateFile } from '../../../services/files.service';
import { TASK_STATUSES } from '../../../lib/constants';
import { PRIORITY_SELECT_OPTIONS } from '../../tasks/components/TaskModal';
import { formatBytes } from '../../../utils/format';

export default function FileUploadModal({
  open,
  onClose,
  initialFile = null,
  workspaceId,
  workspaces = [],
  onUpload,
}) {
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

  const titleId = useId();
  const catId = useId();
  const priorityId = useId();
  const noteId = useId();
  const dueId = useId();
  const statusId = useId();
  const spaceId = useId();

  useEffect(() => {
    if (open) {
      if (initialFile) {
        setSelectedFile(initialFile);
        setTitle(initialFile.name.replace(/\.[^/.]+$/, ''));
      } else {
        setSelectedFile(null);
        setTitle('');
      }
      setCategory('General');
      setPriority('');
      setPersonalNote('');
      setDeadline('');
      setStatus('');
      setCreateLinkedTask(false);
      setSelectedWorkspace(workspaceId || (workspaces[0]?.id || ''));
      setError(null);
      setUploading(false);
    }
  }, [open, initialFile, workspaceId, workspaces]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateFile(file);
    if (!validation.valid) {
      setError(validation.error);
      setSelectedFile(null);
      return;
    }

    setError(null);
    setSelectedFile(file);
    if (!title) {
      setTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please choose a file to upload.');
      return;
    }

    const targetSpace = selectedWorkspace || workspaceId;
    if (!targetSpace) {
      setError('Please select a space for this file.');
      return;
    }
    if (createLinkedTask && (!priority || !status || !deadline)) {
      setError('Choose a task priority, status, and deadline before creating the linked task.');
      return;
    }

    setUploading(true);
    setError(null);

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
      });

      if (res?.error) {
        setError(res.error.message || 'Upload failed.');
        setUploading(false);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || 'An unexpected error occurred during upload.');
      setUploading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload File"
      description="Upload documents, PDFs, images or archives to private space storage."
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" type="button" onClick={onClose} disabled={uploading}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="file-upload-form"
            loading={uploading}
            disabled={!selectedFile || (createLinkedTask && (!priority || !status))}
            icon={Upload}
          >
            Upload File
          </Button>
        </div>
      }
    >
      <form id="file-upload-form" onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        {/* File Select Area */}
        {!selectedFile ? (
          <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 p-6 text-center cursor-pointer transition hover:border-brand-400 hover:bg-brand-50/70 dark:border-brand-500/30 dark:bg-brand-500/5">
            <input
              type="file"
              onChange={handleFileChange}
              accept=".pdf,.docx,.doc,.txt,.markdown,.md,.csv,.png,.jpg,.jpeg,.webp,.gif,.svg,.zip"
              className="sr-only"
            />
            <span className="grid size-11 place-items-center rounded-xl bg-white text-brand-600 shadow-soft dark:bg-ink-800 dark:text-brand-300">
              <FileUp className="size-5" />
            </span>
            <span className="text-xs font-semibold text-ink-800 dark:text-ink-100">
              Click to browse or drop file here
            </span>
            <span className="text-[11px] text-ink-400">
              PDF, Word, Text, Images, ZIP · up to 50 MB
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
                  {formatBytes(selectedFile.size)} · {selectedFile.type || 'Document'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedFile(null)}
              className="rounded-lg p-1 text-ink-400 hover:bg-ink-200/60 hover:text-ink-700 dark:hover:bg-ink-700"
              title="Choose a different file"
            >
              <X className="size-4" />
            </button>
          </div>
        )}

        {workspaces.length > 0 && !workspaceId && (
          <Field label="Space" htmlFor={spaceId}>
            <Select
              id={spaceId}
              value={selectedWorkspace}
              onChange={(e) => setSelectedWorkspace(e.target.value)}
              options={workspaces.map((w) => ({ value: w.id, label: w.name }))}
            />
          </Field>
        )}

        <Field label="File Title / Label" htmlFor={titleId}>
          <Input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Operating Systems Lecture Notes Chapter 5"
            required
          />
        </Field>

        <Field label="Category / Subject" htmlFor={catId}>
          <Select
            id={catId}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={FILE_CATEGORIES.map((c) => ({ value: c, label: c }))}
          />
        </Field>

        <Field label="Personal Note (Optional)" htmlFor={noteId}>
          <Input
            id={noteId}
            value={personalNote}
            onChange={(e) => setPersonalNote(e.target.value)}
            placeholder="Add key takeaways, reminders, or chapter references"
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
                Also create a space task linked to this file
              </span>
              <p className="text-[11px] text-ink-500 dark:text-ink-400">
                Adds a new task to your task manager with this file attached.
              </p>
            </div>
          </label>
          {createLinkedTask && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Task priority (Required)" htmlFor={priorityId}>
                <Select
                  id={priorityId}
                  required
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  options={[{ value: '', label: 'Choose priority…' }, ...PRIORITY_SELECT_OPTIONS]}
                />
              </Field>
              <Field label="Task status (Required)" htmlFor={statusId}>
                <Select
                  id={statusId}
                  required
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  options={[{ value: '', label: 'Choose status…' }, ...TASK_STATUSES]}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Task deadline (Required)" htmlFor={dueId}>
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
