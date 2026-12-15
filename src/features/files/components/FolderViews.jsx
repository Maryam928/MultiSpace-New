import { useEffect, useState } from 'react';
import { ChevronRight, Folder, FolderOpen, Layers, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Alert from '../../../components/ui/Alert';
import Dropdown from '../../../components/ui/Dropdown';
import { Field, Input } from '../../../components/ui/FormControls';
import { useT } from '../../../contexts/LanguageContext';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';
import WorkspaceIcon from '../../workspaces/components/WorkspaceIcon';
import { workspaceChoiceLabel } from '../../../lib/workspaceLabels';

/** "Lectures / Week 1" for a folder id, walking up parent_id. */
export function folderPath(folders, folderId) {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts = [];
  let cur = byId.get(folderId);
  let guard = 0;
  while (cur && guard++ < 20) {
    parts.unshift(cur);
    cur = cur.parent_id ? byId.get(cur.parent_id) : null;
  }
  return parts;
}

/** Every folder of the space, indented, for a "move to folder" select. */
export function folderSelectOptions(folders, rootLabel) {
  const out = [{ value: '', label: rootLabel }];
  const walk = (parentId, depth) => {
    folders
      .filter((f) => (f.parent_id || null) === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((f) => {
        out.push({ value: f.id, label: `${'— '.repeat(depth + 1)}${f.name}` });
        walk(f.id, depth + 1);
      });
  };
  walk(null, 0);
  return out;
}

/**
 * "All files › [Space] › Lectures › Week 1".
 * `space` + `onRoot` are used on the global Files page, where the top level lists spaces.
 */
export function FolderBreadcrumb({ folders, currentId, onOpen, space = null, onRoot = null }) {
  const { t } = useT();
  const path = folderPath(folders, currentId);
  const atRoot = space ? false : !currentId;
  const crumb =
    'rounded-lg px-2 py-1 font-semibold transition text-ink-500 hover:bg-ink-100 hover:text-ink-900 disabled:text-ink-900 disabled:hover:bg-transparent dark:hover:bg-ink-800 dark:hover:text-white dark:disabled:text-white';
  return (
    <nav aria-label={t('folders.path')} className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
      <button
        type="button"
        onClick={() => (onRoot ? onRoot() : onOpen(null))}
        disabled={atRoot}
        className={cn('inline-flex items-center gap-1.5', crumb)}
      >
        <FolderOpen className="size-4" /> {t('folders.root')}
      </button>
      {space && (
        <span className="inline-flex min-w-0 items-center gap-1">
          <ChevronRight className="size-4 shrink-0 text-ink-300 rtl:rotate-180" />
          <button
            type="button"
            onClick={() => onOpen(null)}
            disabled={!currentId}
            dir="auto"
            className={cn('inline-flex max-w-[12rem] items-center gap-1.5 truncate', crumb)}
          >
            <Layers className="size-3.5 shrink-0" /> {workspaceChoiceLabel(space, t('invites.shared'))}
          </button>
        </span>
      )}
      {path.map((f, i) => (
        <span key={f.id} className="inline-flex min-w-0 items-center gap-1">
          <ChevronRight className="size-4 shrink-0 text-ink-300 rtl:rotate-180" />
          <button
            type="button"
            onClick={() => onOpen(f.id)}
            disabled={i === path.length - 1}
            dir="auto"
            className="max-w-[12rem] truncate rounded-lg px-2 py-1 font-semibold text-ink-500 transition hover:bg-ink-100 hover:text-ink-900 disabled:text-ink-900 disabled:hover:bg-transparent dark:hover:bg-ink-800 dark:hover:text-white dark:disabled:text-white"
          >
            {f.name}
          </button>
        </span>
      ))}
    </nav>
  );
}

export function FolderGrid({ folders, files, onOpen, onRename, onDelete, canManage }) {
  const { t } = useT();
  if (!folders.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
      {folders.map((f) => {
        const fileCount = files.filter((x) => x.folder_id === f.id).length;
        const manageable = canManage(f);
        return (
          <div
            key={f.id}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(f.id)}
            onKeyDown={(e) => e.key === 'Enter' && onOpen(f.id)}
            className="group relative flex cursor-pointer items-center gap-3 rounded-xl border border-ink-200 bg-white p-3 transition hover:border-brand-200 dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/50"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
              <Folder className="size-[18px]" strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block truncate text-sm font-semibold text-ink-900 dark:text-white">{f.name}</span>
              <span className="block text-[11px] text-ink-400">{t('folders.count', { n: fileCount })}</span>
            </span>
            {manageable && (
              <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <Dropdown
                  align="end"
                  width="w-44"
                  trigger={({ toggle }) => (
                    <button
                      type="button"
                      onClick={toggle}
                      className="rounded-lg p-1.5 text-ink-400 opacity-100 transition hover:bg-ink-100 hover:text-ink-700 lg:opacity-0 lg:group-hover:opacity-100 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                      aria-label={t('folders.actions')}
                    >
                      <MoreVertical className="size-4" />
                    </button>
                  )}
                >
                  {({ close }) => (
                    <div className="py-1 text-sm">
                      <button
                        type="button"
                        onClick={() => { close(); onRename(f); }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-start text-ink-700 hover:bg-ink-50 dark:text-ink-200 dark:hover:bg-ink-800"
                      >
                        <Pencil className="size-4" /> {t('folders.rename')}
                      </button>
                      <button
                        type="button"
                        onClick={() => { close(); onDelete(f); }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-start text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 className="size-4" /> {t('folders.delete')}
                      </button>
                    </div>
                  )}
                </Dropdown>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Global Files page, top level: one card per space (opens that space's folders). */
export function SpaceFolderGrid({ spaces, files, onOpen }) {
  const { t } = useT();
  if (!spaces.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
      {spaces.map((w) => (
        <button
          key={w.id}
          type="button"
          onClick={() => onOpen(w.id)}
          className="flex flex-col items-start rounded-xl border border-ink-200 bg-white p-3 text-start transition hover:border-brand-200 dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/50"
        >
          <span className={`grid size-9 place-items-center rounded-lg ${getAccent(w.color).soft} ${getAccent(w.color).text}`}>
            <Folder className="size-[18px]" strokeWidth={1.75} />
          </span>
          <span dir="auto" className="mt-3 flex w-full min-w-0 items-center gap-1.5 text-[15px] font-semibold text-ink-900 dark:text-white">
            <span className="min-w-0 truncate">{w.name}</span>
            {w.my_role && w.my_role !== 'owner' && <span className="shrink-0 rounded-full bg-brand-50 px-1.5 py-0.5 text-[9px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">{t('invites.shared')}</span>}
          </span>
          <span className="mt-0.5 block text-xs text-ink-600 dark:text-ink-400">
            {t('folders.count', { n: files.filter((f) => f.workspace_id === w.id).length })}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Create (folder = null) or rename a folder. */
export function FolderNameModal({ open, folder, onClose, onSubmit }) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(folder?.name || '');
      setError(null);
      setSaving(false);
    }
  }, [open, folder]);

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const { error: err } = await onSubmit(name);
    setSaving(false);
    if (err) setError(err.message);
    else onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={folder ? t('folders.rename') : t('folders.new')}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>{t('common.cancel')}</Button>
          <Button type="submit" form="folder-name-form" loading={saving}>
            {folder ? t('common.save') : t('folders.create')}
          </Button>
        </>
      }
    >
      <form id="folder-name-form" onSubmit={submit} className="space-y-3">
        {error && <Alert tone="error" title={error} />}
        <Field label={t('folders.name')} htmlFor="folder-name">
          <Input
            id="folder-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder={t('folders.name.placeholder')}
            autoFocus
            dir="auto"
          />
        </Field>
      </form>
    </Modal>
  );
}

export function DeleteFolderModal({ folder, stats, onClose, onConfirm }) {
  const { t } = useT();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setDeleting(false);
    setError(null);
  }, [folder]);

  async function confirm() {
    setDeleting(true);
    const { error: err } = await onConfirm(folder);
    setDeleting(false);
    if (err) setError(err.message);
    else onClose();
  }

  return (
    <Modal
      open={Boolean(folder)}
      onClose={() => !deleting && onClose()}
      title={t('folders.delete.title', { name: folder?.name || '' })}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={deleting}>{t('common.cancel')}</Button>
          <Button variant="danger" icon={Trash2} loading={deleting} onClick={confirm}>{t('folders.delete')}</Button>
        </>
      }
    >
      {error && <Alert tone="error" title={error} className="mb-3" />}
      <p className="text-sm text-ink-600 dark:text-ink-300">
        {t('folders.delete.body', { files: stats?.files || 0, subfolders: stats?.subfolders || 0 })}
      </p>
    </Modal>
  );
}
