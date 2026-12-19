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
  buildPlan,
  createBaseline,
  describeSession,
  diffBaseline,
  finishedNow,
  isValidBaseline,
  checkPlacement,
  discardLegacyAvailability,
  hasStoredAvailability,
  importantEventsToBusy,
  loadAvailability,
  moveSessions,
  normalizeAvailability,
  pinsLeft,
  relocateBaseline,
  saveAvailability,
  sessionKeepBlocks,
  syncSessions,
  toMs,
  withUnsavedWork,
  workedInSessions,
} from '../../lib/planning';
import { personalTaskView } from '../../lib/taskAssignees';
import { useCalendarBusy } from './useCalendarBusy';
import { planSessionsKey, readPlanSessions, savePlanSessions } from './planPreferences';
import { usePlanPreferences } from './usePlanPreferences';

const MAX_HORIZON_DAYS = 60;
const CLOSED = new Set(['done', 'cancelled', 'canceled']);

export function usePlanningData({
  excludedSpaceIds = null,
  tasks: savedTasks = [],
  scoped = false,
  workspaceId = null,
  includeOthers = false,
  viewEnd = null,
  readOnly = false,
  allTasks = null,
}) {
  const { user } = useAuth();
  const {
    activeTask, phase, running, unfinalizedSessionSeconds, secondsLeft, sessionKey, sessionStartedAt,
    workHistory, allWork, savingWork, loadFocusHistory,
  } = useFocus();
  const userId = user?.id || null;
  // Every Space member plans against their own work hours, calendar and task assignments.
  const planningUserId = userId;

  // `savedTasks` and `savingWork` are here because what waits to be sent changes with them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const work = useMemo(() => (workHistory ? allWork(workHistory) : null), [workHistory, allWork, savedTasks, savingWork]);
  const tasks = useMemo(() => withUnsavedWork(savedTasks, work, userId), [savedTasks, work, userId]);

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
  const [prepLoadedFor, setPrepLoadedFor] = useState(null);
  useEffect(() => {
    let active = true;
    if (!userId) return undefined;
    listEventPrepLinks().then((res) => {
      if (!active) return;
      setPrepAvailable(!res.missing && !res.error);
      setPrepLinks(res.data);
      setPrepLoadedFor(res.error && !res.missing ? null : userId);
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

  // How this person likes to work (their account) ------------------------------------
  const [preferences, savePreferences] = usePlanPreferences(userId);
  const setViewMode = useCallback(
    (value) => {
      if (!userId || !['day', 'week'].includes(value)) return;
      try { globalThis.localStorage?.setItem(`ms-schedule-view:${userId}`, value); } catch { /* optional preference */ }
      return { error: null };
    },
    [userId],
  );

  // Google Calendar ------------------------------------------------------------
  // The copy the app already syncs every few minutes for connected accounts.
  const calendar = useCalendarBusy();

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
    return [...eventBusy, ...calendar.busy.map((b) => ({ ...b, inScope: true }))];
  }, [eventBusy, calendar]);

  // Sessions: their ids, original times and history, one list per account on this device.
  // The same list serves the whole schedule and each Space, so they never disagree.
  const scope = `${scoped ? workspaceId : 'all'}${includeOthers ? ':team' : ''}`;
  const [sessionState, setSessionState] = useState({ userId: null, list: [] });
  if (sessionState.userId !== userId) setSessionState({ userId, list: readPlanSessions(userId, scope) });
  const sessions = sessionState.list;
  const storeSessions = useCallback((list) => {
    if (!userId || readOnly) return;
    savePlanSessions(userId, list);
    setSessionState({ userId, list });
  }, [userId, readOnly]);
  useEffect(() => {
    // Another tab of the same account changed them.
    const onStorage = (e) => {
      if (userId && e.key === planSessionsKey(userId)) setSessionState({ userId, list: readPlanSessions(userId, scope) });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId, scope]);

  // The open timer as a piece of work that isn't saved yet.
  const focusRunning = focusTaskId !== null && running;
  const live = useMemo(
    () => (focusTaskId === null || !sessionKey ? null : {
      task_id: focusTaskId,
      client_session_key: sessionKey,
      elapsed_seconds: Math.max(1, unfinalizedSessionSeconds),
      started_at: sessionStartedAt,
      ended_at: new Date(now).toISOString(),
    }),
    // While it runs, once a minute is enough here; the session window counts every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusTaskId, sessionKey, sessionStartedAt, running, now, running ? 0 : unfinalizedSessionSeconds],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const focusMinutesLeft = useMemo(() => Math.ceil(secondsLeft / 60), [sessionKey, running, now]);
  const saved = useMemo(() => (work ? workedInSessions(sessions, work) : null), [sessions, work]);
  const withLive = useMemo(() => (work && live ? workedInSessions(sessions, [...work, live]) : saved), [sessions, work, live, saved]);
  // A running timer isn't settled yet; a paused one holds no time, so its minutes count as worked.
  const done = focusRunning ? saved : withLive;

  const horizonDays = useMemo(() => {
    const last = Math.max(viewEnd || 0, ...sessions.filter((s) => s.accepted).map((s) => toMs(s.end)));
    if (last <= now) return 14;
    return Math.min(MAX_HORIZON_DAYS, Math.max(14, Math.ceil((last - now) / DAY_MS) + 1));
  }, [viewEnd, now, sessions]);

  // Dependencies & pinned blocks (Phase 5 tables; optional until applied) ---------
  const [dependencies, setDependencies] = useState([]);
  const [pins, setPins] = useState([]);
  const [linksAvailable, setLinksAvailable] = useState(false);
  const [linksLoadedFor, setLinksLoadedFor] = useState(null);
  useEffect(() => {
    let active = true;
    if (!userId) return undefined;
    Promise.all([listTaskDependencies(), listPinnedBlocks(userId)]).then(([deps, pinned]) => {
      if (!active) return;
      setLinksAvailable(!deps.missing && !pinned.missing);
      setDependencies(deps.data);
      setPins(pinned.data);
      setLinksLoadedFor((deps.error && !deps.missing) || (pinned.error && !pinned.missing) ? null : userId);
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
    ? `ms-planning-baseline:${userId}:${scope}`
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

  // Planning one Space: times fixed or accepted for open tasks of other Spaces are taken too.
  const busyElsewhere = useMemo(() => {
    if (!scoped || !allTasks) return busy;
    const here = new Set(tasks.map((x) => String(x.id)));
    const open = new Set(allTasks.map((x) => personalTaskView(x, userId)).filter((x) => x && !['done', 'cancelled', 'canceled'].includes(x.status)).map((x) => String(x.id)));
    const elsewhere = (id) => !here.has(String(id)) && open.has(String(id));
    const fixed = pins.filter((p) => elsewhere(p.task_id)).map((p) => ({ start: p.starts_at, end: p.ends_at }));
    const accepted = sessionKeepBlocks(sessions.filter((s) => !s.pinId && elsewhere(s.taskId)), now, { done });
    return busy.concat([...fixed, ...accepted].map((x) => ({ start: x.start, end: x.end, source: 'other_space', inScope: false })));
  }, [scoped, allTasks, tasks, pins, busy, userId, sessions, now, done]);

  const planOptions = useMemo(
    () => ({
      now,
      availability,
      busy: [...busyElsewhere, ...finishedNow(sessions, now, done)],
      calendar,
      userId: planningUserId,
      includeOthers,
      workspaceId: scoped ? workspaceId : null,
      unfinalizedFocusTaskId: focusRunning ? focusTaskId : null,
      focusMinutesLeft,
      pausedMinutes: live && !focusRunning ? { [focusTaskId]: Math.floor(live.elapsed_seconds / 60) } : undefined,
      holdCurrent: true,
      horizonDays,
      dependencies,
      pinnedBlocks: pinsLeft(pins, sessions, done),
      events,
      eventPrep: prepLinks,
      ...preferences,
    }),
    [now, availability, busyElsewhere, calendar, planningUserId, includeOthers, scoped, workspaceId, focusTaskId, focusRunning, focusMinutesLeft, live, sessions, done, horizonDays, dependencies, pins, events, prepLinks, preferences],
  );
  const runningTaskId = focusRunning ? String(focusTaskId) : null;
  const plan = useMemo(
    () => buildPlan(tasks, { ...planOptions, keepBlocks: sessionKeepBlocks(sessions, now, { done, focusTaskId: runningTaskId }) }),
    [tasks, planOptions, sessions, now, done, runningTaskId],
  );
  // A viewer sees the Space owner's task perspective, while task controls stay read-only.
  const personalTasks = useMemo(() => tasks.flatMap((task) => {
    const personal = personalTaskView(task, planningUserId);
    return personal ? [personal] : [];
  }), [tasks, planningUserId]);
  const syncContext = useMemo(() => ({
    userId,
    now,
    done,
    runningTaskId,
    closedTaskIds: new Set(personalTasks.filter((x) => CLOSED.has(x.status)).map((x) => String(x.id))),
  }), [userId, now, done, runningTaskId, personalTasks]);
  const accepted = Boolean(baseline);
  const nextSessions = useMemo(() => syncSessions(sessions, plan, { ...syncContext, accepted }), [sessions, plan, syncContext, accepted]);

  // They are remembered only once everything they depend on has loaded, including the work
  // saved up to the tasks' present state: half the facts would move sessions for nothing.
  const workKey = `${userId}:${personalTasks.reduce((sum, x) => sum + (Number(x.focus_seconds) || 0), 0)}`;
  const [loadedWorkKey, setLoadedWorkKey] = useState(null);
  const workLoaded = loadedWorkKey === workKey;
  const retryAt = workLoaded ? 0 : now;
  useEffect(() => {
    let active = true;
    if (!userId || workLoaded) return undefined;
    loadFocusHistory().then((rows) => {
      if (active && rows) setLoadedWorkKey(workKey);
    });
    return () => { active = false; };
  }, [userId, workKey, workLoaded, retryAt, loadFocusHistory]);
  const ready = Boolean(userId) && !readOnly && syncStatus !== 'loading' && !eventsLoading && !eventsError && calendar.settled
    && linksLoadedFor === userId && prepLoadedFor === userId && workLoaded && work !== null && !savingWork;
  const settling = useRef({ context: null, rounds: 0 });
  useEffect(() => {
    if (!ready || nextSessions === sessions) return undefined;
    if (settling.current.context !== syncContext.now) settling.current = { context: syncContext.now, rounds: 0 };
    if (settling.current.rounds >= 12) return undefined; // two tabs that disagree: wait for the next minute
    const id = setTimeout(() => {
      settling.current.rounds += 1;
      storeSessions(nextSessions);
    }, 200);
    return () => clearTimeout(id);
  }, [ready, nextSessions, sessions, storeSessions, syncContext]);

  /** Every session, past and ahead, as the board and its window show it. */
  const sessionList = useMemo(() => {
    const byId = new Map(nextSessions.map((s) => [s.id, s]));
    let timer = null;
    if (live) {
      const id = nextSessions.find((s) => (withLive?.get(s.id)?.seconds || 0) > (saved?.get(s.id)?.seconds || 0))?.id;
      if (id) timer = { sessionId: id, running: focusRunning, seconds: live.elapsed_seconds };
    }
    return nextSessions.map((s) => describeSession(s, { done: saved, now, byId, timer }));
  }, [nextSessions, saved, withLive, live, focusRunning, now]);
  const changes = useMemo(() => {
    // A session finished before its time is progress, not a change to the plan.
    const finished = new Set(sessionList.filter((s) => s.status === 'completed').flatMap((s) => [`${s.taskId}|${s.start}`, `${s.taskId}|${s.plannedStart}`]));
    const before = baseline && { ...baseline, blocks: baseline.blocks.filter((b) => !finished.has(`${b.taskId}|${b.start}`)) };
    const ahead = { ...plan, blocks: sessionList.filter((s) => toMs(s.end) > now && (s.status === 'scheduled' || s.status === 'in_progress')) };
    return diffBaseline(before, ahead, personalTasks, now, runningTaskId, focusRunning);
  }, [baseline, plan, sessionList, personalTasks, now, runningTaskId, focusRunning]);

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
    (adds, removeIds = [], moves = [], quick = false) => checkPlacement(
      tasks,
      { ...planOptions, quick, now: Date.now(), keepBlocks: sessionKeepBlocks(moveSessions(nextSessions, moves), now, { done, focusTaskId: runningTaskId }) },
      adds,
      removeIds,
    ),
    [tasks, planOptions, nextSessions, now, done, runningTaskId],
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
    if (moves.length) storeSessions(moveSessions(nextSessions, moves));
    return { error: null };
  }, [pins, baseline, storeBaseline, nextSessions, storeSessions]);

  /**
   * Plans the sessions ahead again and accepts the result. Finished, missed and begun
   * sessions, fixed times and everything already worked stay as they are.
   */
  const replanFromScratch = useCallback(({ restart = false } = {}) => {
    const fresh = buildPlan(tasks, { ...planOptions, keepBlocks: sessionKeepBlocks(nextSessions, now, { fresh: true, restart, done, focusTaskId: runningTaskId }) });
    const list = syncSessions(nextSessions, fresh, { ...syncContext, accepted: true, restart }).map((s) => (s.madeRoom ? { ...s, madeRoom: false } : s));
    const ahead = list.filter((s) => toMs(s.end) > now && !fresh.tasks.every((r) => String(r.taskId) !== s.taskId));
    storeSessions(list);
    storeBaseline(createBaseline({ ...fresh, blocks: ahead }, personalTasks, Date.now()));
  }, [tasks, planOptions, nextSessions, now, done, runningTaskId, syncContext, storeSessions, storeBaseline, personalTasks]);

  // New preferences are a clear reason to plan again: sessions ahead follow them at once.
  const [replanDue, setReplanDue] = useState(false);
  const setPreferences = useCallback(async (next) => {
    const res = await savePreferences(next);
    if (!res.error) setReplanDue(true);
    return res;
  }, [savePreferences]);
  useEffect(() => {
    if (!replanDue) return;
    setReplanDue(false);
    if (baseline) replanFromScratch({ restart: true });
  }, [replanDue, baseline, replanFromScratch]);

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
    preferences,
    setPreferences,
    setViewMode,
    schedulePreferenceStatus: 'local',
    dependencies,
    addDependency,
    removeDependency,
    pin,
    unpin,
    checkPins,
    placePins,
    sessions: sessionList,
    sessionsReady: ready,
    replanFromScratch,
    availability,
    availabilityRaw,
    updateAvailability,
    syncStatus,
    busy: busyElsewhere,
    eventsError,
    eventsLoading,
    calendar,
    userId,
  };
}
