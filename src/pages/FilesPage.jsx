import { useEffect, useMemo, useState, useCallback } from 'react';
import { Upload, LayoutGrid, List, FolderOpen, FolderPlus, RefreshCw, HardDrive, Files as FilesIcon, Trash2 } from 'lucide-react';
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
import TrashBinModal from '../features/files/components/TrashBinModal';
import DiskScheduler from '../features/scheduler/components/DiskScheduler';
import { fileKind } from '../features/files/components/FileTypeIcon';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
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
  getLocalTrashFiles,
  updateFileMetadata,
  getSignedFileUrl,
  convertFileToTask,
  FILE_CATEGORIES,
} from '../services/files.service';
import { formatBytes } from '../utils/format';
import { STORAGE_QUOTA_BYTES, TASK_STATUSES } from '../lib/constants';

const KINDS = ['All', 'PDF', 'Image', 'Document', 'Spreadsheet', 'Archive', 'Code'];

export default function FilesPage() {
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { user } = useAuth();
  const { workspaces, getSpace } = useWorkspaces();
  const { toast } = useToast();
  const { t, lang } = useT();

  const [activeTab, setActiveTab] = useState('files'); // 'files' | 'io-scheduler'
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('All');
  const [statusFilter, setStatusFilter] = useState('all');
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
        const trashIds = new Set(getLocalTrashFiles().map((tf) => tf.id));
        setFiles(
          (res.data || [])
            .filter((f) => !trashIds.has(f.id) && !f.deleted_at)
            .map((f) => ({
              ...f,
              name: f.file_name || f.name,
              size_bytes: f.file_size !== undefined ? f.file_size : f.size_bytes || 0,
            })),
        );
      }
    } catch (err) {
      setError(err.message || 'Failed to load files');
    } finally {
      setLoading(false);
    }
  }, [scoped, workspaceId, user?.id]);

  useEffect(() => {
    fetchFiles();
  }, [fetchFiles]);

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
    const w = id ? getSpace(id) : null;
    return Boolean(w && (w.my_role === 'viewer' || w.is_readonly));
  };
  const isSpaceOwner = (id) => {
    const w = id ? getSpace(id) : null;
    return Boolean(w && (w.my_role === 'owner' || w.user_id === user?.id));
  };
  const canManageFolder = (f) => f.user_id === user?.id || isSpaceOwner(f.workspace_id);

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
    const { data: created, error: uploadErr } = await uploadFile({
      ...uploadPayload,
      userId: user.id,
      // Upload into the folder that is open (only when it belongs to the same space).
      folderId:
        folderSpaceId && currentFolderId && (uploadPayload.workspaceId || folderSpaceId) === folderSpaceId ? currentFolderId : null,
    });

    if (uploadErr) {
      toast({ title: 'Upload failed', description: uploadErr.message, type: 'error' });
      return { error: uploadErr };
    }

    const normalized = {
      ...created,
      name: created.file_name,
      size_bytes: created.file_size,
    };

    setFiles((prev) => [normalized, ...prev]);
    toast({
      title: 'File uploaded successfully',
      description: `“${normalized.title || normalized.name}” is now stored in your space.`,
      type: 'success',
    });
    return { data: normalized, error: null };
  };

  const handleDownload = async (file) => {
    if (!file?.storage_path) {
      toast({ title: 'Cannot download file', description: 'Missing storage reference.', type: 'error' });
      return;
    }

    const { signedUrl, error: signErr } = await getSignedFileUrl(file.storage_path, {
      download: true,
      fileName: file.file_name || file.name,
    });

    if (signErr || !signedUrl) {
      toast({ title: 'Download failed', description: signErr?.message || 'Could not generate download link', type: 'error' });
      return;
    }

    // Trigger download in browser
    const link = document.createElement('a');
    link.href = signedUrl;
    link.download = file.file_name || file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({ title: 'Download started', description: file.name, type: 'success' });
  };

  const handleDeleteConfirm = async (file) => {
    // Soft delete: move to trash, show toast with Undo
    await softDeleteFileRecord(file, user.id);
    setFiles((prev) => prev.filter((f) => f.id !== file.id));
    if (selected?.id === file.id) setSelected(null);
    if (previewFile?.id === file.id) setPreviewFile(null);

    toast({
      title: 'File moved to Trash',
      description: `“${file.name || file.file_name}” is soft-deleted (quota unlinked in Trash).`,
      type: 'success',
      action: {
        label: 'Undo',
        onClick: async () => {
          await restoreFileRecord(file.id, user?.id);
          fetchFiles();
          toast({ title: 'File restored', type: 'success' });
        },
      },
    });
    return { error: null };
  };

  const handleUpdateMetadata = async (fileId, patch) => {
    const { data: updated, error: updateErr } = await updateFileMetadata(fileId, user.id, patch);
    if (updateErr) {
      toast({ title: 'Failed to update metadata', description: updateErr.message, type: 'error' });
      return { error: updateErr };
    }

    const normalized = {
      ...updated,
      name: updated.file_name,
      size_bytes: updated.file_size,
    };

    setFiles((prev) => prev.map((f) => (f.id === fileId ? normalized : f)));
    if (selected?.id === fileId) setSelected(normalized);
    toast({ title: 'File details updated', type: 'success' });
    return { data: normalized, error: null };
  };

  const handleConvertToTask = async (file) => {
    const { data: task, error: convErr } = await convertFileToTask({
      file,
      userId: user.id,
      workspaceId: file.workspace_id || workspaceId || workspaces[0]?.id,
    });

    if (convErr) {
      toast({ title: 'Could not convert to task', description: convErr.message, type: 'error' });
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
      title: 'Task created from file',
      description: `“${task.title}” is now active in your task list.`,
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
        const matchesStatus = statusFilter === 'all' || (f.status || 'todo') === statusFilter;
        const matchesCat = categoryFilter === 'All' || (f.category || 'General') === categoryFilter;
        const searchTarget = `${f.title || ''} ${f.name || f.file_name || ''} ${f.personal_note || ''}`.toLowerCase();
        const matchesQuery = !q || searchTarget.includes(q);
        return matchesKind && matchesStatus && matchesCat && matchesQuery;
      })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [files, query, kind, statusFilter, categoryFilter, folderSpaceId, currentFolderId]);

  const childFolders = useMemo(
    () => spaceFolders.filter((f) => (f.parent_id || null) === currentFolderId).sort((a, b) => a.name.localeCompare(b.name)),
    [spaceFolders, currentFolderId],
  );

  const isReadOnly = scoped ? Boolean(workspace?.my_role === 'viewer' || workspace?.is_readonly) : spaceIsReadOnly(browseSpaceId);
  const inFolderView = Boolean(folderSpaceId) && !searching;

  const actions = (
    <>
      <Button
        variant={activeTab === 'io-scheduler' ? 'primary' : 'secondary'}
        icon={HardDrive}
        onClick={() => setActiveTab(activeTab === 'io-scheduler' ? 'files' : 'io-scheduler')}
      >
        {activeTab === 'io-scheduler' ? 'Files View' : 'I/O Simulator'}
      </Button>
      <Button
        variant="secondary"
        icon={Trash2}
        onClick={() => setTrashOpen(true)}
      >
        {t('files.trash') || (lang === 'ar' ? 'سلة المهملات' : 'Trash')}
      </Button>
      {!isReadOnly && (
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
              {workspace?.name} Files
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              Documents and private storage in this space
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

      {/* Main Mode Switcher Pill */}
      <div className="flex items-center justify-between border-b border-ink-100 pb-3 dark:border-ink-800">
        <SegmentedControl
          label="Mode"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'files', label: 'File Management', icon: FilesIcon },
            { value: 'io-scheduler', label: 'I/O Disk Simulation', icon: HardDrive },
          ]}
        />
        <span className="text-xs text-ink-400 hidden sm:inline">
          {files.length} stored files · {formatBytes(totalBytes)}
        </span>
      </div>

      {error && (
        <div className="mb-5">
          <Alert
            tone="error"
            title="Failed to load files"
            action={
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={fetchFiles}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      )}

      {/* Active Tab View */}
      {activeTab === 'io-scheduler' ? (
        <DiskScheduler />
      ) : (
        <>
          {/* Dropzone & Storage Quota Card */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              {!isReadOnly ? (
                <FileDropzone
                  onTriggerUpload={() => {
                    setDroppedInitialFile(null);
                    setUploadOpen(true);
                  }}
                  onFileDropped={(dropped) => {
                    setDroppedInitialFile(dropped);
                    setUploadOpen(true);
                  }}
                />
              ) : (
                <Card className="flex h-full flex-col items-center justify-center p-6 text-center">
                  <FolderOpen className="mb-2 size-8 text-ink-400" />
                  <p className="text-sm font-semibold text-ink-800 dark:text-ink-200">
                    Read-Only Access
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    You have viewer rights in this space. You can view, search, and download files.
                  </p>
                </Card>
              )}
            </div>
            <Card className="flex flex-col justify-center">
              <p className="text-sm font-medium text-ink-500 dark:text-ink-400">
                {scoped ? 'Used by this space' : 'Files storage quota'}
              </p>
              <p className="mt-1 text-2xl font-bold text-ink-900 dark:text-white">
                {formatBytes(totalBytes)}
              </p>
              <ProgressBar
                value={(totalBytes / STORAGE_QUOTA_BYTES) * 100}
                className="mt-3"
                label="Storage used"
              />
              <p className="mt-2 text-xs text-ink-500 dark:text-ink-400">
                {files.length} files · 50 MB max per file · {formatBytes(STORAGE_QUOTA_BYTES)} quota
              </p>
            </Card>
          </div>

          {/* Search, Filter & View Controls */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search files by title, name, or note…"
              className="w-full min-w-0 lg:w-72"
              aria-label="Search files"
            />
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <Select
                aria-label="File type"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                options={KINDS.map((k) => ({ value: k, label: k === 'All' ? 'All types' : k }))}
                className="w-full min-w-0 sm:w-auto"
              />
              <Select
                aria-label="Filter status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All statuses' },
                  ...TASK_STATUSES.map((s) => ({ value: s.value, label: s.label })),
                ]}
                className="w-full min-w-0 sm:w-auto"
              />
              <Select
                aria-label="Filter category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[
                  { value: 'All', label: 'All categories' },
                  ...FILE_CATEGORIES.map((c) => ({ value: c, label: c })),
                ]}
                className="w-full min-w-0 sm:w-auto"
              />
            </div>
            <SegmentedControl
              label="View"
              className="max-w-full overflow-x-auto lg:ms-auto"
              value={view}
              onChange={setView}
              options={[
                { value: 'grid', label: 'Grid', icon: LayoutGrid },
                { value: 'list', label: 'Table', icon: List },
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
            <div className="flex min-h-48 items-center justify-center rounded-3xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
              <Spinner className="size-6 text-brand-500" />
              <span className="ms-2 text-sm text-ink-500">Loading documents…</span>
            </div>
          ) : visible.length === 0 && inFolderView && currentFolderId ? (
            <p className="rounded-3xl border border-dashed border-ink-200 p-8 text-center text-sm text-ink-500 dark:border-ink-700 dark:text-ink-400">
              {t('folders.emptyFolder')}
            </p>
          ) : visible.length === 0 && inFolderView && childFolders.length > 0 ? null : visible.length === 0 ? (
            <EmptyState
              icon={FolderOpen}
              title="No files found"
              description={
                files.length
                  ? 'Try another search keyword or filter.'
                  : 'Get started by uploading your first document or asset to this space.'
              }
              action={
                !isReadOnly ? (
                  <Button icon={Upload} onClick={() => { setDroppedInitialFile(null); setUploadOpen(true); }}>
                    Upload File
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
            />
          ) : (
            <FileTable
              files={visible}
              onSelect={setSelected}
              onPreview={(f) => setPreviewFile(f)}
              onDownload={handleDownload}
              onDelete={!isReadOnly ? (f) => setDeletingFile(f) : undefined}
              showSpace={!scoped}
              getSpace={getSpace}
              getFolderLabel={getFolderLabel}
              folderHeader={t('folders.moveTo')}
            />
          )}
        </>
      )}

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
          onDelete={!spaceIsReadOnly(selected.workspace_id) && !isReadOnly ? (f) => {
            setSelected(null);
            setDeletingFile(f);
          } : undefined}
          onUpdateMetadata={!isReadOnly ? handleUpdateMetadata : undefined}
          onConvertToTask={!isReadOnly ? handleConvertToTask : undefined}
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
        workspaces={workspaces}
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
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        onRestored={fetchFiles}
      />
    </div>
  );
}
