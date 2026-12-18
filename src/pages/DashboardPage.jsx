import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, Clock, Flame, FolderOpen, LayoutGrid, Layers, ListTodo, Pencil, Pin, Play, Plus, Plug, Sparkles, Star, Target, TrendingUp } from 'lucide-react';
import { getAccent } from '../lib/constants';
import Card, { CardHeader } from '../components/ui/Card';
import Button from '../components/ui/Button';
import StatCard from '../components/ui/StatCard';
import WorkspaceIcon from '../features/workspaces/components/WorkspaceIcon';
import TaskDetailsModal from '../features/tasks/components/TaskDetailsModal';
import TaskModal from '../features/tasks/components/TaskModal';
import DeleteTaskModal from '../features/tasks/components/DeleteTaskModal';
import FileTypeIcon from '../features/files/components/FileTypeIcon';
import ShortcutCard from '../features/shortcuts/components/ShortcutCard';
import InAppMiniWindow from '../features/shortcuts/components/InAppMiniWindow';
import { buildRealActivitySeries } from '../services/resources.service';
import { getAllAppsForUser } from '../services/connectedApps.service';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { useFocus } from '../contexts/FocusContext';
import { OnboardingWelcome, GettingStarted } from '../features/onboarding/Onboarding';
import { createTask, updateTask, deleteTask, softDeleteTask, restoreTask, friendlyTaskError, updateMyTaskAssignment } from '../services/tasks.service';
import { hasAssignees, isTaskAssignee, myActiveTasks, personalTaskView } from '../lib/taskAssignees';
import { formatBytes, formatMinutes, formatRelative } from '../utils/format';
import { listImportantEvents, listEventPrepLinks } from '../services/importantEvents.service';
import { listPinnedBlocks } from '../services/planningLinks.service';
import {
  activityDayKeys,
  buildTodayAgenda,
  computeStreak,
  countCompletedInLastDays,
  countCompletedOnDay,
  dailyGoalStorageKey,
  goalProgress,
  normalizeGoal,
} from '../lib/dashboardStats';

function greeting(t) {
  const h = new Date().getHours();
  if (h < 12) return t('dashboard.greeting.morning');
  if (h < 18) return t('dashboard.greeting.afternoon');
  return t('dashboard.greeting.evening');
}

// The same site can be added in several Spaces (own and shared). Quick launch
// shows each address once, keeping the newest entry (rows arrive newest first).
function uniqueAppsByUrl(apps) {
  const seen = new Set();
  return apps.filter((app) => {
    const raw = String(app.app_url || app.url || '').trim().toLowerCase();
    const key = raw.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '') || `id:${app.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function DashboardPage() {
  const [selected, setSelected] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [viewerApp, setViewerApp] = useState(null);
  const [quickApps, setQuickApps] = useState([]);
  const { user, displayName } = useAuth();
  // globalTasks leaves out this person's isolated Spaces (they stay usable inside the Space).
  const { workspaces, globalTasks: realTasks, files: allFiles, isolatedIds, refreshWorkspaces, loading: spacesLoading, dataUserId } = useWorkspaces();
  // Isolated Spaces stay out of this person's Dashboard (files too).
  const realFiles = useMemo(
    () => allFiles.filter((file) => !file.workspace_id || !isolatedIds.has(String(file.workspace_id))),
    [allFiles, isolatedIds],
  );
  const { toast } = useToast();
  const { lang, t } = useT();
  const { stats: focusStats, focusHistory } = useFocus();
  const firstName = displayName.split(' ')[0];
  const canManageTask = (task) => {
    const space = workspaces.find((item) => item.id === task?.workspace_id);
    if (!space || space.is_readonly) return false;
    if (space.my_role === 'owner') return true;
    return space.my_role === 'editor' && isTaskAssignee(task, user?.id);
  };
  const writableWorkspaces = workspaces.filter((space) => space.my_role && space.my_role !== 'viewer' && !space.is_readonly);
  const dashboardTasks = useMemo(
    () => myActiveTasks(realTasks, workspaces, user?.id, isolatedIds || new Set()),
    [realTasks, workspaces, user?.id, isolatedIds],
  );

  // ── Daily goal (per user, on this device) ────────────────────────────
  // The streak is no longer stored: it is derived below from completion times and
  // focus-session records, so it does not depend on opening the Dashboard (DASH-03).
  const readGoal = (uid) => {
    try {
      return normalizeGoal(localStorage.getItem(dailyGoalStorageKey(uid)) ?? localStorage.getItem('ms-daily-goal'));
    } catch { return normalizeGoal(null); }
  };
  const [dailyGoal, setDailyGoal] = useState(() => readGoal(user?.id));
  const [goalDraft, setGoalDraft] = useState(null);
  useEffect(() => { setDailyGoal(readGoal(user?.id)); }, [user?.id]);
  const saveGoal = (raw) => {
    const next = normalizeGoal(raw);
    setDailyGoal(next);
    setGoalDraft(null);
    try { localStorage.setItem(dailyGoalStorageKey(user?.id), String(next)); } catch { /* storage unavailable */ }
  };

  // ── Today's calendar: important events, pinned blocks, prep links ────
  const [agendaSource, setAgendaSource] = useState({ events: [], pinnedBlocks: [], prepLinks: [] });
  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;
    Promise.all([listImportantEvents(), listPinnedBlocks(user.id), listEventPrepLinks()]).then(([ev, pins, links]) => {
      if (cancelled) return;
      setAgendaSource({
        events: ev?.error ? [] : (ev?.data || []),
        pinnedBlocks: pins?.error ? [] : (pins?.data || []),
        prepLinks: links?.error ? [] : (links?.data || []),
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id, realTasks]);

  // Quick launch uses the signed-in user's real connected apps.
  useEffect(() => {
    if (!user?.id) {
      setQuickApps([]);
      return undefined;
    }
    let cancelled = false;
    getAllAppsForUser(user.id).then(({ data }) => {
      if (!cancelled && data) setQuickApps(uniqueAppsByUrl(data).slice(0, 4));
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleSaveTask = async (data, initialTask) => {
    if (!user?.id) return { error: new Error(t('ui.not_signed_in')) };
    if (initialTask) {
      if (!canManageTask(initialTask)) return { error: new Error(t('ui.this_task_is_readonly_in_this_space')) };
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
        assigneeIds: data.assigneeIds,
        myAssignment: data.myAssignment,
      });
      if (apiErr) {
        const friendly = friendlyTaskError(apiErr);
        toast({ title: t('ui.could_not_update_task'), description: friendly.message, type: 'error' });
        return { error: friendly, reported: true };
      }
      await refreshWorkspaces(true);
      toast({ title: t('ui.task_updated'), description: `“${updated.title}” was updated.`, type: 'success' });
      return { data: updated, error: null };
    }

    const targetSpace = data.workspaceId || writableWorkspaces[0]?.id;
    if (!targetSpace) {
      toast({ title: t('ui.please_create_a_space_first'), type: 'error' });
      return { error: new Error(t('ui.no_space_available')) };
    }
    if (!canManageTask({ workspace_id: targetSpace })) {
      return { error: new Error(t('ui.you_do_not_have_permission_to_create_tasks_in_th')) };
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
      assigneeIds: data.assigneeIds,
      myAssignment: data.myAssignment,
    });
    if (apiErr) {
      const friendly = friendlyTaskError(apiErr);
      toast({ title: t('ui.could_not_create_task'), description: friendly.message, type: 'error' });
      return { error: friendly, reported: true };
    }
    await refreshWorkspaces(true);
    toast({ title: t('ui.task_created'), description: `“${created.title}” was added.`, type: 'success' });
    return { data: created, error: null };
  };

  const handleToggleDone = async (task) => {
    if (!user?.id || !canManageTask(task) || !isTaskAssignee(task, user.id)) return;
    const assignment = hasAssignees(task) ? personalTaskView(task, user.id) : null;
    const nextStatus = (assignment?.status || task.status) === 'done' ? 'todo' : 'done';
    const { error: apiErr } = assignment
      ? await updateMyTaskAssignment(task.id, { status: nextStatus })
      : await updateTask(task.id, user.id, { status: nextStatus });
    if (apiErr) {
      toast({ title: t('ui.failed_to_update_task'), description: apiErr.message, type: 'error' });
      return;
    }
    setSelected(null);
    await refreshWorkspaces(true);
    toast({ title: nextStatus === 'done' ? 'Task completed' : 'Task reopened', type: 'success' });
  };

  const handleConfirmDelete = async (task) => {
    if (!user?.id || !task || !canManageTask(task)) return { error: new Error(t('ui.this_task_is_readonly_in_this_space')) };
    const { error: apiErr, shared } = await softDeleteTask(task, user.id);
    if (apiErr) {
      toast({ title: t('ui.failed_to_delete_task'), description: apiErr.message, type: 'error' });
      return { error: apiErr };
    }
    setSelected(null);
    await refreshWorkspaces(true);
    toast({
      title: t('ui.task_moved_to_trash'),
      description: shared
        ? `“${task.title}” is hidden from all members and can be restored from your Trash.`
        : `“${task.title}” is hidden for you. Other members can still see it.`,
      type: 'info',
      action: {
        label: t('ui.undo'),
        onClick: async () => {
          await restoreTask(task.id, user.id);
          await refreshWorkspaces(true);
          toast({ title: t('ui.task_restored'), type: 'success' });
        },
      },
    });
    return { error: null };
  };

  const suspendedIds = useMemo(
    () => new Set(workspaces.filter((w) => w.is_suspended).map((w) => w.id)),
    [workspaces],
  );

  const activeWorkspaces = workspaces.filter((w) => !w.is_suspended && !isolatedIds.has(String(w.id)));
  const tasks = dashboardTasks;
  const today = new Date().toDateString();
  const nowDate = new Date();
  // Completion time = this person's own completed_at, never updated_at (DASH-04).
  const doneTodayCount = countCompletedOnDay(dashboardTasks, nowDate);
  const streakCount = computeStreak(activityDayKeys({ tasks: dashboardTasks, sessions: focusHistory || [], userId: user?.id }), nowDate);
  const goal = goalProgress(doneTodayCount, dailyGoal);
  const files = realFiles;
  const activityData = useMemo(
    () => buildRealActivitySeries(dashboardTasks, realFiles, 7),
    [dashboardTasks, realFiles],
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
  const completedThisWeek = countCompletedInLastDays(done, 7, nowDate);
  const locale = lang === 'ar' ? 'ar' : undefined;
  const dateLabel = new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  // One list for today: events (own + shared Spaces the person can read), their own
  // pinned blocks, and open tasks due today; each task once (DASH-06).
  const agenda = buildTodayAgenda({
    events: agendaSource.events,
    pinnedBlocks: agendaSource.pinnedBlocks,
    prepLinks: agendaSource.prepLinks,
    dueTasks: open,
    excludedSpaceIds: isolatedIds,
    now: nowDate,
  });
  const calendarItems = agenda.slice(0, 5);

  const ar = lang === 'ar';
  const rhythm = activityData.slice(-7);
  const rhythmMax = Math.max(1, ...rhythm.map((d) => d.completed));
  const rhythmPeak = rhythm.reduce((best, d, i) => (d.completed > rhythm[best].completed ? i : best), rhythm.length - 1);
  const weekdayLabel = (d) => new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(new Date(d.timestamp));
  const miaSpace = activeWorkspaces[0];
  const timeOf = (task) => new Date(task.deadline || task.due_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const clock = (date) => date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="dashboard-page">
      <section className="dashboard-hero relative isolate min-h-[244px] overflow-hidden rounded-2xl px-7 py-8 text-white sm:px-8">
        <img src={`${import.meta.env.BASE_URL}multispace-orbit.svg`} alt="" className="dashboard-orbit pointer-events-none absolute end-0 top-0 h-[180px] w-[315px] max-w-none opacity-55 sm:h-[250px] sm:w-[530px] sm:opacity-100" />
        <div className="ms-stagger relative z-10 max-w-2xl">
          <p className="text-[11px] font-semibold text-[#dfcffa]">{dateLabel}</p>
          <h1 className="mt-4 flex flex-wrap items-baseline gap-x-4 text-4xl font-bold leading-[1.05] tracking-[-0.045em] sm:text-[50px]">
            {greeting(t)}, <span className="dashboard-hero-name">{firstName}</span>
          </h1>
          <p className="mt-3 max-w-xl text-[15px] text-[#f0e9fa]">
            {ar ? 'نظرة واضحة على المساحات، ومساحة صغيرة لأفضل شغل.' : 'A clear view of your spaces, and a little room to do your best work.'}
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-2">
            <Link to="/app/focus" className="inline-flex h-[35px] items-center gap-2 rounded-lg bg-[#dff9a8] px-4 text-[13px] font-semibold text-[#1f2a12] transition hover:bg-[#ecffc4]">
              <Play className="size-3.5 fill-current rtl:rotate-180" />{ar ? 'بدء التركيز' : 'Start focus'}
            </Link>
            <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex h-[35px] items-center gap-2 rounded-lg bg-white/10 px-3.5 text-[13px] font-semibold text-white ring-1 ring-white/15 transition hover:bg-white/20">
              <Plus className="size-4" />{t('tasks.add')}
            </button>
          </div>
        </div>
      </section>

      <OnboardingWelcome userId={user?.id} firstName={firstName} />
      <GettingStarted
        userId={user?.id}
        // Wait for this person's Spaces, tasks and focus history; otherwise the list
        // flashes on every load (everything looks "not done yet" for a moment).
        ready={!spacesLoading && dataUserId === user?.id && focusHistory != null}
        hasSpace={workspaces.some((w) => w.my_role === 'owner')}
        hasTask={realTasks.length > 0}
        hasDone={realTasks.some((task) => task.status === 'done')}
        hasFocus={(focusHistory || []).length > 0 || focusStats.sessions > 0}
      />

      <section aria-label={ar ? 'ملخص اليوم' : 'Today at a glance'} className="ms-stat-strip grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink-200 bg-ink-200 md:grid-cols-3 xl:grid-cols-6 dark:border-ink-800 dark:bg-ink-800">
        <StatCard className="dashboard-stat" icon={ListTodo} label={ar ? 'مهام مستحقة' : 'Tasks due'} value={String(dueToday.length)} hint={ar ? `${open.length} مفتوحة · ${overdue.length} متأخرة` : `${open.length} open · ${overdue.length} overdue`} tone="brand" />
        <StatCard className="dashboard-stat" icon={Clock} label={ar ? 'وقت التركيز' : 'Focus time'} value={formatMinutes(focusStats.minutes)} hint={ar ? `جلسات اليوم: ${focusStats.sessions}` : `${focusStats.sessions} ${focusStats.sessions === 1 ? 'session' : 'sessions'} today`} tone="brand" />
        <StatCard className="dashboard-stat" icon={LayoutGrid} label={ar ? 'المساحات النشطة' : 'Active spaces'} value={String(activeWorkspaces.length)} hint={ar ? 'كل المساحات متزامنة' : 'All spaces in sync'} tone="brand" />
        <StatCard className="dashboard-stat dashboard-stat--positive" icon={TrendingUp} label={ar ? 'مكتملة' : 'Completed'} value={String(completedThisWeek)} hint={ar ? `هذا الأسبوع · ${done.length} إجمالاً` : `This week · ${done.length} overall`} tone="brand" />
        <StatCard className="dashboard-stat" icon={Flame} label={ar ? 'سلسلة الأيام' : 'Day streak'} value={String(streakCount)} hint={ar ? (streakCount === 1 ? 'يوم متواصل' : 'أيام متواصلة') : (streakCount === 1 ? 'day in a row' : 'days in a row')} tone="brand" />
        {/* The goal is edited in place: the number itself becomes the field and the
            pencil turns into a tick. Enter or the tick saves, Escape cancels. */}
        <form
          className="relative"
          onSubmit={(e) => { e.preventDefault(); if (goalDraft !== null) saveGoal(goalDraft); }}
        >
          <StatCard
            className="dashboard-stat h-full pe-10"
            icon={Target}
            label={ar ? 'هدف مهام اليوم' : "Today's tasks goal"}
            value={`${goal.done}/${goal.goal}`}
            valueNode={goalDraft === null ? undefined : (
              <span className="inline-flex items-baseline">
                {goal.done}/
                <label className="sr-only" htmlFor="dashboard-goal">{ar ? 'عدد المهام المطلوب إنجازها اليوم' : 'Tasks to complete today'}</label>
                <input
                  id="dashboard-goal"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={50}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  value={goalDraft}
                  onChange={(e) => setGoalDraft(e.target.value.replace(/\D/g, '').slice(0, 2))}
                  onKeyDown={(e) => { if (e.key === 'Escape') setGoalDraft(null); }}
                  style={{ width: `${Math.max(String(goalDraft).length, 1) + 0.3}ch` }}
                  className="ms-goal-input m-0 border-0 bg-transparent p-0 text-2xl font-semibold tracking-tight text-ink-900 caret-brand-600 outline-none dark:text-white"
                />
              </span>
            )}
            hint={ar ? `${goal.percent}% منجز` : `${goal.percent}% done`}
            tone="brand"
          />
          {goalDraft === null ? (
            <button
              key="edit-goal"
              type="button"
              onClick={() => setGoalDraft(String(goal.goal))}
              className="absolute end-2 top-2 grid size-7 place-items-center rounded-lg text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
              aria-label={ar ? 'تعديل هدف مهام اليوم' : "Edit today's tasks goal"}
              title={ar ? 'تعديل هدف مهام اليوم' : "Edit today's tasks goal"}
            >
              <Pencil className="size-3.5" />
            </button>
          ) : (
            <button
              key="save-goal"
              type="submit"
              className="absolute end-2 top-2 grid size-7 place-items-center rounded-lg bg-brand-600 text-white transition hover:bg-brand-700 dark:bg-brand-500"
              aria-label={ar ? 'حفظ الهدف' : 'Save goal'}
              title={ar ? 'حفظ الهدف' : 'Save goal'}
            >
              <Check className="size-3.5" />
            </button>
          )}
        </form>
      </section>

      <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-[minmax(0,1fr)_356px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[22px] font-bold tracking-tight text-ink-900 dark:text-white">{ar ? 'مساحاتك' : 'Your spaces'}</h2>
              <Link to="/app/spaces" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-300">{ar ? 'كل المساحات' : 'All spaces'} <ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
            </div>
            {activeWorkspaces.length === 0 ? (
              <div className="flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-ink-200 bg-white p-6 text-center dark:border-ink-800 dark:bg-ink-900">
                <Layers className="mb-3 size-8 text-brand-500" />
                <p className="font-semibold text-ink-900 dark:text-white">{ar ? 'لا توجد مساحات بعد' : 'No spaces yet'}</p>
                <Link to="/app/spaces" className="mt-3 text-sm font-semibold text-brand-600 dark:text-brand-300">{ar ? 'إنشاء مساحة' : 'Create a space'} <ArrowRight className="inline size-4 rtl:rotate-180" /></Link>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {activeWorkspaces.slice(0, 4).map((space) => {
                  const spaceTasks = tasks.filter((task) => task.workspace_id === space.id);
                  const spaceOpen = spaceTasks.filter((task) => task.status === 'todo' || task.status === 'in_progress');
                  const spaceDue = spaceOpen.filter((task) => (task.deadline || task.due_at) && new Date(task.deadline || task.due_at).toDateString() === today);
                  const progress = spaceTasks.length ? Math.round((spaceTasks.filter((task) => task.status === 'done').length / spaceTasks.length) * 100) : 0;
                  return (
                    /* A compact tile: icon, name, one status line, progress with its percent. */
                    <Link key={space.id} to={`/app/w/${space.id}`} className="dashboard-space-card group ms-lift flex flex-col rounded-xl border border-ink-200 bg-white p-3.5 hover:border-brand-200 dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/40">
                      <div className="flex items-start justify-between gap-2">
                        <WorkspaceIcon workspace={space} size="sm" className="ms-icon rounded-lg! shadow-none!" />
                        <ArrowUpRight className="size-4 shrink-0 text-ink-400 transition group-hover:text-brand-600 rtl:-scale-x-100" />
                      </div>
                      <p className="mt-3 truncate text-sm font-semibold text-ink-900 dark:text-white" title={space.name}>{space.name}</p>
                      <p className="mt-0.5 truncate text-xs text-ink-500 dark:text-ink-400">
                        {ar ? `${spaceOpen.length} مفتوحة` : `${spaceOpen.length} open`}
                        {spaceDue.length > 0 && <span className="text-brand-600 dark:text-brand-300">{ar ? ` · ${spaceDue.length} مستحقة اليوم` : ` · ${spaceDue.length} due today`}</span>}
                      </p>
                      <div className="mt-3 flex items-center gap-2">
                        <div className="h-1 flex-1 rounded-full bg-ink-100 dark:bg-ink-800"><div className={`ms-fill h-1 rounded-full ${getAccent(space.color).solid}`} style={{ width: `${Math.max(progress, 3)}%` }} /></div>
                        <span className="text-[11px] tabular-nums text-ink-400">{progress}%</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
          <section id="focus" className="scroll-mt-24">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[22px] font-bold tracking-tight text-ink-900 dark:text-white">{ar ? 'أولويات اليوم' : 'Today’s priorities'}</h2>
              <Link to="/app/tasks" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 dark:text-brand-300">{ar ? 'كل المهام' : 'View all tasks'} <ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
            </div>
            <div className="overflow-hidden rounded-xl border border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900">
              {focus.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-ink-500 dark:text-ink-400">{ar ? 'لا توجد مهام مفتوحة الآن.' : 'No open tasks right now.'}</p>
              ) : (
                <ul className="ms-stagger divide-y divide-ink-100 px-3.5 dark:divide-ink-800">
                  {focus.map((task) => {
                    const space = workspaces.find((item) => item.id === task.workspace_id);
                    const accent = getAccent(space?.color);
                    return (
                      <li key={task.id} className="flex min-w-0 items-center gap-3 py-3">
                        <button type="button" onClick={() => handleToggleDone(task)} disabled={!canManageTask(task) || !isTaskAssignee(task, user?.id)} aria-label={ar ? `إكمال ${task.title}` : `Complete ${task.title}`} className="grid size-4 shrink-0 place-items-center rounded border border-ink-300 text-transparent transition hover:border-brand-500 hover:bg-brand-50 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:border-ink-700 dark:hover:bg-brand-500/10 dark:disabled:hover:bg-transparent"><Check className="size-3" /></button>
                        <button type="button" onClick={() => setSelected(task)} className="min-w-0 flex-1 truncate text-start text-[13.5px] font-medium text-ink-900 hover:text-brand-700 dark:text-white dark:hover:text-brand-300">{task.title}</button>
                        {space && <span className={`hidden max-w-24 truncate rounded px-2.5 py-1 text-[10px] font-medium sm:block ${accent.soft} ${accent.text}`}>{space.name}</span>}
                        <span className="hidden w-20 shrink-0 text-end text-[11px] text-ink-600 sm:block dark:text-ink-400">{(task.deadline || task.due_at) ? timeOf(task) : formatMinutes(task.estimated_minutes)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="mx-3.5 border-t border-ink-100 py-3 dark:border-ink-800">
                <Link to="/app/tasks" className="inline-flex items-center gap-2 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"><ArrowRight className="size-3.5 rtl:rotate-180" />{ar ? 'فتح مدير المهام' : 'Open task manager'}</Link>
              </div>
            </div>
          </section>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card className="dashboard-support-card">
            <CardHeader title={lang === 'ar' ? 'الملفات الأخيرة' : t('dashboard.recentFiles.title')} icon={FolderOpen} action={<Link to="/app/files" className="text-xs font-semibold text-brand-600 dark:text-brand-300">{lang === 'ar' ? 'عرض الكل' : t('dashboard.recentFiles.viewAll')}</Link>} />
            <ul className="space-y-1">
              {recentFiles.length === 0 && <li className="py-4 text-center text-xs text-ink-400">{lang === 'ar' ? 'لا توجد ملفات حديثة.' : 'No recent files.'}</li>}
              {recentFiles.map((file) => {
                const spaceName = workspaces.find((w) => w.id === file.workspace_id)?.name || (lang === 'ar' ? 'مساحة' : 'Space');
                return <li key={file.id}><Link to={`/app/w/${file.workspace_id}/files`} className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-ink-50 dark:hover:bg-ink-800"><FileTypeIcon mime={file.mime_type} /><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-ink-900 dark:text-white">{file.file_name || file.title || file.name}</span><span className="block text-[10px] text-ink-500 dark:text-ink-400">{spaceName} · {formatBytes(file.file_size || file.size_bytes || 0)}</span></span><span className="text-[10px] text-ink-400">{formatRelative(file.created_at)}</span></Link></li>;
              })}
            </ul>
          </Card>
          <Card className="dashboard-support-card">
            <CardHeader title={lang === 'ar' ? 'التشغيل السريع' : 'Quick launch'} subtitle={lang === 'ar' ? 'فتح التطبيقات المتصلة' : 'Your connected apps'} icon={Plug} action={<Link to="/app/apps" className="text-xs font-semibold text-brand-600 dark:text-brand-300">{lang === 'ar' ? 'إدارة' : 'Manage'}</Link>} />
            <div className="grid grid-cols-2 gap-3">
              {quickApps.length === 0 ? <p className="col-span-2 py-4 text-center text-xs text-ink-400">{lang === 'ar' ? 'لا توجد تطبيقات مضافة.' : 'No apps added yet. Add one from a space.'}</p> : quickApps.map((app) => <ShortcutCard key={app.id} shortcut={{ id: app.id, name: app.app_name || app.name, url: app.app_url || app.url, icon: app.icon, color: app.color, workspace_id: app.workspace_id }} onOpenViewer={(selectedApp) => setViewerApp(selectedApp)} />)}
            </div>
          </Card>
        </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <section className="rounded-xl border border-ink-200 bg-white p-4 dark:border-ink-800 dark:bg-ink-900">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold text-brand-600 dark:text-brand-300">{ar ? 'إيقاع الإنجاز' : 'Weekly rhythm'}</p>
                <p className="mt-2 text-[26px] font-bold leading-none tracking-tight text-ink-900 dark:text-white">{completedThisWeek} <span className="text-sm font-medium text-ink-500">{ar ? 'مهام منجزة' : 'tasks done'}</span></p>
              </div>
              <span className="text-xs font-medium text-ink-600 dark:text-ink-400">{ar ? 'آخر 7 أيام' : 'Last 7 days'}</span>
            </div>
            <div className="relative mt-5 h-[92px] border-b border-ink-200 dark:border-ink-800" dir="ltr">
              <div className="absolute inset-x-0 top-0 border-t border-ink-100 dark:border-ink-800" />
              <div className="absolute inset-x-0 top-1/2 border-t border-ink-100 dark:border-ink-800" />
              <div className="ms-stagger relative flex h-full items-end justify-around px-1">
                {rhythm.map((d, i) => (
                  <div key={d.dateStr} title={`${d.label}: ${d.completed}`} className={`w-[22px] rounded-t-[3px] ${i === rhythmPeak && d.completed > 0 ? 'bg-brand-600' : 'bg-brand-100 dark:bg-brand-500/25'}`} style={{ height: `${Math.max(12, (d.completed / rhythmMax) * 100)}%` }} />
                ))}
              </div>
            </div>
            <div className="mt-2 flex justify-around px-1 text-[11px] text-ink-500" dir="ltr">
              {rhythm.map((d) => <span key={d.dateStr} className="w-[22px] text-center">{weekdayLabel(d)}</span>)}
            </div>
            <p className="mt-3 border-t border-ink-100 pt-3 text-xs font-medium text-[#247761] dark:border-ink-800 dark:text-mint-300">
              <TrendingUp className="me-1 inline size-3.5" />{ar ? `${goal.done} مكتملة اليوم · هدفك ${goal.goal}` : `${goal.done} done today · goal ${goal.goal}`}
            </p>
          </section>
          <section className="rounded-xl border border-ink-200 bg-white px-4 pt-4 pb-3 dark:border-ink-800 dark:bg-ink-900">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold tracking-tight text-ink-900 dark:text-white">{ar ? 'على تقويمك' : 'On your calendar'}</h2><CalendarDays className="size-4 text-ink-600 dark:text-ink-400" />
            </div>
            {calendarItems.length === 0 ? (
              <p className="py-8 text-center text-xs text-ink-500 dark:text-ink-400">{ar ? 'لا توجد أحداث أو مهام اليوم.' : 'Nothing on your calendar today.'}</p>
            ) : (
              <ul className="ms-stagger mt-3 space-y-3">
                {calendarItems.map((item) => {
                  const task = item.task || null;
                  const space = workspaces.find((w) => w.id === (item.workspaceId || task?.workspace_id));
                  const accentBorder = getAccent(space?.color).solid.replace('bg-', 'border-');
                  if (item.kind === 'event') {
                    return (
                      <li key={`event:${item.id}`} className="flex items-stretch gap-3">
                        <span className="w-12 shrink-0 pt-0.5 text-xs text-ink-700 dark:text-ink-300" dir="ltr">{clock(item.start)}</span>
                        <Link to="/app/tasks?view=schedule" className={`min-w-0 flex-1 border-s-2 ps-3 text-start ${space ? accentBorder : 'border-brand-500'}`}>
                          <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-ink-900 dark:text-white"><Star className="size-3 shrink-0 text-amber-500" aria-hidden="true" /><span className="truncate">{item.title}</span></span>
                          <span className="mt-0.5 block text-[11px] text-ink-500 dark:text-ink-400" dir="auto">
                            {item.end ? `${clock(item.start)}–${clock(item.end)}` : (ar ? 'حدث مهم' : 'Important event')}{space ? ` · ${space.name}` : ''}
                          </span>
                          {item.prep.length > 0 && (
                            <span className="mt-0.5 block truncate text-[11px] text-ink-500 dark:text-ink-400">
                              {ar ? 'تحضير: ' : 'Prep: '}{item.prep.map((p) => p.title).join(ar ? '، ' : ', ')}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  }
                  return (
                    <li key={item.id} className="flex items-stretch gap-3">
                      <span className="w-12 shrink-0 pt-0.5 text-xs text-ink-700 dark:text-ink-300" dir="ltr">{clock(item.start)}</span>
                      <button type="button" onClick={() => setSelected(task)} className={`min-w-0 border-s-2 ps-3 text-start ${accentBorder}`}>
                        <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-ink-900 dark:text-white">
                          {item.kind === 'block' && <Pin className="size-3 shrink-0 text-ink-400" aria-label={ar ? 'وقت مثبت' : 'Pinned time'} />}
                          <span className="truncate">{task.title}</span>
                        </span>
                        <span className="mt-0.5 block text-[11px] text-ink-500 dark:text-ink-400">
                          {space?.name || (ar ? 'مساحة' : 'Space')} · {item.kind === 'block' && item.end ? `${clock(item.start)}–${clock(item.end)}` : formatMinutes(task.estimated_minutes)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-3 border-t border-ink-100 pt-3 dark:border-ink-800">
              <Link to="/app/tasks" className="text-xs font-medium text-brand-600 dark:text-brand-300">{ar ? 'عرض الجدول' : 'View schedule'} <ArrowUpRight className="inline size-3.5 rtl:-scale-x-100" /></Link>
            </div>
          </section>
          {miaSpace && (
            <Link to="/app/mia?space=all" className="flex items-center gap-2 rounded-xl bg-brand-50 px-4 py-3 text-xs font-medium text-brand-700 transition hover:bg-brand-100 dark:bg-brand-500/15 dark:text-brand-200 dark:hover:bg-brand-500/25">
              <Sparkles className="size-4" /><span className="flex-1">{ar ? 'طلب تخطيط باقي اليوم من MIA' : 'Ask MIA to plan the rest of your day'}</span><ArrowRight className="size-4 rtl:rotate-180" />
            </Link>
          )}
        </div>
      </div>


      <TaskDetailsModal
        task={selected}
        onClose={() => setSelected(null)}
        onTaskUpdated={(u) => { setSelected(u); refreshWorkspaces(true); }}
        onMarkDone={selected && canManageTask(selected) && isTaskAssignee(selected, user?.id) ? () => handleToggleDone(selected) : undefined}
        onEdit={selected && canManageTask(selected) ? (tItem) => setEditingTask(tItem) : undefined}
        onDelete={selected && canManageTask(selected) ? () => setDeletingTask(selected) : undefined}
      />

      <TaskModal
        open={createOpen || Boolean(editingTask)}
        onClose={() => {
          setCreateOpen(false);
          setEditingTask(null);
        }}
        initialTask={editingTask}
        workspaces={writableWorkspaces}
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
