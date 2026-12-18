import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CircleHelp, CalendarPlus, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ListPlus, Plus, RefreshCw, Settings2, Target, Users } from 'lucide-react';
import Dropdown, { DropdownItem } from '../../../components/ui/Dropdown';
import Card from '../../../components/ui/Card';
import Button from '../../../components/ui/Button';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import { Switch } from '../../../components/ui/FormControls';
import { useAuth } from '../../../contexts/AuthContext';
import { useT } from '../../../contexts/LanguageContext';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import {
  DAY_MS,
  MINUTE_MS,
  PLAN_STYLES,
  groupPrepLinks,
  loadAvailability,
  localDates,
  normalizeAvailability,
  summarizePreparation,
  toMs,
  zonedParts,
  zonedTimeToUtc,
} from '../../../lib/planning';
import { assignTaskToMe, createTask, friendlyTaskError, removeMyTaskAssignment, softDeleteTask, updateMyTaskAssignment, updateTask } from '../../../services/tasks.service';
import { hasAssignees, isTaskAssignee, personalTaskView } from '../../../lib/taskAssignees';
import { cn } from '../../../utils/cn';
import { formatDurationLabel } from '../schedulerHelpers';
import { usePlanningData } from '../usePlanningData';
import { listSpacePeople } from '../../../services/invites.service';
import TaskModal from '../../tasks/components/TaskModal';
import ScheduleTimeline from './ScheduleTimeline';
import AvailabilityModal from './AvailabilityModal';
import TaskOrderPanel from './TaskOrderPanel';
import EventFormModal from './EventFormModal';
import EventDetailsModal from './EventDetailsModal';
import ScheduledTaskModal from './ScheduledTaskModal';
import ScheduleGuideModal from './ScheduleGuideModal';
import { useSpacePeople } from '../../tasks/components/AssigneeSelector';
import DeleteTaskModal from '../../tasks/components/DeleteTaskModal';

const ACTIVE_EVENT = (e) => !['cancelled', 'canceled', 'completed', 'done'].includes(String(e.status || '').toLowerCase());
const PROBLEMS = [
  'overdue',
  'deadline_infeasible',
  'prep_at_risk',
  'prep_window_passed',
  'deadline_at_risk',
  'pinned_conflict',
  'pinned_after_event',
  'pinned_before_prerequisite',
  'pinned_before_available',
  'pinned_after_deadline',
  'pinned_exceeds_estimate',
  'dependency_cycle',
];
const SEVERE = new Set(['overdue', 'deadline_infeasible', 'prep_at_risk', 'prep_window_passed', 'pinned_conflict', 'pinned_after_event', 'dependency_cycle']);
const RISK_TYPES = new Set(['deadline_infeasible', 'deadline_at_risk', 'insufficient_capacity', 'overdue']);

/**
 * Your schedule: flexible tasks placed into free working time around fixed
 * Important Events. A proposal only; it never changes task dates or event times.
 * Task status, new tasks, events and preparation links are saved only on request.
 */
export default function SmartPlanner({
  tasks = [],
  onTasksChange = null,
  scoped = false,
  workspaceId = null,
  workspaceName = '',
  workspaceOwnerId = null,
  readOnly = false,
  onSelectTask = null,
}) {
  const { t, lang } = useT();
  const { toast } = useToast();
  const { user, displayName, avatarUrl } = useAuth();
  const { getSpace, workspaces, refreshWorkspaces } = useWorkspaces();
  const navigate = useNavigate();
  const { people: spacePeople } = useSpacePeople(scoped ? workspaceId : null);
  const scheduleTasks = tasks;
  const scheduleWorkspaceIds = useMemo(() => {
    const authorizedIds = new Set((workspaces || []).map((space) => String(space.id)));
    return [...new Set(scheduleTasks
      .map((task) => task.workspace_id && String(task.workspace_id))
      .filter((id) => id && authorizedIds.has(id)))].sort();
  }, [scheduleTasks, workspaces]);
  const [globalSpacePeople, setGlobalSpacePeople] = useState(() => new Map());
  const [globalSpaceAvatars, setGlobalSpaceAvatars] = useState(() => new Map());
  useEffect(() => {
    let active = true;
    if (scoped || scheduleWorkspaceIds.length === 0) {
      setGlobalSpacePeople(new Map());
      setGlobalSpaceAvatars(new Map());
      return () => { active = false; };
    }
    Promise.all(scheduleWorkspaceIds.map((id) => listSpacePeople(id)))
      .then((results) => {
        if (!active) return;
        const names = new Map();
        const avatars = new Map();
        for (const { data, error } of results) {
          if (error || !data) continue;
          if (data.owner?.user_id && data.owner.display_name) names.set(String(data.owner.user_id), data.owner.display_name);
          if (data.owner?.user_id && data.owner.avatar_url) avatars.set(String(data.owner.user_id), data.owner.avatar_url);
          for (const member of data.members || []) {
            if (member?.user_id && member.display_name) names.set(String(member.user_id), member.display_name);
            if (member?.user_id && member.avatar_url) avatars.set(String(member.user_id), member.avatar_url);
          }
        }
        setGlobalSpacePeople(names);
        setGlobalSpaceAvatars(avatars);
      })
      .catch(() => {
        if (active) setGlobalSpacePeople(new Map());
      });
    return () => { active = false; };
  }, [scoped, scheduleWorkspaceIds]);
  const assigneeNames = useMemo(() => {
    const names = new Map(globalSpacePeople);
    if (user?.id && displayName) names.set(String(user.id), displayName);
    if (spacePeople?.owner?.user_id) names.set(String(spacePeople.owner.user_id), spacePeople.owner.display_name);
    for (const member of spacePeople?.members || []) {
      if (member?.user_id) names.set(String(member.user_id), member.display_name);
    }
    return names;
  }, [globalSpacePeople, spacePeople, user?.id, displayName]);
  // Profile photos (when set) for the same people; initials are the fallback.
  const assigneeAvatars = useMemo(() => {
    const avatars = new Map(globalSpaceAvatars);
    if (spacePeople?.owner?.user_id && spacePeople.owner.avatar_url) avatars.set(String(spacePeople.owner.user_id), spacePeople.owner.avatar_url);
    for (const member of spacePeople?.members || []) {
      if (member?.user_id && member.avatar_url) avatars.set(String(member.user_id), member.avatar_url);
    }
    if (user?.id && avatarUrl) avatars.set(String(user.id), avatarUrl);
    return avatars;
  }, [globalSpaceAvatars, spacePeople, user?.id, avatarUrl]);
  const canWriteSpace = (id) => {
    if (readOnly) return false;
    const space = getSpace?.(id);
    return Boolean(space) && space.my_role !== 'viewer' && space.my_role !== 'member' && !space.is_readonly;
  };
  // The planner filters to the signed-in person's tasks by default; scoped
  // Space schedules also retain the full list for reference rows.
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US';
  const dur = (m) => formatDurationLabel(m, lang);

  const viewKey = `ms-schedule-view:${user?.id || 'anon'}`;
  const [localView, setLocalView] = useState('week');
  useEffect(() => {
    try {
      const saved = localStorage.getItem(viewKey);
      setLocalView(saved === 'day' || saved === 'week' ? saved : 'week');
    } catch {
      setLocalView('week');
    }
  }, [viewKey]);
  const view = localView;
  const notifyPreferenceSave = (result) => {
    if (result?.missing) toast({ title: t('schedule.preferences.needsUpdate'), type: 'info' });
    else if (result?.error) toast({ title: t('schedule.preferences.saveError'), description: result.error.message, type: 'error' });
  };
  const changeView = async (next) => {
    if (next !== 'day' && next !== 'week') return;
    setLocalView(next);
    try { localStorage.setItem(viewKey, next); } catch { /* per-user view preference is optional */ }
  };
  const [offsetDays, setOffsetDays] = useState(0);
  const [includeOthers, setIncludeOthers] = useState(false);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [eventForm, setEventForm] = useState({ open: false, event: null });
  const [taskForm, setTaskForm] = useState({ open: false, task: null });
  const [deletingTask, setDeletingTask] = useState(null);
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedEventId, setSelectedEventId] = useState(null);
  // The guide opens by itself the first time someone visits the schedule.
  const guideKey = `ms-schedule-guide-seen:${user?.id || 'anon'}`;
  const [guideOpen, setGuideOpen] = useState(() => {
    try {
      return !localStorage.getItem(guideKey);
    } catch {
      return false;
    }
  });
  const closeGuide = () => {
    setGuideOpen(false);
    try {
      localStorage.setItem(guideKey, '1');
    } catch {
      /* storage unavailable: the guide simply opens again next time */
    }
  };
  const [nowForView] = useState(() => Date.now());
  const [viewTz, setViewTz] = useState(() => normalizeAvailability(loadAvailability(user?.id)).timeZone);

  const days = useMemo(() => {
    const tz = viewTz;
    const anchor = nowForView + offsetDays * DAY_MS;
    const first = anchor; // the week view always starts today, then the next 6 days
    return localDates(first, view === 'week' ? 7 : 1, tz).map((d) => {
      const startMs = zonedTimeToUtc(d.year, d.month, d.day, 0, tz);
      const next = new Date(Date.UTC(d.year, d.month - 1, d.day) + DAY_MS);
      const endMs = zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, tz);
      return { ...d, startMs, endMs };
    });
  }, [view, offsetDays, nowForView, viewTz]);
  const viewStart = days[0].startMs;
  const viewEnd = days[days.length - 1].endMs;

  const data = usePlanningData({
    tasks: scheduleTasks,
    scoped,
    workspaceId,
    includeOthers: scoped || includeOthers,
    viewEnd,
    readOnly,
  });
  const { plan, availability, now } = data;
  if (availability.timeZone !== viewTz) setViewTz(availability.timeZone);

  const tz = availability.timeZone;
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz }), [locale, tz]);
  const timeFmt = useMemo(() => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: tz }), [locale, tz]);
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: tz }), [locale, tz]);
  const rangeFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: view === 'day' ? 'long' : undefined, day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }), [locale, tz, view]);

  const tasksById = useMemo(() => new Map(scheduleTasks.map((task) => [String(task.id), task])), [scheduleTasks]);
  const results = useMemo(() => new Map(plan.tasks.map((r) => [String(r.taskId), r])), [plan.tasks]);
  const titleOf = (id) => tasksById.get(String(id))?.title || '';
  // Tasks the user is not assigned to (shared tasks of teammates, or older rows created by others).
  const hasOthers = useMemo(() => !!data.userId && scheduleTasks.some((task) => !isTaskAssignee(task, data.userId)), [scheduleTasks, data.userId]);
  const showOthers = scoped || includeOthers;
  const spaceReferenceTasks = useMemo(() => {
    if (!scoped) return [];
    const scheduledIds = new Set(plan.blocks.map((block) => String(block.taskId)));
    return scheduleTasks.flatMap((task) => {
      const personal = data.userId ? personalTaskView(task, data.userId) : null;
      const personalStatus = personal?.status || task.status || 'todo';
      const terminal = ['done', 'cancelled', 'canceled'].includes(String(personalStatus).toLowerCase());
      if (terminal) return [];
      if (personal && !terminal && scheduledIds.has(String(task.id))) return [];
      return [{
        taskId: String(task.id),
        title: task.title || '',
        workspaceId: task.workspace_id ?? null,
        taskStatus: task.status || 'todo',
        deadline: task.deadline || null,
        assignees: task.assignees?.length ?? (task.user_id ? 1 : 0),
        creatorId: task.user_id || null,
      }];
    });
  }, [scoped, scheduleTasks, plan.blocks, data.userId]);
  const teammateTasks = scoped ? spaceReferenceTasks : showOthers ? plan.teammateTasks || [] : [];
  // Events & preparation ------------------------------------------------------------
  const scopeEvents = useMemo(
    () => data.events.filter((e) => (
      scoped
        ? String(e.workspace_id) === String(workspaceId)
        : String(e.user_id) === String(data.userId) || Boolean(e.workspace_id)
    )),
    [data.events, scoped, workspaceId, data.userId],
  );
  const prepByEvent = useMemo(() => groupPrepLinks(data.prepLinks), [data.prepLinks]);
  const prepTaskIds = useMemo(() => new Set(data.prepLinks.map((l) => String(l.task_id))), [data.prepLinks]);
  const prepSummaries = useMemo(() => {
    const map = new Map();
    // Readiness uses each person's own remaining work on shared tasks.
    for (const e of data.events) map.set(String(e.id), summarizePreparation(e, data.personalTasks, prepByEvent.get(String(e.id)) || [], plan, now));
    return map;
  }, [data.events, data.personalTasks, prepByEvent, plan, now]);
  const eventOfTask = (taskId) => {
    const link = data.prepLinks.find((l) => String(l.task_id) === String(taskId));
    return link ? data.events.find((e) => String(e.id) === String(link.event_id)) || null : null;
  };

  // Timeline data -----------------------------------------------------------------
  const fixedEvents = useMemo(
    () =>
      scopeEvents
        .filter(ACTIVE_EVENT)
        .map((e) => {
          const start = toMs(e.starts_at);
          const minutes = Number(e.duration_minutes) > 0 ? Number(e.duration_minutes) : 30;
          return { id: e.id, title: e.title, location: e.location, start, end: start + minutes * MINUTE_MS, prepState: prepSummaries.get(String(e.id))?.state };
        })
        .filter((e) => e.end > viewStart && e.start < viewEnd),
    [scopeEvents, prepSummaries, viewStart, viewEnd],
  );
  const scopeEventIds = useMemo(() => new Set(scopeEvents.map((e) => String(e.id))), [scopeEvents]);
  const otherBusy = useMemo(
    () => data.busy.filter((b) => !(b.source === 'important_event' && scopeEventIds.has(String(b.id))) && toMs(b.end) > viewStart && toMs(b.start) < viewEnd),
    [data.busy, scopeEventIds, viewStart, viewEnd],
  );
  const viewBlocks = useMemo(() => plan.blocks.filter((b) => toMs(b.end) > viewStart && toMs(b.start) < viewEnd), [plan.blocks, viewStart, viewEnd]);
  const deadlines = useMemo(
    () =>
      plan.tasks
        .filter((r) => r.ownDeadline && toMs(r.ownDeadline) >= viewStart && toMs(r.ownDeadline) < viewEnd)
        .map((r) => ({ taskId: r.taskId, at: r.ownDeadline, workspaceId: r.workspaceId, title: r.title })),
    [plan.tasks, viewStart, viewEnd],
  );
  const riskByTask = useMemo(() => {
    const map = new Map();
    for (const w of plan.warnings) if (RISK_TYPES.has(w.type) && w.taskId) map.set(String(w.taskId), w.type);
    return map;
  }, [plan.warnings]);
  const sessionCount = useMemo(() => {
    const map = new Map();
    for (const b of plan.blocks) map.set(b.taskId, [...(map.get(b.taskId) || []), b.start]);
    return map;
  }, [plan.blocks]);
  const sessionLabel = (b) => {
    const list = sessionCount.get(b.taskId) || [];
    return list.length > 1 ? t('schedule.timeline.session', { i: list.indexOf(b.start) + 1, n: list.length }) : '';
  };

  const lanes = useMemo(() => {
    const ids = new Set();
    if (scoped && workspaceId) ids.add(String(workspaceId));
    for (const r of plan.tasks) if (r.workspaceId) ids.add(String(r.workspaceId));
    for (const b of viewBlocks) if (b.workspaceId) ids.add(String(b.workspaceId));
    const spaces = [...ids]
      .map((id) => ({ id, space: getSpace?.(id) }))
      .filter((x) => x.space)
      .sort((a, b) => a.space.name.localeCompare(b.space.name))
      .map(({ id, space }) => ({ id, kind: 'space', label: space.name, color: space.color }));
    return [{ id: 'events', kind: 'events', label: t('schedule.timeline.fixedLane') }, ...spaces];
  }, [scoped, workspaceId, plan.tasks, viewBlocks, getSpace, t]);

  const nextBlockMs = useMemo(() => {
    const future = plan.blocks.map((b) => toMs(b.start)).filter((ms) => ms >= now && (ms >= viewEnd || ms < viewStart));
    return future.length ? Math.min(...future) : null;
  }, [plan.blocks, now, viewStart, viewEnd]);

  // Overview ------------------------------------------------------------------------
  const todayStart = useMemo(() => {
    const p = zonedParts(now, tz);
    return zonedTimeToUtc(p.year, p.month, p.day, 0, tz);
  }, [now, tz]);
  const overview = useMemo(() => {
    const todayBlocks = plan.blocks.filter((b) => toMs(b.start) >= todayStart && toMs(b.start) < todayStart + DAY_MS);
    const remaining = plan.tasks.reduce((sum, r) => sum + (r.remainingMinutes || 0), 0);
    const nextEvent = scopeEvents.filter((e) => ACTIVE_EVENT(e) && toMs(e.starts_at) > now).sort((a, b) => toMs(a.starts_at) - toMs(b.starts_at))[0] || null;
    return {
      todayMinutes: todayBlocks.reduce((sum, b) => sum + b.minutes, 0),
      todayTasks: new Set(todayBlocks.map((b) => b.taskId)).size,
      planned: plan.tasks.filter((r) => r.outcome === 'scheduled').length,
      open: plan.tasks.length,
      remaining,
      nextEvent,
    };
  }, [plan, todayStart, scopeEvents, now]);

  // Attention & unscheduled ---------------------------------------------------------------
  const eventTitle = (id) => data.events.find((e) => String(e.id) === String(id))?.title || '';
  const problemText = (w) => {
    const task = titleOf(w.taskId);
    switch (w.type) {
      case 'overdue':
        return t('planner.warn.overdue', { task, date: dateFmt.format(toMs(w.deadline)) });
      case 'deadline_infeasible':
        if (toMs(w.deadline) <= now) return t('planner.warn.overdue', { task, date: dateFmt.format(toMs(w.deadline)) });
        if (!w.availableMinutes) return t('planner.warn.deadline_no_time', { task, date: dateFmt.format(toMs(w.deadline)) });
        return t('planner.warn.deadline_infeasible', { task, date: dateFmt.format(toMs(w.deadline)), need: dur(w.neededMinutes), have: dur(w.availableMinutes) });
      case 'deadline_at_risk':
        return t('planner.warn.deadline_at_risk', { task, date: dateFmt.format(toMs(w.deadline)) });
      case 'prep_at_risk':
        return w.unscheduledMinutes > 0
          ? t('schedule.warn.prep_at_risk', { event: eventTitle(w.eventId), time: dur(w.unscheduledMinutes) })
          : t('schedule.warn.prep_unknown', { event: eventTitle(w.eventId) });
      case 'prep_window_passed':
        return t('schedule.warn.prep_window_passed', { task, event: eventTitle(w.eventId) });
      case 'pinned_after_event':
        return t('schedule.warn.pinned_after_event', { task, event: eventTitle(w.eventId) });
      case 'pinned_conflict':
        return t('planner.warn.pinned_conflict', { task, date: dateFmt.format(toMs(w.start)) });
      case 'pinned_before_prerequisite':
        return t('planner.warn.pinned_before_prerequisite', { task });
      case 'pinned_before_available':
        return t('planner.warn.pinned_before_available', { task, date: dateFmt.format(toMs(w.start)) });
      case 'pinned_after_deadline':
        return t('planner.warn.pinned_after_deadline', { task, date: dateFmt.format(toMs(w.deadline)) });
      case 'pinned_exceeds_estimate':
        return t('planner.warn.pinned_exceeds_estimate', { task });
      case 'dependency_cycle':
        return t('planner.warn.dependency_cycle', { task });
      default:
        return null;
    }
  };
  const problems = plan.warnings
    .filter((w) => PROBLEMS.includes(w.type) && (!w.taskId || tasksById.has(String(w.taskId))))
    .sort((a, b) => PROBLEMS.indexOf(a.type) - PROBLEMS.indexOf(b.type));
  const severeCount = problems.filter((w) => SEVERE.has(w.type)).length;
  const [problemsOpen, setProblemsOpen] = useState(false);

  const reasonOf = (r) => {
    if (!r) return null;
    const left = r.unscheduledMinutes ?? r.remainingMinutes ?? 0;
    switch (r.outcome) {
      case 'needs_estimate':
        return { text: t('schedule.unscheduled.needs_estimate'), action: 'estimate' };
      case 'deferred_focus':
        return { text: t('schedule.unscheduled.deferred_focus'), action: null };
      case 'blocked':
        return { text: t('schedule.unscheduled.blocked', { before: (r.blockedBy || []).map(titleOf).filter(Boolean).join(lang === 'ar' ? '، ' : ', ') || t('planner.warn.hiddenTask') }), action: (r.blockedBy || []).length ? 'prereq' : null };
      case 'partial':
      case 'unscheduled': {
        if (toMs(r.earliestStart) >= toMs(plan.horizon.end)) return { text: t('schedule.unscheduled.later', { date: dateFmt.format(toMs(r.earliestStart)) }), action: null };
        if (r.prepEventId) return { text: t('schedule.unscheduled.prep', { time: dur(left), event: eventTitle(r.prepEventId) }), action: 'hours' };
        return { text: t('schedule.unscheduled.capacity', { time: dur(left) }), action: 'hours' };
      }
      default:
        return null;
    }
  };
  const unscheduled = plan.tasks.filter((r) => r.outcome !== 'scheduled');

  // Actions ---------------------------------------------------------------------------
  const setTasks = (updater) => onTasksChange?.(updater);
  const canManageScheduleTask = (task) => {
    return Boolean(!readOnly && task?.workspace_id && canWriteSpace(task.workspace_id) && isTaskAssignee(task, user?.id));
  };
  const canChangeTaskProgress = (task) => canManageScheduleTask(task);
  const manageableTaskIds = new Set(
    scheduleTasks.filter(canManageScheduleTask).map((task) => String(task.id)),
  );
  const openTask = (id) => {
    if (tasksById.has(String(id))) setSelectedTaskId(String(id));
  };

  const updatePlan = () => {
    if (readOnly) return;
    data.replanFromScratch();
    toast({ title: t('schedule.updated'), type: 'success' });
  };

  const saveTask = async (form, initialTask) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    if (initialTask) {
      if (!canManageScheduleTask(initialTask)) return { error: new Error(t('ui.assign_this_task_to_yourself_before_editing_it')) };
      const { data: updated, error } = await updateTask(initialTask.id, user.id, {
        title: form.title,
        description: form.description,
        status: form.status,
        priority: form.priority,
        estimatedMinutes: form.estimatedMinutes,
        originalEstimatedMinutes: (initialTask.focus_seconds || 0) === 0 ? form.estimatedMinutes : undefined,
        deadline: form.deadline,
        arrivalAt: form.arrivalAt,
        assigneeIds: form.assigneeIds,
        myAssignment: form.myAssignment,
      });
      if (error) {
        const friendly = friendlyTaskError(error);
        toast({ title: t('schedule.task.saveError'), description: friendly.message, type: 'error' });
        return { error: friendly, reported: true };
      }
      setTasks((prev) => prev.map((x) => (x.id === initialTask.id ? updated : x)));
      refreshWorkspaces?.(true);
      return { data: updated, error: null };
    }
    const target = scoped ? workspaceId : form.workspaceId;
    if (!target) return { error: new Error(t('schedule.task.chooseSpace')) };
    const { data: created, error } = await createTask({
      userId: user.id,
      workspaceId: target,
      title: form.title,
      description: form.description,
      status: form.status,
      priority: form.priority,
      estimatedMinutes: form.estimatedMinutes,
      deadline: form.deadline,
      arrivalAt: form.arrivalAt,
      assigneeIds: form.assigneeIds,
      myAssignment: form.myAssignment,
    });
    if (error) {
      const friendly = friendlyTaskError(error);
      toast({ title: t('schedule.task.createError'), description: friendly.message, type: 'error' });
      return { error: friendly, reported: true };
    }
    setTasks((prev) => [created, ...prev]);
    refreshWorkspaces?.(true);
    toast({ title: t('schedule.task.created'), type: 'success' });
    return { data: created, error: null };
  };

  const setStatus = async (task, status) => {
    if (!canChangeTaskProgress(task)) return;
    const shared = hasAssignees(task);
    const { data: updated, error } = shared
      ? await updateMyTaskAssignment(task.id, { status })
      : await updateTask(task.id, user.id, { status });
    if (error) {
      toast({ title: t('schedule.task.saveError'), description: friendlyTaskError(error).message, type: 'error' });
      return;
    }
    setTasks((prev) => prev.map((x) => (x.id === task.id ? updated : x)));
    refreshWorkspaces?.(true);
  };
  const confirmDeleteTask = async (task) => {
    if (!canManageScheduleTask(task)) return { error: new Error(t('ui.assign_this_task_to_yourself_before_deleting_it')) };
    const { error } = await softDeleteTask(task, user?.id);
    if (error) return { error };
    setTasks((prev) => prev.filter((item) => item.id !== task.id));
    setDeletingTask(null);
    setSelectedTaskId(null);
    refreshWorkspaces?.(true);
    toast({ title: t('ui.task_moved_to_trash'), type: 'success' });
    return { error: null };
  };

  const changeMyAssignment = async (task, remove = false) => {
    if (readOnly || !canWriteSpace(task?.workspace_id)) return { error: new Error(t('ui.this_space_is_readonly')) };
    const result = remove
      ? await removeMyTaskAssignment(task, user?.id)
      : await assignTaskToMe(task, user?.id);
    if (result.error) {
      toast({ title: t('tasks.assignees.saveError'), description: result.error.message, type: 'error' });
      return result;
    }
    if (result.data) {
      setTasks((prev) => prev.map((item) => item.id === task.id ? result.data : item));
      refreshWorkspaces?.(true);
      toast({ title: t(remove ? 'tasks.assignees.removedMe' : 'tasks.assignees.assignedMe'), type: 'success' });
    }
    return result;
  };

  const togglePin = async (block) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    if (!canManageScheduleTask(tasksById.get(String(block.taskId)))) return { error: new Error(t('ui.only_the_task_assignees_can_change_its_schedule')) };
    const res = block.pinned ? await data.unpin(block.pinId) : await data.pin(block);
    if (res.error) toast({ title: t(block.pinned ? 'planner.pin.unpinError' : 'planner.pin.error'), description: res.error.message, type: 'error' });
    return res;
  };
  const moveTask = async (block) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    if (!canManageScheduleTask(tasksById.get(String(block.taskId)))) return { error: new Error(t('ui.only_the_task_assignees_can_change_its_schedule')) };
    const res = await data.pin(block);
    if (res.error) toast({ title: t('schedule.task.move.error'), description: res.error.message, type: 'error' });
    else toast({ title: t('schedule.task.move.done'), type: 'success' });
    return res;
  };

  const saveEvent = async (payload, id) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    const res = await data.saveEvent(payload, id);
    if (res.error) return res;
    toast({ title: id ? t('schedule.event.saved') : t('schedule.event.created'), type: 'success' });
    if (res.droppedFields) toast({ title: t('schedule.event.partialSave'), type: 'info' });
    return res;
  };
  const selectedEvent = data.events.find((e) => String(e.id) === String(selectedEventId)) || null;

  const createPrepTask = async ({ title, minutes, workspaceId: target }) => {
    if (readOnly || !canWriteSpace(target)) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    const eventStart = toMs(selectedEvent?.starts_at);
    if (eventStart === null) return { error: new Error(t('ui.a_preparation_task_needs_a_valid_event_time')) };
    const prepLead = Math.max(0, Number(selectedEvent.prep_lead_minutes) || 0);
    const deadline = new Date(eventStart - prepLead * MINUTE_MS).toISOString();
    const { data: created, error } = await createTask({ userId: user.id, workspaceId: target, title, status: 'todo', priority: 3, estimatedMinutes: minutes, deadline });
    if (error) {
      toast({ title: t('schedule.task.createError'), description: friendlyTaskError(error).message, type: 'error' });
      return { error };
    }
    setTasks((prev) => [created, ...prev]);
    const link = await data.linkPrep(selectedEvent.id, created.id);
    if (link.error) {
      toast({ title: t('schedule.prep.linkError'), description: link.error.message, type: 'error' });
      return { error: link.error };
    }
    refreshWorkspaces?.(true);
    return { data: created };
  };
  const linkTask = async (taskId) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    const res = await data.linkPrep(selectedEvent.id, taskId);
    if (res.error) toast({ title: t('schedule.prep.linkError'), description: res.error.message, type: 'error' });
    return res;
  };
  const unlinkTask = async (taskId) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    const res = await data.unlinkPrep(taskId);
    if (res.error) toast({ title: t('schedule.prep.unlinkError'), description: res.error.message, type: 'error' });
    return res;
  };

  const rangeLabel =
    days.length === 1
      ? rangeFmt.format(days[0].startMs + 12 * 60 * MINUTE_MS)
      : `${rangeFmt.format(days[0].startMs + 12 * 60 * MINUTE_MS)} – ${rangeFmt.format(days[6].startMs + 12 * 60 * MINUTE_MS)}`;


  const upcomingEvents = scopeEvents
    .filter((e) => ACTIVE_EVENT(e) && toMs(e.starts_at) + (Number(e.duration_minutes) || 0) * MINUTE_MS > now && toMs(e.starts_at) < now + 30 * DAY_MS)
    .sort((a, b) => toMs(a.starts_at) - toMs(b.starts_at));

  const selectedTask = selectedTaskId ? tasksById.get(selectedTaskId) : null;
  const canCreate = scoped ? canWriteSpace(workspaceId) : workspaces.some((w) => canWriteSpace(w.id));
  const writableSpaces = workspaces.filter((w) => canWriteSpace(w.id));

  return (
    <Card padded={false} className="overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 p-4 sm:p-5 dark:border-ink-800">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-ink-900 dark:text-white">
            <CalendarClock className="size-5 text-brand-500" aria-hidden="true" />
            {t('schedule.title')}
          </h2>
          <p className="mt-0.5 text-sm text-ink-500 dark:text-ink-400">
            {scoped ? t('schedule.subtitle.space', { space: workspaceName }) : t('schedule.subtitle.global')}
          </p>
        </div>
        {/* Two actions up front; the rest lives in one settings menu. */}
        <div className="flex flex-wrap items-center gap-2">
          {(canCreate || !readOnly) && (
            <Dropdown
              width="w-52"
              trigger={({ toggle }) => (
                <Button variant="secondary" size="sm" icon={Plus} onClick={toggle}>
                  {t('common.add')}
                  <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
                </Button>
              )}
            >
              {({ close }) => (
                <div className="py-1">
                  {canCreate && <DropdownItem icon={ListPlus} onClick={() => { close(); setTaskForm({ open: true, task: null }); }}>{t('schedule.addTask')}</DropdownItem>}
                  {!readOnly && <DropdownItem icon={CalendarPlus} onClick={() => { close(); setEventForm({ open: true, event: null }); }}>{t('schedule.addEvent')}</DropdownItem>}
                </div>
              )}
            </Dropdown>
          )}
          <Dropdown
            width="w-64"
            trigger={({ toggle }) => (
              <Button variant="ghost" size="sm" icon={Settings2} onClick={toggle} aria-label={lang === 'ar' ? 'إعدادات الجدول' : 'Schedule settings'} title={lang === 'ar' ? 'إعدادات الجدول' : 'Schedule settings'} />
            )}
          >
            {({ close }) => (
              <div className="py-1">
                <p className="px-4 pt-2 pb-1 text-[11px] font-semibold text-ink-500 dark:text-ink-400">{t('schedule.style.label')}</p>
                {PLAN_STYLES.map((style) => (
                  <DropdownItem
                    key={style}
                    onClick={async () => { close(); if (!readOnly && style !== data.style) notifyPreferenceSave(await data.setStyle(style)); }}
                    trailing={style === data.style ? <Check className="size-4 text-brand-600 dark:text-brand-300" aria-hidden="true" /> : null}
                  >
                    <span className="block">{t(`schedule.style.${style}`)}</span>
                    <span className="block text-[11px] font-normal text-ink-500 dark:text-ink-400">{t(`schedule.style.${style}.hint`)}</span>
                  </DropdownItem>
                ))}
                <div className="my-1 border-t border-ink-100 dark:border-ink-800" />
                {!readOnly && <DropdownItem icon={Settings2} onClick={() => { close(); setAvailabilityOpen(true); }}>{t('planner.availability')}</DropdownItem>}
                <DropdownItem icon={CircleHelp} onClick={() => { close(); setGuideOpen(true); }}>{t('schedule.guide.open')}</DropdownItem>
              </div>
            )}
          </Dropdown>
          <Button size="sm" icon={RefreshCw} disabled={readOnly} onClick={updatePlan}>
            {t('schedule.update')}
          </Button>
        </div>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        {/* Overview: one quiet line (today, the next event). Problems have their own banner. */}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-600 dark:text-ink-300">
          <span className="font-semibold text-ink-900 dark:text-white">{t('schedule.overview.today')}:</span>
          <span>{overview.todayMinutes ? t('schedule.overview.todayValue', { time: dur(overview.todayMinutes), n: overview.todayTasks }) : t('schedule.overview.todayFree')}</span>
          <span className="text-ink-300 dark:text-ink-600" aria-hidden="true">·</span>
          <span className="font-semibold text-ink-900 dark:text-white">{t('schedule.overview.nextEvent')}:</span>
          {overview.nextEvent ? (
            <button type="button" className="min-w-0 truncate text-start hover:underline" onClick={() => setSelectedEventId(overview.nextEvent.id)}>
              {overview.nextEvent.title} <span className="text-ink-500 dark:text-ink-400">({dateFmt.format(toMs(overview.nextEvent.starts_at))})</span>
            </button>
          ) : (
            <span>{t('schedule.overview.noEvent')}</span>
          )}
        </p>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="sm" icon={ChevronLeft} className="rtl:rotate-180" aria-label={t('planner.prev')} onClick={() => setOffsetDays((o) => o - (view === 'week' ? 7 : 1))} />
            <Button variant="secondary" size="sm" onClick={() => setOffsetDays(0)}>{t('planner.today')}</Button>
            <Button variant="ghost" size="sm" icon={ChevronRight} className="rtl:rotate-180" aria-label={t('planner.next')} onClick={() => setOffsetDays((o) => o + (view === 'week' ? 7 : 1))} />
            <span className="ms-2 text-sm font-semibold text-ink-800 dark:text-ink-100">{rangeLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!scoped && hasOthers && (
              <label className="flex items-center gap-2 text-xs text-ink-600 dark:text-ink-300">
                <Switch checked={includeOthers} onChange={setIncludeOthers} label={t('planner.includeOthers')} />
                {t('planner.includeOthers')}
              </label>
            )}
            <SegmentedControl
              size="sm"
              label={t('planner.view.label')}
              value={view}
              onChange={(v) => {
                changeView(v);
                setOffsetDays(0);
              }}
              options={[
                { value: 'day', label: t('planner.view.day') },
                { value: 'week', label: t('planner.view.week') },
              ]}
            />
          </div>
        </div>

        {data.baseline && data.changes.count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm dark:border-amber-500/30 dark:bg-amber-500/5">
            <span className="text-ink-700 dark:text-ink-200">{t('schedule.changes', { n: data.changes.count, date: dateFmt.format(Date.parse(data.baseline.acceptedAt)) })}</span>
            <Button size="sm" variant="secondary" icon={RefreshCw} disabled={readOnly} onClick={updatePlan}>{t('schedule.update')}</Button>
          </div>
        )}
        {problems.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm dark:border-ink-800 dark:bg-ink-900">
            <button
              type="button"
              onClick={() => setProblemsOpen((v) => !v)}
              aria-expanded={problemsOpen}
              className="flex w-full items-center gap-3 px-3.5 py-2.5 text-start transition hover:bg-ink-50/70 dark:hover:bg-ink-800/40"
            >
              <span className={cn('grid size-8 shrink-0 place-items-center rounded-xl', severeCount ? 'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300')}>
                <AlertTriangle className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink-900 dark:text-white">{problems.length === 1 ? t('schedule.problemBannerOne') : t('schedule.problemBanner', { n: problems.length })}</span>
                <span className="block text-xs text-ink-500 dark:text-ink-400">{t('schedule.problemHint')}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-ink-100 px-2.5 py-1 text-xs font-semibold text-ink-700 dark:bg-ink-800 dark:text-ink-200">
                {problemsOpen ? t('schedule.problemHide') : t('schedule.problemShow')}
                <ChevronDown className={cn('size-3.5 transition', problemsOpen && 'rotate-180')} aria-hidden="true" />
              </span>
            </button>
            {problemsOpen && (
              <ul className="divide-y divide-ink-100 border-t border-ink-100 dark:divide-ink-800 dark:border-ink-800">
                {problems.map((w, i) => (
                  <li key={`${w.type}-${w.taskId || w.eventId}-${i}`}>
                    <button
                      type="button"
                      onClick={() => (w.taskId ? openTask(w.taskId) : w.eventId && setSelectedEventId(w.eventId))}
                      className="group flex w-full items-center gap-3 px-3.5 py-2 text-start text-[13px] text-ink-700 transition hover:bg-ink-50 dark:text-ink-200 dark:hover:bg-ink-800/50"
                    >
                      <span className={cn('size-1.5 shrink-0 rounded-full', SEVERE.has(w.type) ? 'bg-rose-500' : 'bg-amber-500')} aria-hidden="true" />
                      <span className="min-w-0 flex-1">{problemText(w)}</span>
                      <ChevronLeft className="size-4 shrink-0 text-ink-400 transition group-hover:text-brand-600 ltr:rotate-180" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Timeline */}
        <ScheduleTimeline
          days={days}
          availability={availability}
          now={now}
          lanes={lanes}
          blocks={viewBlocks}
          missed={data.changes.missed}
          fixedEvents={fixedEvents}
          busy={otherBusy}
          deadlines={deadlines}
          riskByTask={riskByTask}
          prepTaskIds={prepTaskIds}
          sessionLabel={sessionLabel}
          tasksById={tasksById}
          assigneeNames={assigneeNames}
          assigneeAvatars={assigneeAvatars}
          currentUserId={user?.id}
          currentUserLabel={t('invites.you')}
          teamTasks={scoped ? teammateTasks : []}
          scoped={scoped}
          onSelectTask={openTask}
          onSelectEvent={setSelectedEventId}
          timeFmt={timeFmt}
          dayFmt={dayFmt}
          dur={dur}
          onOpenDay={(day) => {
            const p = zonedParts(nowForView, tz);
            const today0 = zonedTimeToUtc(p.year, p.month, p.day, 0, tz);
            if (!readOnly) changeView('day');
            setOffsetDays(Math.round((day.startMs - today0) / DAY_MS));
          }}
          t={t}
        />
        {viewBlocks.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-500 dark:text-ink-400">
            <span>{plan.tasks.length ? t('schedule.emptyView') : t('schedule.noOpenTasks')}</span>
            {nextBlockMs !== null && (
              <Button variant="ghost" size="sm" onClick={() => setOffsetDays((o) => o + Math.round((nextBlockMs - (nowForView + o * DAY_MS)) / DAY_MS))}>
                {t('planner.timeline.goNext', { date: dateFmt.format(nextBlockMs) })}
              </Button>
            )}
          </div>
        )}
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-500 dark:text-ink-400" aria-label={t('schedule.legend.label')}>
          <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-ink-700 dark:bg-ink-600" aria-hidden="true" />{t('schedule.legend.event')}</li>
          <li className="flex items-center gap-1.5"><span className="size-3 rounded border border-brand-300 bg-brand-100 dark:border-brand-500/40 dark:bg-brand-500/25" aria-hidden="true" />{t('schedule.legend.task')}</li>
          <li className="flex items-center gap-1.5"><Target className="size-3.5" aria-hidden="true" />{t('schedule.legend.prep')}</li>
          <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-rose-100 dark:bg-rose-500/20" aria-hidden="true" />{t('schedule.legend.deadline')}</li>
          <li className="flex items-center gap-1.5"><Users className="size-3.5" aria-hidden="true" />{t('schedule.legend.shared')}</li>
          <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-rose-500" aria-hidden="true" />{t('schedule.legend.attention')}</li>
        </ul>

        {/* Events · Needs attention · Not scheduled */}
        <div id="schedule-attention" className="grid scroll-mt-24 gap-5 border-t border-ink-100 pt-4 lg:grid-cols-2 dark:border-ink-800">
          <section aria-labelledby="schedule-events-h">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 id="schedule-events-h" className="text-sm font-semibold text-ink-900 dark:text-white">{t('schedule.events.title')}</h3>
            </div>
            {upcomingEvents.length ? (
              <ul className="space-y-1.5">
                {upcomingEvents.map((e) => {
                  const s = prepSummaries.get(String(e.id));
                  return (
                    <li key={e.id}>
                      <button type="button" onClick={() => setSelectedEventId(e.id)} className="w-full rounded-lg px-2 py-1.5 text-start hover:bg-ink-50 dark:hover:bg-ink-800/60">
                        <span className="flex items-center gap-2">
                          <CalendarClock className="size-3.5 shrink-0 text-ink-500" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-900 dark:text-white">{e.title}</span>
                          {s && s.state !== 'none' && (
                            <span className={cn('shrink-0 text-[11px] font-medium', s.state === 'at_risk' ? 'text-rose-600 dark:text-rose-400' : s.state === 'ready' ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink-500 dark:text-ink-400')}>
                              {t('schedule.events.prepShort', { pct: Math.round((s.progress || 0) * 100) })}
                            </span>
                          )}
                        </span>
                        <span className="block ps-5.5 text-xs text-ink-500 dark:text-ink-400">{dateFmt.format(toMs(e.starts_at))}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-ink-500 dark:text-ink-400">{t('schedule.events.empty')}</p>
            )}
            {data.eventsError && <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{t('schedule.events.loadError')}</p>}
          </section>

          <section aria-labelledby="schedule-unscheduled-h">
            <h3 id="schedule-unscheduled-h" className="mb-2 text-sm font-semibold text-ink-900 dark:text-white">{t('schedule.unscheduled.title', { n: unscheduled.length })}</h3>
            {unscheduled.length ? (
              <ul className="space-y-1.5">
                {unscheduled.map((r) => {
                  const reason = reasonOf(r);
                  return (
                    <li key={r.taskId} className="rounded-lg px-2 py-1.5 hover:bg-ink-50 dark:hover:bg-ink-800/60">
                      <button type="button" onClick={() => openTask(r.taskId)} className="block w-full text-start">
                        <span className="block truncate text-sm font-medium text-ink-900 dark:text-white">{r.title}</span>
                        <span className="block text-xs text-ink-500 dark:text-ink-400">{reason?.text}</span>
                      </button>
                      {reason?.action === 'hours' && !readOnly && (
                        <button type="button" className="mt-0.5 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => setAvailabilityOpen(true)}>
                          {t('schedule.unscheduled.fixHours')}
                        </button>
                      )}
                      {reason?.action === 'estimate' && tasksById.get(String(r.taskId)) && canManageScheduleTask(tasksById.get(String(r.taskId))) && (
                        <button type="button" className="mt-0.5 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => setTaskForm({ open: true, task: tasksById.get(String(r.taskId)) })}>
                          {t('schedule.unscheduled.fixEstimate')}
                        </button>
                      )}
                      {reason?.action === 'prereq' && (
                        <button type="button" className="mt-0.5 text-xs font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => openTask(r.blockedBy[0])}>
                          {t('schedule.unscheduled.fixPrereq')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink-500 dark:text-ink-400">
                <CheckCircle2 className="size-4 text-emerald-500" aria-hidden="true" />
                {t('schedule.unscheduled.none')}
              </p>
            )}
          </section>

        </div>

        <div className="space-y-2">
          {!readOnly && data.linksAvailable && plan.tasks.length > 1 && (
            <TaskOrderPanel
              tasks={scheduleTasks.filter(canManageScheduleTask)}
              dependencies={data.dependencies.filter((dependency) => manageableTaskIds.has(String(dependency.task_id)) && manageableTaskIds.has(String(dependency.depends_on_task_id)))}
              getSpace={getSpace}
              scoped={scoped}
              workspaceId={workspaceId}
              onAdd={data.addDependency}
              onRemove={data.removeDependency}
              t={t}
              toast={toast}
            />
          )}
        </div>
      </div>

      <ScheduleGuideModal open={guideOpen} onClose={closeGuide} onOpenHours={() => setAvailabilityOpen(true)} readOnly={readOnly} t={t} />
      <AvailabilityModal
        open={availabilityOpen && !readOnly}
        onClose={() => setAvailabilityOpen(false)}
        value={data.availabilityRaw}
        onSave={data.updateAvailability}
        syncStatus={data.syncStatus}
        t={t}
        locale={locale}
      />
      <EventFormModal
        open={eventForm.open && !readOnly}
        event={eventForm.event}
        onClose={() => setEventForm({ open: false, event: null })}
        scoped={scoped}
        workspaceId={workspaceId}
        workspaces={workspaces}
        onSave={saveEvent}
        t={t}
      />
      <TaskModal
        open={taskForm.open && !readOnly}
        initialTask={taskForm.task}
        workspaceId={scoped ? workspaceId : null}
        workspaces={writableSpaces}
        onClose={() => setTaskForm({ open: false, task: null })}
        onSave={saveTask}
      />
      {selectedEvent && (
        <EventDetailsModal
          key={selectedEvent.id}
          event={selectedEvent}
          prep={prepSummaries.get(String(selectedEvent.id))}
          results={results}
          tasks={scheduleTasks}
          userId={data.userId}
          prepAvailable={data.prepAvailable}
          readOnly={readOnly}
          canWriteSpace={canWriteSpace}
          getSpace={getSpace}
          workspaces={workspaces}
          onClose={() => setSelectedEventId(null)}
          onEdit={() => {
            setEventForm({ open: true, event: selectedEvent });
            setSelectedEventId(null);
          }}
          onDelete={async () => {
            const res = await data.removeEvent(selectedEvent.id);
            if (res.error) toast({ title: t('schedule.event.deleteError'), description: res.error.message, type: 'error' });
            else {
              setSelectedEventId(null);
              toast({ title: t('schedule.event.deleted'), type: 'success' });
            }
          }}
          onStatus={(status) => saveEvent({ ...selectedEvent, status }, selectedEvent.id)}
          onOpenTask={(task) => {
            setSelectedEventId(null);
            setSelectedTaskId(String(task.id));
          }}
          onLink={linkTask}
          onUnlink={unlinkTask}
          onCreatePrepTask={createPrepTask}
          dateFmt={dateFmt}
          timeFmt={timeFmt}
          dur={dur}
          t={t}
        />
      )}
      {selectedTask && (
        <ScheduledTaskModal
          key={selectedTask.id}
          task={selectedTask}
          result={results.get(String(selectedTask.id))}
          reason={reasonOf(results.get(String(selectedTask.id)))?.text || null}
          event={eventOfTask(selectedTask.id)}
          canWrite={canManageScheduleTask(selectedTask)}
          canChangeStatus={canChangeTaskProgress(selectedTask)}
          canAssignToMe={!readOnly && canWriteSpace(selectedTask.workspace_id)}
          assignedToMe={isTaskAssignee(selectedTask, user?.id)}
          canRemoveMyAssignment={hasAssignees(selectedTask) && selectedTask.assignees.length > 0 && isTaskAssignee(selectedTask, user?.id) &&
            (selectedTask.assignees.length > 1 || (selectedTask.user_id && String(selectedTask.user_id) !== String(user?.id)))}
          pinsAvailable={data.linksAvailable && canManageScheduleTask(selectedTask)}
          now={now}
          getSpace={getSpace}
          onClose={() => setSelectedTaskId(null)}
          onStatus={(status) => setStatus(selectedTask, status)}
          onAssignToMe={() => changeMyAssignment(selectedTask, false)}
          onRemoveMe={() => changeMyAssignment(selectedTask, true)}
          onEdit={() => {
            setTaskForm({ open: true, task: selectedTask });
            setSelectedTaskId(null);
          }}
          onDelete={() => setDeletingTask(selectedTask)}
          onOpenSpace={() => navigate(`/app/w/${selectedTask.workspace_id}/tasks`)}
          onOpenEvent={() => {
            const ev = eventOfTask(selectedTask.id);
            setSelectedTaskId(null);
            if (ev) setSelectedEventId(ev.id);
          }}
          onTogglePin={togglePin}
          onMove={moveTask}
          onFullDetails={onSelectTask ? () => onSelectTask(selectedTask) : null}
          dateFmt={dateFmt}
          timeFmt={timeFmt}
          dur={dur}
          t={t}
        />
      )}
      <DeleteTaskModal
        open={Boolean(deletingTask)}
        task={deletingTask}
        onClose={() => setDeletingTask(null)}
        onConfirm={confirmDeleteTask}
      />
    </Card>
  );
}
