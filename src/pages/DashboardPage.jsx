import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, CircleCheck, Clock, Flame, FolderOpen, Layers, LayoutGrid, ListTodo, Pencil, Pin, Play, Plug, Plus, Sparkles, Star, Target, TrendingUp, Upload } from 'lucide-react';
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

  // ---- Smart previews: each list is capped, ordered by importance, and when it is
  // short the spare room gets one useful action instead of empty space.
  const TASK_CAP = 5;
  const tomorrow = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1);
  const dueAt = (task) => (task.deadline || task.due_at ? new Date(task.deadline || task.due_at) : null);
  const shortDay = (date) => (date.toDateString() === tomorrow.toDateString()
    ? (ar ? 'غدًا' : 'Tomorrow')
    : new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(date));
  const byDue = (x, y) => dueAt(x) - dueAt(y);
  const planRows = (() => {
    const rows = [];
    const seen = new Set();
    const push = (task, kind, when) => { if (rows.length < TASK_CAP && !seen.has(task.id)) { seen.add(task.id); rows.push({ task, kind, when }); } };
    [...overdue].sort(byDue).forEach((task) => push(task, 'overdue', shortDay(dueAt(task))));
    [...dueToday].filter((task) => !overdue.includes(task)).sort(byDue).forEach((task) => push(task, 'today', timeOf(task)));
    open.filter((task) => { const d = dueAt(task); return d && d >= tomorrow; }).sort(byDue).forEach((task) => push(task, 'upcoming', shortDay(dueAt(task))));
    open.filter((task) => !dueAt(task)).sort((x, y) => (x.priority || 3) - (y.priority || 3)).forEach((task) => push(task, 'anytime', task.estimated_minutes ? formatMinutes(task.estimated_minutes) : ''));
    return rows;
  })();
  const scheduleItems = agenda.slice(0, 4);
  const recentDone = [...done].sort((x, y) => new Date(y.completed_at || y.updated_at || 0) - new Date(x.completed_at || x.updated_at || 0)).slice(0, 4);
  const spacesShown = [...activeWorkspaces]
    .map((space) => {
      const spaceTasks = tasks.filter((task) => task.workspace_id === space.id);
      const spaceOpen = spaceTasks.filter((task) => task.status === 'todo' || task.status === 'in_progress');
      return {
        space,
        open: spaceOpen.length,
        due: spaceOpen.filter((task) => dueAt(task) && dueAt(task).toDateString() === today).length,
        progress: spaceTasks.length ? Math.round((spaceTasks.filter((task) => task.status === 'done').length / spaceTasks.length) * 100) : 0,
      };
    })
    .sort((x, y) => y.due - x.due || y.open - x.open)
    .slice(0, 4);
  const bestDay = rhythm.reduce((best, d) => (d.completed > (best?.completed ?? 0) ? d : best), null);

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

      <section aria-label={ar ? 'ملخص اليوم' : 'Today at a glance'} className="ms-stat-strip grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink-200 bg-ink-200 md:grid-cols-4 dark:border-ink-800 dark:bg-ink-800">
        <StatCard className="dashboard-stat" icon={ListTodo} label={ar ? 'مهام مستحقة' : 'Tasks due'} value={String(dueToday.length)} hint={ar ? `${open.length} مفتوحة · ${overdue.length} متأخرة` : `${open.length} open · ${overdue.length} overdue`} tone="brand" />
        <StatCard className="dashboard-stat" icon={Clock} label={ar ? 'وقت التركيز' : 'Focus time'} value={formatMinutes(focusStats.minutes)} hint={ar ? `جلسات اليوم: ${focusStats.sessions}` : `${focusStats.sessions} ${focusStats.sessions === 1 ? 'session' : 'sessions'} today`} tone="brand" />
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

      {/* 1. Today: the plan (most important) and the day's timeline. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <DashCard
          id="focus"
          title={ar ? 'خطة اليوم' : 'Today’s plan'}
          subtitle={open.length === 0
            ? (ar ? 'لا توجد مهام مفتوحة' : 'No open tasks')
            : (ar ? `${open.length} مفتوحة${overdue.length ? ` · ${overdue.length} متأخرة` : ''}` : `${open.length} open${overdue.length ? ` · ${overdue.length} overdue` : ''}`)}
          action={<Link to="/app/tasks" className="ms-dash-link">{ar ? 'كل المهام' : 'All tasks'}<ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>}
          footer={(
            <Link to="/app/tasks" className="flex items-center gap-2 px-5 py-3 text-xs font-medium text-ink-500 transition hover:text-brand-700 dark:text-ink-400 dark:hover:text-brand-300">
              <ArrowRight className="size-3.5 rtl:rotate-180" />{ar ? 'فتح مدير المهام' : 'Open task manager'}
            </Link>
          )}
        >
          {planRows.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"><CircleCheck className="size-5" /></span>
              <p className="text-sm font-semibold text-ink-900 dark:text-white">{ar ? 'كل المهام منجزة' : 'You’re all caught up'}</p>
              <p className="text-xs text-ink-500 dark:text-ink-400">{ar ? 'يمكن إضافة مهمة جديدة لليوم.' : 'Add a task to plan the rest of the day.'}</p>
              <button type="button" onClick={() => setCreateOpen(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700"><Plus className="size-3.5" />{ar ? 'إضافة مهمة' : 'Add task'}</button>
            </div>
          ) : (
            <ul className="divide-y divide-ink-100 dark:divide-ink-800">
              {planRows.map(({ task, kind, when }, index) => {
                const space = workspaces.find((item) => item.id === task.workspace_id);
                const firstOfKind = index === 0 || planRows[index - 1].kind !== kind;
                const groupLabel = kind === 'upcoming' ? (ar ? 'القادم' : 'Coming up') : kind === 'anytime' ? (ar ? 'بدون موعد' : 'No date') : null;
                return (
                  <li key={task.id}>
                    {firstOfKind && groupLabel && index > 0 && <p className="bg-ink-50/70 px-5 py-1.5 text-[10.5px] font-semibold text-ink-500 dark:bg-ink-800/40 dark:text-ink-400">{groupLabel}</p>}
                    <div className="group flex min-w-0 items-center gap-3 px-5 py-3 transition hover:bg-ink-50/60 dark:hover:bg-ink-800/30">
                      <button type="button" onClick={() => handleToggleDone(task)} disabled={!canManageTask(task) || !isTaskAssignee(task, user?.id)} aria-label={ar ? `إكمال ${task.title}` : `Complete ${task.title}`} className="grid size-[18px] shrink-0 place-items-center rounded-md border border-ink-300 text-transparent transition hover:border-brand-500 hover:bg-brand-50 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-ink-600 dark:hover:bg-brand-500/10"><Check className="size-3" /></button>
                      <div className="min-w-0 flex-1">
                        <button type="button" onClick={() => setSelected(task)} className="block max-w-full truncate text-start text-[14px] font-medium text-ink-900 hover:text-brand-700 dark:text-white dark:hover:text-brand-300">{task.title}</button>
                        {space && (
                          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-ink-500 dark:text-ink-400">
                            <span className={`size-1.5 shrink-0 rounded-full ${getAccent(space.color).solid}`} /><span className="truncate">{space.name}</span>
                          </p>
                        )}
                      </div>
                      {when && (
                        <span className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-medium tabular-nums ${kind === 'overdue' ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : kind === 'today' ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'text-ink-500 dark:text-ink-400'}`} dir="auto">
                          {kind === 'overdue' ? (ar ? `متأخرة · ${when}` : `Overdue · ${when}`) : when}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
              {planRows.length < 3 && recentDone.length > 0 && (
                <>
                  <li><p className="bg-ink-50/70 px-5 py-1.5 text-[10.5px] font-semibold text-ink-500 dark:bg-ink-800/40 dark:text-ink-400">{ar ? 'تم مؤخرًا' : 'Recently done'}</p></li>
                  {recentDone.slice(0, Math.max(1, TASK_CAP - 1 - planRows.length)).map((task) => (
                    <li key={`done:${task.id}`} className="flex min-w-0 items-center gap-3 px-5 py-3">
                      <span className="grid size-[18px] shrink-0 place-items-center rounded-md bg-brand-600 text-white"><Check className="size-3" /></span>
                      <button type="button" onClick={() => setSelected(task)} className="min-w-0 flex-1 truncate text-start text-[13.5px] text-ink-400 line-through decoration-ink-300 dark:text-ink-500">{task.title}</button>
                    </li>
                  ))}
                </>
              )}
              {planRows.length < TASK_CAP && (
                <li>
                  <button type="button" onClick={() => setCreateOpen(true)} className="flex w-full items-center gap-3 px-5 py-3 text-start text-[13px] font-medium text-ink-500 transition hover:bg-ink-50/60 hover:text-brand-700 dark:text-ink-400 dark:hover:bg-ink-800/30 dark:hover:text-brand-300">
                    <span className="grid size-[18px] shrink-0 place-items-center rounded-md border border-dashed border-ink-300 dark:border-ink-600"><Plus className="size-3" /></span>
                    {ar ? 'إضافة مهمة' : 'Add a task'}
                  </button>
                </li>
              )}
            </ul>
          )}
        </DashCard>

        <div className="flex min-w-0 flex-col gap-4">
        <DashCard
          title={ar ? 'جدول اليوم' : 'Today’s schedule'}
          subtitle={dateLabel}
          action={<Link to="/app/tasks?view=schedule" className="ms-dash-link">{ar ? 'الجدول' : 'Schedule'}<ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>}
          footer={miaSpace ? (
            <Link to="/app/mia?space=all" className="flex items-center gap-2 px-5 py-3 text-xs font-medium text-brand-700 transition hover:bg-brand-50/60 dark:text-brand-200 dark:hover:bg-brand-500/10">
              <Sparkles className="size-4" /><span className="flex-1">{ar ? 'طلب تخطيط باقي اليوم من المساعد' : 'Ask MIA to plan the rest of your day'}</span><ArrowRight className="size-4 rtl:rotate-180" />
            </Link>
          ) : null}
        >
          <ul className="flex flex-col gap-3 px-5 py-4">
            {scheduleItems.map((item) => {
              const task = item.task || null;
              const space = workspaces.find((w) => w.id === (item.workspaceId || task?.workspace_id));
              const bar = space ? getAccent(space.color).solid : 'bg-brand-500';
              const title = item.kind === 'event' ? item.title : task?.title;
              const meta = item.kind === 'event'
                ? `${item.end ? `${clock(item.start)}–${clock(item.end)}` : (ar ? 'حدث مهم' : 'Important event')}${space ? ` · ${space.name}` : ''}`
                : `${space?.name || (ar ? 'مساحة' : 'Space')}${task?.estimated_minutes ? ` · ${formatMinutes(task.estimated_minutes)}` : ''}`;
              const inner = (
                <>
                  <span className="w-[52px] shrink-0 pt-0.5 text-[11.5px] font-medium tabular-nums text-ink-600 dark:text-ink-300" dir="ltr">{clock(item.start)}</span>
                  <span className={`w-[3px] shrink-0 self-stretch rounded-full ${bar}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-900 dark:text-white">
                      {item.kind === 'event' && <Star className="size-3 shrink-0 text-amber-500" aria-hidden="true" />}
                      {item.kind === 'block' && <Pin className="size-3 shrink-0 text-ink-400" aria-label={ar ? 'وقت مثبت' : 'Pinned time'} />}
                      <span className="truncate">{title}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-ink-500 dark:text-ink-400" dir="auto">{meta}</span>
                  </span>
                </>
              );
              return (
                <li key={`${item.kind}:${item.id}`}>
                  {item.kind === 'event'
                    ? <Link to="/app/tasks?view=schedule" className="flex items-start gap-3 rounded-lg text-start">{inner}</Link>
                    : <button type="button" onClick={() => setSelected(task)} className="flex w-full items-start gap-3 rounded-lg text-start">{inner}</button>}
                </li>
              );
            })}
            {scheduleItems.length < 3 && (
              <li className="flex items-center gap-3 rounded-xl border border-dashed border-ink-200 px-3.5 py-3 dark:border-ink-700">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#eefbd8] text-[#3f5a12] dark:bg-lime-400/15 dark:text-lime-200"><Clock className="size-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-ink-900 dark:text-white">{scheduleItems.length === 0 ? (ar ? 'اليوم متاح بالكامل' : 'Your day is open') : (ar ? 'باقي اليوم متاح' : 'The rest of the day is open')}</span>
                  <span className="block text-[11px] text-ink-500 dark:text-ink-400">{ar ? 'وقت مناسب لجلسة تركيز' : 'A good time for a focus session'}</span>
                </span>
                <Link to="/app/focus" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-ink-900 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-ink-700 dark:bg-white dark:text-ink-900"><Play className="size-3 fill-current rtl:rotate-180" />{ar ? 'ابدأ' : 'Start'}</Link>
              </li>
            )}
          </ul>
        </DashCard>
          <DashCard
            title={ar ? 'إيقاع الأسبوع' : 'This week'}
            subtitle={ar ? `اليوم ${goal.done} من ${goal.goal}` : `Today ${goal.done} of ${goal.goal}`}
            action={<span className="text-[22px] font-semibold leading-none tracking-tight text-ink-900 dark:text-white">{completedThisWeek}<span className="ms-1 text-[11px] font-medium text-ink-500">{ar ? 'منجزة' : 'done'}</span></span>}
            grow
          >
            <div className="mt-auto px-5 pt-4 pb-4" dir="ltr">
              <div className="flex h-[72px] items-end justify-between gap-2 border-b border-ink-200 dark:border-ink-800">
                {rhythm.map((d, i) => (
                  <div key={d.dateStr} title={`${d.label}: ${d.completed}`} className={`flex-1 rounded-t-[4px] ${i === rhythm.length - 1 ? 'bg-brand-600' : 'bg-brand-100 dark:bg-brand-500/25'}`} style={{ height: `${Math.max(6, (d.completed / rhythmMax) * 100)}%` }} />
                ))}
              </div>
              <div className="mt-1.5 flex justify-between gap-2 text-[10.5px] text-ink-500">
                {rhythm.map((d) => <span key={d.dateStr} className="flex-1 text-center">{weekdayLabel(d)}</span>)}
              </div>
            </div>
          </DashCard>
        </div>
      </div>

      {/* 2. Spaces: small tiles, the busiest first; spare slots offer one "new space". */}
      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold tracking-tight text-ink-900 dark:text-white">{ar ? 'مساحاتك' : 'Your spaces'}</h2>
            <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">{ar ? `${activeWorkspaces.length} مساحات نشطة` : `${activeWorkspaces.length} active ${activeWorkspaces.length === 1 ? 'space' : 'spaces'}`}</p>
          </div>
          <Link to="/app/spaces" className="ms-dash-link">{ar ? 'كل المساحات' : 'All spaces'}<ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {spacesShown.map(({ space, open: spaceOpen, due, progress }) => (
            <Link key={space.id} to={`/app/w/${space.id}`} className="dashboard-space-card group flex flex-col rounded-xl border border-ink-200 bg-white p-4 transition hover:border-brand-200 hover:shadow-sm dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/40">
              <div className="flex items-start justify-between gap-2">
                <WorkspaceIcon workspace={space} size="sm" className="ms-icon rounded-lg! shadow-none!" />
                <ArrowUpRight className="size-4 shrink-0 text-ink-300 transition group-hover:text-brand-600 rtl:-scale-x-100 dark:text-ink-600" />
              </div>
              <p className="mt-3 truncate text-sm font-semibold text-ink-900 dark:text-white" title={space.name}>{space.name}</p>
              <p className="mt-0.5 truncate text-xs text-ink-500 dark:text-ink-400">
                {ar ? `${spaceOpen} مفتوحة` : `${spaceOpen} open`}
                {due > 0 && <span className="text-brand-600 dark:text-brand-300">{ar ? ` · ${due} اليوم` : ` · ${due} today`}</span>}
              </p>
              <div className="mt-3.5 flex items-center gap-2">
                <div className="h-1 flex-1 rounded-full bg-ink-100 dark:bg-ink-800"><div className={`ms-fill h-1 rounded-full ${getAccent(space.color).solid}`} style={{ width: `${Math.max(progress, 3)}%` }} /></div>
                <span className="text-[11px] tabular-nums text-ink-400">{progress}%</span>
              </div>
            </Link>
          ))}
          {spacesShown.length < 4 && (
            <Link to="/app/spaces" className="flex min-h-[132px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink-300 text-center text-xs font-medium text-ink-500 transition hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:text-ink-400 dark:hover:text-brand-300">
              <span className="grid size-8 place-items-center rounded-lg bg-ink-100 dark:bg-ink-800"><Plus className="size-4" /></span>
              {ar ? 'مساحة جديدة' : 'New space'}
            </Link>
          )}
        </div>
      </section>

      {/* 3. Recent files: up to four tiles; a spare slot offers an upload. */}
      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold tracking-tight text-ink-900 dark:text-white">{ar ? 'آخر الملفات' : 'Recent files'}</h2>
            <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">{ar ? 'آخر ما تمت إضافته' : 'Latest uploads'}</p>
          </div>
          <Link to="/app/files" className="ms-dash-link">{ar ? 'كل الملفات' : 'All files'}<ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {recentFiles.map((file) => {
            const spaceName = workspaces.find((w) => w.id === file.workspace_id)?.name || (ar ? 'مساحة' : 'Space');
            const name = file.file_name || file.title || file.name;
            return (
              <Link key={file.id} to={`/app/w/${file.workspace_id}/files`} title={name} className="flex min-w-0 items-center gap-3 rounded-xl border border-ink-200 bg-white p-3.5 transition hover:border-brand-200 hover:shadow-sm dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/40">
                <FileTypeIcon mime={file.mime_type} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink-900 dark:text-white">{name}</span>
                  <span className="block truncate text-[11px] text-ink-500 dark:text-ink-400">{spaceName} · {formatRelative(file.created_at)}</span>
                </span>
              </Link>
            );
          })}
          {recentFiles.length < 4 && (
            <Link to="/app/files" className={`flex items-center justify-center gap-2 rounded-xl border border-dashed border-ink-300 p-3.5 text-xs font-medium text-ink-500 transition hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:text-ink-400 dark:hover:text-brand-300 ${recentFiles.length === 0 ? 'sm:col-span-2 xl:col-span-4' : ''}`}>
              <Upload className="size-4" />{recentFiles.length === 0 ? (ar ? 'رفع أول ملف ليظهر هنا' : 'Upload your first file to see it here') : (ar ? 'رفع ملف' : 'Upload a file')}
            </Link>
          )}
        </div>
      </section>

      {/* 4. Connected apps: the original app cards, four per row. */}
      <section>
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold tracking-tight text-ink-900 dark:text-white">{ar ? 'التشغيل السريع' : 'Quick launch'}</h2>
            <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">{ar ? 'التطبيقات المتصلة' : 'Your connected apps'}</p>
          </div>
          <Link to="/app/apps" className="ms-dash-link">{ar ? 'إدارة' : 'Manage'}<ArrowUpRight className="size-3.5 rtl:-scale-x-100" /></Link>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickApps.slice(0, 4).map((app) => (
            <ShortcutCard key={app.id} shortcut={{ id: app.id, name: app.app_name || app.name, url: app.app_url || app.url, icon: app.icon, color: app.color, workspace_id: app.workspace_id }} onOpenViewer={(selectedApp) => setViewerApp(selectedApp)} />
          ))}
          {quickApps.length < 4 && (
            <Link to="/app/apps" className={`flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink-300 text-center text-xs font-medium text-ink-500 transition hover:border-brand-300 hover:text-brand-700 dark:border-ink-700 dark:text-ink-400 dark:hover:text-brand-300 ${quickApps.length === 0 ? 'p-3.5 sm:col-span-2 sm:flex-row xl:col-span-4' : 'min-h-[140px]'}`}>
              <span className="grid size-8 place-items-center rounded-lg bg-ink-100 dark:bg-ink-800"><Plus className="size-4" /></span>
              {quickApps.length === 0 ? (ar ? 'إضافة أول تطبيق لفتحه بسرعة من هنا' : 'Add your first app to launch it from here') : (ar ? 'إضافة تطبيق' : 'Add app')}
            </Link>
          )}
        </div>
      </section>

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

/** One card frame for the dashboard: header (title, subtitle, action), body that
 *  fills the card, optional footer pinned to the bottom. */
function DashCard({ id, title, subtitle, action, footer, grow = false, children }) {
  return (
    <section id={id} className={`ms-dash-card flex min-w-0 scroll-mt-24 flex-col ${grow ? 'flex-1' : ''} overflow-hidden rounded-xl border border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900`}>
      <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink-900 dark:text-white">{title}</h2>
          {subtitle && <p className="mt-0.5 truncate text-xs text-ink-500 dark:text-ink-400">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className="flex flex-1 flex-col border-t border-ink-100 dark:border-ink-800">{children}</div>
      {footer && <div className="border-t border-ink-100 dark:border-ink-800">{footer}</div>}
    </section>
  );
}
