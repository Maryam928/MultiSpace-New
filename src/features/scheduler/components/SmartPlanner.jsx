import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CircleHelp, CalendarPlus, Check, ChevronDown, ChevronLeft, ChevronRight, Info, LayoutGrid, ListPlus, Maximize2, Plus, RefreshCw, Settings2, SlidersHorizontal, Target, Users } from 'lucide-react';
import Dropdown, { DropdownItem } from '../../../components/ui/Dropdown';
import Card from '../../../components/ui/Card';
import Button from '../../../components/ui/Button';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import { Select, Switch } from '../../../components/ui/FormControls';
import { useAuth } from '../../../contexts/AuthContext';
import { useT } from '../../../contexts/LanguageContext';
import { useToast } from '../../../contexts/ToastContext';
import { useFocus } from '../../../contexts/FocusContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import {
  eventMinutes,
  DAY_MS,
  MINUTE_MS,
  groupPrepLinks,
  loadAvailability,
  localDates,
  manualSecondsToAdd,
  normalizeAvailability,
  othersOnTask,
  pinsToReplace,
  prepCutoff,
  prepLinkIssue,
  sessionManualKey,
  summarizePreparation,
  swapTimes,
  toMs,
  unfinishedSessions,
  workedInSessions,
  zonedParts,
  zonedTimeToUtc,
} from '../../../lib/planning';
import { createTask, friendlyTaskError, taskErrorMessage, softDeleteTask, updateMyTaskAssignment, updateTask } from '../../../services/tasks.service';
import { hasAssignees, isTaskAssignee, personalTaskView } from '../../../lib/taskAssignees';
import { cn } from '../../../utils/cn';
import { formatDurationLabel } from '../schedulerHelpers';
import { usePlanningData } from '../usePlanningData';
import { listSpacePeople } from '../../../services/invites.service';
import TaskModal from '../../tasks/components/TaskModal';
import ScheduleTimeline from './ScheduleTimeline';
import ScheduleWindow from './ScheduleWindow';
import EventsBoard from './EventsBoard';
import { FiltersCard, MiniMonth, NextUpCard, UnscheduledCard } from './ScheduleSidebar';
import AvailabilityModal from './AvailabilityModal';
import WorkStyleModal from './WorkStyleModal';
import TaskOrderPanel from './TaskOrderPanel';
import EventFormModal from './EventFormModal';
import EventDetailsModal from './EventDetailsModal';
import TaskPlanPanel from './TaskPlanPanel';
import SessionPanel from './SessionPanel';
import TaskDetailsModal from '../../tasks/components/TaskDetailsModal';
import ScheduleGuideModal from './ScheduleGuideModal';
import { useSpacePeople } from '../../tasks/components/AssigneeSelector';
import DeleteTaskModal from '../../tasks/components/DeleteTaskModal';

const ACTIVE_EVENT = (e) => !['cancelled', 'canceled', 'completed', 'done'].includes(String(e.status || '').toLowerCase());
const PROBLEMS = [
  'overdue',
  'deadline_infeasible',
  'prep_at_risk',
  'prep_window_passed',
  'prep_deadline_after_event',
  'deadline_at_risk',
  'pinned_conflict',
  'pinned_after_event',
  'pinned_before_prerequisite',
  'pinned_before_available',
  'pinned_after_deadline',
  'pinned_exceeds_estimate',
  'dependency_cycle',
  'single_split',
];
const SEVERE = new Set(['overdue', 'deadline_infeasible', 'prep_at_risk', 'prep_window_passed', 'pinned_conflict', 'pinned_after_event', 'dependency_cycle']);
// The time the user fixed isn't used (or clashes), so it can be dropped from the list itself.
const PIN_PROBLEMS = new Set(['pinned_after_event', 'pinned_conflict', 'pinned_before_prerequisite', 'pinned_before_available', 'pinned_after_deadline', 'pinned_exceeds_estimate']);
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
  accountTasks = null, // the rows of the account's one plan; null: this Space plans itself
  section = 'plan', // 'plan' (the board) | 'events' (every event as cards)
  onSectionChange = () => {},
}) {
  const { t, lang } = useT();
  const { toast } = useToast();
  const { user, displayName, avatarUrl } = useAuth();
  const focus = useFocus();
  const { getSpace, workspaces, refreshWorkspaces, planningExcludedIds, tasks: allTasks } = useWorkspaces();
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
  const changeView = async (next) => {
    if (next !== 'day' && next !== 'week') return;
    setLocalView(next);
    try { localStorage.setItem(viewKey, next); } catch { /* per-user view preference is optional */ }
  };
  const [offsetDays, setOffsetDays] = useState(0);
  // What the board shows (tasks, events, deadlines, busy time), kept per person.
  const filtersKey = `ms-schedule-filters:${user?.id || 'anon'}`;
  const [filters, setFilters] = useState({});
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(filtersKey) || '{}');
      setFilters(saved && typeof saved === 'object' ? saved : {});
    } catch {
      setFilters({});
    }
  }, [filtersKey]);
  const changeFilters = (next) => {
    setFilters(next);
    try { localStorage.setItem(filtersKey, JSON.stringify(next)); } catch { /* optional */ }
  };
  const [includeOthers, setIncludeOthers] = useState(false);
  const [expanded, setExpanded] = useState(false); // the board in a large window
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [workStyleOpen, setWorkStyleOpen] = useState(false);
  const [eventForm, setEventForm] = useState({ open: false, event: null });
  const [taskForm, setTaskForm] = useState({ open: false, task: null });
  const [deletingTask, setDeletingTask] = useState(null);
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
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
  const [nowForView, setNowForView] = useState(() => Date.now());
  // "Today" follows the date when the page stays open past midnight.
  useEffect(() => {
    const id = setInterval(() => setNowForView((old) => {
      const p = zonedParts(old, viewTz);
      const q = zonedParts(Date.now(), viewTz);
      return p.day === q.day && p.month === q.month && p.year === q.year ? old : Date.now();
    }), 60 * 1000);
    return () => clearInterval(id);
  });
  const [viewTz, setViewTz] = useState(() => normalizeAvailability(loadAvailability(user?.id)).timeZone);

  const days = useMemo(() => {
    const tz = viewTz;
    // The week starts today, then the next 6 days. Counted in calendar days, not
    // 24-hour steps, so a clock change never skips or repeats a date.
    const [today] = localDates(nowForView, 1, tz);
    const first = Date.UTC(today.year, today.month - 1, today.day) + offsetDays * DAY_MS;
    return localDates(first, view === 'week' ? 7 : 1, 'UTC').map((d) => {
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
    excludedSpaceIds: accountTasks ? planningExcludedIds : null,
    readOnly,
    allTasks,
    accountTasks,
  });
  const { plan, availability, now } = data;
  if (availability.timeZone !== viewTz) setViewTz(availability.timeZone);

  const tz = availability.timeZone;
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz }), [locale, tz]);
  const timeFmt = useMemo(() => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: tz }), [locale, tz]);
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', timeZone: tz }), [locale, tz]);
  const dayMonthFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }), [locale, tz]);
  const rangeFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: view === 'day' ? 'long' : undefined, day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }), [locale, tz, view]);

  const tasksById = useMemo(() => new Map(scheduleTasks.map((task) => [String(task.id), task])), [scheduleTasks]);
  // The sessions of the tasks in this schedule: all of them, and those still to be worked.
  // They stay here while a timer runs; the plan itself waits for it to end.
  const sessions = useMemo(
    () => data.sessions.filter((s) => tasksById.has(s.taskId)).map((s) => ({ ...s, pinned: Boolean(s.pinId) && data.pins.some((p) => p.id === s.pinId) })),
    [data.sessions, data.pins, tasksById],
  );
  const ahead = useMemo(() => sessions.filter((s) => toMs(s.end) > now && (s.status === 'scheduled' || s.status === 'in_progress')), [sessions, now]);
  const madeRoom = useMemo(() => [...new Set(ahead.filter((s) => s.madeRoom).map((s) => s.taskId))], [ahead]);
  const results = useMemo(() => new Map(plan.tasks.map((r) => {
    const id = String(r.taskId);
    return [id, r.outcome === 'deferred_focus' ? { ...r, blocks: ahead.filter((s) => s.taskId === id) } : r];
  })), [plan.tasks, ahead]);
  // A task here can wait for a teammate's, which this list doesn't have.
  const titleOf = (id) => tasksById.get(String(id))?.title || allTasks.find((task) => String(task.id) === String(id))?.title || '';
  // Tasks the user is not assigned to (shared tasks of teammates, or older rows created by others).
  const hasOthers = useMemo(() => !!data.userId && scheduleTasks.some((task) => !isTaskAssignee(task, data.userId)), [scheduleTasks, data.userId]);
  const showOthers = scoped || includeOthers;
  const spaceReferenceTasks = useMemo(() => {
    if (!scoped) return [];
    const scheduledIds = new Set(ahead.map((s) => s.taskId));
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
  }, [scoped, scheduleTasks, ahead, data.userId]);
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
          return { id: e.id, title: e.title, location: e.location, start, end: start + eventMinutes(e) * MINUTE_MS, prepState: prepSummaries.get(String(e.id))?.state };
        })
        .filter((e) => e.end > viewStart && e.start < viewEnd),
    [scopeEvents, prepSummaries, viewStart, viewEnd],
  );
  const scopeEventIds = useMemo(() => new Set(scopeEvents.map((e) => String(e.id))), [scopeEvents]);
  const otherBusy = useMemo(
    () => data.busy.filter((b) => !(b.source === 'important_event' && scopeEventIds.has(String(b.id))) && toMs(b.end) > viewStart && toMs(b.start) < viewEnd),
    [data.busy, scopeEventIds, viewStart, viewEnd],
  );
  const viewBlocks = useMemo(() => sessions.filter((b) => toMs(b.end) > viewStart && toMs(b.start) < viewEnd), [sessions, viewStart, viewEnd]);
  const deadlines = useMemo(
    () =>
      plan.tasks
        .filter((r) => r.ownDeadline && toMs(r.ownDeadline) >= viewStart && toMs(r.ownDeadline) < viewEnd)
        .map((r) => ({ taskId: r.taskId, at: r.ownDeadline, workspaceId: r.workspaceId, title: r.title })),
    [plan.tasks, viewStart, viewEnd],
  );
  const deadlineByTask = useMemo(() => {
    const map = new Map();
    for (const r of plan.tasks) {
      const ms = toMs(r.ownDeadline);
      if (ms !== null) map.set(String(r.taskId), ms);
    }
    return map;
  }, [plan.tasks]);
  const riskByTask = useMemo(() => {
    const map = new Map();
    for (const w of plan.warnings) if (RISK_TYPES.has(w.type) && w.taskId) map.set(String(w.taskId), w.type);
    return map;
  }, [plan.warnings]);
  const sessionCount = useMemo(() => {
    const map = new Map();
    for (const b of ahead) map.set(b.taskId, [...(map.get(b.taskId) || []), b.start]);
    return map;
  }, [ahead]);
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

  // "Shared tasks only" hides the tasks nobody else is on.
  const sharedOnly = filters.shared === true;
  const inBoard = useMemo(() => {
    if (!sharedOnly) return () => true;
    return (row) => othersOnTask(tasksById.get(String(row.taskId)), user?.id).length > 0;
  }, [sharedOnly, tasksById, user?.id]);
  const boardBlocks = useMemo(() => unfinishedSessions(
    viewBlocks.filter(inBoard),
    (taskId) => personalTaskView(tasksById.get(taskId), user?.id)?.status === 'done',
  ), [viewBlocks, inBoard, tasksById, user?.id]);
  const boardDeadlines = useMemo(() => deadlines.filter(inBoard), [deadlines, inBoard]);

  const nextBlockMs = useMemo(() => {
    const future = ahead.filter(inBoard).map((b) => toMs(b.start)).filter((ms) => ms >= now && (ms >= viewEnd || ms < viewStart));
    return future.length ? Math.min(...future) : null;
  }, [ahead, inBoard, now, viewStart, viewEnd]);

  // Overview ------------------------------------------------------------------------
  const todayStart = useMemo(() => {
    const p = zonedParts(now, tz);
    return zonedTimeToUtc(p.year, p.month, p.day, 0, tz);
  }, [now, tz]);
  const overview = useMemo(() => {
    const todayBlocks = ahead.filter((b) => toMs(b.start) >= todayStart && toMs(b.start) < todayStart + DAY_MS);
    const remaining = plan.tasks.reduce((sum, r) => sum + (r.remainingMinutes || 0), 0);
    const nextEvent = scopeEvents.filter((e) => ACTIVE_EVENT(e) && toMs(e.starts_at) > now).sort((a, b) => toMs(a.starts_at) - toMs(b.starts_at))[0] || null;
    return {
      todayMinutes: todayBlocks.reduce((sum, b) => sum + Math.ceil(b.leftSeconds / 60), 0),
      todayTasks: new Set(todayBlocks.map((b) => b.taskId)).size,
      planned: plan.tasks.filter((r) => r.outcome === 'scheduled').length,
      open: plan.tasks.length,
      remaining,
      nextEvent,
    };
  }, [plan, ahead, todayStart, scopeEvents, now]);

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
      case 'prep_deadline_after_event':
        return t('schedule.warn.prep_deadline_after_event', { task, event: eventTitle(w.eventId), date: dateFmt.format(toMs(w.cutoff)) });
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
      case 'single_split':
        return t(w.longestMinutes < w.neededMinutes ? 'schedule.warn.single_long' : 'schedule.warn.single_taken', { task, need: dur(w.neededMinutes), longest: dur(w.longestMinutes), n: w.sessions });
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
        return { text: t('schedule.unscheduled.capacity', { time: dur(left), date: rangeEndText }), action: 'hours' };
      }
      default:
        return null;
    }
  };
  const rangeEndText = dayMonthFmt.format(toMs(plan.horizon.end) - 1); // the last day of the plan
  const unscheduled = plan.tasks.filter((r) => r.outcome !== 'scheduled' && !(r.outcome === 'deferred_focus' && results.get(String(r.taskId)).blocks.length));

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

  // Working a session ---------------------------------------------------------------
  const selectedSession = sessions.find((s) => s.id === selectedSessionId) || null;
  const sessionTask = selectedSession ? tasksById.get(selectedSession.taskId) : null;
  const canWorkSession = (task) => {
    const mine = personalTaskView(task, user?.id);
    return canChangeTaskProgress(task) && !['done', 'cancelled', 'canceled'].includes(mine?.status);
  };
  const startSession = (session) => {
    const task = tasksById.get(session.taskId);
    if (!canWorkSession(task) || session.leftSeconds <= 0) return;
    focus.startTaskFocus(task, { id: session.id, seconds: session.leftSeconds });
  };
  const savingSession = useRef(false);
  /**
   * Time typed by hand: the whole session, or `totalMinutes` of it. Only what the timer
   * and earlier entries haven't saved is added, checked against the account first.
   */
  const saveSessionWork = async (session, totalMinutes = null) => {
    const task = tasksById.get(session.taskId);
    if (savingSession.current || !canWorkSession(task)) return { error: null };
    // Before the timer is settled: a refused entry must change nothing.
    const refused = focus.refuseWaiting(task.id);
    if (refused) return { error: refused };
    savingSession.current = true;
    try {
      const rows = await focus.settleTaskWork(session.taskId, session.id);
      if (!rows) return { error: new Error(t('schedule.session.offline')) };
      const saved = workedInSessions(data.sessions, rows).get(session.id)?.seconds || 0;
      const seconds = manualSecondsToAdd(session, saved, totalMinutes);
      if (seconds > 0) {
        const res = await focus.recordManualWork({
          task,
          seconds,
          key: sessionManualKey(session.id, saved),
          reason: totalMinutes === null ? 'completed' : 'stopped',
        });
        if (res.error) return { error: res.refused ? res.error : new Error(t('schedule.session.saveError')) };
      }
      toast({ title: t(totalMinutes === null ? 'schedule.session.completed' : 'schedule.session.partial.saved'), type: 'success' });
      return { error: null };
    } finally {
      savingSession.current = false;
    }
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
      // A task that prepares for an event can't be given dates after it.
      const prepEvent = eventOfTask(initialTask.id);
      const issue = prepEvent && prepLinkIssue(prepEvent, { arrival_at: form.arrivalAt, deadline: form.deadline });
      const changed = (a, b) => toMs(a) !== toMs(b);
      if (issue && ((issue.type === 'deadline_after' && changed(form.deadline, initialTask.deadline)) || (issue.type === 'starts_after' && changed(form.arrivalAt, initialTask.arrival_at)))) {
        return { error: new Error(t(`schedule.prep.issue.${issue.type}`, { event: prepEvent.title, date: dateFmt.format(issue.cutoff) })) };
      }
      const { data: updated, error } = await updateTask(initialTask.id, user.id, {
        title: form.title,
        description: form.description,
        status: form.status,
        priority: form.priority,
        estimatedMinutes: form.estimatedMinutes,
        estimateDelta: form.estimateDelta,
        originalEstimatedMinutes: (initialTask.focus_seconds || 0) === 0 ? form.estimatedMinutes : undefined,
        deadline: form.deadline,
        arrivalAt: form.arrivalAt,
        assigneeIds: form.assigneeIds,
        myAssignment: form.myAssignment,
        base: form.base,
        overwrite: form.overwrite,
      });
      if (error) {
        const friendly = friendlyTaskError(error);
        toast({ title: t('schedule.task.saveError'), description: taskErrorMessage(friendly, t), type: 'error' });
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
      requestId: form.requestId,
    });
    if (error) {
      const friendly = friendlyTaskError(error);
      toast({ title: t('schedule.task.createError'), description: taskErrorMessage(friendly, t), type: 'error' });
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
      toast({ title: t('schedule.task.saveError'), description: taskErrorMessage(error, t), type: 'error' });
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

  const togglePin = async (block) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    if (!canManageScheduleTask(tasksById.get(String(block.taskId)))) return { error: new Error(t('ui.only_the_task_assignees_can_change_its_schedule')) };
    const res = block.pinned ? await data.unpin(block.pinId) : await data.pin(block);
    if (res.error) toast({ title: t(block.pinned ? 'planner.pin.unpinError' : 'planner.pin.error'), description: res.error.message, type: 'error' });
    return res;
  };
  // Times the user chooses: a session dragged to another time, two sessions swapped,
  // a task dragged from "not scheduled", or a time typed in the task window. They all
  // go through one check first, so nothing that breaks the plan is ever saved.
  const canDragBlock = (block) => Boolean(!readOnly && block.status === 'scheduled' && toMs(block.end) > now && data.linksAvailable && canManageScheduleTask(tasksById.get(String(block.taskId))));
  const placeMinutes = (r) => Math.min(240, Math.max(0, Math.round(r?.unscheduledMinutes ?? r?.remainingMinutes ?? 0)));
  const canPlaceTask = (r) => Boolean(!readOnly && data.linksAvailable && canManageScheduleTask(tasksById.get(String(r.taskId))) && placeMinutes(r) > 0);

  /** Why a chosen time can't be used, in words. */
  const refusalText = (w) => {
    const task = titleOf(w.taskId);
    switch (w.type) {
      case 'pinned_after_event': {
        const event = data.events.find((e) => String(e.id) === String(w.eventId));
        return t('schedule.place.after_event', { task, event: event?.title || '', date: dateFmt.format(prepCutoff(event)) });
      }
      case 'pinned_conflict':
        if (w.with === 'task') return t('schedule.place.conflict_task', { task, other: titleOf(w.withTaskId) });
        return w.withTitle ? t('schedule.place.conflict_event', { event: w.withTitle }) : t('schedule.place.conflict_busy');
      case 'pinned_before_available':
        return t('schedule.place.before_available', { task, date: dateFmt.format(toMs(tasksById.get(String(w.taskId))?.arrival_at) ?? now) });
      case 'pinned_before_prerequisite':
        return w.finishAt
          ? t('schedule.place.before_prerequisite', { task, before: titleOf(w.prerequisiteId) || t('planner.warn.hiddenTask'), date: dateFmt.format(toMs(w.finishAt)) })
          : t('schedule.place.prerequisite_unplanned', { task, before: titleOf(w.prerequisiteId) || t('planner.warn.hiddenTask') });
      case 'pinned_exceeds_estimate':
        return t('schedule.place.exceeds_estimate', { task });
      default:
        return t('schedule.drag.unavailable');
    }
  };
  const timeAt = (item, startMs, minutes) => ({
    taskId: String(item.taskId),
    workspaceId: item.workspaceId,
    start: new Date(startMs).toISOString(),
    end: new Date(startMs + minutes * MINUTE_MS).toISOString(),
  });
  const pinIdsOf = (...blocks) => blocks.filter((b) => b.pinned && b.pinId).map((b) => b.pinId);
  const moveRequest = (block, startMs) => {
    const time = timeAt(block, startMs, block.minutes);
    return { adds: [time], removeIds: pinIdsOf(block), moves: [{ ...time, from: block.start }] };
  };
  const swapRequest = (a, b) => {
    const next = swapTimes(a, b);
    const first = timeAt(a, next.a, a.minutes);
    const second = timeAt(b, next.b, b.minutes);
    return { adds: [first, second], removeIds: pinIdsOf(a, b), moves: [{ ...first, from: a.start }, { ...second, from: b.start }] };
  };
  const placeRequest = (r, startMs) => {
    const time = timeAt(r, startMs, placeMinutes(r));
    return { adds: [time], removeIds: [], moves: [{ ...time, from: null }] };
  };
  const refusalOf = ({ adds, removeIds, moves }, quick = false) => {
    if (adds.some((x) => toMs(x.start) < Date.now())) return { text: t('schedule.drag.past') };
    const check = data.checkPins(adds, removeIds, moves, quick);
    return check.ok ? { text: '', cautions: check.cautions } : { text: refusalText(check.blockers[0]) };
  };
  const placing = useRef(false);
  const place = async (request, done, { quiet = false } = {}) => {
    if (placing.current) return { error: null, skipped: true };
    const { text, cautions = [] } = refusalOf(request);
    if (text) {
      if (!quiet) toast({ title: t('schedule.place.refused'), description: text, type: 'error' });
      return { error: new Error(text), refused: true };
    }
    placing.current = true;
    const res = await data.placePins(request.adds, request.removeIds, request.moves);
    placing.current = false;
    if (res.error) {
      toast({ title: t('schedule.task.move.error'), description: res.error.message, type: 'error' });
      return res;
    }
    const notes = [...new Set(cautions.map((w) => (w.type === 'outside_hours' ? t('schedule.place.outside_hours') : problemText(w))).filter(Boolean))];
    toast({ title: done, description: notes.slice(0, 2).join(' ') || undefined, type: notes.length ? 'info' : 'success' });
    return res;
  };
  const moveTask = async (block) => {
    const task = tasksById.get(String(block.taskId));
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    if (!canManageScheduleTask(task)) return { error: new Error(t('ui.only_the_task_assignees_can_change_its_schedule')) };
    // Typing a new time replaces the task's earlier fixed times when both don't fit its estimate.
    const remaining = results.get(String(block.taskId))?.remainingMinutes ?? 0;
    const start = toMs(block.start);
    const minutes = Math.min(Math.round((toMs(block.end) - start) / MINUTE_MS), remaining || Infinity);
    const removeIds = pinsToReplace(data.pins, block.taskId, minutes, remaining);
    const time = timeAt(block, start, minutes);
    const moves = [{ ...time, from: null }];
    return place({ adds: [time], removeIds, moves }, t('schedule.task.move.done'), { quiet: true });
  };
  const moveBlockTo = (block, startMs) => {
    if (!canDragBlock(block)) return toast({ title: t('schedule.drag.unavailable'), type: 'info' });
    if (startMs === toMs(block.start)) return null;
    return place(moveRequest(block, startMs), t('schedule.drag.moved'));
  };
  const swapBlocks = (a, b) => {
    if (!canDragBlock(a) || !canDragBlock(b)) return toast({ title: t('schedule.drag.unavailable'), type: 'info' });
    if (String(a.taskId) === String(b.taskId)) return toast({ title: t('schedule.place.same_task'), type: 'info' });
    return place(swapRequest(a, b), t('schedule.drag.swapped'));
  };
  const placeTask = (r, startMs) => {
    if (!canPlaceTask(r)) return toast({ title: placeMinutes(r) > 0 ? t('schedule.drag.unavailable') : t('schedule.drag.needsEstimate'), type: 'info' });
    return place(placeRequest(r, startMs), t('schedule.drag.moved'));
  };
  /** While dragging: why this spot won't work, or '' when it will. */
  const checkDrop = (drag, startMs) => refusalOf(drag.kind === 'block' ? moveRequest(drag.b, startMs) : placeRequest(drag.r, startMs), true).text;

  const dropPin = async (pinId) => {
    const res = await data.unpin(pinId);
    if (res.error) toast({ title: t('planner.pin.unpinError'), description: res.error.message, type: 'error' });
    else toast({ title: t('schedule.problem.pinRemoved'), type: 'success' });
  };
  const setTaskDeadline = async (taskId, ms) => {
    const { data: updated, error } = await updateTask(taskId, user.id, { deadline: new Date(ms).toISOString() });
    if (error) {
      const friendly = friendlyTaskError(error);
      toast({ title: t('schedule.task.saveError'), description: taskErrorMessage(friendly, t), type: 'error' });
      return { error: friendly };
    }
    setTasks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
    return { error: null };
  };
  /** One-click fix shown next to a problem, when there is an obvious one. */
  const problemFix = (w) => {
    const task = tasksById.get(String(w.taskId));
    if (!canManageScheduleTask(task)) return null;
    if (PIN_PROBLEMS.has(w.type) && w.pinId) return { label: t('schedule.problem.removePin'), run: () => dropPin(w.pinId) };
    if (w.type === 'prep_deadline_after_event' && toMs(w.cutoff) > now) {
      return {
        label: t('schedule.problem.moveDeadline'),
        run: async () => {
          const res = await setTaskDeadline(task.id, toMs(w.cutoff));
          if (!res.error) toast({ title: t('schedule.problem.deadlineMoved'), type: 'success' });
        },
      };
    }
    return null;
  };

  // Side column helpers -------------------------------------------------------------
  const goToDate = (dayStartMs) => {
    const p = zonedParts(nowForView, tz);
    const q = zonedParts(dayStartMs, tz);
    setOffsetDays(Math.round((Date.UTC(q.year, q.month - 1, q.day) - Date.UTC(p.year, p.month - 1, p.day)) / DAY_MS));
  };
  const nextUp = (() => {
    const list = [];
    for (const b of ahead) {
      const s = toMs(b.start);
      const e = toMs(b.end);
      if (e > now) list.push({ kind: 'block', id: b.id, running: b.running, s, e, title: titleOf(b.taskId), space: getSpace?.(b.workspaceId)?.name || '' });
    }
    for (const ev of scopeEvents.filter(ACTIVE_EVENT)) {
      const s = toMs(ev.starts_at);
      const e = s + eventMinutes(ev) * MINUTE_MS;
      if (s !== null && e > now) list.push({ kind: 'event', id: ev.id, s, e, title: ev.title, space: '' });
    }
    list.sort((x, y) => x.s - y.s);
    const n = list[0];
    return n ? { ...n, live: n.s <= now, when: `${dateFmt.format(n.s)} – ${timeFmt.format(n.e)}` } : null;
  })();

  const saveEvent = async (payload, id) => {
    if (readOnly) return { error: new Error(t('ui.this_space_schedule_is_readonly')) };
    const res = await data.saveEvent(payload, id);
    if (res.clash) {
      const from = toMs(res.clash.starts_at);
      return { error: new Error(t('schedule.event.error.clash', { event: res.clash.title, date: dateFmt.format(from), end: timeFmt.format(from + eventMinutes(res.clash) * MINUTE_MS) })) };
    }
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
    const issue = prepLinkIssue(selectedEvent, null);
    if (issue) return { error: new Error(t(`schedule.prep.issue.${issue.type}`, { event: selectedEvent.title, date: dateFmt.format(issue.cutoff) })) };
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
    const issue = prepLinkIssue(selectedEvent, tasksById.get(String(taskId)));
    if (issue && issue.type !== 'deadline_after') {
      return { error: new Error(t(`schedule.prep.issue.${issue.type}`, { event: selectedEvent.title, date: dateFmt.format(issue.cutoff) })) };
    }
    const res = await data.linkPrep(selectedEvent.id, taskId);
    if (res.error) {
      toast({ title: t('schedule.prep.linkError'), description: res.error.message, type: 'error' });
      return res;
    }
    // The window has already said the deadline moves to before the event.
    if (issue) {
      const moved = await setTaskDeadline(taskId, issue.cutoff);
      if (moved.error) {
        await data.unlinkPrep(taskId);
        return moved;
      }
    }
    toast({ title: t(issue ? 'schedule.prep.linkedMoved' : 'schedule.prep.linked'), type: 'success' });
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
    .filter((e) => ACTIVE_EVENT(e) && toMs(e.starts_at) + eventMinutes(e) * MINUTE_MS > now && toMs(e.starts_at) < now + 30 * DAY_MS)
    .sort((a, b) => toMs(a.starts_at) - toMs(b.starts_at));

  // One window for a task: opened from one of its sessions, that session is on top of it.
  const selectedTask = sessionTask || (selectedTaskId ? tasksById.get(selectedTaskId) : null);
  const closeTask = () => {
    setSelectedSessionId(null);
    setSelectedTaskId(null);
  };
  const canCreate = scoped ? canWriteSpace(workspaceId) : workspaces.some((w) => canWriteSpace(w.id));
  const writableSpaces = workspaces.filter((w) => canWriteSpace(w.id));

  const emptyNote = (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm text-ink-500 dark:text-ink-400">
      <span>{sharedOnly ? t('schedule.emptyShared') : plan.tasks.length ? t('schedule.emptyView') : t('schedule.noOpenTasks')}</span>
      {nextBlockMs !== null && (
        <Button variant="ghost" size="sm" onClick={() => goToDate(nextBlockMs)}>
          {t('planner.timeline.goNext', { date: dateFmt.format(nextBlockMs) })}
        </Button>
      )}
    </div>
  );

  // The same board and side cards, on the page or in the large window.
  const side = (
    <>
      <MiniMonth now={now} tz={tz} locale={locale} lang={lang} days={days} blocks={ahead} onPickDate={goToDate} t={t} />
      <NextUpCard
        next={nextUp}
        today={`${t('schedule.overview.today')}: ${overview.todayMinutes ? t('schedule.overview.todayValue', { time: dur(overview.todayMinutes), n: overview.todayTasks }) : t('schedule.overview.todayFree')}`}
        onOpen={() => (nextUp?.kind === 'event' ? setSelectedEventId(nextUp.id) : nextUp && setSelectedSessionId(nextUp.id))}
        t={t}
      />
      <FiltersCard filters={filters} onChange={changeFilters} t={t} />
      <UnscheduledCard
        items={unscheduled}
        rangeText={t('schedule.unscheduled.range', { date: rangeEndText })}
        reasonOf={reasonOf}
        canPlace={canPlaceTask}
        placeMinutes={placeMinutes}
        getSpace={getSpace}
        dur={dur}
        openTask={openTask}
        readOnly={readOnly}
        linksAvailable={data.linksAvailable}
        onFixHours={() => setAvailabilityOpen(true)}
        canFixEstimate={(r) => Boolean(tasksById.get(String(r.taskId)) && canManageScheduleTask(tasksById.get(String(r.taskId))))}
        onFixEstimate={(r) => setTaskForm({ open: true, task: tasksById.get(String(r.taskId)) })}
        t={t}
      />
    </>
  );
  const board = (
    <>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="ghost" size="sm" icon={ChevronLeft} className="rtl:rotate-180" aria-label={t('planner.prev')} onClick={() => setOffsetDays((o) => o - (view === 'week' ? 7 : 1))} />
          <h3 className="px-1 text-sm font-semibold sm:text-lg text-ink-900 dark:text-white">{rangeLabel}</h3>
          <Button variant="ghost" size="sm" icon={ChevronRight} className="rtl:rotate-180" aria-label={t('planner.next')} onClick={() => setOffsetDays((o) => o + (view === 'week' ? 7 : 1))} />
          <Button variant="secondary" size="sm" className="ms-1" onClick={() => setOffsetDays(0)}>{t('planner.today')}</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {problems.length > 0 && (
            <button
              type="button"
              onClick={() => setProblemsOpen((v) => !v)}
              aria-expanded={problemsOpen}
              className={cn(
                'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition',
                severeCount
                  ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300'
                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300',
              )}
            >
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              {t('schedule.overview.attention')}
              <span className="grid h-4.5 min-w-4.5 place-items-center rounded-full bg-white/80 px-1 text-[10px] tabular-nums dark:bg-black/20">{problems.length}</span>
              <ChevronDown className={cn('size-3.5 transition', problemsOpen && 'rotate-180')} aria-hidden="true" />
            </button>
          )}
          {!scoped && hasOthers && (
            <label className="flex items-center gap-2 text-xs text-ink-600 dark:text-ink-300">
              <Switch checked={includeOthers} onChange={setIncludeOthers} label={t('planner.includeOthers')} />
              {t('planner.includeOthers')}
            </label>
          )}
          <Dropdown
            width="w-64"
            trigger={({ toggle }) => (
              <Button variant="ghost" size="sm" icon={Info} onClick={toggle} aria-label={t('schedule.legend.label')} title={t('schedule.legend.label')} />
            )}
          >
            {() => (
              <ul className="space-y-2 p-3 text-xs text-ink-600 dark:text-ink-300" aria-label={t('schedule.legend.label')}>
                <li className="flex items-center gap-2"><span className="h-3 w-5 rounded bg-brand-900 dark:bg-brand-950" aria-hidden="true" />{t('schedule.legend.event')}</li>
                <li className="flex items-center gap-2"><span className="h-3 w-5 rounded border border-brand-300 bg-brand-100 dark:border-brand-500/40 dark:bg-brand-500/25" aria-hidden="true" />{t('schedule.legend.task')}</li>
                <li className="flex items-center gap-2"><span className="h-3 w-5 rounded border border-dashed border-ink-400" aria-hidden="true" />{t('schedule.legend.busy')}</li>
                <li className="flex items-center gap-2"><span className="flex w-5 items-center" aria-hidden="true"><span className="h-0.5 w-5 bg-rose-500" /></span>{t('schedule.legend.deadline')}</li>
                <li className="flex items-center gap-2"><span className="flex w-5 items-center" aria-hidden="true"><span className="h-0.5 w-5 bg-brand-500" /></span>{t('schedule.legend.now')}</li>
                <li className="flex items-center gap-2"><span className="h-3 w-5 rounded bg-ink-100 dark:bg-ink-800" aria-hidden="true" />{t('schedule.legend.off')}</li>
                <li className="flex items-center gap-2"><span className="flex w-5 justify-center" aria-hidden="true"><Target className="size-3.5" /></span>{t('schedule.legend.prep')}</li>
                <li className="flex items-center gap-2"><span className="flex w-5 justify-center" aria-hidden="true"><Users className="size-3.5" /></span>{t('schedule.legend.shared')}</li>
                <li className="flex items-center gap-2"><span className="flex w-5 justify-center" aria-hidden="true"><span className="size-2 rounded-full bg-rose-500" /></span>{t('schedule.legend.attention')}</li>
                {!readOnly && <li className="border-t border-ink-100 pt-2 text-ink-500 dark:border-ink-800 dark:text-ink-400">{t('schedule.drag.legend')}</li>}
              </ul>
            )}
          </Dropdown>
          <SegmentedControl
            size="sm"
            label={t('planner.view.label')}
            value={view}
            onChange={(v) => {
              changeView(v);
            }}
            options={[
              { value: 'day', label: t('planner.view.day') },
              { value: 'week', label: t('planner.view.week') },
            ]}
          />
          {!expanded && (
            <Button variant="secondary" size="sm" icon={Maximize2} onClick={() => setExpanded(true)} title={t('schedule.window.open')}>
              <span className="hidden sm:inline">{t('schedule.window.openShort')}</span>
              <span className="sr-only sm:hidden">{t('schedule.window.open')}</span>
            </Button>
          )}
        </div>
      </div>

      {problems.length > 0 && problemsOpen && (
        <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900">
          <p className="border-b border-ink-100 px-3.5 py-2 text-xs text-ink-500 dark:border-ink-800 dark:text-ink-400">{t('schedule.problemHint')}</p>
          <ul className="divide-y divide-ink-100 dark:divide-ink-800">
            {problems.map((w, i) => {
              const fix = problemFix(w);
              return (
              <li key={`${w.type}-${w.taskId || w.eventId}-${i}`} className="flex flex-wrap items-center">
                <button
                  type="button"
                  onClick={() => (w.taskId ? openTask(w.taskId) : w.eventId && setSelectedEventId(w.eventId))}
                  className="group flex min-w-0 flex-1 basis-60 items-center gap-3 px-3.5 py-2 text-start text-[13px] text-ink-700 transition hover:bg-ink-50 dark:text-ink-200 dark:hover:bg-ink-800/50"
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', SEVERE.has(w.type) ? 'bg-rose-500' : 'bg-amber-500')} aria-hidden="true" />
                  <span className="min-w-0 flex-1">{problemText(w)}</span>
                  <ChevronLeft className="size-4 shrink-0 text-ink-400 transition group-hover:text-brand-600 ltr:rotate-180" aria-hidden="true" />
                </button>
                {fix && <Button size="sm" variant="secondary" className="mx-3 my-1.5 shrink-0" onClick={fix.run}>{fix.label}</Button>}
              </li>
              );
            })}
          </ul>
        </div>
      )}

      {data.baseline && (data.changes.count > 0 || madeRoom.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-sm dark:border-amber-500/30 dark:bg-amber-500/5">
          <span className="text-ink-700 dark:text-ink-200">{data.changes.count > 0 && t('schedule.changes', { n: data.changes.count, date: dateFmt.format(Date.parse(data.baseline.acceptedAt)) })}
            {madeRoom.length > 0 && <span className="block text-xs text-ink-600 dark:text-ink-300">{t('schedule.rearranged', { tasks: madeRoom.map(titleOf).join(lang === 'ar' ? '، ' : ', ') })}</span>}
            {/* Other Spaces' tasks are not named here, as on the board. */}
            {data.movedElsewhere && data.changes.count > 0 && (
              <span className="block text-xs text-ink-600 dark:text-ink-300">
                {t('schedule.rearranged.elsewhere')}{' '}
                <button type="button" onClick={() => navigate('/app/schedule')} className="font-semibold text-brand-600 hover:underline dark:text-brand-300">{t('schedule.rearranged.see')}</button>
              </span>
            )}
          </span>
          <Button size="sm" variant="secondary" icon={RefreshCw} disabled={readOnly} onClick={updatePlan}>{t('schedule.update')}</Button>
        </div>
      )}

      <ScheduleTimeline
        days={days}
        availability={availability}
        now={now}
        lanes={lanes}
        blocks={boardBlocks}
        fixedEvents={fixedEvents}
        busy={otherBusy}
        deadlines={boardDeadlines}
        deadlineByTask={deadlineByTask}
        filters={filters}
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
        onSelectSession={setSelectedSessionId}
        onSelectEvent={setSelectedEventId}
        canDragBlock={canDragBlock}
        onMoveBlock={moveBlockTo}
        onSwapBlocks={swapBlocks}
        onPlaceTask={placeTask}
        checkDrop={checkDrop}
        timeFmt={timeFmt}
        dayFmt={dayFmt}
        dur={dur}
        fill={expanded}
        emptyNote={boardBlocks.length === 0 ? emptyNote : null}
        onOpenDay={(day) => {
          changeView('day');
          goToDate(day.startMs);
        }}
        t={t}
      />
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label={t('schedule.section.label')}
          value={section}
          onChange={onSectionChange}
          options={[
            { value: 'plan', label: t('schedule.section.plan'), icon: CalendarClock },
            { value: 'events', label: t('schedule.section.events'), icon: LayoutGrid },
          ]}
        />
        {section === 'events' && !readOnly && scopeEvents.length > 0 && (
          <Button icon={Plus} onClick={() => setEventForm({ open: true, event: null })}>{t('schedule.addEvent')}</Button>
        )}
      </div>

      {section === 'events' ? (
        <EventsBoard
          key={workspaceId || 'all'}
          events={scopeEvents}
          prepSummaries={prepSummaries}
          loading={data.eventsLoading}
          error={data.eventsError}
          onRetry={data.reloadEvents}
          now={now}
          tz={tz}
          locale={locale}
          scoped={scoped}
          readOnly={readOnly}
          getSpace={getSpace}
          onOpen={setSelectedEventId}
          onAdd={() => setEventForm({ open: true, event: null })}
          t={t}
        />
      ) : (
        <Card padded={false} className="overflow-hidden">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 p-4 sm:p-5 dark:border-ink-800">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-ink-900 dark:text-white">
                <CalendarClock className="size-5 text-brand-500" aria-hidden="true" />
                {t('schedule.title')}
              </h2>
              {/* On the global page the same line is already under the page title. */}
              {scoped && <p className="mt-0.5 text-sm text-ink-500 dark:text-ink-400">{t('schedule.subtitle.space', { space: workspaceName })}</p>}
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
                width="w-72"
                trigger={({ toggle }) => (
                  <Button variant="ghost" size="sm" icon={Settings2} onClick={toggle} aria-label={lang === 'ar' ? 'إعدادات الجدول' : 'Schedule settings'} title={lang === 'ar' ? 'إعدادات الجدول' : 'Schedule settings'} />
                )}
              >
                {({ close }) => (
                  <div className="py-1">
                    {!readOnly && <DropdownItem icon={SlidersHorizontal} onClick={() => { close(); setWorkStyleOpen(true); }}>{t('schedule.work.title')}</DropdownItem>}
                    {!readOnly && <DropdownItem icon={CalendarClock} onClick={() => { close(); setAvailabilityOpen(true); }}>{t('planner.availability')}</DropdownItem>}
                    <DropdownItem icon={CircleHelp} onClick={() => { close(); setGuideOpen(true); }}>{t('schedule.guide.open')}</DropdownItem>
                  </div>
                )}
              </Dropdown>
              <Button size="sm" icon={RefreshCw} disabled={readOnly} onClick={updatePlan}>
                {t('schedule.update')}
              </Button>
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <div className="grid gap-4 xl:grid-cols-[16.5rem_minmax(0,1fr)]">
              {/* Beside the board on wide screens, under it on small ones: month, what's next, filters, tasks with no time */}
              <aside className="order-2 grid content-start items-start gap-3 sm:grid-cols-2 xl:order-none xl:grid-cols-1">
                {!expanded && side}
              </aside>

              <div className="min-w-0 space-y-3">
                {expanded ? <div className="h-[44rem] rounded-2xl border border-dashed border-ink-200 dark:border-ink-800" aria-hidden="true" /> : board}

                {/* Upcoming events */}
                <section id="schedule-attention" aria-labelledby="schedule-events-h" className="scroll-mt-24 border-t border-ink-100 pt-4 dark:border-ink-800">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 id="schedule-events-h" className="text-sm font-semibold text-ink-900 dark:text-white">{t('schedule.events.title')}</h3>
                    <Button variant="ghost" size="sm" onClick={() => onSectionChange('events')}>{t('schedule.events.all')}</Button>
                  </div>
                  {upcomingEvents.length ? (
                    <ul className="grid gap-1 sm:grid-cols-2 2xl:grid-cols-3">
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
          </div>
        </Card>
      )}

      {section === 'plan' && expanded && (
        <ScheduleWindow title={scoped ? `${t('schedule.title')} · ${workspaceName}` : t('schedule.title')} aside={side} onClose={() => setExpanded(false)} t={t}>
          {board}
        </ScheduleWindow>
      )}

      <ScheduleGuideModal open={guideOpen && section === 'plan'} onClose={closeGuide} onOpenHours={() => setAvailabilityOpen(true)} readOnly={readOnly} t={t} />
      <WorkStyleModal
        open={workStyleOpen && !readOnly}
        onClose={() => setWorkStyleOpen(false)}
        value={data.preferences}
        onSave={data.setPreferences}
        onOpenHours={() => { setWorkStyleOpen(false); setAvailabilityOpen(true); }}
        willReplan={Boolean(data.baseline)}
        dur={dur}
        t={t}
      />
      <AvailabilityModal
        open={availabilityOpen && !readOnly}
        onClose={() => setAvailabilityOpen(false)}
        value={data.availabilityRaw}
        onSave={data.updateAvailability}
        syncStatus={data.syncStatus}
        t={t}
        lang={lang}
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
        timeZone={tz}
        t={t}
      />
      <TaskModal
        open={taskForm.open && !readOnly}
        initialTask={taskForm.task}
        workspaceId={scoped ? workspaceId : null}
        workspaces={writableSpaces}
        onClose={() => setTaskForm({ open: false, task: null })}
        onBack={taskForm.back ? () => {
          setSelectedTaskId(String(taskForm.task.id));
          setTaskForm({ open: false, task: null });
        } : undefined}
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
          linkedElsewhere={prepTaskIds}
          canManageTask={canManageScheduleTask}
          now={now}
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
          onStatus={async (status) => {
            const res = await saveEvent({ ...selectedEvent, status }, selectedEvent.id);
            if (res.error) toast({ title: t('schedule.event.error.save'), description: res.error.message, type: 'error' });
          }}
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
        <TaskDetailsModal
          key={selectedTask.id}
          task={selectedTask}
          onClose={closeTask}
          onTaskUpdated={(updated) => {
            setTasks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
            refreshWorkspaces?.(true);
          }}
          onStatus={canChangeTaskProgress(selectedTask) ? (status) => setStatus(selectedTask, status) : undefined}
          onMarkDone={canChangeTaskProgress(selectedTask) ? () => setStatus(selectedTask, personalTaskView(selectedTask, user?.id)?.status === 'done' ? 'todo' : 'done') : undefined}
          onEdit={canManageScheduleTask(selectedTask) ? (task) => setTaskForm({ open: true, task, back: true }) : undefined}
          onDelete={canManageScheduleTask(selectedTask) ? () => {
            setDeletingTask(selectedTask);
            closeTask();
          } : undefined}
          session={selectedSession && sessionTask ? (
            <SessionPanel
              session={selectedSession}
              canWork={canWorkSession(sessionTask)}
              onStart={startSession}
              onSave={saveSessionWork}
              onOpenSession={setSelectedSessionId}
              dateFmt={dateFmt}
              timeFmt={timeFmt}
              dur={dur}
              t={t}
            />
          ) : null}
          plan={(
            <TaskPlanPanel
              task={personalTaskView(selectedTask, user?.id) || selectedTask}
              result={results.get(String(selectedTask.id))}
              reason={reasonOf(results.get(String(selectedTask.id)))?.text || problemText(problems.find((w) => w.type === 'single_split' && String(w.taskId) === String(selectedTask.id)) || {})}
              event={eventOfTask(selectedTask.id)}
              canWrite={canManageScheduleTask(selectedTask)}
              pinsAvailable={data.linksAvailable && canManageScheduleTask(selectedTask)}
              // Sessions already worked in count too, so a session has the same number here and on the timer.
              doneBefore={sessions.filter((s) => s.taskId === String(selectedTask.id) && s.doneSeconds > 0
                && !(results.get(s.taskId)?.blocks || []).some((b) => b.sessionId === s.id || b.start === s.start)).length}
              now={now}
              onOpenEvent={() => {
                const ev = eventOfTask(selectedTask.id);
                closeTask();
                if (ev) setSelectedEventId(ev.id);
              }}
              onTogglePin={togglePin}
              onMove={moveTask}
              dateFmt={dateFmt}
              timeZone={tz}
              timeFmt={timeFmt}
              dur={dur}
              t={t}
            />
          )}
        />
      )}
      <DeleteTaskModal
        open={Boolean(deletingTask)}
        task={deletingTask}
        onClose={() => setDeletingTask(null)}
        onConfirm={confirmDeleteTask}
      />
    </div>
  );
}
