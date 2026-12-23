/**
 * The one place that plans. The general schedule and every Space plan the whole account here
 * and show their part of it; a Space the person isolated, or can only read, plans itself.
 * Only this hook writes what the plan decides. The focus timer (FocusScheduleContext) writes
 * its own session, and others only when the person asks it to; both go through the same save.
 *
 * Collects everything the planning engine needs from real data (tasks are passed in):
 * - working hours (local, editable, saved on this device)
 * - important events (busy time)
 * and returns a proposal from `buildPlan`. Nothing here writes to tasks.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useFocus } from '../../contexts/FocusContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import {
  deleteImportantEvent,
  linkPrepTask,
  listEventPrepLinks,
  listImportantEvents,
  saveImportantEvent,
  unlinkPrepTask,
} from '../../services/importantEvents.service';
import { findEventClash } from './eventsBoard';
import { withoutSpaces } from '../../lib/spacePreferences';
import { getPlanningAvailability, savePlanningAvailability } from '../../services/planning.service';
import {
  listPinnedBlocks,
  pinBlock,
  unpinBlock,
} from '../../services/planningLinks.service';
import {
  buildPlan,
  createBaseline,
  describeSession,
  diffBaseline,
  finishedNow,
  checkPlacement,
  discardLegacyAvailability,
  hasStoredAvailability,
  importantEventsToBusy,
  loadAvailability,
  minutesLeft,
  moveSessions,
  normalizeAvailability,
  pinsLeft,
  planRangeEnd,
  relocateBaseline,
  saveAvailability,
  baselineOfTasks,
  factsOfBaselines,
  mayTakeTimes,
  planFacts,
  planView,
  sessionKeepBlocks,
  syncSessions,
  toMs,
  withPartBaseline,
  withUnsavedWork,
  withoutCoveredSuggestions,
  workedInSessions,
} from '../../lib/planning';
import { localDayKey } from '../../lib/dashboardStats';
import { personalTaskView } from '../../lib/taskAssignees';
import { PLAN_SESSIONS_EVENT, commitPlanSessions, planSessionsKey, readPlanBaselines, readPlanFacts, readPlanSessions, savePlanBaselines, savePlanSessions } from './planPreferences';
import { usePlanPreferences } from './usePlanPreferences';

const CLOSED = new Set(['done', 'cancelled', 'canceled']);
const taken = (list) => list.map((s) => ({ start: s.start, end: s.end, source: 'other_space', inScope: false }));

export function usePlanningData({
  excludedSpaceIds = null,
  tasks: savedTasks = [],
  scoped = false,
  workspaceId = null,
  includeOthers = false,
  readOnly = false,
  allTasks = [],
  accountTasks = null, // what the account's plan is made of; null: this Space plans itself
}) {
  const { user } = useAuth();
  const {
    activeTask, phase, running, unfinalizedSessionSeconds, secondsLeft, durationSec, sessionKey, sessionStartedAt,
    workHistory, allWork, savingWork, loadFocusHistory,
  } = useFocus();
  const { taskLinks, addDependency, removeDependency, dataUserId, getSpace } = useWorkspaces();
  const userId = user?.id || null;
  // Every Space member plans against their own work hours, events and task assignments.
  const planningUserId = userId;

  // `savedTasks` and `savingWork` are here because what waits to be sent changes with them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const work = useMemo(() => (workHistory ? allWork(workHistory) : null), [workHistory, allWork, savedTasks, savingWork]);
  const tasks = useMemo(() => withUnsavedWork(savedTasks, work, userId), [savedTasks, work, userId]);
  const planTasks = useMemo(() => (accountTasks ? withUnsavedWork(accountTasks, work, userId) : tasks), [accountTasks, tasks, work, userId]);
  const partOnly = scoped && Boolean(accountTasks);
  const shownIds = useMemo(() => new Set(tasks.map((x) => String(x.id))), [tasks]);
  const inPlan = useMemo(() => new Set(planTasks.map((x) => String(x.id))), [planTasks]);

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
  const oneSpace = scoped && !accountTasks;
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
    // A Space that plans itself loads its shared events plus the caller's own events. Events
    // outside the current Space keep their titles private and remain Busy blocks.
    const { data, error } = await listImportantEvents(oneSpace ? workspaceId : null, oneSpace ? userId : null);
    if (requestId !== eventRequestId.current) return;
    setEventsError(error ? error.message : null);
    setEvents(data || []);
    setEventsLoading(false);
  }, [userId, oneSpace, workspaceId]);
  useEffect(() => {
    setEvents([]);
    setEventsError(null);
    setEventsLoading(true);
    loadEvents();
    return () => { eventRequestId.current += 1; };
  }, [loadEvents]);

  const saveEvent = useCallback(
    async (event, id = null) => {
      // Read every event again: this page may show one Space only, or be a little old.
      const current = await listImportantEvents();
      if (current.error) return { data: null, error: current.error };
      const clash = findEventClash(event, current.data, { userId, id });
      if (clash) return { data: null, error: Object.assign(new Error('Another event is at this time.'), { code: 'event_clash' }), clash };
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

  // Plan ------------------------------------------------------------------------
  const focusTaskId =
    planningUserId === userId && phase === 'focus' && activeTask?.id != null && (running || unfinalizedSessionSeconds > 0)
      ? activeTask.id
      : null;

  const busy = useMemo(() => {
    const relevant = events.filter((e) => e.user_id === userId || e.workspace_id);
    return importantEventsToBusy(relevant).map((b) => ({
      ...b,
      // Outside the current Space, only show that the time is taken.
      inScope: !scoped || b.workspaceId === workspaceId,
    }));
  }, [events, userId, scoped, workspaceId]);

  // Sessions: their ids, original times and history, one list per account on this device.
  // The same list serves the whole schedule and each Space, so they never disagree.
  // `facts` is what it was last settled with, `baselines` the plans accepted (see planFacts).
  const scope = `${scoped ? workspaceId : 'all'}${includeOthers ? ':team' : ''}`;
  const group = accountTasks ? 'account' : `space:${workspaceId}`;
  const readState = useCallback(() => ({ userId, scope, list: readPlanSessions(userId, scope), facts: readPlanFacts(userId, group), baselines: readPlanBaselines(userId) }), [userId, scope, group]);
  const [savedState, setSessionState] = useState(readState);
  let sessionState = savedState;
  if (savedState.userId !== userId || savedState.scope !== scope) {
    sessionState = readState();
    setSessionState(sessionState);
  }
  const { list: sessions, facts: knownFacts, baselines } = sessionState;
  /** What the person asked for is always saved. */
  const storeSessions = useCallback((list, facts = null) => {
    if (!userId || readOnly) return;
    savePlanSessions(userId, list, undefined, 'plan', facts && { [group]: facts });
    setSessionState((old) => ({ ...old, list, facts: facts || old.facts }));
  }, [userId, readOnly, group]);
  /** What the page worked out is saved only over the sessions it was worked out from. */
  const settleSessions = useCallback((base, list, facts) => {
    const saved = commitPlanSessions(userId, base, list, { source: 'plan', facts: facts && { [group]: facts } });
    setSessionState(saved ? (old) => ({ ...old, list, facts: facts || old.facts }) : readState());
  }, [userId, group, readState]);
  useEffect(() => {
    // Another tab of the same account changed them.
    const onStorage = (e) => {
      if (!userId || e.key !== planSessionsKey(userId)) return;
      setSessionState(readState());
    };
    // The timer moved some (FocusScheduleContext), and the accepted plan with them.
    const onMoved = (e) => {
      if (!userId || e.detail?.userId !== userId || e.detail.source === 'plan') return;
      setSessionState(readState());
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(PLAN_SESSIONS_EVENT, onMoved);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(PLAN_SESSIONS_EVENT, onMoved);
    };
  }, [userId, readState]);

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
  // Whole minutes only: rounding up would run into the session right after it and move it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const focusMinutesLeft = useMemo(() => Math.floor(secondsLeft / 60), [sessionKey, running, now, durationSec]);
  const saved = useMemo(() => (work ? workedInSessions(sessions, work) : null), [sessions, work]);
  const withLive = useMemo(() => (work && live ? workedInSessions(sessions, [...work, live]) : saved), [sessions, work, live, saved]);
  // A running timer isn't settled yet; a paused one holds no time, so its minutes count as worked.
  const done = focusRunning ? saved : withLive;

  // Never depends on what is already planned or on the page being looked at: a plan that grows
  // with its own sessions would hide the work that doesn't fit.
  const rangeEnd = useMemo(() => planRangeEnd(now, availability), [now, availability]);

  // Dependencies & pinned blocks (Phase 5 tables; optional until applied) ---------
  // Which task waits for which is shared with the focus timer, which obeys it too.
  const dependencies = taskLinks.list;
  const [pins, setPins] = useState([]);
  const [pinsAvailable, setPinsAvailable] = useState(false);
  const [pinsLoadedFor, setPinsLoadedFor] = useState(null);
  const linksAvailable = taskLinks.available && pinsAvailable;
  useEffect(() => {
    let active = true;
    if (!userId) return undefined;
    listPinnedBlocks(userId).then((pinned) => {
      if (!active) return;
      setPinsAvailable(!pinned.missing);
      setPins(pinned.data);
      setPinsLoadedFor(pinned.error && !pinned.missing ? null : userId);
    });
    return () => {
      active = false;
    };
  }, [userId]);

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
  // A Space follows its own approval or the general one, whichever came last.
  const baseline = useMemo(() => {
    if (readOnly) return null;
    const own = baselines[scope] || null;
    const general = partOnly ? baselines.all || null : null;
    return !general || (own && toMs(own.acceptedAt) >= toMs(general.acceptedAt)) ? own : baselineOfTasks(general, shownIds);
  }, [readOnly, baselines, scope, partOnly, shownIds]);
  const isAccepted = useCallback((row) => Boolean((accountTasks && baselines.all) || baselines[`${row.workspaceId}:team`] || (!partOnly && baselines[scope])),
    [accountTasks, partOnly, baselines, scope]);

  // Sessions of open tasks outside this plan (an Isolated Space, or for one, the account's):
  // times fixed or accepted there are taken here too, so nobody is asked to be in two places.
  // The account's plan doesn't hold the time of a Space nobody can work in now (suspended).
  const planBusy = useMemo(() => {
    const open = new Set(allTasks.filter((x) => !accountTasks || !getSpace(x.workspace_id)?.is_readonly).map((x) => personalTaskView(x, userId)).filter((x) => x && !CLOSED.has(x.status)).map((x) => String(x.id)));
    const elsewhere = (id) => !inPlan.has(String(id)) && open.has(String(id));
    const fixed = pins.filter((p) => elsewhere(p.task_id)).map((p) => ({ start: p.starts_at, end: p.ends_at }));
    const accepted = sessionKeepBlocks(sessions.filter((s) => !s.pinId && elsewhere(s.taskId)).map((s) => (accountTasks ? s : { ...s, accepted: true })), now, { done });
    return busy.concat(taken([...fixed, ...accepted]));
  }, [accountTasks, allTasks, getSpace, inPlan, pins, busy, userId, sessions, now, done]);

  const planPersonal = useMemo(() => planTasks.flatMap((task) => personalTaskView(task, planningUserId) || []), [planTasks, planningUserId]);
  const facts = useMemo(
    () => planFacts(planPersonal, { now, availability, events, pins, dependencies, prepLinks }),
    [planPersonal, now, availability, events, pins, dependencies, prepLinks],
  );
  // While a timer is open, running or paused, nobody takes an accepted time: only the timer's own
  // work is going on. One left paused since another day says nothing about today.
  const onTimer = live !== null && (!sessionStartedAt || localDayKey(new Date(sessionStartedAt)) === localDayKey(new Date(now)));
  const known = useMemo(() => knownFacts || factsOfBaselines(Object.values(baselines)), [knownFacts, baselines]);
  const mayTake = useMemo(() => (onTimer ? 'none' : mayTakeTimes(facts, known)), [onTimer, facts, known]);

  const planOptions = useMemo(
    () => ({
      now,
      availability,
      busy: [...planBusy, ...finishedNow(sessions, now, done)],
      userId: planningUserId,
      includeOthers,
      workspaceId: oneSpace ? workspaceId : null,
      unfinalizedFocusTaskId: focusRunning ? focusTaskId : null,
      focusMinutesLeft,
      pausedMinutes: live && !focusRunning ? { [focusTaskId]: Math.floor(live.elapsed_seconds / 60) } : undefined,
      holdCurrent: true,
      rangeEnd,
      dependencies,
      pinnedBlocks: pinsLeft(pins, sessions, done),
      events,
      eventPrep: prepLinks,
      ...preferences,
    }),
    [now, availability, planBusy, planningUserId, includeOthers, oneSpace, workspaceId, focusTaskId, focusRunning, focusMinutesLeft, live, sessions, done, rangeEnd, dependencies, pins, events, prepLinks, preferences],
  );
  const runningTaskId = focusRunning ? String(focusTaskId) : null;
  const wholePlan = useMemo(
    () => buildPlan(planTasks, { ...planOptions, mayTake, keepBlocks: sessionKeepBlocks(sessions, now, { done, focusTaskId: runningTaskId }) }),
    [planTasks, planOptions, mayTake, sessions, now, done, runningTaskId],
  );
  const plan = useMemo(() => (partOnly ? planView(wholePlan, shownIds) : wholePlan), [partOnly, wholePlan, shownIds]);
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
    closedTaskIds: new Set([...planPersonal, ...personalTasks].filter((x) => CLOSED.has(x.status)).map((x) => String(x.id))),
  }), [userId, now, done, runningTaskId, planPersonal, personalTasks]);
  // A time found while a timer is open is only a suggestion until it ends.
  const nextSessions = useMemo(
    () => withoutCoveredSuggestions(syncSessions(sessions, wholePlan, { ...syncContext, accepted: onTimer ? false : isAccepted }), wholePlan, inPlan, now),
    [sessions, wholePlan, syncContext, onTimer, isAccepted, inPlan, now],
  );
  // Settled with these facts: from now on they are no reason to move anything.
  const newFacts = !onTimer && (!knownFacts || mayTake === undefined || mayTake.size > 0) ? facts : null;

  // They are remembered only once everything they depend on has loaded, including the work
  // saved up to the tasks' present state: half the facts would move sessions for nothing.
  const workKey = `${userId}:${planPersonal.reduce((sum, x) => sum + (Number(x.focus_seconds) || 0), 0)}`;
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
  const ready = Boolean(userId) && dataUserId === userId && !readOnly && syncStatus !== 'loading' && !eventsLoading && !eventsError
    && taskLinks.userId === userId && pinsLoadedFor === userId && prepLoadedFor === userId && workLoaded && work !== null && !savingWork;
  const settling = useRef({ context: null, rounds: 0 });
  useEffect(() => {
    if (!ready || (nextSessions === sessions && !newFacts)) return undefined;
    if (settling.current.context !== syncContext.now) settling.current = { context: syncContext.now, rounds: 0 };
    if (settling.current.rounds >= 12) return undefined; // two tabs that disagree: wait for the next minute
    const id = setTimeout(() => {
      settling.current.rounds += 1;
      settleSessions(sessions, nextSessions, newFacts);
    }, 200);
    return () => clearTimeout(id);
  }, [ready, nextSessions, sessions, newFacts, settleSessions, syncContext]);

  // On a Space's page: its events and this person's own.
  const shownEvents = useMemo(() => (partOnly ? events.filter((e) => String(e.workspace_id) === String(workspaceId) || e.user_id === userId) : events), [partOnly, events, workspaceId, userId]);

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

  const storeBaselines = useCallback((next) => {
    if (!userId || readOnly) return;
    savePlanBaselines(userId, next);
    setSessionState((old) => ({ ...old, baselines: Object.fromEntries(Object.entries({ ...old.baselines, ...next }).filter(([, value]) => value)) }));
  }, [userId, readOnly]);
  // What the other Spaces of this plan have ahead: here it only shows that the time is taken.
  const outside = useMemo(
    () => (partOnly ? nextSessions.filter((s) => inPlan.has(s.taskId) && !shownIds.has(s.taskId) && !s.cut && toMs(s.end) > now && minutesLeft(s, done) > 0) : []),
    [partOnly, nextSessions, inPlan, shownIds, now, done],
  );
  const shownBusy = useMemo(() => planBusy.concat(taken(outside)), [planBusy, outside]);
  /**
   * Times the user chooses. checkPins says whether they can be saved (nothing is
   * written); placePins saves them and drops the ones they replace. New times are
   * saved first, so a failed save never loses the old one.
   */
  const checkPins = useCallback(
    (adds, removeIds = [], moves = [], quick = false) => checkPlacement(
      tasks,
      {
        ...planOptions,
        // A time fixed or approved in another Space is not free here.
        busy: planOptions.busy.concat(taken(outside.filter((s) => s.accepted || s.pinId))),
        quick,
        now: Date.now(),
        keepBlocks: sessionKeepBlocks(moveSessions(nextSessions, moves), now, { done, focusTaskId: runningTaskId }),
      },
      adds,
      removeIds,
    ),
    [tasks, planOptions, outside, nextSessions, now, done, runningTaskId],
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
    if (moves.length) {
      storeBaselines(Object.fromEntries(Object.entries(baselines).map(([key, value]) => [key, relocateBaseline(value, moves.filter((m) => key.startsWith('all') || key === `${m.workspaceId}:team`))])));
    }
    if (moves.length) storeSessions(moveSessions(nextSessions, moves));
    return { error: null };
  }, [pins, baselines, storeBaselines, nextSessions, storeSessions]);

  /**
   * Plans the sessions ahead again and accepts the result. Finished, missed and begun
   * sessions, fixed times and everything already worked stay as they are. On the page of a
   * Space that is only its part: what the other Spaces have approved does not move.
   */
  const replanFromScratch = useCallback(({ restart = false } = {}) => {
    const mine = (taskId) => !partOnly || shownIds.has(String(taskId));
    const keepBlocks = [
      ...sessionKeepBlocks(nextSessions.filter((s) => mine(s.taskId)), now, { fresh: true, restart, done, focusTaskId: runningTaskId }),
      ...sessionKeepBlocks(nextSessions.filter((s) => !mine(s.taskId)), now, { done, focusTaskId: runningTaskId }).map((b) => ({ ...b, stay: true })),
    ];
    const fresh = buildPlan(planTasks, { ...planOptions, keepBlocks });
    const synced = syncSessions(nextSessions, fresh, { ...syncContext, accepted: (r) => mine(r.taskId) || isAccepted(r), restart });
    const list = withoutCoveredSuggestions(synced, fresh, inPlan, now).map((s) => (s.madeRoom && mine(s.taskId) ? { ...s, madeRoom: false } : s));
    const part = partOnly ? planView(fresh, shownIds) : fresh;
    const ahead = list.filter((s) => toMs(s.end) > now && !part.tasks.every((r) => String(r.taskId) !== s.taskId));
    storeSessions(list, facts);
    const next = createBaseline({ ...part, blocks: ahead }, personalTasks, Date.now());
    // The general plan covers every Space in it, so their own approvals end with it.
    const covered = accountTasks && !partOnly ? new Set(planTasks.map((x) => `${x.workspace_id}:team`)) : new Set();
    storeBaselines({
      ...Object.fromEntries(Object.keys(baselines).filter((key) => covered.has(key)).map((key) => [key, null])),
      ...(partOnly && baselines.all ? { all: withPartBaseline(baselines.all, next, shownIds) } : {}),
      [scope]: next,
    });
  }, [planTasks, accountTasks, partOnly, shownIds, inPlan, planOptions, nextSessions, now, done, runningTaskId, syncContext, isAccepted, facts, storeSessions, storeBaselines, baselines, scope, personalTasks]);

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
    events: shownEvents,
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
    busy: shownBusy,
    movedElsewhere: outside.some((s) => s.madeRoom),
    eventsError,
    eventsLoading,
    userId,
  };
}
