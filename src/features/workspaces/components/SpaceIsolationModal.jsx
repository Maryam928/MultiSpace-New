import { useEffect, useMemo, useState } from 'react';
import {
  Lock,
  Unlock,
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  Circle,
  FolderOpen,
  StickyNote,
  BellOff,
  Cpu,
  Layers,
  Plus,
  Sparkles,
  ExternalLink,
  Eye,
  X,
  Download,
  Plug,
} from 'lucide-react';
import Spinner from '../../../components/ui/Spinner';
import WorkspaceIcon from './WorkspaceIcon';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useFocus, FOCUS_PRESETS } from '../../../contexts/FocusContext';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';
import { updateTask } from '../../../services/tasks.service';
import { loadSpaceNotes, saveSpaceNotes } from '../../../services/spaceNotes.service';
import { getSignedFileUrl } from '../../../services/files.service';
import { getAppsForWorkspace } from '../../../services/connectedApps.service';
import AppIframeView from '../../shortcuts/components/AppIframeView';
import { getAccent } from '../../../lib/constants';
import { formatBytes } from '../../../utils/format';
import { cn } from '../../../utils/cn';

const SWITCH_KEY = 'ms-context-switches';

function readContextSwitches() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const raw = localStorage.getItem(SWITCH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.date === today) return parsed.count || 0;
    }
  } catch {}
  return 0;
}

function incrementContextSwitches() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const next = readContextSwitches() + 1;
    localStorage.setItem(SWITCH_KEY, JSON.stringify({ date: today, count: next }));
    return next;
  } catch {
    return 1;
  }
}

export default function SpaceIsolationModal({ open, workspace, onClose, readOnly = false }) {
  const { workspaces, tasks, files, refreshWorkspaces } = useWorkspaces();
  const { user } = useAuth();
  const { toast } = useToast();
  const { lang } = useT();
  const {
    preset,
    secondsLeft,
    durationSec,
    running,
    activeTask,
    selectPreset,
    toggleRunning,
    reset,
    setActiveTask,
  } = useFocus();

  const [switches, setSwitches] = useState(readContextSwitches);
  const [quickNote, setQuickNote] = useState('');
  const [busyTaskId, setBusyTaskId] = useState(null);
  const [spaceApps, setSpaceApps] = useState([]);
  const [activeFile, setActiveFile] = useState(null); // { file, url, loading, textContent }
  const [activeApp, setActiveApp] = useState(null);   // { name, url }

  // Increment OS context switch counter & load space apps whenever Isolation Mode opens
  useEffect(() => {
    if (!open || !workspace) return;
    setSwitches(incrementContextSwitches());
    setActiveFile(null);
    setActiveApp(null);
    let active = true;
    getAppsForWorkspace(workspace.id, user?.id).then((res) => {
      if (active) {
        setSpaceApps(
          (res.data || []).map((a) => ({
            ...a,
            name: a.app_name || a.name || 'App',
            url: a.app_url || a.url || '',
          })),
        );
      }
    });
    return () => { active = false; };
  }, [open, workspace?.id, user?.id]);

  // Escape key exits Isolation Mode
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const spaceTasks = useMemo(
    () => (workspace ? tasks.filter((t) => t.workspace_id === workspace.id) : []),
    [tasks, workspace],
  );
  const openTasks = useMemo(
    () =>
      spaceTasks
        .filter((t) => t.status !== 'done' && t.status !== 'cancelled')
        .sort((a, b) => (a.priority || 3) - (b.priority || 3)),
    [spaceTasks],
  );
  const doneCount = spaceTasks.filter((t) => t.status === 'done').length;

  const spaceFiles = useMemo(
    () =>
      workspace
        ? files
            .filter((f) => f.workspace_id === workspace.id)
            .map((f) => ({
              ...f,
              name: f.title || f.file_name || f.name || 'Untitled file',
              size_bytes: f.file_size ?? f.size_bytes ?? 0,
            }))
        : [],
    [files, workspace],
  );
  const totalFileBytes = useMemo(
    () => spaceFiles.reduce((sum, f) => sum + (f.size_bytes || 0), 0),
    [spaceFiles],
  );

  if (!open || !workspace) return null;

  const accent = getAccent(workspace.color);
  const suspendedCount = Math.max(0, workspaces.length - 1);
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const timerPct = durationSec > 0 ? Math.round(((durationSec - secondsLeft) / durationSec) * 100) : 0;

  async function handleToggleTaskDone(task) {
    if (readOnly || !user?.id || busyTaskId) return;
    setBusyTaskId(task.id);
    const { error } = await updateTask(task.id, user.id, { status: 'done' });
    setBusyTaskId(null);
    if (error) {
      toast({ type: 'error', title: error.message });
      return;
    }
    await refreshWorkspaces(true);
    toast({
      type: 'success',
      title: lang === 'ar' ? 'تم إنجاز المهمة داخل العزل' : 'Thread completed in isolation',
    });
  }

  function handleSaveQuickNote(e) {
    e.preventDefault();
    if (readOnly) return;
    const text = quickNote.trim();
    if (!text || !user?.id) return;
    const now = new Date().toISOString();
    const existing = loadSpaceNotes(workspace.id, user.id);
    const next = [
      {
        id: `note-${Date.now()}`,
        title: lang === 'ar' ? 'ملاحظة من وضع العزل' : 'Isolation Note',
        content: text,
        color: 'lavender',
        pinned: false,
        created_at: now,
        updated_at: now,
      },
      ...existing,
    ];
    saveSpaceNotes(workspace.id, user.id, next);
    setQuickNote('');
    toast({
      type: 'success',
      title: lang === 'ar' ? 'تم حفظ الملاحظة في ملاحظاتك' : 'Saved to your notes',
    });
  }

  async function handleOpenFile(file) {
    setActiveApp(null);
    setActiveFile({ file, url: null, loading: true, textContent: null });
    const { signedUrl, error } = await getSignedFileUrl(file.storage_path);
    if (error || !signedUrl) {
      toast({
        type: 'error',
        title: lang === 'ar' ? 'تعذر فتح الملف' : 'Could not open file',
        description: error?.message,
      });
      setActiveFile(null);
      return;
    }

    const mime = file.mime_type || '';
    const isText = mime.startsWith('text/') || /\.(md|txt|json|js|jsx|ts|tsx|css|html|py|csv)$/i.test(file.name);
    let textContent = null;
    if (isText) {
      try {
        const res = await fetch(signedUrl);
        if (res.ok) textContent = await res.text();
      } catch {}
    }
    setActiveFile({ file, url: signedUrl, loading: false, textContent });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Isolated Space: ${workspace.name}`}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-ink-950 text-ink-100 animate-fade-in"
    >
      {/* Top accent strip */}
      <div className={cn('h-1.5 w-full shrink-0 bg-gradient-to-r', accent.gradient)} />

      {/* Kernel Isolation Bar */}
      <header className="sticky top-0 z-10 border-b border-ink-800/80 bg-ink-950/90 px-4 py-3 backdrop-blur-md sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <WorkspaceIcon workspace={workspace} size="md" />
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-mint-500/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-mint-400 uppercase">
                  <span className="size-1.5 animate-pulse rounded-full bg-mint-400" />
                  {lang === 'ar' ? 'عملية معزولة · قيد التشغيل' : 'ISOLATED · RUNNING'}
                </span>
                <span className="text-xs font-mono text-ink-400">
                  PID:{workspace.id.slice(0, 6)}
                </span>
              </div>
              <h1 className="mt-0.5 text-lg font-bold text-white sm:text-xl">
                {workspace.name}
              </h1>
            </div>
          </div>

          {/* OS Process Telemetry */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-ink-800 bg-ink-900 px-3 py-1.5 text-ink-300">
              <Layers className="size-3.5 text-amber-400" />
              {lang === 'ar'
                ? `المساحات الأخرى معلّقة (${suspendedCount})`
                : `Other Spaces: SUSPENDED (${suspendedCount})`}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-ink-800 bg-ink-900 px-3 py-1.5 text-ink-300">
              <BellOff className="size-3.5 text-rose-400" />
              {lang === 'ar' ? 'الإشعارات: محجوبة' : 'Notifications: BLOCKED'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-ink-800 bg-ink-900 px-3 py-1.5 font-mono text-ink-300">
              <Cpu className="size-3.5 text-brand-400" />
              {lang === 'ar' ? `تبديل السياق: ${switches}` : `Context Switches: ${switches}`}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-500/15 px-3.5 py-1.5 text-xs font-bold text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500 hover:text-white"
            >
              <Unlock className="size-3.5" />
              {lang === 'ar' ? 'إنهاء العزل (Esc)' : 'Exit Isolation (Esc)'}
            </button>
          </div>
        </div>
      </header>

      {/* Isolated Environment Body */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 p-4 sm:p-8 lg:grid-cols-12">
        {/* Left Column: CPU Burst Timer + Quick Note */}
        <div className="space-y-6 lg:col-span-5">
          {/* CPU Burst Timer Card */}
          <section className="relative overflow-hidden rounded-3xl border border-ink-800 bg-ink-900/90 p-6 animate-rise-in">
            {running && (
              <div className="pointer-events-none absolute inset-0 bg-radial from-brand-500/15 via-transparent to-transparent animate-pulse" />
            )}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="size-4 text-brand-400" />
                <h2 className="text-sm font-bold tracking-wide text-ink-200 uppercase">
                  {lang === 'ar' ? 'مؤقت التركيز المعزول (CPU Burst)' : 'Isolated CPU Burst'}
                </h2>
              </div>
              <div className="flex gap-1">
                {Object.values(FOCUS_PRESETS).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectPreset(p.id)}
                    className={cn(
                      'rounded-lg px-2 py-1 text-[11px] font-mono font-bold transition',
                      preset === p.id
                        ? 'bg-brand-500 text-white'
                        : 'bg-ink-800 text-ink-400 hover:text-white',
                    )}
                  >
                    {p.focusMin}m
                  </button>
                ))}
              </div>
            </div>

            <div className="my-6 text-center">
              <p className="font-mono text-6xl font-bold tracking-tight text-white">
                {mins}:{secs}
              </p>
              <p className="mt-2 text-xs text-ink-400">
                {activeTask
                  ? `${lang === 'ar' ? 'المهمة الحالية:' : 'Active Thread:'} ${activeTask.title}`
                  : lang === 'ar'
                    ? 'اختر مهمة من القائمة لربطها بالجلسة'
                    : 'Select a thread from the list to bind to this burst'}
              </p>
            </div>

            {/* Progress bar */}
            <div className="mb-5 h-2 w-full overflow-hidden rounded-full bg-ink-800">
              <div
                className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-500', accent.gradient)}
                style={{ width: `${timerPct}%` }}
              />
            </div>

            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={toggleRunning}
                className="inline-flex items-center gap-2 rounded-2xl bg-brand-500 px-6 py-2.5 text-sm font-bold text-white shadow-soft transition hover:bg-brand-600 active:scale-95"
              >
                {running ? <Pause className="size-4" /> : <Play className="size-4" />}
                {running
                  ? (lang === 'ar' ? 'إيقاف مؤقت' : 'Pause')
                  : (lang === 'ar' ? 'بدء التشغيل' : 'Start Burst')}
              </button>
              <button
                type="button"
                onClick={reset}
                aria-label="Reset timer"
                className="grid size-10 place-items-center rounded-2xl border border-ink-700 bg-ink-800 text-ink-300 transition hover:bg-ink-700 hover:text-white"
              >
                <RotateCcw className="size-4" />
              </button>
            </div>
          </section>

          {/* Quick Isolated Note */}
          <section className="rounded-3xl border border-ink-800 bg-ink-900/90 p-5">
            <div className="mb-3 flex items-center gap-2">
              <StickyNote className="size-4 text-amber-400" />
              <h2 className="text-sm font-bold text-white">
                {lang === 'ar' ? 'مفكرة المساحة المعزولة' : 'Isolated Space Scratchpad'}
              </h2>
            </div>
            {readOnly ? (
              <p className="text-xs text-ink-400">
                {lang === 'ar' ? 'وضع القراءة فقط: يمكنك المشاهدة بدون إضافة ملاحظات.' : 'Read-only: you can look around without adding notes.'}
              </p>
            ) : (
              <form onSubmit={handleSaveQuickNote} className="space-y-3">
                <textarea
                  rows={3}
                  value={quickNote}
                  onChange={(e) => setQuickNote(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? `اكتب فكرة خاصة بـ ${workspace.name} فقط...`
                      : `Capture a note scoped strictly to ${workspace.name}...`
                  }
                  className="w-full rounded-2xl border border-ink-800 bg-ink-950 p-3 text-sm text-white placeholder:text-ink-500 focus:border-brand-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!quickNote.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-ink-800 px-3.5 py-2 text-xs font-semibold text-ink-200 transition hover:bg-brand-500 hover:text-white disabled:opacity-40"
                >
                  <Plus className="size-3.5" />
                  {lang === 'ar' ? 'حفظ في ملاحظاتي' : 'Save to my notes'}
                </button>
              </form>
            )}
          </section>
        </div>

        {/* Right Column: Active Threads (Tasks) + Mounted Files */}
        <div className="space-y-6 lg:col-span-7">
          {/* Active Threads */}
          <section className="rounded-3xl border border-ink-800 bg-ink-900/90 p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  {lang === 'ar' ? 'المهام المعزولة (Active Threads)' : 'Isolated Threads (Tasks)'}
                </h2>
                <p className="text-xs text-ink-400">
                  {lang === 'ar'
                    ? `${openTasks.length} مفتوحة · ${doneCount} مكتملة داخل ${workspace.name}`
                    : `${openTasks.length} open · ${doneCount} completed inside ${workspace.name}`}
                </p>
              </div>
              <span className="rounded-xl bg-ink-800 px-2.5 py-1 font-mono text-xs text-ink-300">
                {spaceTasks.length} total
              </span>
            </div>

            {openTasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-800 py-10 text-center">
                <Sparkles className="mb-2 size-7 text-mint-400" />
                <p className="text-sm font-semibold text-white">
                  {lang === 'ar' ? 'لا توجد مهام معلقة في هذه المساحة!' : 'All threads in this space are complete!'}
                </p>
                <p className="mt-1 text-xs text-ink-400">
                  {lang === 'ar' ? 'المساحة نظيفة وجاهزة.' : 'Clean isolated state.'}
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5">
                {openTasks.map((task) => {
                  const isBound = activeTask?.id === task.id;
                  return (
                    <li
                      key={task.id}
                      className={cn(
                        'flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition',
                        isBound
                          ? 'border-brand-500/60 bg-brand-500/10'
                          : 'border-ink-800 bg-ink-950/70 hover:border-ink-700',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <button
                          type="button"
                          disabled={readOnly || busyTaskId === task.id}
                          onClick={() => handleToggleTaskDone(task)}
                          title={readOnly
                            ? (lang === 'ar' ? 'قراءة فقط' : 'Read-only')
                            : (lang === 'ar' ? 'تحديد كمكتملة' : 'Mark complete')}
                          className="shrink-0 text-ink-400 transition hover:text-mint-400"
                        >
                          {busyTaskId === task.id ? (
                            <CheckCircle2 className="size-5 animate-pulse text-mint-400" />
                          ) : (
                            <Circle className="size-5" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-white">
                            {task.title}
                          </p>
                          <p className="text-xs text-ink-400">
                            P{task.priority || 3} · {task.estimated_minutes || 30}m
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTask(isBound ? null : task)}
                        className={cn(
                          'shrink-0 rounded-xl px-2.5 py-1 text-xs font-semibold transition',
                          isBound
                            ? 'bg-brand-500 text-white'
                            : 'bg-ink-800 text-ink-300 hover:bg-ink-700 hover:text-white',
                        )}
                      >
                        {isBound
                          ? (lang === 'ar' ? 'قيد التركيز' : 'Focused')
                          : (lang === 'ar' ? 'تركيز' : 'Focus')}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Isolated Workbench: File Viewer or App Viewport */}
          {(activeFile || activeApp) && (
            <section className="overflow-hidden rounded-3xl border border-brand-500/40 bg-ink-900 shadow-lift animate-rise-in">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-800 bg-ink-950/70 px-5 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Eye className="size-4 shrink-0 text-brand-400" />
                  <span className="truncate text-sm font-bold text-white">
                    {activeFile ? activeFile.file.name : activeApp.name}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {(activeFile?.url || activeApp?.url) && (
                    <a
                      href={activeFile ? activeFile.url : activeApp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-ink-800 px-3 py-1.5 text-xs font-semibold text-ink-200 transition hover:bg-brand-500 hover:text-white"
                    >
                      <ExternalLink className="size-3.5" />
                      {lang === 'ar' ? 'فتح في نافذة جديدة' : 'Open in New Tab'}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFile(null);
                      setActiveApp(null);
                    }}
                    className="grid size-7 place-items-center rounded-lg bg-ink-800 text-ink-300 transition hover:bg-rose-500/20 hover:text-rose-300"
                    aria-label="Close viewer"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>

              <div className="p-4">
                {activeFile && activeFile.loading && (
                  <div className="flex h-52 items-center justify-center gap-2 text-xs text-ink-400">
                    <Spinner className="size-5 text-brand-400" />
                    {lang === 'ar' ? 'جارٍ تحميل الملف...' : 'Loading file...'}
                  </div>
                )}

                {activeFile && !activeFile.loading && activeFile.url && (() => {
                  const mime = activeFile.file.mime_type || '';
                  if (mime.startsWith('image/')) {
                    return (
                      <img
                        src={activeFile.url}
                        alt={activeFile.file.name}
                        className="mx-auto max-h-96 rounded-2xl object-contain"
                      />
                    );
                  }
                  if (mime === 'application/pdf' || activeFile.file.name.toLowerCase().endsWith('.pdf')) {
                    return (
                      <iframe
                        src={activeFile.url}
                        title={activeFile.file.name}
                        className="h-96 w-full rounded-2xl border border-ink-800 bg-white"
                      />
                    );
                  }
                  if (activeFile.textContent !== null) {
                    return (
                      <pre className="max-h-96 overflow-auto rounded-2xl border border-ink-800 bg-ink-950 p-4 font-mono text-xs leading-relaxed text-ink-200" dir="ltr">
                        {activeFile.textContent}
                      </pre>
                    );
                  }
                  return (
                    <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                      <FolderOpen className="size-8 text-sky-400" />
                      <p className="text-xs text-ink-400">
                        {lang === 'ar'
                          ? 'المعاينة غير مدعومة لهذا النوع. يمكنك تحميله أو فتحه مباشرة.'
                          : 'Preview is not available for this file type. Download or open it directly.'}
                      </p>
                      <a
                        href={activeFile.url}
                        download={activeFile.file.name}
                        className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-brand-600"
                      >
                        <Download className="size-3.5" />
                        {lang === 'ar' ? 'تحميل الملف' : 'Download File'}
                      </a>
                    </div>
                  );
                })()}

                {activeApp && (
                  <div className="h-[520px] overflow-hidden rounded-2xl border border-ink-800 bg-ink-950">
                    <AppIframeView
                      app={activeApp}
                      url={activeApp.url}
                      workspaceName={workspace.name}
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Mounted Filesystem */}
          <section className="rounded-3xl border border-ink-800 bg-ink-900/90 p-6">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderOpen className="size-4 text-sky-400" />
                <h2 className="text-sm font-bold text-white">
                  {lang === 'ar' ? 'ملفات المساحة المعزولة (اضغط للفتح)' : 'Isolated Space Filesystem (Click to open)'}
                </h2>
              </div>
              <span className="font-mono text-xs text-ink-400">
                {spaceFiles.length} {lang === 'ar' ? 'ملفات' : 'files'} · {formatBytes(totalFileBytes)}
              </span>
            </div>

            {spaceFiles.length === 0 ? (
              <p className="text-xs text-ink-500">
                {lang === 'ar'
                  ? 'لا توجد ملفات مرفوعة في هذه المساحة بعد.'
                  : 'No files mounted in this space yet.'}
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {spaceFiles.map((f) => {
                  const isOpen = activeFile?.file?.id === f.id;
                  return (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => handleOpenFile(f)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-start text-xs transition',
                          isOpen
                            ? 'border-brand-500 bg-brand-500/15 text-white'
                            : 'border-ink-800 bg-ink-950/70 text-ink-200 hover:border-brand-500/50 hover:bg-ink-900',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Eye className="size-3.5 shrink-0 text-sky-400" />
                          <span className="truncate font-medium">{f.name}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-ink-500">
                          {formatBytes(f.size_bytes)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Isolated Connected Apps */}
          <section className="rounded-3xl border border-ink-800 bg-ink-900/90 p-6">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plug className="size-4 text-lavender-400" />
                <h2 className="text-sm font-bold text-white">
                  {lang === 'ar' ? 'تطبيقات المساحة المعزولة (Connected Apps)' : 'Isolated Space Apps'}
                </h2>
              </div>
              <span className="font-mono text-xs text-ink-400">
                {spaceApps.length} {lang === 'ar' ? 'تطبيقات' : 'apps'}
              </span>
            </div>

            {spaceApps.length === 0 ? (
              <p className="text-xs text-ink-500">
                {lang === 'ar'
                  ? 'لا توجد تطبيقات مرتبطة بهذه المساحة بعد.'
                  : 'No connected apps in this space yet.'}
              </p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {spaceApps.map((app) => {
                  const isOpen = activeApp?.id === app.id;
                  return (
                    <div
                      key={app.id}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs transition',
                        isOpen
                          ? 'border-brand-500 bg-brand-500/15'
                          : 'border-ink-800 bg-ink-950/70 hover:border-ink-700',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFile(null);
                          setActiveApp(app);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-start"
                      >
                        <Plug className="size-3.5 shrink-0 text-lavender-400" />
                        <span className="truncate font-semibold text-white">{app.name}</span>
                      </button>
                      <a
                        href={app.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={lang === 'ar' ? 'فتح في نافذة جديدة' : 'Open in new tab'}
                        className="shrink-0 rounded-lg bg-ink-800 p-1.5 text-ink-300 transition hover:bg-brand-500 hover:text-white"
                      >
                        <ExternalLink className="size-3.5" />
                      </a>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
