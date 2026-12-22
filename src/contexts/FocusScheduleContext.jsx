/**
 * MultiSpace · The focus timer and the schedule, kept in step
 * ----------------------------------------------------------
 * - The waiting timer takes the length its task needs (its session today, or what is left).
 * - The timer never moves another session by itself, whatever is pressed or however late it is.
 * - Adding time to the task says first what it does to the sessions after it. Only when the
 *   person chooses to keep working now do they wait, and when the timer ends they go back.
 * Planning is not done here: usePlanningData is the one place for that.
 * The rules are in lib/planning/focusRoom.js; the sessions live on this device.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useFocus } from './FocusContext';
import { useWorkspaces } from './WorkspaceContext';
import { PLAN_SESSIONS_EVENT, commitPlanSessions, isCurrentPlan, planSessionsKey, readPlanSessions, savePlanSessions, updateStoredBaselines } from '../features/scheduler/planPreferences';
import { usePlanPreferences } from '../features/scheduler/usePlanPreferences';
import { localDayKey } from '../lib/dashboardStats';
import { DAY_MS, buildFreeSlots, giveBackRoom, growOwnSession, hasStoredAvailability, buildPlan, importantEventsToBusy, loadAvailability, makeRoom, placeInGap, planRangeEnd, sessionKeepBlocks, sessionPlace, syncSessions, timerFit, toMs, withUnsavedWork, workedInSessions } from '../lib/planning';
import { withoutSpaces } from '../lib/spacePreferences';
import { personalTaskView } from '../lib/taskAssignees';
import { listImportantEvents } from '../services/importantEvents.service';
import { getPlanningAvailability } from '../services/planning.service';
import { listPinnedBlocks } from '../services/planningLinks.service';

const FocusScheduleContext = createContext(null);
const CLOSED = new Set(['done', 'cancelled', 'canceled']);
const LOOK_AHEAD_DAYS = 14;
const TICK_MS = 30 * 1000;

export function FocusScheduleProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || null;
  const focus = useFocus();
  const { tasks, loading, dataUserId, planningExcludedIds, planningTasks, taskLinks, adjustTaskEstimate } = useWorkspaces();
  const [preferences] = usePlanPreferences(userId);
  const { activeTask, phase, sessionKey, sessionStartedAt, planSessionId, secondsLeft, durationSec, running, timerIdle, usualSeconds, savingWork, workHistory, allWork, fitTimer, extendTimer, unfinalizedSessionSeconds } = focus;

  const [sessions, setSessions] = useState([]);
  useEffect(() => {
    const read = () => setSessions(readPlanSessions(userId));
    read();
    const onStorage = (e) => { if (userId && e.key === planSessionsKey(userId)) read(); };
    window.addEventListener(PLAN_SESSIONS_EVENT, read);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PLAN_SESSIONS_EVENT, read);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  // My own part of every task, less the work still on its way to the account.
  const mine = useMemo(() => {
    const all = workHistory ? withUnsavedWork(tasks, allWork(workHistory), userId) : tasks;
    return new Map(all.map((task) => [String(task.id), personalTaskView(task, userId) || task]));
    // `savingWork`: what waits to be sent changes with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, workHistory, allWork, userId, savingWork]);
  const ready = Boolean(userId) && !loading && dataUserId === userId;
  const live = phase === 'focus' && activeTask && sessionKey ? { taskId: String(activeTask.id), sessionId: planSessionId } : null;

  const latest = useRef({});
  // When a running timer ends doesn't change, so it stays right even if the page slept since it was drawn.
  const endsAt = running ? Date.now() + secondsLeft * 1000 : null;
  latest.current = { userId, mine, live, secondsLeft, endsAt, sessionStartedAt, savingWork, ready, workHistory, allWork, planningExcludedIds, unfinalizedSessionSeconds };

  /** Everything the rules need, read now. Null when the fixed times could not be read: then nothing moves. */
  const readWorld = useCallback(async () => {
    const uid = latest.current.userId;
    const [events, pins] = await Promise.all([listImportantEvents(null, null), listPinnedBlocks(uid)]);
    const s = latest.current;
    if (s.userId !== uid || events.error || (pins.error && !pins.missing)) return null;
    const now = Date.now();
    const list = readPlanSessions(uid);
    const fixed = [
      ...importantEventsToBusy(withoutSpaces(events.data || [], s.planningExcludedIds)),
      ...(pins.data || []).map((p) => ({ start: p.starts_at, end: p.ends_at, taskId: p.task_id })),
    ];
    const isClosed = (id) => !s.mine.has(id) || CLOSED.has(s.mine.get(id).status);
    return {
      now,
      list,
      fixed,
      pins: pins.data || [],
      userId: uid,
      free: buildFreeSlots(loadAvailability(uid), { fromMs: now, toMs: now + LOOK_AHEAD_DAYS * DAY_MS, busy: fixed }),
      closed: new Set(list.map((x) => x.taskId).filter(isClosed)),
      deadlines: Object.fromEntries([...s.mine].map(([id, task]) => [id, task.deadline || null])),
      done: s.workHistory ? workedInSessions(list, s.allWork(s.workHistory)) : null,
    };
  }, []);

  /** Saved only over the sessions it was worked out from; otherwise the next turn tries again. */
  const store = useCallback((uid, base, list, change) => {
    if (!isCurrentPlan(uid, base)) return;
    updateStoredBaselines(uid, change);
    savePlanSessions(uid, list);
  }, []);

  // The timer and the sessions after it --------------------------------------------
  const busy = useRef(false);
  const follow = useCallback(async () => {
    const s = latest.current;
    if (busy.current || !s.ready) return;
    const list = readPlanSessions(s.userId);
    if (!list.length) return;
    const now = Date.now();
    const until = s.endsAt ?? now + s.secondsLeft * 1000;
    if (s.live) {
      // A timer left paused since another day says nothing about today.
      if (s.sessionStartedAt && localDayKey(new Date(s.sessionStartedAt)) !== localDayKey(new Date(now))) return;
      const runsOver = list.some((x) => x.taskId === s.live.taskId && toMs(x.start) <= now && toMs(x.end) > now && toMs(x.end) < until);
      const named = list.some((x) => x.id === s.live.sessionId && toMs(x.start) <= now && toMs(x.end) < until);
      if (!runsOver && !named) return;
    } else if (s.savingWork || !list.some((x) => x.pushed)) return;
    busy.current = true;
    try {
      const world = await readWorld();
      const cur = latest.current;
      if (!world || Boolean(cur.live) !== Boolean(s.live) || cur.live?.taskId !== s.live?.taskId || cur.savingWork !== s.savingWork) return;
      const res = cur.live
        ? { sessions: growOwnSession(world.list, { ...world, ...cur.live, until: cur.endsAt ?? world.now + cur.secondsLeft * 1000 }), moves: [] }
        : giveBackRoom(world.list, { ...world, leftOf: (id) => (CLOSED.has(cur.mine.get(id)?.status) ? 0 : Number(cur.mine.get(id)?.estimated_minutes) || 0) });
      if (res.sessions !== world.list) store(world.userId, world.list, res.sessions, { moves: res.moves });
    } finally {
      busy.current = false;
    }
  }, [readWorld, store]);
  const liveKey = live ? `${live.taskId}|${sessionKey}|${durationSec}|${running}` : '';
  const anyPushed = sessions.some((s) => s.pushed);
  useEffect(() => {
    if (!ready || (!liveKey && !anyPushed)) return undefined;
    follow();
    const id = setInterval(follow, TICK_MS);
    return () => clearInterval(id);
  }, [ready, liveKey, anyPushed, savingWork, follow]);

  // The length of the waiting timer --------------------------------------------------
  const linked = activeTask ? mine.get(String(activeTask.id)) : null;
  const leftMinutes = linked ? Number(linked.estimated_minutes) || 0 : 0;
  const linkedId = linked ? String(linked.id) : null;
  const done = useMemo(() => (workHistory ? workedInSessions(sessions, allWork(workHistory)) : null), [sessions, workHistory, allWork]);
  const inSchedule = Boolean(linkedId) && timerFit({ sessions, done, taskId: linkedId, leftMinutes, now: Date.now(), usualSeconds: 0 })?.sessionId != null;
  // This device may not have the sessions yet (the schedule was never opened on it, or the
  // task is newer): then the same plan is made here, only to know how the task is split.
  const [guess, setGuess] = useState({ key: null, sessions: [] });
  const guessKey = ready && timerIdle && !savingWork && linkedId && leftMinutes > 0 && !inSchedule ? `${linkedId}|${leftMinutes}` : null;
  const planInputs = useRef({});
  planInputs.current = { planningTasks, preferences, dependencies: taskLinks.list };
  useEffect(() => {
    if (!guessKey) return undefined;
    let active = true;
    (async () => {
      const world = await readWorld();
      const saved = world && !hasStoredAvailability(userId) ? await getPlanningAvailability(userId) : null;
      if (!active) return;
      const input = planInputs.current;
      let found = [];
      if (world) {
        const availability = saved?.data || loadAvailability(userId);
        // Around everything already in the schedule, so what is remembered of it lands on nothing.
        const plan = buildPlan(input.planningTasks, {
          now: world.now, availability, userId, busy: world.fixed.filter((x) => !x.taskId), pinnedBlocks: world.pins,
          keepBlocks: sessionKeepBlocks(world.list.map((s) => ({ ...s, accepted: true })), world.now, { done: world.done }),
          mayTake: 'none', holdCurrent: true,
          dependencies: input.dependencies, rangeEnd: planRangeEnd(world.now, availability), ...input.preferences,
        });
        found = syncSessions(world.list, plan, { userId, now: world.now, done: world.done }).filter((s) => s.taskId === linkedId);
      }
      setGuess({ key: guessKey, sessions: found });
    })();
    return () => { active = false; };
  }, [guessKey, linkedId, userId, readWorld]);
  const guessed = !inSchedule && guess.key?.startsWith(`${linkedId}|`) ? guess.sessions : null;
  // The timer started on a session only worked out here: remembered like any other, so it keeps
  // its number after a reload and the schedule knows what this work belongs to.
  useEffect(() => {
    if (!ready || !planSessionId || !guessed?.some((s) => s.id === planSessionId)) return;
    const list = readPlanSessions(userId);
    if (list.some((s) => s.id === planSessionId)) return;
    const known = new Set(guessed.map((s) => s.id));
    commitPlanSessions(userId, list, [...list.filter((s) => !known.has(s.id)), ...guessed]);
  }, [ready, userId, planSessionId, guessed]);
  const parts = guessed && !(planSessionId && sessions.some((s) => s.id === planSessionId)) ? guessed : sessions;

  useEffect(() => {
    if (!ready || !timerIdle || savingWork || (guessKey && guess.key !== guessKey)) return;
    const now = Date.now();
    fitTimer(!linked || CLOSED.has(linked.status) ? null : timerFit({
      sessions: parts,
      done,
      taskId: linked.id,
      leftMinutes,
      now,
      usualSeconds,
    }));
  }, [ready, timerIdle, savingWork, linked, leftMinutes, parts, done, guess.key, guessKey, usualSeconds, fitTimer]);

  /** Which part of the linked task the timer is on, e.g. 2 of 3. */
  const place = linkedId && phase === 'focus'
    ? sessionPlace({ sessions: parts, done, taskId: linkedId, sessionId: live || inSchedule ? planSessionId : null, now: Date.now() })
    : null;
  const part = place?.index ?? null;
  const partsTotal = place?.total ?? null;

  // Adding time ------------------------------------------------------------------------
  /** How long the clock must still run once `minutes` are added: never longer than the task needs. */
  const newSecondsLeft = (minutes) => {
    const s = latest.current;
    const taskLeft = (Number(s.mine.get(s.live?.taskId)?.estimated_minutes) || 0) * 60 - s.unfinalizedSessionSeconds + minutes * 60;
    return Math.max(s.secondsLeft, Math.min(s.secondsLeft + minutes * 60, taskLeft));
  };
  const plan = useCallback((world, minutes) => {
    const s = latest.current;
    const until = world.now + newSecondsLeft(minutes) * 1000;
    return {
      now: makeRoom(world.list, { ...world, ...s.live, until, addMinutes: minutes }),
      later: placeInGap(world.list, {
        ...world,
        from: world.now + s.secondsLeft * 1000,
        taskId: s.live.taskId,
        workspaceId: s.mine.get(s.live.taskId)?.workspace_id ?? null,
        minutes,
        accepted: world.list.some((x) => x.accepted),
      }),
    };
  }, []);

  /**
   * What adding this time does to the schedule. Null: it disturbs nothing, so there is
   * nothing to choose.
   */
  const previewAddTime = useCallback(async (minutes) => {
    if (!latest.current.live || !readPlanSessions(latest.current.userId).length) return null;
    const world = await readWorld();
    if (!world || !latest.current.live) return null;
    const { now, later } = plan(world, minutes);
    const moves = now.moves.filter((m) => !m.own);
    return moves.length || now.clash ? { moves, late: now.late, clash: now.clash, later: later.made } : null;
  }, [readWorld, plan]);

  /** mode 'now': keep working, the sessions after it wait. 'later': they keep their time, the extra goes to a gap. */
  const addTime = useCallback(async (minutes, mode = 'now') => {
    const taskId = latest.current.live?.taskId ?? (activeTask ? String(activeTask.id) : null);
    if (!taskId) return { error: null };
    const world = latest.current.live && readPlanSessions(latest.current.userId).length ? await readWorld() : null;
    const more = newSecondsLeft(minutes) - latest.current.secondsLeft;
    const res = await adjustTaskEstimate(taskId, minutes);
    if (res.error) return res;
    if (latest.current.live?.taskId !== taskId) return res; // the timer ended meanwhile
    if (mode === 'now') extendTimer(more);
    if (world) {
      // Planned from what was there before the task grew; the sessions are read again.
      const fresh = { ...world, list: readPlanSessions(world.userId), now: Date.now() };
      const s = latest.current;
      const next = mode === 'now'
        ? makeRoom(fresh.list, { ...fresh, ...s.live, until: fresh.now + (s.secondsLeft + more) * 1000, addMinutes: minutes })
        : placeInGap(fresh.list, { ...fresh, from: fresh.now + s.secondsLeft * 1000, taskId, workspaceId: s.mine.get(taskId)?.workspace_id ?? null, minutes, accepted: fresh.list.some((x) => x.accepted) });
      if (next.sessions !== fresh.list) store(fresh.userId, fresh.list, next.sessions, { moves: next.moves || [], taskId, addMinutes: minutes });
    }
    return res;
  }, [activeTask, adjustTaskEstimate, extendTimer, readWorld, store]);

  /** The first session waiting for this work to end, for the line under the timer. */
  const waiting = useMemo(() => {
    const first = sessions.filter((s) => s.pushed && toMs(s.start) > Date.now()).sort((a, b) => toMs(a.start) - toMs(b.start))[0];
    const task = first ? mine.get(first.taskId) : null;
    return task ? { title: task.title, start: first.start, was: first.pushed.start } : null;
  }, [sessions, mine]);

  const value = useMemo(() => ({ previewAddTime, addTime, waiting, part, partsTotal }), [previewAddTime, addTime, waiting, part, partsTotal]);
  return <FocusScheduleContext.Provider value={value}>{children}</FocusScheduleContext.Provider>;
}

export function useFocusSchedule() {
  const ctx = useContext(FocusScheduleContext);
  if (!ctx) throw new Error('useFocusSchedule must be used inside <FocusScheduleProvider>');
  return ctx;
}
