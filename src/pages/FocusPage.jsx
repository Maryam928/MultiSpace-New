import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Square, RotateCcw, SkipForward, Target, Flame, Coffee, Sparkles, CheckCircle2, Clock, CalendarDays, Plus } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import { PriorityBadge, StatusBadge } from '../components/ui/Badge';
import ProgressBar from '../components/ui/ProgressBar';
import { Input } from '../components/ui/FormControls';
import { useFocus, FOCUS_PRESETS } from '../contexts/FocusContext';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useT } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { computeTaskFocusMetrics, formatFocusDuration } from '../features/focus/focusTracking';
import { getAccent } from '../lib/constants';
import { formatMinutes } from '../utils/format';
import { cn } from '../utils/cn';
import { focusGoalStorageKey, normalizeGoal, MAX_DAILY_GOAL } from '../lib/dashboardStats';
import { hasAssignees, isTaskAssignee, personalTaskView } from '../lib/taskAssignees';
import AddTimePanel from '../features/focus/components/AddTimePanel';
import { useFocusSchedule } from '../contexts/FocusScheduleContext';
import { taskErrorMessage, updateMyTaskAssignment, updateTask } from '../services/tasks.service';

function formatClock(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const QUOTES_EN = [
  'Small focused blocks compound into remarkable results.',
  'One task at a time. Momentum follows clarity.',
  'Protect your attention — it is your most valuable resource.',
  'Progress, not perfection. Keep the streak alive.',
];

const QUOTES_AR = [
  'جلسات التركيز الصغيرة تصنع نتائج استثنائية مع الاستمرار.',
  'مهمة واحدة في كل مرة — الوضوح يصنع الزخم.',
  'التركيز أثمن ما يُملك لإنجاز الأهداف، ويستحق الحماية.',
  'التقدم المستمر أهم من الكمال. الحفاظ على الوتيرة هو الأساس.',
];

export default function FocusPage() {
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { user } = useAuth();
  const { tasks: allTasks, globalTasks, workspaces, refreshWorkspaces } = useWorkspaces();
  // Inside a Space: all of its tasks. Global Focus: isolated Spaces are left out.
  const tasks = scoped ? allTasks : globalTasks;
  const { lang, t } = useT();
  const { toast } = useToast();
  const isAr = lang === 'ar';
  const spaceById = useMemo(() => new Map(workspaces.map((w) => [w.id, w])), [workspaces]);

  const {
    preset,
    phase,
    customMinutes,
    durationSec,
    secondsLeft,
    running,
    liveTaskFocusSeconds,
    unfinalizedSessionSeconds,
    activeTask: linkedTask,
    sessionStartedAt,
    savingWork,
    sessionGoal,
    stats,
    selectPreset,
    toggleRunning,
    stopTimer,
    resetTimer,
    skipPhase,
    setActiveTask,
    setSessionGoal,
  } = useFocus();

  const { waiting, part, partsTotal } = useFocusSchedule();

  const [customInput, setCustomInput] = useState(String(customMinutes || 25));
  useEffect(() => { setCustomInput(String(customMinutes || 25)); }, [customMinutes]);

  // Brief success ring when a focus session is logged (stats.sessions goes up). Display only.
  const [celebrate, setCelebrate] = useState(false);
  const readFocusGoal = (uid) => { try { return normalizeGoal(localStorage.getItem(focusGoalStorageKey(uid))); } catch { return normalizeGoal(null); } };
  const [focusGoal, setFocusGoal] = useState(() => readFocusGoal(user?.id));
  useEffect(() => { setFocusGoal(readFocusGoal(user?.id)); }, [user?.id]);
  const changeFocusGoal = (delta) => {
    const next = normalizeGoal(Math.min(MAX_DAILY_GOAL, Math.max(1, focusGoal + delta)));
    setFocusGoal(next);
    try { localStorage.setItem(focusGoalStorageKey(user?.id), String(next)); } catch { /* storage unavailable */ }
  };
  const lastSessions = useRef(stats.sessions);
  useEffect(() => {
    if (stats.sessions > lastSessions.current) {
      setCelebrate(true);
      const id = setTimeout(() => setCelebrate(false), 1400);
      lastSessions.current = stats.sessions;
      return () => clearTimeout(id);
    }
    lastSessions.current = stats.sessions;
    return undefined;
  }, [stats.sessions]);

  const openTasks = useMemo(() => {
    return tasks
      .filter((tk) => !scoped || tk.workspace_id === workspaceId)
      .flatMap((tk) => {
        const space = tk.workspace_id ? spaceById.get(tk.workspace_id) : null;
        if (space?.my_role === 'editor') {
          const mine = personalTaskView(tk, user?.id);
          return mine && mine.status !== 'done' && mine.status !== 'cancelled' ? [mine] : [];
        }
        // The owner: a task they work on shows their own part; one they don't, the whole task.
        const view = personalTaskView(tk, user?.id) || tk;
        return view.status !== 'done' && view.status !== 'cancelled' ? [view] : [];
      })
      .sort((a, b) => (a.priority || 3) - (b.priority || 3));
  }, [tasks, scoped, workspaceId, spaceById, user?.id]);
  const spaceMap = useMemo(() => new Map(workspaces.map((w) => [w.id, w.name])), [workspaces]);

  const isTaskReadOnly = (task) => {
    if (!task?.workspace_id) return false;
    const taskSpace = spaceById.get(task.workspace_id);
    if (!taskSpace) return false;
    if (taskSpace.my_role === 'viewer' || taskSpace.is_readonly) return true;
    return taskSpace.my_role === 'editor' && !isTaskAssignee(task, user?.id);
  };

  // My own part of the linked task (a shared task shows MY status and time).
  const activeTask = useMemo(() => (linkedTask ? personalTaskView(linkedTask, user?.id) || linkedTask : null), [linkedTask, user?.id]);
  const activeTaskMetrics = useMemo(
    () =>
      activeTask
        ? computeTaskFocusMetrics(activeTask, liveTaskFocusSeconds, unfinalizedSessionSeconds)
        : null,
    [activeTask, liveTaskFocusSeconds, unfinalizedSessionSeconds],
  );
  const activeTaskSpace = activeTask?.workspace_id ? spaceById.get(activeTask.workspace_id) : null;
  const activeTaskReadOnly = isTaskReadOnly(activeTask);

  // 5 minutes or less left on the task while a focus session runs on it: offer to add time.
  // Asked again when time that was added runs out too, so the answer is for this much time.
  const NEAR_END_SECONDS = 5 * 60;
  const sessionId = phase === 'focus' && activeTask && sessionStartedAt ? `${activeTask.id}:${sessionStartedAt}:${activeTask.estimated_minutes}` : null;
  const taskNearlyOut = Boolean(activeTaskMetrics?.hasEstimate && activeTask?.status !== 'done'
    && activeTaskMetrics.remainingSeconds <= NEAR_END_SECONDS);
  const [addTimeAnsweredFor, setAddTimeAnsweredFor] = useState(null);
  const [addTimeOpen, setAddTimeOpen] = useState(false);
  const asksForTime = Boolean(sessionId && taskNearlyOut && addTimeAnsweredFor !== sessionId);
  const canAddTime = Boolean(sessionId && !activeTaskReadOnly && activeTaskMetrics?.hasEstimate);
  const showAddTime = canAddTime && (asksForTime || addTimeOpen);
  const closeAddTime = () => {
    setAddTimeAnsweredFor(sessionId);
    setAddTimeOpen(false);
  };
  const activeTaskId = activeTask ? String(activeTask.id) : null;
  useEffect(() => { setAddTimeOpen(false); }, [activeTaskId, sessionStartedAt]);

  const wholeLeft = activeTaskMetrics?.hasEstimate ? formatFocusDuration(activeTaskMetrics.remainingSeconds, lang) : '';
  const onlyPart = Boolean(activeTaskMetrics?.hasEstimate && phase === 'focus' && activeTaskMetrics.remainingSeconds > secondsLeft + 59);
  const partLabel = partsTotal > 1
    ? t('focus.part', { i: part, n: partsTotal, left: wholeLeft })
    : onlyPart ? t('focus.partOnly', { left: wholeLeft }) : '';

  // Stopped with time left: is the task finished, or is the rest for later?
  const [stoppedTaskId, setStoppedTaskId] = useState(null);
  const [finishing, setFinishing] = useState(false);
  const askFinished = Boolean(stoppedTaskId && stoppedTaskId === activeTaskId && !sessionId && !savingWork
    && activeTask.status !== 'done' && Number(activeTask.estimated_minutes) > 0);
  const stop = () => {
    setStoppedTaskId(activeTaskReadOnly ? null : activeTaskId);
    stopTimer();
  };
  // The question can open below the screen: bring it up.
  const askRef = useRef(null);
  useEffect(() => {
    if (askFinished || showAddTime) askRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [askFinished, showAddTime]);
  const finishTask = async () => {
    setFinishing(true);
    const { error } = hasAssignees(linkedTask)
      ? await updateMyTaskAssignment(linkedTask.id, { status: 'done' })
      : await updateTask(linkedTask.id, user.id, { status: 'done' });
    setFinishing(false);
    if (error) {
      toast({ title: t('schedule.task.saveError'), description: taskErrorMessage(error, t), type: 'error' });
      return;
    }
    setStoppedTaskId(null);
    setActiveTask(null);
    refreshWorkspaces(true);
    toast({ title: t('tasks.toast.completed'), type: 'success' });
  };
  const clockTime = (iso) => {
    const date = new Date(iso);
    const today = date.toDateString() === new Date().toDateString();
    return new Intl.DateTimeFormat(isAr ? 'ar-EG' : undefined, { ...(today ? {} : { weekday: 'long' }), hour: 'numeric', minute: '2-digit' }).format(date);
  };

  const progress = durationSec > 0 ? Math.max(0, Math.min(1, (durationSec - secondsLeft) / durationSec)) : 0;
  const radius = 108;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const quoteList = isAr ? QUOTES_AR : QUOTES_EN;
  const quote = quoteList[new Date().getDate() % quoteList.length];

  const presetOptions = [
    { id: 'pomodoro', label: isAr ? 'تركيز' : 'Focus', minutes: 25 },
    { id: 'deep', label: isAr ? 'عمل عميق' : 'Deep work', minutes: 50 },
    { id: 'sprint', label: isAr ? 'سريع' : 'Sprint', minutes: 15 },
  ];
  const started = running || secondsLeft < durationSec;
  const totalLabel = formatClock(durationSec);
  const todayLabel = new Intl.DateTimeFormat(isAr ? 'ar' : undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date());
  // The Focus page's own goal, in focus sessions (the Dashboard goal counts tasks).
  const dailyGoal = focusGoal;
  const angle = progress * 2 * Math.PI - Math.PI / 2;
  const knob = { x: 130 + radius * Math.cos(angle), y: 130 + radius * Math.sin(angle) };

  return (
    <div className="space-y-5">
      {!scoped ? (
        <PageHeader
          eyebrow={isAr ? 'سير العمل / تركيز عميق' : 'Workflow / Deep work'}
          title={isAr ? 'مؤقت التركيز' : 'Focus Timer'}
          description={isAr ? 'وقت للشغل العميق، وحماية للتركيز، ومتابعة للإيقاع.' : 'Make time for deep work, protect your attention, and track your rhythm.'}
          actions={
            <span className="inline-flex h-9 items-center gap-2 rounded-lg border border-ink-200 bg-white px-3 text-xs font-medium text-ink-800 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-200">
              <CalendarDays className="size-4" />{todayLabel}
            </span>
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
              {workspace?.name} · {isAr ? 'جلسة التركيز' : 'Focus Mode'}
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {isAr ? 'اختيار مهمة وبدء مؤقت التركيز الخاص بهذه المساحة' : 'Pick a task and start a distraction-free focus session'}
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_436px]">
        {/* Main Timer Card */}
        <section className="focus-timer-card relative overflow-hidden rounded-2xl border p-6">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-semibold text-brand-100">
              {t('focus.todayCount', { n: stats.sessions })}
            </p>
            <span className="rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-white">
              {phase !== 'focus' ? (isAr ? 'استراحة' : 'Break') : running ? (isAr ? 'قيد التنفيذ' : 'In progress') : started ? (isAr ? 'متوقف مؤقتاً' : 'Paused') : (isAr ? 'جاهز' : 'Ready')}
            </span>
          </div>

          {/* Presets */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <div className="inline-flex rounded-xl border border-white/15 p-1" role="group" aria-label={isAr ? 'نوع الجلسة' : 'Session type'}>
              {presetOptions.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPreset(p.id)}
                  aria-pressed={preset === p.id}
                  className={cn(
                    'rounded-lg px-4 py-1.5 text-[13px] font-semibold transition',
                    preset === p.id ? 'bg-brand-500 text-on-brand' : 'text-brand-50 hover:bg-white/10',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                selectPreset('custom', Number(customInput) || 25);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="number"
                min={1}
                max={180}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                aria-label={isAr ? 'مدة مخصصة بالدقائق' : 'Custom minutes'}
                className="h-9 w-14 rounded-lg border border-white/15 bg-white/5 px-2 text-center text-xs font-semibold text-white focus:border-white/40 focus:outline-none"
              />
              <button type="submit" className={cn('h-9 rounded-lg px-3 text-xs font-semibold transition', preset === 'custom' ? 'bg-brand-500 text-on-brand' : 'bg-white/10 text-white hover:bg-white/20')}>
                {isAr ? 'تعيين' : 'Set'}
              </button>
            </form>
          </div>

          {/* Circular Timer */}
          <div className="relative mt-6 flex flex-col items-center justify-center">
            <div className="relative grid place-items-center">
              {celebrate && (
                <span className="pointer-events-none absolute inset-2 rounded-full border-2 border-mint-300 animate-[ms-success-ring_1.2s_var(--ease-ms-out)_2]" aria-hidden="true" />
              )}
              <span className="sr-only" role="status">{celebrate ? (isAr ? 'تم تسجيل جلسة التركيز' : 'Focus session logged') : ''}</span>
              <svg viewBox="0 0 260 260" className="size-[min(270px,calc(100vw-5rem))] max-w-full" dir="ltr" aria-hidden="true">
                <circle cx="130" cy="130" r="126" fill="none" stroke="rgb(255 255 255 / 0.22)" strokeWidth="1.5" strokeDasharray="1 14" strokeLinecap="round" />
                <circle cx="130" cy="130" r={radius} fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="1.5" />
                <circle
                  cx="130"
                  cy="130"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 130 130)"
                  className={cn('transition-[stroke-dashoffset] duration-700 ease-linear', phase === 'focus' ? 'text-brand-300' : 'text-mint-300')}
                />
                {progress > 0 && <circle cx={knob.x} cy={knob.y} r="5" className={phase === 'focus' ? 'fill-brand-300' : 'fill-mint-300'} />}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[11px] font-medium text-brand-50">{phase === 'focus' ? (isAr ? 'وقت التركيز المتبقي' : 'Focus time left') : (isAr ? 'وقت الاستراحة' : 'Break time left')}</span>
                <span className="mt-1 text-6xl font-bold tracking-tight text-white tabular-nums" dir="ltr" aria-label={formatClock(secondsLeft)}>{formatClock(secondsLeft).split('').map((ch, i) => (<span key={`${i}-${ch}`} className="ms-digit" aria-hidden="true">{ch}</span>))}</span>
                <span className="mt-1 text-xs text-brand-100" dir="ltr">{isAr ? `من ${totalLabel} دقيقة` : `of ${totalLabel} minutes`}</span>
              </div>
            </div>

            {/* Controls */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={toggleRunning}
                disabled={activeTaskReadOnly && !running}
                title={activeTaskReadOnly && !running ? (isAr ? 'لا يمكن تشغيل المؤقّت على مهمة للقراءة فقط' : 'Focus timer is unavailable for a read-only task') : undefined}
                className="inline-flex h-11 min-w-32 items-center justify-center gap-2 rounded-lg bg-brand-100 px-5 text-[13px] font-semibold text-brand-900 transition hover:bg-white disabled:cursor-not-allowed disabled:bg-white/20 disabled:text-white/50 disabled:hover:bg-white/20"
              >
                {running ? <Pause key="pause" className="ms-pop size-4" /> : <Play key="play" className="ms-pop size-4" />}
                {running ? (isAr ? 'إيقاف مؤقت' : 'Pause session') : started ? (isAr ? 'استئناف' : 'Resume') : (isAr ? 'بدء التركيز' : 'Start focus')}
              </button>
              {phase === 'focus' && started && (
                <button type="button" onClick={stop} disabled={activeTaskReadOnly} title={isAr ? 'إنهاء وحفظ' : 'Stop and save'} aria-label={isAr ? 'إنهاء وحفظ' : 'Stop and save'} className="grid size-11 place-items-center rounded-lg bg-white/10 text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40">
                  <Square className="size-4" />
                </button>
              )}
              <button type="button" onClick={resetTimer} disabled={activeTaskReadOnly} title={isAr ? 'إعادة' : 'Reset'} aria-label={isAr ? 'إعادة' : 'Reset'} className="grid size-11 place-items-center rounded-lg bg-white/10 text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40">
                <RotateCcw className="size-4" />
              </button>
              <button type="button" onClick={skipPhase} disabled={activeTaskReadOnly} className="inline-flex h-11 items-center gap-2 rounded-lg px-3 text-xs font-semibold text-brand-50 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40">
                <SkipForward className="size-4" />
                {phase === 'focus' ? (isAr ? 'تخطي للاستراحة' : 'Skip to break') : (isAr ? 'تخطي للتركيز' : 'Back to focus')}
              </button>
            </div>

            <p className="mt-6 text-center text-sm font-medium text-white">
              {activeTask
                ? <>{isAr ? 'التركيز على' : 'Focusing on'} <span aria-hidden="true">·</span> <span dir="auto">{activeTask.title}</span></>
                : sessionGoal || (isAr ? 'اختيار مهمة من تحت يربطها بالمؤقت' : 'Pick a task below to link it to this timer')}
            </p>
            {/* The clock may be on one part of the task: say which, and what the whole task still needs. */}
            {partLabel && (
              <p className="mt-2 inline-flex flex-wrap items-center justify-center gap-x-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white" data-focus-part>
                {partLabel}
              </p>
            )}
          </div>

          {/* Linked Task Focus Progress */}
          {activeTask && activeTaskMetrics && (
            <div className="mt-5 space-y-3 rounded-xl border border-white/12 bg-white/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-brand-100">{isAr ? 'المهمة المرتبطة' : 'Linked Task'}</span>
                  <StatusBadge status={activeTask.status || 'todo'} />
                  {activeTaskSpace && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white">
                      <span className={cn('size-2 rounded-full', getAccent(activeTaskSpace.color).solid)} />
                      <span>{activeTaskSpace.name}</span>
                    </span>
                  )}
                </div>
                <button type="button" onClick={() => setActiveTask(null)} className="text-xs font-semibold text-brand-100 hover:text-white">
                  {isAr ? 'إلغاء الربط' : 'Unlink'}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { label: isAr ? 'الوقت المقدّر' : 'Planned time', value: activeTaskMetrics.hasEstimate ? formatFocusDuration(activeTaskMetrics.plannedSeconds, lang) : '—' },
                  { label: isAr ? 'الوقت المستغرق' : 'Time spent', value: formatFocusDuration(activeTaskMetrics.totalSpentSeconds, lang) },
                  { label: isAr ? 'الوقت المتبقي' : 'Remaining', value: activeTaskMetrics.hasEstimate ? formatFocusDuration(activeTaskMetrics.remainingSeconds, lang) : '—', warn: taskNearlyOut },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg bg-white/8 px-3 py-2">
                    <p className="text-[11px] text-white/70">{m.label}</p>
                    <p className={cn('mt-0.5 font-semibold text-white', m.warn && 'text-peach-300')}>{m.value}</p>
                  </div>
                ))}
              </div>
              {activeTaskMetrics.hasEstimate && (
                <ProgressBar
                  value={activeTaskMetrics.progressPct}
                  color={taskNearlyOut ? 'peach' : 'lavender'}
                  size="sm"
                  label={isAr ? 'تقدم وقت التركيز' : 'Focus time progress'}
                />
              )}
              <div ref={askRef} className="scroll-mb-24 space-y-3 empty:hidden">
              {showAddTime ? (
                <AddTimePanel
                  key={sessionId}
                  title={asksForTime ? t('focus.addTime.title', { left: formatFocusDuration(activeTaskMetrics.remainingSeconds, lang) }) : t('focus.addTime.open')}
                  body={asksForTime ? t('focus.addTime.body') : ''}
                  dismissLabel={asksForTime ? t('focus.addTime.none') : t('common.cancel')}
                  onDone={closeAddTime}
                  onDismiss={closeAddTime}
                />
              ) : canAddTime && (
                <button type="button" onClick={() => setAddTimeOpen(true)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-100 hover:text-white">
                  <Plus className="size-3.5" />{t('focus.addTime.open')}
                </button>
              )}
              {sessionId && waiting && (
                <p className="text-xs text-white/80">{t('focus.waiting', { title: waiting.title, time: clockTime(waiting.start), was: clockTime(waiting.was) })}</p>
              )}
              {askFinished && (
                <div role="status" className="space-y-2 rounded-lg border border-white/20 bg-white/10 p-3">
                  <p className="text-sm font-semibold text-white">{t('focus.finished.ask')}</p>
                  <p className="text-xs text-white/80">{t('focus.finished.hint', { left: formatFocusDuration(activeTaskMetrics.remainingSeconds, lang) })}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={finishing} onClick={finishTask} className="h-8 rounded-lg bg-white px-3 text-xs font-semibold text-brand-700 transition hover:bg-brand-50 disabled:opacity-60">{t('focus.finished.yes')}</button>
                    <button type="button" disabled={finishing} onClick={() => setStoppedTaskId(null)} className="h-8 rounded-lg px-3 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-60">{t('focus.finished.no')}</button>
                  </div>
                </div>
              )}
              </div>
            </div>
          )}

          {/* Session Goal Input */}
          <div className="mt-5">
            <label className="mb-1.5 block text-xs font-semibold text-brand-100">
              {isAr ? 'هدف هذه الجلسة (اختياري)' : 'Session intention (optional)'}
            </label>
            <Input
              value={sessionGoal}
              onChange={(e) => setSessionGoal(e.target.value)}
              placeholder={isAr ? 'هدف الجلسة دي…' : 'What is your single goal for this session?'}
            />
          </div>
        </section>

        {/* Right column */}
        <div className="flex flex-col gap-5">
          <section className="rounded-2xl border border-ink-200 bg-white p-4 dark:border-ink-800 dark:bg-ink-900">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-[17px] font-semibold text-ink-900 dark:text-white">{isAr ? 'نشاط التركيز' : 'Focus activity'}</h3>
                <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">{isAr ? 'اليوم · بيتسجل تلقائياً' : 'Today · tracked automatically'}</p>
              </div>
              <span className="rounded-md bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{isAr ? (stats.sessions === 1 ? 'جلسة واحدة' : stats.sessions === 2 ? 'جلستين' : `${stats.sessions} جلسات`) : `${stats.sessions} ${stats.sessions === 1 ? 'session' : 'sessions'}`}</span>
            </div>
            <p className="mt-4 text-[30px] font-bold leading-none tracking-tight text-ink-900 dark:text-white">{formatMinutes(stats.minutes)}</p>
            <p className="mt-1.5 text-xs text-ink-500 dark:text-ink-400">{isAr ? 'إجمالي وقت التركيز النهارده' : 'Total focus time today'}</p>
            <div className="mt-4">
              <div className="mb-1.5 flex justify-between text-[11px] text-ink-600 dark:text-ink-400">
                <span>{isAr ? 'هدف جلسات التركيز' : 'Focus sessions goal'}</span>
                <span className="flex items-center gap-1.5">
                  <button type="button" onClick={() => changeFocusGoal(-1)} disabled={dailyGoal <= 1} aria-label={isAr ? 'تقليل هدف الجلسات' : 'Lower the sessions goal'} className="inline-flex size-6 items-center justify-center rounded-md border border-ink-200 text-sm leading-none text-ink-700 transition-colors hover:bg-ink-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-ink-700 dark:text-ink-200 dark:hover:bg-ink-800">−</button>
                  <span>{stats.sessions}/{dailyGoal}</span>
                  <button type="button" onClick={() => changeFocusGoal(1)} disabled={dailyGoal >= MAX_DAILY_GOAL} aria-label={isAr ? 'زيادة هدف الجلسات' : 'Raise the sessions goal'} className="inline-flex size-6 items-center justify-center rounded-md border border-ink-200 text-sm leading-none text-ink-700 transition-colors hover:bg-ink-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-ink-700 dark:text-ink-200 dark:hover:bg-ink-800">+</button>
                </span>
              </div>
              <ProgressBar value={(stats.sessions / Math.max(1, dailyGoal)) * 100} size="sm" label={isAr ? 'هدف جلسات التركيز' : 'Focus sessions goal'} />
            </div>
            <p className="mt-4 flex items-start gap-2 border-t border-ink-100 pt-3 text-xs text-ink-600 dark:border-ink-800 dark:text-ink-300">
              <Sparkles className="mt-0.5 size-3.5 shrink-0 text-brand-500" />
              <span>{quote}</span>
            </p>
          </section>

          <section className="rounded-2xl border border-ink-200 bg-white p-4 dark:border-ink-800 dark:bg-ink-900">
            <h3 className="text-[17px] font-semibold text-ink-900 dark:text-white">{isAr ? 'إعداد الجلسة' : 'Session setup'}</h3>
            <ul className="mt-3 divide-y divide-ink-100 text-[13px] dark:divide-ink-800">
              {[
                { icon: Clock, label: isAr ? 'مدة التركيز' : 'Focus duration', value: `${Math.round(durationSec / 60)} ${isAr ? 'دقيقة' : 'min'}` },
                { icon: Target, label: isAr ? 'هدف جلسات التركيز' : 'Focus sessions goal', value: `${dailyGoal} ${isAr ? 'جلسات' : 'sessions'}` },
                { icon: phase === 'focus' ? Flame : Coffee, label: isAr ? 'المرحلة الحالية' : 'Current phase', value: phase === 'focus' ? (isAr ? 'تركيز' : 'Focus') : (isAr ? 'استراحة' : 'Break') },
              ].map(({ icon: Icon, label, value }) => (
                <li key={label} className="flex items-center gap-3 py-3">
                  <Icon className="size-4 text-brand-600 dark:text-brand-300" />
                  <span className="flex-1 text-ink-900 dark:text-white">{label}</span>
                  <span className="text-ink-700 dark:text-ink-300">{value}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {/* Task picker (Figma: "Session history" table style) */}
      <section className="rounded-2xl border border-ink-200 bg-white px-4 pt-4 pb-2 dark:border-ink-800 dark:bg-ink-900">
        <div className="flex items-center justify-between gap-3 border-b border-ink-100 pb-3 dark:border-ink-800">
          <div>
            <h3 className="text-[17px] font-semibold text-ink-900 dark:text-white">{isAr ? 'التركيز على مهمة' : 'Focus on a task'}</h3>
            <p className="text-xs text-ink-500 dark:text-ink-400">{isAr ? 'اختيار مهمة مفتوحة يربطها بالمؤقت' : 'Link an open task to this timer'}</p>
            {activeTaskReadOnly && (
              <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                {isAr ? 'دور المشاهد لا يسمح بتسجيل وقت على هذه المهمة.' : 'Viewers cannot track focus time on this task.'}
              </p>
            )}
          </div>
          {activeTask && (
            <button type="button" onClick={() => setActiveTask(null)} className="rounded-md bg-ink-100 px-2.5 py-1 text-xs font-medium text-ink-700 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-200">
              {isAr ? 'مسح' : 'Clear'}
            </button>
          )}
        </div>
        {openTasks.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-400">{isAr ? 'لا توجد مهام مفتوحة حالياً.' : 'No open tasks to link right now.'}</p>
        ) : (
          <ul className="max-h-80 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800">
            {openTasks.map((tk) => {
              const selected = activeTask?.id === tk.id;
              const readOnly = isTaskReadOnly(tk);
              const tkMetrics = computeTaskFocusMetrics(tk, selected ? liveTaskFocusSeconds : 0, selected ? unfinalizedSessionSeconds : 0);
              const space = spaceById.get(tk.workspace_id);
              const accent = getAccent(space?.color);
              return (
                <li key={tk.id}>
                  <button
                    type="button"
                    onClick={() => setActiveTask(selected ? null : tk)}
                    disabled={readOnly && !selected}
                    aria-pressed={selected}
                    title={readOnly && !selected ? (isAr ? 'لا يمكن ربط مهمة للقراءة فقط بالمؤقّت' : 'Read-only tasks cannot be linked to the focus timer') : undefined}
                    className={cn('flex w-full items-center gap-3 rounded-lg px-1 py-2.5 text-start transition hover:bg-ink-50 dark:hover:bg-ink-850 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent', selected && 'bg-brand-50/60 dark:bg-brand-500/10')}
                  >
                    <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg', selected ? 'bg-brand-600 text-on-brand' : cn(accent.soft, accent.text))}>
                      {selected ? <CheckCircle2 className="size-4" /> : <Target className="size-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink-900 dark:text-white">{tk.title}</span>
                    <span className="hidden w-44 shrink-0 truncate text-xs text-ink-600 md:block dark:text-ink-400">
                      {tk.status === 'in_progress' ? (isAr ? 'قيد التنفيذ' : 'In progress') : (isAr ? 'لم تبدأ' : 'To do')}
                      {tkMetrics.totalSpentSeconds > 0 && ` · ${formatFocusDuration(tkMetrics.totalSpentSeconds, lang)} ${isAr ? 'منفذ' : 'spent'}`}
                    </span>
                    {/* Fixed width, so a long or short Space name never moves the other columns. */}
                    <span className="hidden w-32 shrink-0 sm:flex">
                      {space && <span className={cn('truncate rounded-md px-2 py-0.5 text-[11px] font-medium', accent.soft, accent.text)}>{space.name || spaceMap.get(tk.workspace_id)}</span>}
                    </span>
                    <span className="w-20 shrink-0 text-end text-xs font-medium text-ink-800 dark:text-ink-200">
                      {tkMetrics.hasEstimate ? formatFocusDuration(tkMetrics.remainingSeconds, lang) : <PriorityBadge priority={tk.priority} compact />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
