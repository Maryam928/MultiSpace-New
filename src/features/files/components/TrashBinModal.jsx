import { useState, useEffect } from 'react';
import { Trash2, RotateCcw, AlertTriangle, FileText, CheckCircle2, HardDrive, RefreshCw, Layers } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import { getLocalTrashFiles, restoreFileRecord, deleteFileRecord } from '../../../services/files.service';
import { getLocalTrashTasks, restoreTask, deleteTask } from '../../../services/tasks.service';
import { getLocalTrashSpaces, restoreWorkspace, deleteWorkspace } from '../../../services/workspaces.service';
import { formatBytes, formatRelative } from '../../../utils/format';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';

export default function TrashBinModal({ open, onClose, onRestored, initialTab = 'files' }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { lang } = useT();
  const isAr = lang === 'ar';

  const [trashFiles, setTrashFiles] = useState([]);
  const [trashTasks, setTrashTasks] = useState([]);
  const [trashSpaces, setTrashSpaces] = useState([]);
  const [activeTab, setActiveTab] = useState(initialTab); // 'spaces' | 'files' | 'tasks'
  const [busyId, setBusyId] = useState(null);
  const [clearing, setClearing] = useState(false);

  const loadTrash = () => {
    setTrashFiles(getLocalTrashFiles());
    setTrashTasks(getLocalTrashTasks());
    setTrashSpaces(getLocalTrashSpaces());
  };

  useEffect(() => {
    if (open) {
      loadTrash();
      if (initialTab) setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  const totalTrashBytes = trashFiles.reduce((s, f) => s + (f.size_bytes || f.file_size || 0), 0);

  const handleRestoreFile = async (file) => {
    setBusyId(file.id);
    await restoreFileRecord(file.id, user?.id);
    setBusyId(null);
    loadTrash();
    if (onRestored) onRestored();
    toast({
      type: 'success',
      title: isAr ? 'تمت استعادة الملف' : 'File restored',
      description: isAr ? `تمت إعادة “${file.name || file.file_name}” إلى القائمة النشطة.` : `"${file.name || file.file_name}" restored to active list.`,
    });
  };

  const handlePermanentDeleteFile = async (file) => {
    setBusyId(file.id);
    await deleteFileRecord(file.id, user?.id, file.storage_path);
    setBusyId(null);
    loadTrash();
    if (onRestored) onRestored();
    toast({
      type: 'success',
      title: isAr ? 'تم حذف الملف نهائياً واسترجاع المساحة' : 'File permanently deleted',
      description: isAr ? `تم تحرير ${formatBytes(file.size_bytes || file.file_size || 0)} من مساحة التخزين.` : `Reclaimed ${formatBytes(file.size_bytes || file.file_size || 0)} of quota.`,
    });
  };

  const handleRestoreTask = async (task) => {
    setBusyId(task.id);
    await restoreTask(task.id, user?.id);
    setBusyId(null);
    loadTrash();
    if (onRestored) onRestored();
    toast({
      type: 'success',
      title: isAr ? 'تمت استعادة المهمة' : 'Task restored',
    });
  };

  const handlePermanentDeleteTask = async (task) => {
    setBusyId(task.id);
    await deleteTask(task.id, user?.id);
    setBusyId(null);
    loadTrash();
    if (onRestored) onRestored();
    toast({
      type: 'success',
      title: isAr ? 'تم حذف المهمة نهائياً' : 'Task permanently deleted',
    });
  };

  const handleRestoreSpace = async (space) => {
    setBusyId(space.id);
    await restoreWorkspace(space.id, user?.id);
    setBusyId(null);
    loadTrash();
    if (onRestored) onRestored();
    toast({
      type: 'success',
      title: isAr ? 'تمت استعادة المساحة' : 'Space restored',
      description: isAr
        ? `تمت إعادة “${space.name}” إلى قائمة المساحات النشطة.`
        : `“${space.name}” restored to your active spaces.`,
    });
  };

  const handlePermanentDeleteSpace = async (space) => {
    setBusyId(space.id);
    await deleteWorkspace(space.id, user?.id);
    setBusyId(null);
    loadTrash();
    if (onRestored) onRestored();
    toast({
      type: 'success',
      title: isAr ? 'تم حذف المساحة نهائياً' : 'Space permanently deleted',
    });
  };

  const handleEmptyTrash = async () => {
    setClearing(true);
    for (const s of trashSpaces) {
      await deleteWorkspace(s.id, user?.id);
    }
    for (const f of trashFiles) {
      await deleteFileRecord(f.id, user?.id, f.storage_path);
    }
    for (const t of trashTasks) {
      await deleteTask(t.id, user?.id);
    }
    setClearing(false);
    loadTrash();
    if (onRestored) onRestored();
    toast({
      type: 'success',
      title: isAr ? 'تم إفراغ سلة المهملات' : 'Trash emptied',
      description: isAr ? 'تم حذف جميع العناصر واسترجاع حصة التخزين بالكامل.' : 'All items permanently purged and quota reclaimed.',
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAr ? 'سلة المهملات واسترجاع التخزين' : 'Trash Bin & Quota Reclamation'}
      description={
        isAr
          ? 'المفاهيم: الحذف المرن (Soft Delete) مقابل الحذف الفيزيائي (Reclaim Quota). الملفات هنا تحتفظ بحصتها حتى يتم الحذف النهائي.'
          : 'OS concept: Soft-deleted items remain unlinked but reserve quota until purged.'
      }
      size="lg"
    >
      <div className="space-y-4">
        {/* Quota reservation banner */}
        <div className="flex items-center justify-between rounded-2xl border border-amber-200/80 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <HardDrive className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>{isAr ? 'المساحة المحجوزة في السلة:' : 'Reserved in Trash:'}</strong>{' '}
              {formatBytes(totalTrashBytes)} ({trashSpaces.length} {isAr ? 'مساحات' : 'spaces'}, {trashFiles.length} {isAr ? 'ملفات' : 'files'}, {trashTasks.length} {isAr ? 'مهام' : 'tasks'})
            </span>
          </div>
          {(trashSpaces.length > 0 || trashFiles.length > 0 || trashTasks.length > 0) && (
            <Button
              size="sm"
              variant="danger"
              icon={Trash2}
              loading={clearing}
              onClick={handleEmptyTrash}
            >
              {isAr ? 'إفراغ السلة' : 'Empty Trash'}
            </Button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-ink-100 pb-2 dark:border-ink-800">
          <button
            type="button"
            onClick={() => setActiveTab('spaces')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'spaces'
                ? 'bg-brand-500 text-white'
                : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800'
            }`}
          >
            <Layers className="size-3.5" />
            {isAr ? 'المساحات المحذوفة' : 'Deleted Spaces'} ({trashSpaces.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('files')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'files'
                ? 'bg-brand-500 text-white'
                : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800'
            }`}
          >
            <FileText className="size-3.5" />
            {isAr ? 'الملفات المحذوفة' : 'Deleted Files'} ({trashFiles.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tasks')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'tasks'
                ? 'bg-brand-500 text-white'
                : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800'
            }`}
          >
            <CheckCircle2 className="size-3.5" />
            {isAr ? 'المهام المحذوفة' : 'Deleted Tasks'} ({trashTasks.length})
          </button>
        </div>

        {/* Content list */}
        {activeTab === 'spaces' ? (
          trashSpaces.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-400">
              {isAr ? 'لا توجد مساحات في سلة المهملات' : 'No deleted spaces in trash'}
            </div>
          ) : (
            <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">
              {trashSpaces.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-ink-900 dark:text-white">
                      {s.name}
                    </p>
                    <p className="text-[11px] text-ink-400">
                      {s.type || 'space'} · {isAr ? 'حُذفت' : 'Deleted'}{' '}
                      {s.deleted_at ? formatRelative(s.deleted_at) : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={RotateCcw}
                      loading={busyId === s.id}
                      onClick={() => handleRestoreSpace(s)}
                    >
                      {isAr ? 'استعادة' : 'Restore'}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={Trash2}
                      loading={busyId === s.id}
                      onClick={() => handlePermanentDeleteSpace(s)}
                    >
                      {isAr ? 'حذف نهائي' : 'Purge'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : activeTab === 'files' ? (
          trashFiles.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-400">
              {isAr ? 'لا توجد ملفات في سلة المهملات' : 'No deleted files in trash'}
            </div>
          ) : (
            <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">
              {trashFiles.map((f) => (
                <li key={f.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-ink-900 dark:text-white">
                      {f.name || f.file_name}
                    </p>
                    <p className="text-[11px] text-ink-400">
                      {formatBytes(f.size_bytes || f.file_size || 0)} · {isAr ? 'حُذف' : 'Deleted'}{' '}
                      {f.deleted_at ? formatRelative(f.deleted_at) : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={RotateCcw}
                      loading={busyId === f.id}
                      onClick={() => handleRestoreFile(f)}
                    >
                      {isAr ? 'استعادة' : 'Restore'}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={Trash2}
                      loading={busyId === f.id}
                      onClick={() => handlePermanentDeleteFile(f)}
                    >
                      {isAr ? 'حذف نهائي' : 'Purge'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          trashTasks.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-400">
              {isAr ? 'لا توجد مهام في سلة المهملات' : 'No deleted tasks in trash'}
            </div>
          ) : (
            <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">
              {trashTasks.map((t) => (
                <li key={t.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-xs font-semibold text-ink-900 dark:text-white">
                      {t.title}
                    </p>
                    <p className="text-[11px] text-ink-400">
                      P{t.priority || 3} · {isAr ? 'حُذفت' : 'Deleted'}{' '}
                      {t.deleted_at ? formatRelative(t.deleted_at) : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={RotateCcw}
                      loading={busyId === t.id}
                      onClick={() => handleRestoreTask(t)}
                    >
                      {isAr ? 'استعادة' : 'Restore'}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={Trash2}
                      loading={busyId === t.id}
                      onClick={() => handlePermanentDeleteTask(t)}
                    >
                      {isAr ? 'حذف نهائي' : 'Purge'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )
        )}
      </div>
    </Modal>
  );
}
