/**
 * Collects everything the planning engine needs from real data (tasks are passed in):
 * - working hours (local, editable, saved on this device)
 * - important events (busy time)
 * - Google Calendar busy time, only when the user asks for it
 * and returns a proposal from `buildPlan`. Nothing here writes to tasks.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useFocus } from '../../contexts/FocusContext';
import {
  deleteImportantEvent,
  linkPrepTask,
  listEventPrepLinks,
  listImportantEvents,
  saveImportantEvent,
  unlinkPrepTask,
} from '../../services/importantEvents.service';
import { withoutSpaces } from '../../lib/spacePreferences';
import { fetchAppFeed, listConnectedAccounts } from '../../services/integrations.service';
import { getPlanningAvailability, savePlanningAvailability } from '../../services/planning.service';
import {
  addTaskDependency,
  listPinnedBlocks,
  listTaskDependencies,
  pinBlock,
  removeTaskDependency,
  unpinBlock,
} from '../../services/planningLinks.service';
import {
  DAY_MS,
  baselineKeepBlocks,
  buildPlan,
  createBaseline,
  diffBaseline,
  isValidBaseline,
  calendarViewToBusy,
  checkPlacement,
  discardLegacyAvailability,
  hasStoredAvailability,
  importantEventsToBusy,
  loadAvailability,
  normalizeAvailability,
  PLAN_STYLES,
  relocateBaseline,
  saveAvailability,
} from '../../lib/planning';
import { personalTaskView } from '../../lib/taskAssignees';

const MAX_HORIZON_DAYS = 60;

export function usePlanningData({
  excludedSpaceIds = null,
  tasks = [],
  scoped = false,
  workspaceId = null,
  includeOthers = false,
  viewEnd = null,
  readOnly = false,
}) {
  const { user } = useAuth();
  const { activeTask, phase, running, unfinalizedSessionSeconds } = useFocus();
  const userId = user?.id || null;
  // Every Space member plans against their own work hours, calendar and task assignments.
  const planningUserId = userId;

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(id);
  }, []);

  // Working hours ------------------------------------------------------------
  // Saved to the user's account (planning_availability). This device keeps a copy
  // per account, used while loading and whenever the account copy can't be read.
  // Another account's copy on the same browser is never read or uploaded (SEC-02).
  // syncStatus: 'loading' | 'synced' | 'local' (table not set up) | 'error'
  const [availabilityRaw, setAvailabilityRaw] = useState(() => loadAvailability(userId));
  const [syncStatus, setSyncStatus] = useState('loading');
  const availability = useMemo(() => normalizeAvailability(availabilityRaw), [availabilityRaw]);

  useEffect(() => {
    let active = true;
    // The old device-wide copy may belong to anyone who used this browser.
    discardLegacyAvailability();
    // Show this account's own copy (or the defaults) at once, never the previous account's.
    setAvailabilityRaw(loadAvailability(userId));
    setSyncStatus('loading');
    if (!userId) return undefined;
    (async () => {
      const res = await getPlanningAvailability(userId);
      if (!active) return;
      if (res.missing) return setSyncStatus('local');
      if (res.error) return setSyncStatus('error');
      if (res.data) {
        const { updatedAt: _ignored, ...value } = res.data;
        saveAvailability(userId, value);
        setAvailabilityRaw(value);
        return setSyncStatus('synced');
      }
      // No account copy yet: upload this account's own device copy, if it has one
      // (for example hours saved while the account table was unavailable).
      if (hasStoredAvailability(userId)) {
        const saved = await savePlanningAvailability(userId, loadAvailability(userId));
        if (!active) return;
        return setSyncStatus(saved.missing ? 'local' : saved.error ? 'error' : 'synced');
      }
      setSyncStatus('synced');
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  const updateAvailability = useCallback(
    async (next) => {
      saveAvailability(userId, next);
      setAvailabilityRaw(next);
      if (!userId || syncStatus === 'local') return { error: null };
      const res = await savePlanningAvailability(userId, next);
      if (res.missing) {
        setSyncStatus('local');
        return { error: null };
      }
      setSyncStatus(res.error ? 'error' : 'synced');
      return { error: res.error };
    },
    [userId, syncStatus],
  );

  // Important events -----------------------------------------------------------
  const [allEvents, setEvents] = useState([]);
  // The general schedule leaves out isolated and suspended Spaces: events like tasks.
  const events = useMemo(() => withoutSpaces(allEvents, excludedSpaceIds), [allEvents, excludedSpaceIds]);
  const [eventsError, setEventsError] = useState(null);
  const [eventsLoading, setEventsLoading] = useState(true);
  const eventRequestId = useRef(0);
  const loadEvents = useCallback(async () => {
    const requestId = ++eventRequestId.current;
    if (!userId) {
      setEvents([]);
      setEventsError(null);
      return;
    }
    // Space plans load their shared events plus the caller's own events. Events
    // outside the current Space keep their titles private and remain Busy blocks.
    const { data, error } = await listImportantEvents(scoped ? workspaceId : null, scoped ? userId : null);
    if (requestId !== eventRequestId.current) return;
    setEventsError(error ? error.message : null);
    setEvents(data || []);
    setEventsLoading(false);
  }, [userId, scoped, workspaceId]);
  useEffect(() => {
    setEvents([]);
    setEventsError(null);
    setEventsLoading(true);
    loadEvents();
    return () => { eventRequestId.current += 1; };
  }, [loadEvents]);

  const saveEvent = useCallback(
    async (event, id = null) => {
      const res = await saveImportantEvent(userId, event, id);
      if (res.data) {
        setEvents((old) => [...old.filter((e) => e.id !== res.data.id), res.data].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)));
      }
      return res;
    },
    [userId],
  );
  const removeEvent = useCallback(async (id) => {
    const res = await deleteImportantEvent(id);
    if (!res.error) {
      setEvents((old) => old.filter((e) => e.id !== id));
      setPrepLinks((old) => old.filter((l) => l.event_id !== id));
    }
    return res;
  }, []);

  // Preparation tasks (important_event_tasks; optional until its migration is applied)
  const [prepLinks, setPrepLinks] = useState([]);
  const [prepAvailable, setPrepAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    if (!userId) return undefined;
    listEventPrepLinks().then((res) => {
      if (!active) return;
      setPrepAvailable(!res.missing && !res.error);
      setPrepLinks(res.data);
    });
    return () => {
      active = false;
    };
  }, [userId]);
  const linkPrep = useCallback(async (eventId, taskId) => {
    const res = await linkPrepTask(eventId, taskId);
    if (res.data) setPrepLinks((old) => [...old.filter((l) => l.task_id !== taskId), res.data]);
    return res;
  }, []);
  const unlinkPrep = useCallback(async (taskId) => {
    const res = await unlinkPrepTask(taskId);
    if (!res.error) setPrepLinks((old) => old.filter((l) => l.task_id !== taskId));
    return res;
  }, []);

  // Scheduling style (saved on this device, per user) ------------------------------
  const styleKey = userId ? `ms-schedule-style:${userId}` : null;
  const [styleState, setStyleState] = useState({ key: null, value: 'balanced' });
  if (styleState.key !== styleKey) {
    let value = 'balanced';
    try {
      const raw = styleKey ? globalThis.localStorage?.getItem(styleKey) : null;
      if (PLAN_STYLES.includes(raw)) value = raw;
    } catch {
      value = 'balanced';
    }
    setStyleState({ key: styleKey, value });
  }
  const style = styleState.value;
  const setStyle = useCallback(
    async (value) => {
      if (!PLAN_STYLES.includes(value)) return;
      try {
        if (styleKey) globalThis.localStorage?.setItem(styleKey, value);
      } catch {
        /* keep it for this session only */
      }
      setStyleState({ key: styleKey, value });
      return { error: null };
    },
    [styleKey],
  );
  const setViewMode = useCallback(
    (value) => {
      if (!userId || !['day', 'week'].includes(value)) return;
      try { globalThis.localStorage?.setItem(`ms-schedule-view:${userId}`, value); } catch { /* optional preference */ }
      return { error: null };
    },
    [userId],
  );

  // Google Calendar ------------------------------------------------------------
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendar, setCalendar] = useState({ status: 'not_loaded', busy: [], coverageEnd: null });
  useEffect(() => {
    let active = true;
    if (!userId) return undefined;
    listConnectedAccounts().then(({ data }) => {
      if (!active) return;
      const account = (data || []).find((a) => a.app_id === 'google-calendar');
      setCalendarConnected(Boolean(account && account.connection_status !== 'disconnected'));
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const loadCalendar = useCallback(async () => {
    setCalendar((c) => ({ ...c, status: 'loading' }));
    const { data, error } = await fetchAppFeed('google-calendar');
    if (error || !data?.view) {
      setCalendar({ status: 'error', busy: [], coverageEnd: null });
      return;
    }
    const result = calendarViewToBusy(data.view, { status: 'connected' });
    setCalendar({ status: result.status, busy: result.busy, coverageEnd: result.coverageEnd, loadedAt: Date.now() });
  }, []);

  // Plan ------------------------------------------------------------------------
  const focusTaskId =
    planningUserId === userId && phase === 'focus' && activeTask?.id != null && (running || unfinalizedSessionSeconds > 0)
      ? activeTask.id
      : null;

  const eventBusy = useMemo(() => {
    const relevant = events.filter((e) => e.user_id === userId || e.workspace_id);
    return importantEventsToBusy(relevant).map((b) => ({
      ...b,
      // Outside the current Space, only show that the time is taken.
      inScope: !scoped || b.workspaceId === workspaceId,
    }));
  }, [events, userId, scoped, workspaceId]);

  const busy = useMemo(() => {
    const cal = calendar.status === 'connected' ? calendar.busy.map((b) => ({ ...b, inScope: true })) : [];
    return [...eventBusy, ...cal];
  }, [eventBusy, calendar]);

  const horizonDays = useMemo(() => {
    if (!viewEnd) return 14;
    return Math.min(MAX_HORIZON_DAYS, Math.max(14, Math.ceil((viewEnd - now) / DAY_MS) + 1));
  }, [viewEnd, now]);

  const calendarState = useMemo(() => {
    if (!calendarConnected) return { status: 'not_connected' };
    if (calendar.status === 'connected') return { status: 'connected', coverageEnd: calendar.coverageEnd };
    return { status: calendar.status };
  }, [calendarConnected, calendar]);

  // Dependencies & pinned blocks (Phase 5 tables; optional until applied) ---------
  const [dependencies, setDependencies] = useState([]);
  const [pins, setPins] = useState([]);
  const [linksAvailable, setLinksAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    if (!userId) return undefined;
    Promise.all([listTaskDependencies(), listPinnedBlocks(userId)]).then(([deps, pinned]) => {
      if (!active) return;
      setLinksAvailable(!deps.missing && !pinned.missing);
      setDependencies(deps.data);
      setPins(pinned.data);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const addDependency = useCallback(async (link) => {
    const res = await addTaskDependency(link);
    if (res.data) setDependencies((old) => [...old, res.data]);
    return res;
  }, []);
  const removeDependency = useCallback(async (taskId, dependsOnTaskId) => {
    const res = await removeTaskDependency(taskId, dependsOnTaskId);
    if (!res.error) {
      setDependencies((old) => old.filter((d) => !(d.task_id === taskId && d.depends_on_task_id === dependsOnTaskId)));
    }
    return res;
  }, []);
  const pin = useCallback(async (block) => {
    const res = await pinBlock({ taskId: block.taskId, workspaceId: block.workspaceId, start: block.start, end: block.end });
    if (res.data) setPins((old) => [...old, res.data]);
    return res;
  }, []);
  const unpin = useCallback(async (pinId) => {
    const res = await unpinBlock(pinId);
    if (!res.error) setPins((old) => old.filter((p) => p.id !== pinId));
    return res;
  }, []);

  // Accepted plan (baseline) ----------------------------------------------------
  // Saved on this device per user and scope. Keeps the schedule steady between
  // changes and lets us show what changed (missed sessions, new tasks, edits).
  const baselineKey = userId
    ? `ms-planning-baseline:${userId}:${scoped ? workspaceId : 'all'}${includeOthers ? ':team' : ''}`
    : null;
  const [baselineState, setBaselineState] = useState({ key: null, value: null });
  if (baselineState.key !== baselineKey) {
    let value = null;
    try {
      const raw = baselineKey ? globalThis.localStorage?.getItem(baselineKey) : null;
      value = raw ? JSON.parse(raw) : null;
    } catch {
      value = null;
    }
    setBaselineState({ key: baselineKey, value: isValidBaseline(value) ? value : null });
  }
  const baseline = !readOnly && baselineState.key === baselineKey ? baselineState.value : null;

  const planOptions = useMemo(
    () => ({
      now,
      availability,
      busy,
      calendar: calendarState,
      userId: planningUserId,
      includeOthers,
      workspaceId: scoped ? workspaceId : null,
      unfinalizedFocusTaskId: focusTaskId,
      horizonDays,
      dependencies,
      pinnedBlocks: pins,
      events,
      eventPrep: prepLinks,
      style,
    }),
    [now, availability, busy, calendarState, planningUserId, includeOthers, scoped, workspaceId, focusTaskId, horizonDays, dependencies, pins, events, prepLinks, style],
  );
  const freshPlan = useMemo(() => buildPlan(tasks, planOptions), [tasks, planOptions]);
  const plan = useMemo(
    () => (baseline ? buildPlan(tasks, { ...planOptions, keepBlocks: baselineKeepBlocks(baseline, now) }) : freshPlan),
    [baseline, tasks, planOptions, now, freshPlan],
  );
  // A viewer sees the Space owner's task perspective, while task controls stay read-only.
  const personalTasks = useMemo(() => tasks.flatMap((task) => {
    const personal = personalTaskView(task, planningUserId);
    return personal ? [personal] : [];
  }), [tasks, planningUserId]);
  const changes = useMemo(() => diffBaseline(baseline, plan, personalTasks, now), [baseline, plan, personalTasks, now]);

  const storeBaseline = useCallback(
    (value) => {
      if (!baselineKey || readOnly) return;
      try {
        if (value) globalThis.localStorage?.setItem(baselineKey, JSON.stringify(value));
        else globalThis.localStorage?.removeItem(baselineKey);
      } catch {
        /* storage full or blocked: keep it for this session only */
      }
      setBaselineState({ key: baselineKey, value });
    },
    [baselineKey, readOnly],
  );
  /**
   * Times the user chooses. checkPins says whether they can be saved (nothing is
   * written); placePins saves them and drops the ones they replace. New times are
   * saved first, so a failed save never loses the old one.
   */
  const checkPins = useCallback(
    (adds, removeIds = [], moves = []) => checkPlacement(
      tasks,
      { ...planOptions, now: Date.now(), keepBlocks: baseline ? baselineKeepBlocks(relocateBaseline(baseline, moves), now) : [] },
      adds,
      removeIds,
    ),
    [tasks, planOptions, baseline, now],
  );
  const placePins = useCallback(async (adds, removeIds = [], moves = []) => {
    const gone = new Set(removeIds.map(String));
    const sameSlot = (p) => adds.some((a) => String(a.taskId) === String(p.task_id) && Date.parse(a.start) === Date.parse(p.starts_at));
    // Already fixed at exactly this start (only its length changes): it has to go first.
    const first = pins.filter((p) => gone.has(String(p.id)) && sameSlot(p));
    const saved = [];
    const restore = async () => {
      for (const p of saved) await unpinBlock(p.id);
      const back = [];
      for (const p of first) {
        const res = await pinBlock({ taskId: p.task_id, workspaceId: p.workspace_id, start: p.starts_at, end: p.ends_at });
        if (res.data) back.push(res.data);
      }
      if (first.length) setPins((old) => [...old.filter((p) => !first.some((f) => f.id === p.id)), ...back]);
    };
    for (const p of first) {
      const res = await unpinBlock(p.id);
      if (res.error) return { error: res.error };
    }
    for (const a of adds) {
      const res = await pinBlock(a);
      if (res.error || !res.data) {
        await restore();
        return { error: res.error || new Error('Not available') };
      }
      saved.push(res.data);
    }
    const kept = new Set();
    for (const id of gone) {
      if (first.some((p) => String(p.id) === id)) continue;
      const res = await unpinBlock(id);
      if (res.error) kept.add(id);
    }
    setPins((old) => [...old.filter((p) => !gone.has(String(p.id)) || kept.has(String(p.id))), ...saved]);
    if (baseline && moves.length) storeBaseline(relocateBaseline(baseline, moves));
    return { error: null };
  }, [pins, baseline, storeBaseline]);

  /** Accept what is shown now (keeps steady blocks). */
  const acceptPlan = useCallback(() => storeBaseline(createBaseline(plan, personalTasks, Date.now())), [storeBaseline, plan, personalTasks]);
  /** Throw away the accepted plan and accept a freshly computed one. */
  const replanFromScratch = useCallback(
    () => storeBaseline(createBaseline(freshPlan, personalTasks, Date.now())),
    [storeBaseline, freshPlan, personalTasks],
  );

  return {
    now,
    personalTasks,
    plan,
    baseline,
    changes,
    linksAvailable,
    pins,
    events,
    saveEvent,
    removeEvent,
    reloadEvents: loadEvents,
    prepLinks,
    prepAvailable,
    linkPrep,
    unlinkPrep,
    style,
    setStyle,
    setViewMode,
    schedulePreferenceStatus: 'local',
    dependencies,
    addDependency,
    removeDependency,
    pin,
    unpin,
    checkPins,
    placePins,
    acceptPlan,
    replanFromScratch,
    availability,
    availabilityRaw,
    updateAvailability,
    syncStatus,
    busy,
    eventsError,
    eventsLoading,
    calendarConnected,
    calendar,
    loadCalendar,
    userId,
  };
}
