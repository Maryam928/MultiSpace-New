import { useState } from 'react';
import { CloudUpload, Eye, Download, Trash2, ListTodo, Calendar, Layers, Folder, Share2 } from 'lucide-react';
import Card from '../../../components/ui/Card';
import FileTypeIcon, { fileKind } from './FileTypeIcon';
import { getAccent } from '../../../lib/constants';
import { formatBytes, formatRelative, formatShortDate } from '../../../utils/format';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';
import { fileCategoryLabel } from '../../../lib/fileLabels';

/** "Lectures / Week 1" (or the main-files label) for a file. */
function FolderTag({ label }) {
  if (!label) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-amber-600 dark:text-amber-300" title={label}>
      <Folder className="size-3 shrink-0 fill-current" />
      <span dir="auto" className="truncate">{label}</span>
    </span>
  );
}

function SpaceTag({ space }) {
  if (!space) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-500 dark:text-ink-400">
      <span className={cn('size-2 rounded-full', getAccent(space.color).solid)} />
      {space.name}
    </span>
  );
}

function SharedSpaceTag({ space, label }) {
  if (!space || (!['editor', 'viewer'].includes(space.my_role) && !space.is_readonly)) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" title={label}>
      <Share2 className="size-3" aria-hidden="true" />
      {label}
    </span>
  );
}

export function FileGrid({ files, onSelect, onPreview, onDownload, showSpace, getSpace, getFolderLabel, sharedLabel = 'Shared' }) {
  const { t } = useT();
  return (
    <div className="ms-stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {files.map((f) => {
        const space = getSpace ? getSpace(f.workspace_id) : null;
        const displayName = f.title || f.name || f.file_name;

        return (
          <Card
            key={f.id}
            as="div"
            interactive
            onClick={() => onSelect(f)}
            className="group ms-lift flex flex-col justify-between text-start cursor-pointer hover:border-brand-300 dark:hover:border-brand-500/40"
            padded={false}
          >
            <div className="p-4">
              <div className="flex items-start gap-3">
                <FileTypeIcon mime={f.mime_type} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="truncate text-sm font-semibold text-ink-900 group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-400">
                      {displayName}
                    </p>
                    {f.linked_task_id && (
                      <span title={t('files.linkedSpaceTask')}>
                        <ListTodo className="size-3.5 text-brand-500 shrink-0" />
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex min-w-0 items-center gap-1.5">
                    <p className="min-w-0 truncate text-xs text-ink-400">
                      {f.file_name || f.name}
                    </p>
                    <SharedSpaceTag space={space} label={sharedLabel} />
                  </div>
                  {getFolderLabel && (
                    <div className="mt-1 flex min-w-0">
                      <FolderTag label={getFolderLabel(f)} />
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-ink-100 px-2 py-0.5 text-[10px] font-medium text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                  {fileCategoryLabel(f.category, t)}
                </span>
              </div>

              {f.personal_note && (
                <p className="mt-2 line-clamp-1 text-xs text-ink-500 dark:text-ink-400 italic">
                  “{f.personal_note}”
                </p>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-ink-100 px-4 py-2.5 text-xs text-ink-400 dark:border-ink-800">
              <div className="flex items-center gap-2">
                {showSpace && <SpaceTag space={space} />}
                <span>{formatBytes(f.file_size || f.size_bytes)}</span>
              </div>
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => onPreview?.(f)}
                  title={t('files.previewFile')}
                  className="rounded-lg p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                >
                  <Eye className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDownload?.(f)}
                  title={t('files.downloadFile')}
                  className="rounded-lg p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                >
                  <Download className="size-3.5" />
                </button>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export function FileTable({ files, onSelect, onPreview, onDownload, onDelete, canDelete, showSpace, getSpace, getFolderLabel, folderHeader, sharedLabel = 'Shared' }) {
  const { t } = useT();
  const folderTitle = folderHeader || t('files.col.folder');
  return (
    <div className="overflow-hidden rounded-xl border border-ink-200 bg-white px-2 dark:border-ink-800 dark:bg-ink-900">
      <div className="overflow-x-auto">
        <table className="w-full text-start text-sm">
          <thead className="border-b border-ink-200 text-[11px] font-semibold tracking-[0.06em] text-ink-700 dark:border-ink-800 dark:text-ink-400">
            <tr>
              <th scope="col" className="px-4 py-3.5 text-start font-semibold">{t('files.col.file')}</th>
              {showSpace && <th scope="col" className="px-3 py-3.5 text-start font-semibold">Space</th>}
              {getFolderLabel && <th scope="col" className="px-3 py-3.5 text-start font-semibold">{folderTitle}</th>}
              <th scope="col" className="px-3 py-3.5 text-start font-semibold">{t('ui.category')}</th>
              <th scope="col" className="px-3 py-3.5 text-end font-semibold">{t('ui.size')}</th>
              <th scope="col" className="px-4 py-3.5 text-end font-semibold">{t('files.col.added')}</th>
              <th scope="col" className="px-4 py-3.5 text-end font-semibold">{t('files.col.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100 dark:divide-ink-800 text-xs">
            {files.map((f) => {
              const space = getSpace ? getSpace(f.workspace_id) : null;
              const displayName = f.title || f.name || f.file_name;

              return (
                <tr
                  key={f.id}
                  onClick={() => onSelect(f)}
                  className="ms-item-in group cursor-pointer transition hover:bg-ink-50 dark:hover:bg-ink-850"
                >
                  <td className="px-4 py-3 align-middle">
                    <div className="flex items-center gap-3">
                      <FileTypeIcon mime={f.mime_type} />
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <p className="max-w-xs truncate text-[13.5px] font-semibold text-ink-900 group-hover:text-brand-700 dark:text-white dark:group-hover:text-brand-300">
                            {displayName}
                          </p>
                          <SharedSpaceTag space={space} label={sharedLabel} />
                          {f.linked_task_id && (
                            <span title={t('files.linkedTask')}>
                              <ListTodo className="size-3 text-brand-500" />
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-ink-400 truncate max-w-xs">
                          {f.file_name || f.name}
                        </p>
                      </div>
                    </div>
                  </td>

                  {showSpace && (
                    <td className="px-3 py-3 align-middle">
                      <SpaceTag space={space} />
                    </td>
                  )}

                  {getFolderLabel && (
                    <td className="max-w-[12rem] px-3 py-3 align-middle">
                      <FolderTag label={getFolderLabel(f)} />
                    </td>
                  )}

                  <td className="px-3 py-3 align-middle">
                    <span className="rounded-md bg-ink-100 px-2 py-0.5 text-[10px] font-medium text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                      {fileCategoryLabel(f.category, t)}
                    </span>
                  </td>

                  <td className="px-3 py-3 text-end align-middle font-mono text-ink-500 dark:text-ink-400">
                    {formatBytes(f.file_size || f.size_bytes)}
                  </td>

                  <td className="px-4 py-3 text-end align-middle text-ink-400 whitespace-nowrap">
                    {formatRelative(f.created_at)}
                  </td>

                  <td className="px-4 py-3 text-end align-middle whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onPreview?.(f)}
                        className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                        title={t('files.preview')}
                      >
                        <Eye className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownload?.(f)}
                        className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                        title={t('files.download')}
                      >
                        <Download className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete?.(f)}
                        disabled={!onDelete || (canDelete && !canDelete(f))}
                        className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-400 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 dark:disabled:hover:bg-transparent"
                        title={canDelete && !canDelete(f) ? t('files.readOnlySpace') : t('files.delete')}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Real Drag & Drop upload trigger zone.
 */
export function FileDropzone({ onTriggerUpload, onFileDropped }) {
  const { t } = useT();
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const droppedFile = e.dataTransfer?.files?.[0];
    if (droppedFile) {
      onFileDropped?.(droppedFile);
    } else {
      onTriggerUpload?.();
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={onTriggerUpload}
      className={cn(
        'group flex w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed p-6 text-center cursor-pointer transition select-none',
        isDragOver
          ? 'border-brand-500 bg-brand-100/60 scale-[1.01] dark:border-brand-400 dark:bg-brand-500/15'
          : 'border-brand-200 bg-gradient-to-br from-brand-50/60 via-white to-sky-50/60 hover:border-brand-400 dark:border-brand-500/30 dark:from-brand-500/5 dark:via-ink-900 dark:to-sky-500/5',
      )}
    >
      <span className="grid size-12 place-items-center rounded-2xl bg-white text-brand-600 shadow-soft transition group-hover:scale-105 dark:bg-ink-800 dark:text-brand-300">
        <CloudUpload className="size-6" />
      </span>
      <span className="text-sm font-semibold text-ink-800 dark:text-ink-100">
        {t('files.drop.title')}
      </span>
      <span className="text-xs text-ink-500 dark:text-ink-400">
        {t('files.drop.hint')}
      </span>
    </div>
  );
}
