import { useEffect, useMemo, useState, useCallback } from 'react';
import { Upload, LayoutGrid, List, FolderOpen, FolderPlus, RefreshCw, Trash2, Folder, ChevronRight, HardDrive, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getAccent } from '../lib/constants';
import { cn } from '../utils/cn';
import { workspaceChoiceLabel } from '../lib/workspaceLabels';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import SearchInput from '../components/ui/SearchInput';
import SegmentedControl from '../components/ui/SegmentedControl';
import EmptyState from '../components/ui/EmptyState';
import ProgressBar from '../components/ui/ProgressBar';
import Spinner from '../components/ui/Spinner';
import Alert from '../components/ui/Alert';
import { Select } from '../components/ui/FormControls';
import { FileGrid, FileTable, FileDropzone } from '../features/files/components/FileViews';
import {
  FolderBreadcrumb,
  FolderGrid,
  SpaceFolderGrid,
  folderPath,
  FolderNameModal,
  DeleteFolderModal,
  folderSelectOptions,
} from '../features/files/components/FolderViews';
import FileDetailsModal from '../features/files/components/FileDetailsModal';
import FileUploadModal from '../features/files/components/FileUploadModal';
import FilePreviewModal from '../features/files/components/FilePreviewModal';
import DeleteFileModal from '../features/files/components/DeleteFileModal';
import { ensureHiddenLoaded, getHiddenIds } from '../services/hiddenItems.service';
import TrashBinModal from '../features/files/components/TrashBinModal';
import { fileKind } from '../features/files/components/FileTypeIcon';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { fileCategoryLabel, fileKindLabel } from '../lib/fileLabels';
import {
  getFilesForWorkspace,
  getFoldersForWorkspace,
  getAllFolders,
  createFolder,
  renameFolder,
  deleteFolder,
  moveFilesToFolder,
  getAllFilesForUser,
  uploadFile,
  deleteFileRecord,
  softDeleteFileRecord,
  restoreFileRecord,
  updateFileMetadata,
  getSignedFileUrl,
  convertFileToTask,
  FILE_CATEGORIES,
} from '../services/files.service';
import { formatBytes } from '../utils/format';
import { STORAGE_QUOTA_BYTES } from '../lib/constants';

const KINDS = ['All', 'PDF', 'Image', 'Document', 'Spreadsheet', 'Archive', 'Code'];

export default function FilesPage() {
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { user } = useAuth();
  const { workspaces, getSpace } = useWorkspaces();
  const { toast } = useToast();
  const { t, lang } = useT();

  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [view, setView] = useState('grid');

  // Modals state
  const [selected, setSelected] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [droppedInitialFile, setDroppedInitialFile] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);
  const [trashOpen, setTrashOpen] = useState(false);
  // Folders (only inside a space)
  const [folders, setFolders] = useState([]);
  const [currentFolderId, setCurrentFolderId] = useState(null);
  // Global page only: the space being browsed (null = top level listing all spaces).
  const [browseSpaceId, setBrowseSpaceId] = useState(null);
  const [folderModal, setFolderModal] = useState(null); // { folder: null | folder }
  const [deletingFolder, setDeletingFolder] = useState(null);

  const fetchFiles = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError(null);
    try {
      const res = scoped && workspaceId
        ? await getFilesForWorkspace(workspaceId, user.id)
        : await getAllFilesForUser(user.id);

      if (res.error) {
        setError(res.error.message);
      } else {
        await ensureHiddenLoaded(user.id);
        const trashIds = getHiddenIds('file');
        setFiles(
          (res.data || [])
            .filter((f) => !trashIds.has(f.id))
            .map((f) => ({
              ...f,
              name: f.file_name || f.name,
              size_bytes: f.file_size !== undefined ? f.file_size : f.size_bytes || 0,
            })),
        );
      }
    } catch (err) {
      setError(err.message || t('files.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [scoped, workspaceId, user?.id]);

  useEffect(() => {
    fetchFiles();
  }, [fetchFiles]);

  useEffect(() => {
    const onSharedVisibilityChange = (event) => {
      const detail = event.detail || {};
      if (detail.kind === 'file' && detail.hidden) {
        setSelected((current) => current?.id === detail.id ? null : current);
        setPreviewFile((current) => current?.id === detail.id ? null : current);
        setDeletingFile((current) => current?.id === detail.id ? null : current);
      }
      if (detail.kind === 'space' && detail.hidden) {
        setSelected((current) => current?.workspace_id === detail.id ? null : current);
        setPreviewFile((current) => current?.workspace_id === detail.id ? null : current);
        setDeletingFile((current) => current?.workspace_id === detail.id ? null : current);
      }
      if (!scoped || !detail.workspaceId || detail.workspaceId === workspaceId || detail.kind === 'space') {
        fetchFiles();
      }
    };
    window.addEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
    return () => window.removeEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
  }, [fetchFiles, scoped, workspaceId]);

  const fetchFolders = useCallback(async () => {
    const { data } = scoped && workspaceId ? await getFoldersForWorkspace(workspaceId) : await getAllFolders();
    setFolders(data || []);
  }, [scoped, workspaceId]);

  useEffect(() => {
    setCurrentFolderId(null);
    setBrowseSpaceId(null);
    fetchFolders();
  }, [fetchFolders]);

  // The space whose folders are shown: the current space, or the one opened on the global page.
  const folderSpaceId = scoped ? workspaceId : browseSpaceId;
  const folderSpace = folderSpaceId ? getSpace(folderSpaceId) : null;
  const spaceFolders = useMemo(
    () => (folderSpaceId ? folders.filter((f) => f.workspace_id === folderSpaceId) : []),
    [folders, folderSpaceId],
  );

  // If the open folder disappears (deleted here or by someone else), go back to the top.
  useEffect(() => {
    if (currentFolderId && !spaceFolders.some((f) => f.id === currentFolderId)) setCurrentFolderId(null);
  }, [spaceFolders, currentFolderId]);

  const openSpace = (id) => {
    setBrowseSpaceId(id);
    setCurrentFolderId(null);
  };

  const spaceIsReadOnly = (id) => {
    if (!id) return false;
    const w = getSpace(id);
    return !w || !['owner', 'editor'].includes(w.my_role) || Boolean(w.is_readonly);
  };
  const writableWorkspaces = workspaces.filter((space) => ['owner', 'editor'].includes(space.my_role) && !space.is_readonly);
  const canManageFolder = (f) => !spaceIsReadOnly(f.workspace_id);

  const ownedSpaces = workspaces.filter((space) => space.my_role !== 'editor' && space.my_role !== 'viewer' && !space.is_readonly);
  const editorSpaces = workspaces.filter((space) => space.my_role === 'editor' && !space.is_readonly);
  const viewerSpaces = workspaces.filter((space) => space.my_role === 'viewer' || space.is_readonly);

  const renderSpaceFolderLink = (space) => (
    <button
      key={space.id}
      type="button"
      onClick={() => openSpace(space.id)}
      className={cn('flex h-9 items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium transition', browseSpaceId === space.id ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'text-ink-800 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800')}
    >
      <Folder className={cn('size-4', getAccent(space.color).text)} strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate text-start">{workspaceChoiceLabel(space, t('invites.shared'))}</span>
      <ChevronRight className="size-3.5 text-ink-400 rtl:rotate-180" />
    </button>
  );

  /** "Lectures / Week 1", or "All files" for files outside any folder. */
  const getFolderLabel = (file) => {
    if (!file.folder_id) return t('folders.root');
    const path = folderPath(folders, file.folder_id);
    return path.length ? path.map((p) => p.name).join(' / ') : t('folders.root');
  };

  const handleFolderSubmit = async (name) => {
    const editing = folderModal?.folder;
    const res = editing
      ? await renameFolder(editing.id, name)
      : await createFolder({ workspaceId: folderSpaceId, userId: user.id, parentId: currentFolderId, name });
    if (res.error) return res;
    setFolders((prev) =>
      editing ? prev.map((f) => (f.id === editing.id ? res.data : f)) : [...prev, res.data],
    );
    if (!editing) toast({ title: t('folders.created'), type: 'success' });
    return res;
  };

  const folderDeleteStats = (folder) => {
    if (!folder) return null;
    const ids = new Set([folder.id]);
    let grew = true;
    while (grew) {
      grew = false;
      folders.forEach((f) => {
        if (f.parent_id && ids.has(f.parent_id) && !ids.has(f.id)) {
          ids.add(f.id);
          grew = true;
        }
      });
    }
    return { subfolders: ids.size - 1, files: files.filter((x) => ids.has(x.folder_id)).length, ids };
  };

  const handleDeleteFolder = async (folder) => {
    const stats = folderDeleteStats(folder);
    const res = await deleteFolder(folder.id);
    if (res.error) return res;
    setFolders((prev) => prev.filter((f) => !stats.ids.has(f.id)));
    setFiles((prev) => prev.map((x) => (stats.ids.has(x.folder_id) ? { ...x, folder_id: null } : x)));
    toast({ title: t('folders.deleted'), type: 'success' });
    return res;
  };

  const handleMoveFile = async (file, folderId) => {
    if (spaceIsReadOnly(file?.workspace_id)) return { error: new Error(t('files.readOnly')) };
    const { error: moveErr } = await moveFilesToFolder([file.id], folderId);
    if (moveErr) {
      toast({ title: moveErr.message, type: 'error' });
      return;
    }
    setFiles((prev) => prev.map((x) => (x.id === file.id ? { ...x, folder_id: folderId } : x)));
    if (selected?.id === file.id) setSelected((s) => ({ ...s, folder_id: folderId }));
    toast({ title: t('folders.moved'), type: 'success' });
  };

  const totalBytes = files.reduce((s, f) => s + (f.size_bytes || f.file_size || 0), 0);

  const handleUpload = async (uploadPayload) => {
    const uploadSpaceId = uploadPayload.workspaceId || (scoped ? workspaceId : browseSpaceId);
    if (!uploadSpaceId || spaceIsReadOnly(uploadSpaceId)) {
      return { error: new Error(t('files.noUpload')) };
    }
    const { data: created, error: uploadErr } = await uploadFile({
      ...uploadPayload,
      userId: user.id,
      // Upload into the folder that is open (only when it belongs to the same space).
      folderId:
        folderSpaceId && currentFolderId && (uploadPayload.workspaceId || folderSpaceId) === folderSpaceId ? currentFolderId : null,
    });

    if (uploadErr) {
      toast({ title: t('files.toast.uploadFailed'), description: uploadErr.code === 'space_suspended' ? t('spacePrefs.frozenError') : uploadErr.message, type: 'error' });
      return { error: uploadErr };
    }

    const normalized = {
      ...created,
      name: created.file_name,
      size_bytes: created.file_size,
    };

    setFiles((prev) => [normalized, ...prev]);
    toast({
      title: t('files.toast.uploaded'),
      description: t('files.toast.uploadedHint', { name: normalized.title || normalized.name }),
      type: 'success',
    });
    return { data: normalized, error: null };
  };

  const handleDownload = async (file) => {
    if (!file?.storage_path) {
      toast({ title: t('files.toast.cannotDownload'), description: t('files.toast.missingRef'), type: 'error' });
      return;
    }

    const { signedUrl, error: signErr } = await getSignedFileUrl(file.storage_path, {
      download: true,
      fileName: file.file_name || file.name,
    });

    if (signErr || !signedUrl) {
      toast({ title: t('files.toast.downloadFailed'), description: signErr?.message || t('files.toast.noLink'), type: 'error' });
      return;
    }

    // Trigger download in browser
    const link = document.createElement('a');
    link.href = signedUrl;
    link.download = file.file_name || file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({ title: t('files.toast.downloadStarted'), description: file.name, type: 'success' });
  };

  const handleDeleteConfirm = async (file) => {
    if (spaceIsReadOnly(file?.workspace_id)) return { error: new Error(t('files.readOnly')) };
    const { error: hideErr, shared } = await softDeleteFileRecord(file, user.id);
    if (hideErr) {
      toast({ title: t('files.toast.trashFailed'), description: hideErr.message, type: 'error' });
      return { error: hideErr };
    }
    setFiles((prev) => prev.filter((f) => f.id !== file.id));
    if (selected?.id === file.id) setSelected(null);
    if (previewFile?.id === file.id) setPreviewFile(null);

    toast({
      title: t('files.toast.trashed'),
      description: t(shared ? 'files.toast.trashedShared' : 'files.toast.trashedPersonal', { name: file.name || file.file_name }),
      type: 'success',
      action: {
        label: t('common.undo'),
        onClick: async () => {
          await restoreFileRecord(file.id, user?.id);
          fetchFiles();
          toast({ title: t('files.toast.restored'), type: 'success' });
        },
      },
    });
    return { error: null };
  };

  const handleUpdateMetadata = async (fileId, patch) => {
    const targetFile = files.find((item) => item.id === fileId);
    if (!targetFile || spaceIsReadOnly(targetFile.workspace_id)) return { error: new Error(t('files.readOnly')) };
    const { data: updated, error: updateErr } = await updateFileMetadata(fileId, user.id, patch);
    if (updateErr) {
      toast({ title: t('files.toast.metaFailed'), description: updateErr.message, type: 'error' });
      return { error: updateErr };
    }

    const normalized = {
      ...updated,
      name: updated.file_name,
      size_bytes: updated.file_size,
    };

    setFiles((prev) => prev.map((f) => (f.id === fileId ? normalized : f)));
    if (selected?.id === fileId) setSelected(normalized);
    toast({ title: t('files.toast.metaUpdated'), type: 'success' });
    return { data: normalized, error: null };
  };

  const handleConvertToTask = async (file, taskOptions) => {
    if (spaceIsReadOnly(file?.workspace_id)) return { error: new Error(t('files.readOnly')) };
    const { data: task, error: convErr } = await convertFileToTask({
      file,
      userId: user.id,
      workspaceId: file.workspace_id || workspaceId || workspaces[0]?.id,
      ...taskOptions,
    });

    if (convErr) {
      toast({ title: t('files.toast.convertFailed'), description: convErr.message, type: 'error' });
      return;
    }

    // Update file state to show linked task
    setFiles((prev) =>
      prev.map((f) => (f.id === file.id ? { ...f, linked_task_id: task.id } : f)),
    );
    if (selected?.id === file.id) {
      setSelected((prev) => ({ ...prev, linked_task_id: task.id }));
    }

    toast({
      title: t('files.toast.converted'),
      description: t('files.toast.convertedHint', { title: task.title }),
      type: 'success',
    });
  };

  const searching = query.trim().length > 0;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files
      .filter((f) => {
        // While browsing a space, show its open folder only (a search looks everywhere).
        if (folderSpaceId && !q) {
          if (f.workspace_id !== folderSpaceId) return false;
          if ((f.folder_id || null) !== currentFolderId) return false;
        }
        const matchesKind = kind === 'All' || fileKind(f.mime_type).label === kind;
        const matchesCat = categoryFilter === 'All' || (f.category || 'General') === categoryFilter;
        const searchTarget = `${f.title || ''} ${f.name || f.file_name || ''} ${f.personal_note || ''}`.toLowerCase();
        const matchesQuery = !q || searchTarget.includes(q);
        return matchesKind && matchesCat && matchesQuery;
      })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [files, query, kind, categoryFilter, folderSpaceId, currentFolderId]);

  const childFolders = useMemo(
    () => spaceFolders.filter((f) => (f.parent_id || null) === currentFolderId).sort((a, b) => a.name.localeCompare(b.name)),
    [spaceFolders, currentFolderId],
  );

  const isReadOnly = scoped
    ? (!workspace || workspace.my_role === 'viewer' || Boolean(workspace.is_readonly))
    : spaceIsReadOnly(browseSpaceId);
  const browsedSpace = workspaces.find((space) => space.id === browseSpaceId);
  const isViewerSpace = scoped
    ? Boolean(workspace && (workspace.my_role === 'viewer' || workspace.is_readonly))
    : Boolean(browsedSpace && (browsedSpace.my_role === 'viewer' || browsedSpace.is_readonly));
  const canOpenTrash = Boolean(!isReadOnly && (scoped || browseSpaceId || workspaces.some((space) => space.my_role && space.my_role !== 'viewer' && !space.is_readonly)));
  const canUploadFile = scoped ? !isReadOnly : browseSpaceId ? !isReadOnly : writableWorkspaces.length > 0;
  useEffect(() => {
    if (!canOpenTrash) setTrashOpen(false);
  }, [canOpenTrash]);
  useEffect(() => {
    if (!isViewerSpace) return;
    setUploadOpen(false);
    setDroppedInitialFile(null);
    setFolderModal(null);
    setDeletingFolder(null);
    setDeletingFile(null);
  }, [isViewerSpace]);
  const inFolderView = Boolean(folderSpaceId) && !searching;

  const actions = (
    <>
      {canOpenTrash && (
        <Button
          variant="secondary"
          icon={Trash2}
          onClick={() => setTrashOpen(true)}
        >
          {t('files.trash') || (lang === 'ar' ? 'سلة المهملات' : 'Trash')}
        </Button>
      )}
      {canUploadFile && (
        <Button icon={Upload} onClick={() => { setDroppedInitialFile(null); setUploadOpen(true); }}>
          {t('files.upload')}
        </Button>
      )}
    </>
  );

  return (
    <div className="space-y-6">
      {scoped ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
              {t('files.scopedTitle', { space: workspace?.name || '' })}
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {t('files.scopedHint')}
            </p>
          </div>
          <div className="flex gap-2">{actions}</div>
        </div>
      ) : (
        <PageHeader
          eyebrow={t('files.eyebrow')}
          title={t('files.title')}
          description={t('files.description')}
          actions={actions}
        />
      )}

      {error && (
        <div className="mb-5">
          <Alert
            tone="error"
            title={t('files.loadFailed')}
            action={
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={fetchFiles}>
                {t('common.retry')}
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Left rail: browse, space folders, storage (Figma) */}
        <aside className="flex flex-col rounded-xl border border-ink-200 bg-white p-2.5 dark:border-ink-800 dark:bg-ink-900 lg:min-h-[640px]">
          <p className="px-2 pt-2 pb-2 text-[10px] font-semibold tracking-[0.14em] text-ink-500 uppercase">{lang === 'ar' ? 'تصفح' : 'Browse'}</p>
          <button
            type="button"
            onClick={() => { if (!scoped) openSpace(null); setKind('All'); setCategoryFilter('All'); setQuery(''); }}
            className={cn('flex h-9 items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium transition', !browseSpaceId && !scoped ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'text-ink-800 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800')}
          >
            <FolderOpen className="size-4" strokeWidth={1.75} />{lang === 'ar' ? 'كل الملفات' : 'All files'}
          </button>
          {canOpenTrash && (
            <button type="button" onClick={() => setTrashOpen(true)} className="flex h-9 items-center gap-2.5 rounded-lg px-2 text-[13px] font-medium text-ink-800 transition hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800">
              <Trash2 className="size-4" strokeWidth={1.75} />{t('files.trash') || 'Trash'}
            </button>
          )}
          {!scoped && workspaces.length > 0 && (
            <>
              <div className="mx-2 my-3 border-t border-ink-200 dark:border-ink-800" />
              <p className="px-2 pb-2 text-[10px] font-semibold tracking-[0.14em] text-ink-500 uppercase">{lang === 'ar' ? 'مجلدات المساحات' : 'Space folders'}</p>
              {ownedSpaces.map(renderSpaceFolderLink)}
              {editorSpaces.length > 0 && (
                <p className="mt-2 border-t border-ink-200 px-2 pt-2 text-[9px] font-semibold tracking-[0.14em] text-ink-400 uppercase dark:border-ink-800 dark:text-ink-500">
                  {t('nav.spaces.editorGroup')}
                </p>
              )}
              {editorSpaces.map(renderSpaceFolderLink)}
              {viewerSpaces.length > 0 && (
                <p className="mt-2 border-t border-ink-200 px-2 pt-2 text-[9px] font-semibold tracking-[0.14em] text-ink-400 uppercase dark:border-ink-800 dark:text-ink-500">
                  {/* Suspended Spaces are read-only for everyone, owners included: don't call that group "Viewer". */}
                  {viewerSpaces.every((space) => space.my_role === 'viewer') ? t('nav.spaces.viewerGroup') : (lang === 'ar' ? 'للقراءة فقط' : 'Read only')}
                </p>
              )}
              {viewerSpaces.map(renderSpaceFolderLink)}
            </>
          )}
          {canUploadFile && (
            <div className="mt-4">
              <FileDropzone
                onTriggerUpload={() => { setDroppedInitialFile(null); setUploadOpen(true); }}
                onFileDropped={(dropped) => { setDroppedInitialFile(dropped); setUploadOpen(true); }}
              />
            </div>
          )}
          <div className="mt-auto pt-4">
            <div className="rounded-lg border border-ink-200 bg-ink-50 p-3 dark:border-ink-800 dark:bg-ink-850">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-ink-900 dark:text-white"><HardDrive className="size-4 text-brand-600" />{scoped ? (lang === 'ar' ? 'مساحة هذه المساحة' : 'Used by this space') : (lang === 'ar' ? 'استخدام التخزين' : 'Storage usage')}</p>
              <p className="mt-2 text-xs text-ink-600 dark:text-ink-400" >{t('files.storageUsed', { used: formatBytes(totalBytes), total: formatBytes(STORAGE_QUOTA_BYTES) })}</p>
              <ProgressBar value={(totalBytes / STORAGE_QUOTA_BYTES) * 100} className="mt-2" size="sm" label={t('ui.storage_used')} />
              <p className="mt-2 text-[11px] text-ink-500">{files.length} {lang === 'ar' ? 'ملفات · 50 ميجا كحد أقصى للملف' : 'files · 50 MB max per file'}</p>
              <Link to="/app/resources" className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 dark:text-brand-300">{lang === 'ar' ? 'إدارة التخزين' : 'Manage storage'} <ArrowRight className="size-3.5 rtl:rotate-180" /></Link>
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-5">
          {/* Search, Filter & View Controls */}
          <div className="flex flex-col gap-3 rounded-xl border border-ink-200 bg-white p-3 lg:flex-row lg:items-center dark:border-ink-800 dark:bg-ink-900">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={t('files.searchPlaceholder')}
              className="w-full min-w-0 lg:min-w-52 lg:flex-1"
              aria-label={t('files.search')}
            />
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Select
                aria-label={t('files.typeLabel')}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                options={KINDS.map((k) => ({ value: k, label: fileKindLabel(k, t) }))}
                className="w-full min-w-0 sm:w-auto! sm:min-w-32"
              />
              <Select
                aria-label={t('files.categoryLabel')}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[
                  { value: 'All', label: t('files.allCategories') },
                  ...FILE_CATEGORIES.map((c) => ({ value: c, label: fileCategoryLabel(c, t) })),
                ]}
                className="w-full min-w-0 sm:w-auto! sm:min-w-32"
              />
            </div>
            <SegmentedControl
              label={t('files.viewLabel')}
              className="max-w-full overflow-x-auto lg:ms-auto"
              value={view}
              onChange={setView}
              options={[
                { value: 'grid', label: t('files.view.grid'), icon: LayoutGrid },
                { value: 'list', label: t('files.view.table'), icon: List },
              ]}
            />
          </div>

          {/* Folders: inside a space, or a space opened from the global Files page */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {searching ? (
                <p className="text-sm font-semibold text-ink-500">{t('folders.searchAll')}</p>
              ) : (
                <FolderBreadcrumb
                  folders={spaceFolders}
                  currentId={currentFolderId}
                  onOpen={setCurrentFolderId}
                  space={!scoped && folderSpace ? folderSpace : null}
                  onRoot={!scoped ? () => openSpace(null) : null}
                />
              )}
              {inFolderView && !isReadOnly && (
                <Button size="sm" variant="secondary" icon={FolderPlus} onClick={() => setFolderModal({ folder: null })}>
                  {t('folders.new')}
                </Button>
              )}
            </div>
            {!searching && !scoped && !browseSpaceId && (
              <SpaceFolderGrid spaces={workspaces} files={files} onOpen={openSpace} />
            )}
            {inFolderView && (
              <FolderGrid
                folders={childFolders}
                files={files}
                onOpen={setCurrentFolderId}
                onRename={(f) => setFolderModal({ folder: f })}
                onDelete={(f) => setDeletingFolder(f)}
                canManage={(f) => !isReadOnly && canManageFolder(f)}
              />
            )}
          </div>

          {/* Content / Empty / Loading */}
          {loading ? (
            <div className="flex min-h-48 items-center justify-center rounded-2xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
              <Spinner className="size-6 text-brand-500" />
              <span className="ms-2 text-sm text-ink-500">{t('ui.loading_documents')}</span>
            </div>
          ) : visible.length === 0 && inFolderView && currentFolderId ? (
            <p className="rounded-2xl border border-dashed border-ink-200 p-8 text-center text-sm text-ink-500 dark:border-ink-700 dark:text-ink-400">
              {t('folders.emptyFolder')}
            </p>
          ) : visible.length === 0 && inFolderView && childFolders.length > 0 ? null : visible.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title={t('files.emptyTitle')}
              description={
                files.length
                  ? t('files.emptyNoMatch')
                  : t('files.emptyNone')
              }
              action={
              canUploadFile ? (
                  <Button icon={Upload} onClick={() => { setDroppedInitialFile(null); setUploadOpen(true); }}>
                    {t('files.uploadFile')}
                  </Button>
                ) : null
              }
            />
          ) : view === 'grid' ? (
            <FileGrid
              files={visible}
              onSelect={setSelected}
              onPreview={(f) => setPreviewFile(f)}
              onDownload={handleDownload}
              showSpace={!scoped}
              getSpace={getSpace}
              getFolderLabel={getFolderLabel}
              sharedLabel={t('invites.shared')}
            />
          ) : (
            <FileTable
              files={visible}
              onSelect={setSelected}
              onPreview={(f) => setPreviewFile(f)}
              onDownload={handleDownload}
              onDelete={(f) => { if (!spaceIsReadOnly(f.workspace_id)) setDeletingFile(f); }}
              canDelete={(f) => !spaceIsReadOnly(f.workspace_id)}
              showSpace={!scoped}
              getSpace={getSpace}
              getFolderLabel={getFolderLabel}
              folderHeader={t('folders.moveTo')}
              sharedLabel={t('invites.shared')}
            />
          )}
        </div>
      </div>

      {/* File Details Modal */}
      {selected && (
        <FileDetailsModal
          file={selected}
          onClose={() => setSelected(null)}
          spaceName={getSpace(selected.workspace_id)?.name || 'Space'}
          onPreview={(f) => {
            setSelected(null);
            setPreviewFile(f);
          }}
          onDownload={handleDownload}
          readOnly={spaceIsReadOnly(selected.workspace_id)}
          onDelete={!spaceIsReadOnly(selected.workspace_id) ? (f) => {
            setSelected(null);
            setDeletingFile(f);
          } : undefined}
          onUpdateMetadata={!spaceIsReadOnly(selected.workspace_id) ? handleUpdateMetadata : undefined}
          onConvertToTask={!spaceIsReadOnly(selected.workspace_id) ? handleConvertToTask : undefined}
          folderOptions={folderSelectOptions(
            folders.filter((f) => f.workspace_id === selected.workspace_id),
            t('folders.root'),
          )}
          folderLabel={t('folders.moveTo')}
          onMove={!spaceIsReadOnly(selected.workspace_id) ? handleMoveFile : undefined}
        />
      )}

      {/* File Upload Modal */}
      <FileUploadModal
        open={uploadOpen}
        initialFile={droppedInitialFile}
        workspaceId={scoped ? workspaceId : browseSpaceId || null}
        workspaces={scoped ? (workspace ? [workspace] : []) : browseSpaceId ? (folderSpace ? [folderSpace] : []) : writableWorkspaces}
        onClose={() => {
          setUploadOpen(false);
          setDroppedInitialFile(null);
        }}
        onUpload={handleUpload}
      />

      {/* File Preview Modal */}
      <FilePreviewModal
        file={previewFile}
        open={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
        onDownload={handleDownload}
      />

      {/* Delete Confirmation Modal */}
      <DeleteFileModal
        open={Boolean(deletingFile)}
        file={deletingFile}
        onClose={() => setDeletingFile(null)}
        onConfirm={handleDeleteConfirm}
      />

      {/* Folder create / rename / delete */}
      <FolderNameModal
        open={Boolean(folderModal)}
        folder={folderModal?.folder || null}
        onClose={() => setFolderModal(null)}
        onSubmit={handleFolderSubmit}
      />
      <DeleteFolderModal
        folder={deletingFolder}
        stats={folderDeleteStats(deletingFolder)}
        onClose={() => setDeletingFolder(null)}
        onConfirm={handleDeleteFolder}
      />

      {/* Trash Bin Modal */}
      <TrashBinModal
        open={trashOpen && canOpenTrash}
        onClose={() => setTrashOpen(false)}
        onRestored={fetchFiles}
      />
    </div>
  );
}
