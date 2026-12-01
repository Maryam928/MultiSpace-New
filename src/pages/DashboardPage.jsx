import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ListTodo, CircleCheck, Timer, TriangleAlert, ArrowRight, Plus, Sparkles, FolderOpen, Plug, Layers, Flame, Target, Zap } from 'lucide-react';
import Card, { CardHeader } from '../components/ui/Card';
import Button from '../components/ui/Button';
import StatCard from '../components/ui/StatCard';
import WorkspaceCard from '../features/workspaces/components/WorkspaceCard';
import TaskList from '../features/tasks/components/TaskList';
import TaskDetailsModal from '../features/tasks/components/TaskDetailsModal';
import TaskModal from '../features/tasks/components/TaskModal';
import DeleteTaskModal from '../features/tasks/components/DeleteTaskModal';
import FileTypeIcon from '../features/files/components/FileTypeIcon';
import ShortcutCard from '../features/shortcuts/components/ShortcutCard';
import InAppMiniWindow from '../features/shortcuts/components/InAppMiniWindow';
import { ActivityChart } from '../features/resources/components/ResourceCharts';
import { buildRealActivitySeries } from '../services/resources.service';
import { getAllAppsForUser } from '../services/connectedApps.service';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { useFocus } from '../contexts/FocusContext';
import { createTask, updateTask, deleteTask, softDeleteTask, restoreTask, friendlyTaskError } from '../services/tasks.service';
import { formatBytes, formatMinutes, formatRelative } from '../utils/format';

function greeting(t) {
  const h = new Date().getHours();
  if (h < 12) return t('dashboard.greeting.morning');
  if (h < 18) return t('dashboard.greeting.afternoon');
  return t('dashboard.greeting.evening');
}

export default function DashboardPage() {
  const [selected, setSelected] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [viewerApp, setViewerApp] = useState(null);
  const [quickApps, setQuickApps] = useState([]);
  const { user, displayName } = useAuth();
  const { workspaces, tasks: realTasks, files: realFiles, refreshWorkspaces } = useWorkspaces();
  const { toast } = useToast();
  const { lang, t } = useT();
  const { stats: focusStats } = useFocus();
  const firstName = displayName.split(' ')[0];

  // ── Streak & Daily Goal ──────────────────────────────────────────────
  const [streak, setStreak] = useState(() => {
    try {
      const raw = localStorage.getItem('ms-streak');
      return raw ? JSON.parse(raw) : { count: 0, lastDate: '' };
    } catch { return { count: 0, lastDate: '' }; }
  });
  const [dailyGoal] = useState(() => {
    try { return Number(localStorage.getItem('ms-daily-goal') || 3); } catch { return 3; }
  });

  useEffect(() => {
    const today = new Date().toDateString();
    const doneTodayCount = realTasks.filter(
      (task) => task.status === 'done' &&
        task.updated_at && new Date(task.updated_at).toDateString() === today
    ).length;
    const isActive = focusStats.sessions > 0 || doneTodayCount > 0;
    if (!isActive) return;
    const prev = streak;
    if (prev.lastDate === today) return; // already counted today
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const isConsecutive = prev.lastDate === yesterday.toDateString();
    const nextCount = isConsecutive ? prev.count + 1 : 1;
    const next = { count: nextCount, lastDate: today };
    setStreak(next);
    try { localStorage.setItem('ms-streak', JSON.stringify(next)); } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusStats.sessions, realTasks]);

  // Quick launch uses the signed-in user's real connected apps.
  useEffect(() => {
    if (!user?.id) {
      setQuickApps([]);
      return undefined;
    }
    let cancelled = false;
    getAllAppsForUser(user.id).then(({ data }) => {
      if (!cancelled && data) setQuickApps(data.slice(0, 4));
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleSaveTask = async (data, initialTask) => {
    if (!user?.id) return { error: new Error('Not signed in') };
    if (initialTask) {
      const { data: updated, error: apiErr } = await updateTask(initialTask.id, user.id, {
        title: data.title,
        description: data.description,
        status: data.status,
        priority: data.priority,
        estimatedMinutes: data.estimatedMinutes,
        originalEstimatedMinutes:
          (initialTask.focus_seconds || 0) === 0 ? data.estimatedMinutes : undefined,
        deadline: data.deadline,
        arrivalAt: data.arrivalAt,
      });
      if (apiErr) {
        const friendly = friendlyTaskError(apiErr);
        toast({ title: 'Could not update task', description: friendly.message, type: 'error' });
        return { error: friendly, reported: true };
      }
      await refreshWorkspaces(true);
      toast({ title: 'Task updated', description: `“${updated.title}” was updated.`, type: 'success' });
      return { data: updated, error: null };
    }

    const targetSpace = data.workspaceId || workspaces[0]?.id;
    if (!targetSpace) {
      toast({ title: 'Please create a space first', type: 'error' });
      return { error: new Error('No space available') };
    }
    const { data: created, error: apiErr } = await createTask({
      userId: user.id,
      workspaceId: targetSpace,
      title: data.title,
      description: data.description,
      status: data.status,
      priority: data.priority,
      estimatedMinutes: data.estimatedMinutes,
      deadline: data.deadline,
      arrivalAt: data.arrivalAt,
    });
    if (apiErr) {
      const friendly = friendlyTaskError(apiErr);
      toast({ title: 'Could not create task', description: friendly.message, type: 'error' });
      return { error: friendly, reported: true };
    }
    await refreshWorkspaces(true);
    toast({ title: 'Task created', description: `“${created.title}” was added.`, type: 'success' });
    return { data: created, error: null };
  };

  const handleToggleDone = async (task) => {
    if (!user?.id || !task) return;
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    const { error: apiErr } = await updateTask(task.id, user.id, { status: nextStatus });
    if (apiErr) {
      toast({ title: 'Failed to update task', description: apiErr.message, type: 'error' });
      return;
    }
    setSelected(null);
    await refreshWorkspaces(true);
    toast({ title: nextStatus === 'done' ? 'Task completed' : 'Task reopened', type: 'success' });
  };

  const handleConfirmDelete = async (task) => {
    if (!user?.id || !task) return { error: new Error('Missing task') };
    const { error: apiErr } = await softDeleteTask(task, user.id);
    if (apiErr) {
      toast({ title: 'Failed to delete task', description: apiErr.message, type: 'error' });
      return { error: apiErr };
    }
    setSelected(null);
    await refreshWorkspaces(true);
    toast({
      title: 'Task moved to trash',
      description: `“${task.title}” unlinked.`,
      type: 'info',
      action: {
        label: 'Undo',
        onClick: async () => {
          await restoreTask(task.id, user.id);
          await refreshWorkspaces(true);
          toast({ title: 'Task restored', type: 'success' });
        },
      },
    });
    return { error: null };
  };

  const suspendedIds = useMemo(
    () => new Set(workspaces.filter((w) => w.is_suspended).map((w) => w.id)),
    [workspaces],
  );

  const activeWorkspaces = workspaces.filter((w) => !w.is_suspended);
  const tasks = realTasks;
  const today = new Date().toDateString();
  const doneTodayCount = realTasks.filter(
    (task) => task.status === 'done' &&
      task.updated_at && new Date(task.updated_at).toDateString() === today
  ).length;
  const files = realFiles;
  const activityData = useMemo(
    () => buildRealActivitySeries(realTasks, realFiles, 14),
    [realTasks, realFiles],
  );

  // Exclude tasks from suspended spaces from active overdue/open counts
  const open = tasks.filter(
    (t) =>
      (!t.workspace_id || !suspendedIds.has(t.workspace_id)) &&
      (t.status === 'todo' || t.status === 'in_progress'),
  );
  const done = tasks.filter((t) => t.status === 'done');
  const overdue = open.filter((t) => (t.deadline || t.due_at) && new Date(t.deadline || t.due_at) < new Date());
  const dueToday = open.filter((t) => (t.deadline || t.due_at) && new Date(t.deadline || t.due_at).toDateString() === new Date().toDateString());
  const plannedMinutes = open.reduce((s, t) => s + (t.estimated_minutes || 0), 0);

  const focus = [...open].sort((a, b) => (a.priority || 3) - (b.priority || 3) || new Date(a.deadline || a.due_at || 8.64e15) - new Date(b.deadline || b.due_at || 8.64e15)).slice(0, 5);
  const recentFiles = [...files].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-600 via-brand-500 to-lavender-500 p-6 text-white shadow-lift animate-rise-in sm:p-8">
        <div className="pointer-events-none absolute -end-16 -top-20 size-72 rounded-full bg-sky-300/30 blur-3xl animate-float-slow" />
        <div className="pointer-events-none absolute -bottom-24 start-1/3 size-72 rounded-full bg-peach-300/25 blur-3xl animate-[float-slow_9s_ease-in-out_infinite_reverse]" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold backdrop-blur">
              <Sparkles className="size-3.5" />
              {new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}
            </p>
            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-4xl">
              {greeting(t)}, {firstName}
            </h1>
            <p className="mt-2 max-w-xl text-sm text-white/80 sm:text-base">
              You have <strong className="text-white">{dueToday.length} tasks due today</strong> and {overdue.length} overdue across {activeWorkspaces.length} active spaces.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              icon={Plus}
              onClick={() => setCreateOpen(true)}
              className="bg-white! text-brand-700! ring-0! hover:bg-brand-50!"
            >
              {t('tasks.add')}
            </Button>
            <Link
              to="/app/focus"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/25"
            >
              <Timer className="size-4" />
              {lang === 'ar' ? 'ابدأ التركيز' : 'Focus Mode'}
              {focusStats.minutes > 0 && (
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px]">
                  {formatMinutes(focusStats.minutes)}
                </span>
              )}
            </Link>
            <Button variant="ghost" iconEnd={ArrowRight} className="text-white! hover:bg-white/15!" onClick={() => document.getElementById('focus')?.scrollIntoView({ behavior: 'smooth' })}>
              {lang === 'ar' ? 'مهام اليوم' : "Today's focus"}
            </Button>
          </div>
        </div>
      </section>

      {/* Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ListTodo} label={t('dashboard.stats.openTasks')} value={open.length} hint={t('dashboard.tasksDueToday', { n: dueToday.length })} tone="brand" />
        <StatCard icon={CircleCheck} label={t('dashboard.stats.done')} value={done.length} hint={`${done.length}/${tasks.length} · ${tasks.length > 0 ? Math.round((done.length / tasks.length) * 100) : 0}%`} tone="mint" />
        <StatCard icon={Timer} label={t('dashboard.stats.planned')} value={formatMinutes(plannedMinutes)} hint="" tone="sky" />
        <StatCard icon={TriangleAlert} label={t('dashboard.stats.overdue')} value={overdue.length} hint={overdue.length ? '⚠' : '✓'} tone="peach" />
      </div>

      {/* Streak & Daily Goal Widget */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 animate-[rise-in_480ms_cubic-bezier(0.16,1,0.3,1)_80ms_both]">
        {/* Streak */}
        <div className="group flex items-center gap-4 rounded-3xl border border-orange-200/70 bg-gradient-to-br from-orange-50 to-amber-50 p-5 shadow-soft transition-all duration-300 hover:-translate-y-1 hover:shadow-lift dark:border-orange-500/25 dark:bg-gradient-to-br dark:from-ink-900/90 dark:via-ink-850 dark:to-orange-950/20 dark:shadow-[0_8px_24px_-8px_rgba(249,115,22,0.18)]">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-orange-100 text-orange-600 ring-1 ring-orange-200 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 dark:bg-orange-500/15 dark:text-orange-400 dark:ring-orange-500/30">
            <Flame className="size-6" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-orange-500 dark:text-orange-400">
              {lang === 'ar' ? 'سلسلة الأيام' : 'Day Streak'}
            </p>
            <p className="text-3xl font-bold text-ink-900 dark:text-white">
              {streak.count}
              <span className="ms-1 text-sm font-normal text-ink-500 dark:text-ink-400">
                {lang === 'ar' ? 'يوم' : streak.count === 1 ? 'day' : 'days'}
              </span>
            </p>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {streak.count === 0
                ? (lang === 'ar' ? 'أكمل مهمة أو جلسة تركيز لتبدأ' : 'Complete a task or focus session to start')
                : (lang === 'ar' ? 'استمر! أنت رائع 🔥' : 'Keep it up! You\'re on fire 🔥')}
            </p>
          </div>
        </div>

        {/* Daily Goal */}
        <div className="group flex items-center gap-4 rounded-3xl border border-brand-200/70 bg-gradient-to-br from-brand-50 to-lavender-50 p-5 shadow-soft transition-all duration-300 hover:-translate-y-1 hover:shadow-lift dark:border-brand-500/30 dark:bg-gradient-to-br dark:from-ink-900/90 dark:via-ink-850 dark:to-brand-950/30 dark:shadow-[0_8px_24px_-8px_rgba(124,58,237,0.25)]">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-100 text-brand-600 ring-1 ring-brand-200 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6 dark:bg-brand-500/15 dark:text-brand-300 dark:ring-brand-400/30">
            <Target className="size-6" />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-500 dark:text-brand-400">
              {lang === 'ar' ? 'هدف اليوم' : "Today's Goal"}
            </p>
            <p className="text-3xl font-bold text-ink-900 dark:text-white">
              {doneTodayCount}
              <span className="text-lg text-ink-400">/{dailyGoal}</span>
            </p>
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-brand-100 dark:bg-ink-800">
              <div
                className="h-1.5 rounded-full bg-gradient-to-r from-brand-500 to-brand-400 shadow-glow transition-all"
                style={{ width: `${Math.min(100, Math.round((doneTodayCount / dailyGoal) * 100))}%` }}
              />
            </div>
          </div>
        </div>

        {/* Focus Today */}
        <div className="group flex items-center gap-4 rounded-3xl border border-sky-200/70 bg-gradient-to-br from-sky-50 to-cyan-50 p-5 shadow-soft transition-all duration-300 hover:-translate-y-1 hover:shadow-lift dark:border-sky-500/25 dark:bg-gradient-to-br dark:from-ink-900/90 dark:via-ink-850 dark:to-sky-950/20 dark:shadow-[0_8px_24px_-8px_rgba(56,189,248,0.18)]">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-sky-100 text-sky-600 ring-1 ring-sky-200 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 dark:bg-sky-500/15 dark:text-sky-400 dark:ring-sky-500/30">
            <Zap className="size-6" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-500 dark:text-sky-400">
              {lang === 'ar' ? 'تركيز اليوم' : 'Focus Today'}
            </p>
            <p className="text-3xl font-bold text-ink-900 dark:text-white">
              {formatMinutes(focusStats.minutes)}
            </p>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {focusStats.sessions} {lang === 'ar' ? 'جلسات' : focusStats.sessions === 1 ? 'session' : 'sessions'}
              {focusStats.minutes > 0 && (
                <Link to="/app/focus" className="ms-2 text-sky-500 hover:underline">
                  {lang === 'ar' ? 'ابدأ →' : 'Start →'}
                </Link>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Spaces */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink-900 dark:text-white">{t('dashboard.spaces.title')}</h2>
          <Link to="/app/spaces" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300">
            View all <ArrowRight className="size-4 rtl:rotate-180" />
          </Link>
        </div>
        {workspaces.length === 0 ? (
          <div className="flex items-center justify-between rounded-3xl border border-dashed border-ink-200 bg-white p-6 dark:border-ink-800 dark:bg-ink-900">
            <div className="flex items-center gap-4">
              <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">
                <Layers className="size-6" />
              </span>
              <div>
                <h3 className="font-semibold text-ink-900 dark:text-white">No spaces created yet</h3>
                <p className="text-sm text-ink-500 dark:text-ink-400">Create a space to organize your study, work, or coding projects.</p>
              </div>
            </div>
            <Link to="/app/spaces" className="inline-flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-soft hover:bg-brand-600">
              <Plus className="size-4" /> Go to Spaces
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {workspaces.slice(0, 4).map((w) => (
              <WorkspaceCard key={w.id} workspace={w} compact />
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <section id="focus" className="scroll-mt-24 xl:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">{t('dashboard.focus.title')}</h2>
            <Link to="/app/tasks" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300">
              All tasks <ArrowRight className="size-4 rtl:rotate-180" />
            </Link>
          </div>
          <TaskList tasks={focus} onSelect={setSelected} showSpace />
        </section>
        <div className="xl:col-span-2">
          <ActivityChart data={activityData} height={230} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t('dashboard.recentFiles.title')}
            icon={FolderOpen}
            action={
              <Link to="/app/files" className="text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300">
                {t('dashboard.recentFiles.viewAll')}
              </Link>
            }
          />
          <ul className="space-y-1">
            {recentFiles.map((f) => {
              const spaceName = workspaces.find((w) => w.id === f.workspace_id)?.name || 'Space';
              return (
                <li key={f.id}>
                  <Link to={`/app/w/${f.workspace_id}/files`} className="flex items-center gap-3 rounded-2xl p-2 transition hover:bg-ink-50 dark:hover:bg-ink-800">
                    <FileTypeIcon mime={f.mime_type} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{f.file_name || f.title || f.name}</p>
                      <p className="text-xs text-ink-500 dark:text-ink-400">
                        {spaceName} · {formatBytes(f.file_size || f.size_bytes || 0)}
                      </p>
                    </div>
                    <span className="text-xs text-ink-400">{formatRelative(f.created_at)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
        <Card>
          <CardHeader
            title="Quick launch"
            subtitle="Opens in a new tab or your desktop app"
            icon={Plug}
            action={
              <Link to="/app/apps" className="text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300">
                Manage
              </Link>
            }
          />
          <div className="grid grid-cols-2 gap-3">
            {quickApps.length === 0 ? (
              <p className="col-span-2 py-6 text-center text-sm text-ink-400">
                No apps added yet. Add one from a space to launch it here.
              </p>
            ) : (
              quickApps.map((a) => (
                <ShortcutCard
                  key={a.id}
                  shortcut={{
                    id: a.id,
                    name: a.app_name || a.name,
                    url: a.app_url || a.url,
                    icon: a.icon,
                    color: a.color,
                    workspace_id: a.workspace_id,
                  }}
                  onOpenViewer={(app) => setViewerApp(app)}
                />
              ))
            )}
          </div>
        </Card>
      </div>

      <TaskDetailsModal
        task={selected}
        onClose={() => setSelected(null)}
        onMarkDone={realTasks.length > 0 ? () => handleToggleDone(selected) : undefined}
        onEdit={realTasks.length > 0 ? (tItem) => setEditingTask(tItem) : undefined}
        onDelete={realTasks.length > 0 ? () => setDeletingTask(selected) : undefined}
      />

      <TaskModal
        open={createOpen || Boolean(editingTask)}
        onClose={() => {
          setCreateOpen(false);
          setEditingTask(null);
        }}
        initialTask={editingTask}
        workspaces={workspaces}
        onSave={handleSaveTask}
      />

      <DeleteTaskModal
        open={Boolean(deletingTask)}
        task={deletingTask}
        onClose={() => setDeletingTask(null)}
        onConfirm={handleConfirmDelete}
      />

      {viewerApp && (
        <InAppMiniWindow
          app={viewerApp}
          onClose={() => setViewerApp(null)}
        />
      )}
    </div>
  );
}
