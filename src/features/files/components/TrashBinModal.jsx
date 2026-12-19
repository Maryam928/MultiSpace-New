import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, HardDrive, Layers, RefreshCw, RotateCcw, Trash2, XCircle } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Spinner from '../../../components/ui/Spinner';
import { restoreFileRecord, deleteFileRecord } from '../../../services/files.service';
import { restoreTask, deleteTask } from '../../../services/tasks.service';
import { restoreWorkspace, deleteWorkspace } from '../../../services/workspaces.service';
import {
  discardLegacyTrashItem,
  getTrashMigrationReport,
  listStorageCleanupJobs,
  loadTrashContents,
  migrateLocalTrashOnce,
  processStorageCleanupJobs,
  retryStorageCleanupJob,
} from '../../../services/hiddenItems.service';
import { getMemorySettings } from '../../../services/memory.service';
import { formatBytes, formatRelative } from '../../../utils/format';
import { useAuth } from '../../../contexts/AuthContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';
import { cn } from '../../../utils/cn';

/**
 * Trash.
 *  - Restore: un-hide personal items, or restore an owner-hidden item for the Space.
 *  - Delete permanently: removes the item for EVERY member of its Space (shared),
 *    only when the existing permissions allow it, after an explicit confirmation.
 *  - Empty trash: permanent deletion of the selected items, same confirmation,
 *    with a result for each item (nothing is reported as done unless it was).
 */
export default function TrashBinModal({ open, onClose, onRestored, initialTab = 'files' }) {
  const { user } = useAuth();
  const { workspaces } = useWorkspaces();
  const { toast } = useToast();
  const { lang } = useT();
  const isAr = lang === 'ar';
  const tr = (en, ar) => (isAr ? ar : en);

  const [contents, setContents] = useState({ tasks: [], files: [], spaces: [], archivedSpaces: [] });
  const [jobs, setJobs] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [busyId, setBusyId] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [confirm, setConfirm] = useState(null); // { items: [...] }
  const [working, setWorking] = useState(false);
  const [results, setResults] = useState(null); // [{ item, status }]
  const [hasMemory, setHasMemory] = useState(false);
  const [forgetMemory, setForgetMemory] = useState(false); // unchecked by default

  const roleOf = useCallback((workspaceId) => workspaces.find((w) => w.id === workspaceId)?.my_role || null, [workspaces]);
  const spaceName = useCallback(
    (workspaceId) => workspaces.find((w) => w.id === workspaceId)?.name
      || contents.spaces.find((s) => s.id === workspaceId && !s.access_lost)?.name
      || tr('Shared space', 'مساحة مشتركة'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaces, contents.spaces, isAr],
  );

  /** Same rules as the database (RLS); the RPC is the final authority. */
  const canPurge = useCallback(
    (item) => {
      if (!user || item.row.access_lost) return false;
      if (item.kind === 'space' || item.kind === 'archived') return item.row.user_id === user.id;
      const role = roleOf(item.row.workspace_id);
      if (item.kind === 'task') return role === 'owner' || role === 'editor';
      if (item.kind === 'file') return role === 'owner' || role === 'editor';
      return false;
    },
    [user, roleOf],
  );

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    const [c, j, m] = await Promise.all([loadTrashContents(user.id), listStorageCleanupJobs(), getMemorySettings(user.id)]);
    setHasMemory(Boolean(m.data));
    setContents(c);
    setJobs(j.data || []);
    setReport(getTrashMigrationReport());
    setLoading(false);
    if (c.error) toast({ type: 'error', title: tr('Could not load the Trash', 'تعذّر تحميل السلة'), description: c.error.message });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab || 'files');
    setSelected(new Set());
    setConfirm(null);
    setResults(null);
    load();
  }, [open, initialTab, load]);

  const items = useMemo(() => ({
    spaces: [
      ...contents.spaces.map((row) => ({ kind: 'space', row, key: `space:${row.id}` })),
      ...contents.archivedSpaces.map((row) => ({ kind: 'archived', row, key: `archived:${row.id}` })),
    ],
    files: contents.files.map((row) => ({ kind: 'file', row, key: `file:${row.id}` })),
    tasks: contents.tasks.map((row) => ({ kind: 'task', row, key: `task:${row.id}` })),
  }), [contents]);
  const allItems = useMemo(() => [...items.spaces, ...items.files, ...items.tasks], [items]);
  const totalBytes = contents.files.reduce((s, f) => s + (f.file_size || 0), 0);

  const afterChange = async () => {
    await load();
    onRestored?.();
  };

  const handleRestore = async (item) => {
    setBusyId(item.key);
    const fn = item.kind === 'task' ? restoreTask(item.row.id, user?.id)
      : item.kind === 'file' ? restoreFileRecord(item.row.id, user?.id)
      : restoreWorkspace(item.row.id, user?.id, { archived: item.kind === 'archived' });
    const { error } = await fn;
    setBusyId(null);
    if (error) {
      toast({ type: 'error', title: tr('Could not restore', 'تعذّرت الاستعادة'), description: error.message });
      return;
    }
    toast({ type: 'success', title: tr('Restored', 'تمت الاستعادة') });
    await afterChange();
  };

  const purgeOne = async (item) => {
    const opts = { forgetMemory: hasMemory && forgetMemory };
    const res = item.kind === 'task' ? await deleteTask(item.row.id, user?.id, opts)
      : item.kind === 'file' ? await deleteFileRecord(item.row.id, user?.id, opts)
      : await deleteWorkspace(item.row.id, user?.id, opts);
    if (!res.error) return opts.forgetMemory ? 'deleted_forgotten' : 'deleted';
    return ['not_permitted', 'not_found', 'memory_unavailable'].includes(res.error.code) ? res.error.code : 'error';
  };

  const runConfirmedPurge = async () => {
    if (!confirm) return;
    setWorking(true);
    const out = [];
    for (const item of confirm.items) {
      // Each item is its own transaction: one failure never blocks the rest.
      // eslint-disable-next-line no-await-in-loop
      out.push({ item, status: item.row.access_lost ? 'no_access' : canPurge(item) ? await purgeOne(item) : 'not_permitted' });
    }
    await processStorageCleanupJobs();
    setWorking(false);
    setConfirm(null);
    setSelected(new Set());
    setResults(out);
    await afterChange();
  };

  const openConfirm = (list) => { setForgetMemory(false); setConfirm({ items: list }); };

  const toggle = (key) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const itemLabel = (item) => (item.kind === 'task' ? item.row.title : item.kind === 'file' ? item.row.file_name : item.row.name)
    || tr('Item no longer available', 'عنصر مش متاح');
  const blockedReason = (item) => reasonText(item.row.access_lost ? 'no_access' : 'not_permitted');
  const reasonText = (status) => ({
    deleted: tr('Deleted for everyone', 'اتحذفت عند كل الأعضاء'),
    deleted_forgotten: tr('Deleted for everyone and removed from your MIA memory', 'اتحذفت عند كل الأعضاء واتشالت من ذاكرة MIA بتاعتك'),
    memory_unavailable: tr('Not deleted: removing from MIA memory is not available on this server yet', 'ماتحذفتش: المسح من ذاكرة MIA مش متاح على السيرفر لسه'),
    not_permitted: tr('Not allowed: only a Space editor or owner can delete shared content', 'مش مسموح: حذف المحتوى المشترك متاح لمحرر المساحة أو صاحبها بس'),
    not_found: tr('Already gone', 'مش موجودة أصلاً'),
    no_access: tr('You are no longer a member of this space, so you can’t delete it for others', 'العضوية في المساحة دي انتهت، فمينفعش تتحذف عند الباقيين'),
    error: tr('Failed — try again', 'فشل — إعادة المحاولة'),
  }[status]);
  const legacyReason = (r) => ({
    not_found: tr('no longer exists', 'مابقتش موجودة'),
    no_access: tr('you no longer have access', 'مابقاش عندك صلاحية'),
    invalid: tr('incomplete old record', 'سجل قديم ناقص'),
    unreadable: tr('unreadable on this device', 'مش مقروء على الجهاز ده'),
    network: tr('connection problem', 'مشكلة اتصال'),
  }[r] || r);

  const confirmSpaces = confirm
    ? [...new Set(confirm.items.map((i) => (i.kind === 'space' || i.kind === 'archived' ? i.row.id : i.row.workspace_id)))]
    : [];
  const confirmBlocked = confirm ? confirm.items.filter((i) => !canPurge(i)).length : 0;

  const tabs = [
    { id: 'spaces', icon: Layers, label: tr('Spaces', 'المساحات'), list: items.spaces },
    { id: 'files', icon: FileText, label: tr('Files', 'الملفات'), list: items.files },
    { id: 'tasks', icon: CheckCircle2, label: tr('Tasks', 'المهام'), list: items.tasks },
  ];
  const current = tabs.find((t) => t.id === activeTab) || tabs[1];
  const waitingJobs = jobs.filter((j) => j.status === 'pending' && j.awaiting_uploader && j.object_owner !== user?.id);
  const pendingJobs = jobs.filter((j) => j.status === 'pending' && !waitingJobs.includes(j));
  const failedJobs = jobs.filter((j) => j.status === 'failed' || j.status === 'needs_admin');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr('Trash', 'سلة المهملات')}
      description={tr(
        'Your personal hides stay private. Items moved to Trash by a Space owner are hidden from every member until restored. Completed tasks move to the Space owner’s Trash after 30 days; restoring one starts a new 30-day period.',
        'العناصر اللي بتخفيها لنفسك تفضل ظاهرة لباقي الأعضاء. العناصر اللي ينقلها مالك المساحة للسلة بتختفي من عند الكل لحد ما يستعيدها. المهام المكتملة تنتقل لسلة مالك المساحة بعد 30 يوم، واستعادتها تبدأ مهلة 30 يوم جديدة.',
      )}
      size="lg"
    >
      {confirm ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">
                {tr(`Delete ${confirm.items.length} item(s) permanently?`, `حذف ${confirm.items.length} عنصر نهائياً؟`)}
              </p>
              <p>{tr('They will be removed for every member of their space. This cannot be undone.', 'هتتحذف عند كل أعضاء المساحة، ومش هينفع ترجع.')}</p>
              <p className="text-xs">{tr('Spaces affected:', 'المساحات المتأثرة:')} {confirmSpaces.map((id) => spaceName(id)).join('، ')}</p>
              {confirmBlocked > 0 && (
                <p className="text-xs">
                  {tr(`${confirmBlocked} item(s) can't be deleted with your permissions and will stay in your Trash.`, `${confirmBlocked} عنصر مش هينفع يتحذف بصلاحياتك، وهيفضل في سلتك.`)}
                </p>
              )}
            </div>
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-xs text-ink-700 dark:text-ink-300">
            {confirm.items.map((i) => (
              <li key={i.key} className="flex justify-between gap-2">
                <span className="truncate">{itemLabel(i)}</span>
                <span className="shrink-0 text-ink-400">{canPurge(i) ? '' : i.row.access_lost ? tr('no access', 'مفيش صلاحية') : tr('not allowed', 'مش مسموح')}</span>
              </li>
            ))}
          </ul>
          {hasMemory && (
            <label className="flex items-start gap-2 text-xs text-ink-700 dark:text-ink-300">
              <input
                type="checkbox"
                checked={forgetMemory}
                onChange={(e) => setForgetMemory(e.target.checked)}
                className="mt-0.5 size-4 accent-brand-600"
              />
              <span>
                {tr('Also delete from MIA memory', 'الحذف من ذاكرة MIA أيضًا')}
                <span className="block text-ink-400">{tr(
                  'Only your own memory. If unchecked, your history of these items is kept.',
                  'ذاكرتك بس. لو مش متعلّم، تاريخك مع العناصر دي بيفضل محفوظ.',
                )}</span>
              </span>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={working}>{tr('Cancel', 'إلغاء')}</Button>
            <Button variant="danger" icon={Trash2} loading={working} onClick={runConfirmedPurge}>
              {tr('Delete permanently', 'حذف نهائي')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Results of the last permanent deletion */}
          {results && (
            <div className="rounded-xl border border-ink-200 p-3 text-xs dark:border-ink-700">
              <div className="mb-2 flex items-center justify-between">
                <p className="font-semibold text-ink-900 dark:text-white">{tr('Result', 'النتيجة')}</p>
                <button type="button" className="text-ink-400 hover:text-ink-700" onClick={() => setResults(null)}>{tr('Dismiss', 'إخفاء')}</button>
              </div>
              <ul className="space-y-1">
                {results.map(({ item, status }) => (
                  <li key={item.key} className="flex items-center gap-2">
                    {status.startsWith('deleted') ? <CheckCircle2 className="size-3.5 text-mint-600" /> : <XCircle className="size-3.5 text-rose-500" />}
                    <span className="min-w-0 flex-1 truncate">{itemLabel(item)}</span>
                    <span className="shrink-0 text-ink-500">{reasonText(status)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Old device trash that could not be moved */}
          {report?.failed?.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="font-semibold">
                  {tr(`${report.failed.length} item(s) from this device's old Trash couldn't be moved`, `${report.failed.length} عنصر من سلة الجهاز القديمة ماتنقلوش`)}
                </p>
                <Button size="sm" variant="secondary" icon={RefreshCw} onClick={async () => { await migrateLocalTrashOnce(user?.id); await afterChange(); }}>
                  {tr('Try again', 'إعادة المحاولة')}
                </Button>
              </div>
              <ul className="space-y-1">
                {report.failed.map((f) => (
                  <li key={`${f.type}:${f.id}`} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{f.name || f.id} · {legacyReason(f.reason)}</span>
                    {f.id && (
                      <button type="button" className="shrink-0 underline" onClick={() => { discardLegacyTrashItem(f.type, f.id); setReport(getTrashMigrationReport()); }}>
                        {tr('Remove from list', 'إزالة من القايمة')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Storage cleanup outbox */}
          {(pendingJobs.length > 0 || waitingJobs.length > 0 || failedJobs.length > 0) && (
            <div className="rounded-xl border border-ink-200 p-3 text-xs dark:border-ink-700">
              <p className="flex items-center gap-2 font-semibold text-ink-900 dark:text-white">
                <HardDrive className="size-4 text-ink-500" />
                {tr('Freeing storage', 'تحرير مساحة التخزين')}
              </p>
              {pendingJobs.length > 0 && (
                <p className="mt-1 text-ink-500">{tr(`${pendingJobs.length} deleted file(s) are still being removed from storage.`, `${pendingJobs.length} ملف محذوف لسه بيتشال من التخزين.`)}</p>
              )}
              {waitingJobs.length > 0 && (
                <p className="mt-1 text-ink-500">
                  {tr(`${waitingJobs.length} file(s) can only be removed by the person who uploaded them. It happens automatically the next time they open MultiSpace.`, `${waitingJobs.length} ملف مايقدرش يشيلهم غير اللي رفعهم، وده هيحصل تلقائياً أول ما يفتح MultiSpace.`)}
                </p>
              )}
              {failedJobs.map((j) => (
                <div key={j.id} className="mt-1.5 flex items-center gap-2 text-rose-600 dark:text-rose-300">
                  <span className="min-w-0 flex-1 truncate">
                    {j.file_name || j.object_path} · {j.status === 'needs_admin'
                      ? tr('the uploader’s account is gone — an admin must remove it', 'حساب اللي رفعه اتحذف — لازم أدمن يشيله')
                      : tr('could not be removed', 'ماتشالش')}
                  </span>
                  <Button size="sm" variant="ghost" icon={RefreshCw} onClick={async () => { await retryStorageCleanupJob(j.id); await processStorageCleanupJobs(); await load(); }}>
                    {tr('Retry', 'إعادة')}
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ink-50 p-3 text-xs text-ink-600 dark:bg-ink-850 dark:text-ink-300">
            <span>
              {formatBytes(totalBytes)} · {items.spaces.length} {tr('spaces', 'مساحات')} · {contents.files.length} {tr('files', 'ملفات')} · {contents.tasks.length} {tr('tasks', 'مهام')}
            </span>
            <div className="flex gap-2">
              {selected.size > 0 && (
                <Button size="sm" variant="secondary" icon={Trash2} onClick={() => openConfirm(allItems.filter((i) => selected.has(i.key)))}>
                  {tr(`Delete selected (${selected.size})`, `حذف المحدد (${selected.size})`)}
                </Button>
              )}
              {allItems.length > 0 && (
                <Button size="sm" variant="danger" icon={Trash2} onClick={() => openConfirm(allItems)}>
                  {tr('Empty Trash', 'إفراغ السلة')}
                </Button>
              )}
            </div>
          </div>

          <div className="flex gap-2 border-b border-ink-100 pb-2 dark:border-ink-800">
            {tabs.map(({ id, icon: Icon, label, list }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                  activeTab === id ? 'bg-brand-600 text-on-brand' : 'text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800',
                )}
              >
                <Icon className="size-3.5" />
                {label} ({list.length})
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex justify-center py-8"><Spinner className="size-6 text-brand-500" /></div>
          ) : current.list.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-400">{tr('Nothing here', 'مفيش حاجة هنا')}</div>
          ) : (
            <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">
              {current.list.map((item) => {
                const allowed = canPurge(item);
                return (
                  <li key={item.key} className="flex items-center gap-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={selected.has(item.key)}
                      onChange={() => toggle(item.key)}
                      aria-label={tr(`Select ${itemLabel(item)}`, `تحديد ${itemLabel(item)}`)}
                      className="size-4 accent-brand-600"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-ink-900 dark:text-white">{itemLabel(item)}</p>
                      <p className="text-[11px] text-ink-400">
                        {item.row.access_lost
                          ? tr('You no longer have access to this space · kept in your Trash', 'مابقاش عندك صلاحية على المساحة دي · محفوظة في سلتك')
                          : item.kind === 'archived'
                          ? tr('Archived for everyone (older trash)', 'مؤرشفة عند الكل (من السلة القديمة)')
                          : item.kind === 'space'
                            ? tr('Hidden for you', 'مخفية عندك')
                            : `${spaceName(item.row.workspace_id)}${item.kind === 'file' ? ` · ${formatBytes(item.row.file_size || 0)}` : ''}`}
                        {item.row.access_lost && item.kind !== 'space' ? ` · ${tr('Shared space', 'مساحة مشتركة')}` : ''}
                        {item.row.hidden_at ? ` · ${formatRelative(item.row.hidden_at)}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button size="sm" variant="ghost" icon={RotateCcw} loading={busyId === item.key} onClick={() => handleRestore(item)}>
                        {item.row.access_lost ? tr('Remove from Trash', 'إزالة من السلة') : tr('Restore', 'استعادة')}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        icon={Trash2}
                        disabled={!allowed}
                        title={allowed ? undefined : blockedReason(item)}
                        onClick={() => openConfirm([item])}
                      >
                        {tr('Delete', 'حذف نهائي')}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
