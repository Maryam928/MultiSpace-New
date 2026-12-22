/**
 * MultiSpace · Focus & Timer Context
 * -----------------------------------
 * Global Pomodoro / Deep-Work timer synced with Task Manager & Smart Scheduling:
 * - Linking a task preserves its current status until Start is pressed.
 * - Start / Resume puts the linked task into 'in_progress'.
 * - Pause checkpoints elapsed focus seconds without deducting estimated_minutes.
 * - Stop / Natural Completion / Skip / Reset-while-active finalizes elapsed work,
 *   logs a deduplicated focus_sessions row, deducts estimated_minutes, and sets
 *   status to 'todo' (if remaining > 0) or 'done' (if remaining === 0).
 * - A finished session is stored on the device until the database has it
 *   (see pendingFocusSaves.js), so a lost connection does not lose it.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from './ToastContext';
import { useWorkspaces } from './WorkspaceContext';
import { useT } from './LanguageContext';
import { useAuth } from './AuthContext';
import { listMyFocusSessions, recordUntaskedFocusSession, taskErrorMessage } from '../services/tasks.service';
import { getSignedInUserId } from '../services/auth.service';
import {
  adoptExternalFocusState,
  bindFocusOwner,
  canOverwriteStoredState,
  focusStateForAuth,
  focusStateOwner,
  persistAsOwner,
} from '../features/focus/focusOwnership';
import { MANUAL_PRESET, sessionOfKey } from '../lib/planning';
import { prerequisitesError } from '../lib/taskPrerequisites';
import { focusTotalsForDay, localDayKey, startOfLocalDay, uniqueSessions } from '../lib/dashboardStats';
import {
  addPendingFocus,
  isFocusSaveSettled,
  isRetryableFocusError,
  readPendingFocus,
  removePendingFocus,
} from '../features/focus/pendingFocusSaves';
import {
  FOCUS_PRESETS,
  completeFocusPhase,
  createInitialFocusState,
  endedUntaskedSession,
  extendFocusTimer,
  fitFocusTimer,
  getPhaseSecondsLeft,
  getUnfinalizedSessionSeconds,
  getUnsavedCheckpointSeconds,
  isTimerIdle,
  pauseFocusTimer,
  resetFocusTimer,
  selectFocusPreset,
  selectFocusTask,
  skipFocusPhase,
  startFocusForTask,
  stopFocusTimer,
  toggleFocusTimer,
  usualFocusSeconds,
} from '../features/focus/focusTracking';

export { FOCUS_PRESETS };

const FocusContext = createContext(null);
const STATS_KEY = 'ms-focus-stats';
const SESSION_KEY = 'ms-focus-session';

// Focus Time comes from the user's own `focus_sessions` rows (see `focusHistory` below).
// This per-device counter is only a fallback while those rows cannot be read. It is
// keyed by user and by the device-local day (it used the UTC day and was shared by
// every account on the browser: audit DASH-02).
const HISTORY_DAYS = 60;
// Sessions that could not be sent are tried again this often (and when back online).
const PENDING_RETRY_MS = 60 * 1000;

function todayIso() {
  return localDayKey(new Date());
}

function statsKey(userId) {
  return userId ? `${STATS_KEY}:${userId}` : STATS_KEY;
}

function readTodayStats(userId = null) {
  const today = todayIso();
  try {
    const raw = localStorage.getItem(statsKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.date === today) {
        return { date: today, sessions: parsed.sessions || 0, minutes: parsed.minutes || 0 };
      }
    }
  } catch {}
  return { date: today, sessions: 0, minutes: 0 };
}

function writeTodayStats(next, userId = null) {
  try {
    localStorage.setItem(statsKey(userId), JSON.stringify(next));
  } catch {}
}

function readStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// The stored timer carries its owner (see focusOwnership.js). A normal write never
// replaces another account's stored timer; `force` is used only when the signed-in
// account takes over the timer.
function writeStoredSession(state, { force = false } = {}) {
  try {
    if (!force && !canOverwriteStoredState(readStoredSession(), state)) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify(state));
  } catch {}
}

function clearStoredSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {}
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.52);
    });
  } catch {}
}

export function FocusProvider({ children }) {
  const { toast } = useToast();
  const {
    tasks,
    loading: workspacesLoading,
    startTaskFocusSession,
    saveFocusCheckpoint,
    finalizeFocusSession,
    dataUserId,
    getOpenPrerequisites,
  } = useWorkspaces();
  const { lang, t } = useT();
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id || null;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  // The timer has no owner until the signed-in account is known; the stored timer is
  // then restored only for its own account (effect below).
  const [timerState, setTimerState] = useState(() => createInitialFocusState());
  // Effects recovered on restore (a phase that ended while the page was closed), tagged
  // with their owner; flushed once that owner's tasks are loaded.
  const pendingRestoreRef = useRef(null);
  const [restoreTick, setRestoreTick] = useState(0);
  const stateRef = useRef(timerState);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [localStats, setLocalStats] = useState(() => readTodayStats(userId));
  // The user's own focus_sessions for the last HISTORY_DAYS local days (null = not loaded / unavailable).
  // Everything saved, with time typed by hand in the schedule; that part is never focus time.
  const [workHistory, setWorkHistory] = useState(null);
  const focusHistory = useMemo(() => workHistory && workHistory.filter((s) => s.preset !== MANUAL_PRESET), [workHistory]);
  const soundEnabledRef = useRef(true);

  useEffect(() => {
    setLocalStats(readTodayStats(userId));
  }, [userId]);

  const loadFocusHistory = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) {
      setWorkHistory(null);
      return null;
    }
    const since = startOfLocalDay(new Date(), -(HISTORY_DAYS - 1)).toISOString();
    const { data, error } = await listMyFocusSessions(uid, since);
    if (userIdRef.current !== uid) return null; // signed out / switched account meanwhile
    const rows = error ? null : uniqueSessions(data || [], uid);
    setWorkHistory(rows);
    return rows;
  }, []);

  useEffect(() => {
    setWorkHistory(null);
    loadFocusHistory();
  }, [userId, loadFocusHistory]);

  const commitSessionStats = useCallback((completedMinutes, owner) => {
    if (!owner) return;
    const mins = Math.max(1, Math.round(Number(completedMinutes) || 0));
    const today = todayIso();
    const prev = readTodayStats(owner);
    const next = { date: today, sessions: prev.sessions + 1, minutes: prev.minutes + mins };
    writeTodayStats(next, owner);
    if (userIdRef.current === owner) setLocalStats(next);
  }, []);

  // Still the same session owner in this tab (not signed out / switched meanwhile)?
  const isCurrentOwner = useCallback((owner) => Boolean(owner) && focusStateOwner(stateRef.current) === owner, []);

  // Sends a finished session for its owner, and only while the owner is signed in. It is
  // stored on the device first and removed once the database has dealt with it.
  const [savingWork, setSavingWork] = useState(0); // finished sessions on their way to the database
  const sendFinishedSession = useCallback(async (kind, session, owner) => {
    addPendingFocus(owner, kind, session);
    setSavingWork((n) => n + 1);
    const save = kind === 'untasked'
      ? (uid) => recordUntaskedFocusSession(session, uid)
      : () => finalizeFocusSession({ ...session, ownerUserId: owner });
    let res;
    try {
      res = await persistAsOwner(owner, getSignedInUserId, save);
    } catch (error) {
      res = { data: null, error, recorded: false };
    }
    if (isFocusSaveSettled(res)) removePendingFocus(owner, session.clientSessionKey);
    setSavingWork((n) => n - 1);
    return res;
  }, [finalizeFocusSession]);

  // The session is safe on this device and will be sent later, or it was refused.
  const reportUnsavedSession = useCallback((error) => {
    const ar = lang === 'ar';
    if (isRetryableFocusError(error)) {
      toast({
        type: 'info',
        title: ar ? 'الجلسة محفوظة على هذا الجهاز' : 'Session kept on this device',
        description: ar ? 'سيتم حفظها في الحساب عند عودة الاتصال.' : 'It will be saved to your account when the connection is back.',
      });
      return;
    }
    toast({
      type: 'error',
      title: ar ? 'تعذر حفظ جلسة التركيز' : 'Could not save focus session',
      description: error.message,
    });
  }, [toast, lang]);

  const logUntaskedSession = useCallback(async (session, owner) => {
    if (!session || !owner) return;
    const res = await sendFinishedSession('untasked', session, owner);
    if (res?.skipped || !isCurrentOwner(owner)) return;
    if (res?.error) reportUnsavedSession(res.error);
    else loadFocusHistory();
  }, [sendFinishedSession, reportUnsavedSession, loadFocusHistory, isCurrentOwner]);

  // Sends what an earlier attempt could not. Quiet: a failure just waits for the next try.
  const flushingRef = useRef(false);
  const flushPendingSessions = useCallback(async () => {
    const owner = userIdRef.current;
    if (!owner || flushingRef.current) return;
    flushingRef.current = true;
    let saved = 0;
    try {
      for (const { kind, session } of readPendingFocus(owner)) {
        if (userIdRef.current !== owner) break;
        const res = await sendFinishedSession(kind, session, owner);
        if (!isFocusSaveSettled(res)) break; // still offline: no point trying the rest
        if (!res.error) saved += 1;
      }
    } finally {
      flushingRef.current = false;
    }
    if (saved > 0 && userIdRef.current === owner) loadFocusHistory();
  }, [sendFinishedSession, loadFocusHistory]);

  // Once the account's own tasks are loaded, when the connection returns, and regularly.
  useEffect(() => {
    if (!userId || workspacesLoading || dataUserId !== userId) return undefined;
    flushPendingSessions();
    window.addEventListener('online', flushPendingSessions);
    const id = setInterval(flushPendingSessions, PENDING_RETRY_MS);
    return () => {
      window.removeEventListener('online', flushPendingSessions);
      clearInterval(id);
    };
  }, [userId, workspacesLoading, dataUserId, flushPendingSessions]);

  // Take the latest copy written by any tab of the same account before acting on it
  // (localStorage is shared and read synchronously). See adoptExternalFocusState.
  const pullSharedState = useCallback(() => {
    const adopted = adoptExternalFocusState(stateRef.current, readStoredSession());
    if (adopted) {
      stateRef.current = adopted;
      setTimerState(adopted);
    }
    return stateRef.current;
  }, []);

  // Another tab of the same account changed the timer: follow it (no side effects here;
  // the tab that made the change saved it).
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key !== SESSION_KEY || event.newValue == null) return;
      let incoming = null;
      try {
        incoming = JSON.parse(event.newValue);
      } catch {
        return;
      }
      const adopted = adoptExternalFocusState(stateRef.current, incoming);
      if (!adopted) return;
      stateRef.current = adopted;
      setTimerState(adopted);
      setNowMs(Date.now());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const applyTransition = useCallback((nextState) => {
    const now = Date.now();
    const owner = focusStateOwner(stateRef.current);
    const bound = bindFocusOwner(nextState, owner);
    const untasked = endedUntaskedSession(stateRef.current, bound, now);
    stateRef.current = bound;
    if (owner) writeStoredSession(bound);
    setTimerState(bound);
    setNowMs(now);
    if (untasked && owner) logUntaskedSession(untasked, owner);
  }, [logUntaskedSession]);

  const dispatchSideEffects = useCallback(
    async ({ statusTransition, pauseCheckpoint, finalizedFocus, completedSession }, owner) => {
      // Every effect belongs to the account that owned the timer when it happened.
      if (!owner) return;
      if (completedSession) {
        commitSessionStats(completedSession.minutes, owner);
      }

      if (finalizedFocus) {
        const res = await sendFinishedSession('task', finalizedFocus, owner);
        // Owner signed out / switched: it waits for the owner, and a late answer touches nothing.
        if (res?.skipped || !isCurrentOwner(owner)) return;
        if (res?.deleted) {
          // Linked task was deleted while active; unlink cleanly without orphaned records.
          if (stateRef.current.activeTaskId === finalizedFocus.taskId) {
            applyTransition({
              ...stateRef.current,
              activeTaskId: null,
              activeTaskSnapshot: null,
              running: false,
              startedAtMs: null,
              accumulatedPhaseSec: 0,
              checkpointFlushedSec: 0,
              sessionKey: null,
              sessionStartedAt: null,
            });
          }
          return;
        }
        if (res?.error) {
          reportUnsavedSession(res.error);
          return;
        }
        if (res?.recorded || res?.data) loadFocusHistory();
        if (res?.data && stateRef.current.activeTaskId === finalizedFocus.taskId) {
          // If the task auto-completed when remaining duration hit 0, show confirmation notice.
          if (res.data.status === 'done' && finalizedFocus.taskSnapshot?.status !== 'done') {
            toast({
              type: 'success',
              title: lang === 'ar' ? 'اكتملت المهمة!' : 'Task completed!',
              description:
                lang === 'ar'
                  ? `انتهى الوقت المقدر لـ «${res.data.title}» وتم نقلها إلى المكتملة.`
                  : `“${res.data.title}” reached 0 remaining minutes and was marked Completed.`,
            });
          }
        }
        return;
      }

      if (pauseCheckpoint && pauseCheckpoint.deltaSeconds > 0) {
        const res = await persistAsOwner(owner, getSignedInUserId, () => saveFocusCheckpoint(pauseCheckpoint.taskId, pauseCheckpoint.deltaSeconds, {
          ownerUserId: owner,
          sessionKey: pauseCheckpoint.sessionKey,
          flushedTotalSec: pauseCheckpoint.flushedTotalSec,
        }));
        if (res?.skipped || !isCurrentOwner(owner)) return;
        if (res?.error) {
          toast({
            type: 'error',
            title: lang === 'ar' ? 'تعذر حفظ تقدم التركيز' : 'Could not save focus checkpoint',
            description: res.error.message,
          });
        }
      }

      if (statusTransition && statusTransition.status === 'in_progress') {
        const res = await persistAsOwner(owner, getSignedInUserId, () => startTaskFocusSession(statusTransition.taskId, { ownerUserId: owner }));
        if (res?.skipped || !isCurrentOwner(owner)) return;
        if (res?.error) {
          toast({
            type: 'error',
            title: lang === 'ar' ? 'تعذر تحديث حالة المهمة' : 'Could not update task status',
            description: res.error.message,
          });
        }
      }
    },
    [
      commitSessionStats,
      loadFocusHistory,
      sendFinishedSession,
      reportUnsavedSession,
      saveFocusCheckpoint,
      startTaskFocusSession,
      applyTransition,
      isCurrentOwner,
      toast,
      lang,
    ],
  );

  // Applies a pure transition result: new state + its effects, owned by the current owner.
  const runTransition = useCallback((result) => {
    const owner = focusStateOwner(stateRef.current);
    applyTransition(result.state);
    dispatchSideEffects(result, owner);
  }, [applyTransition, dispatchSideEffects]);

  // The signed-in account is known or changed (sign-in, sign-out, switch, other tab).
  // A timer is never carried over to another account: signing out clears it, and a
  // different account gets only its own stored timer (or a fresh one).
  useEffect(() => {
    if (authLoading) return;
    const next = focusStateForAuth({ current: stateRef.current, stored: readStoredSession(), userId, nowMs: Date.now() });
    if (!next.changed) return;
    pendingRestoreRef.current = next.pending;
    stateRef.current = next.state;
    if (next.clearStorage) clearStoredSession();
    else writeStoredSession(next.state, { force: true });
    setTimerState(next.state);
    setNowMs(Date.now());
    setRestoreTick((n) => n + 1);
  }, [authLoading, userId]);

  // Flush a completion recovered on restore, once, after the owner's tasks are loaded.
  useEffect(() => {
    const pending = pendingRestoreRef.current;
    if (!pending || workspacesLoading || dataUserId !== pending.owner) return;
    pendingRestoreRef.current = null;
    if (pending.completedSession || pending.finalizedFocus) dispatchSideEffects(pending, pending.owner);
    if (pending.untaskedSession) logUntaskedSession(pending.untaskedSession, pending.owner);
  }, [restoreTick, workspacesLoading, dataUserId, dispatchSideEffects, logUntaskedSession]);

  // If a linked task is deleted (or manually marked done/cancelled) externally, keep state safe.
  // Only judged against the timer owner's own task list. Focus time already spent is saved
  // first; the database keeps a manual Done / Cancelled as it is.
  useEffect(() => {
    if (workspacesLoading || !timerState.activeTaskId || !userId || dataUserId !== userId) return;
    const found = tasks.find((t) => String(t.id) === timerState.activeTaskId);
    const closed = !found || found.status === 'done' || found.status === 'cancelled';
    if (closed && stateRef.current.running && stateRef.current.phase === 'focus') {
      const result = stopFocusTimer(stateRef.current, Date.now());
      runTransition({ ...result, state: { ...result.state, activeTaskId: null, activeTaskSnapshot: null } });
      return;
    }
    if (!found) {
      applyTransition({
        ...stateRef.current,
        activeTaskId: null,
        activeTaskSnapshot: null,
        running: false,
        startedAtMs: null,
        accumulatedPhaseSec: 0,
        checkpointFlushedSec: 0,
        secondsLeft: stateRef.current.durationSec,
        sessionKey: null,
        sessionStartedAt: null,
      });
    } else if (found.status === 'done' || found.status === 'cancelled') {
      // Preserve manual Done/Cancelled action without reopening or deducting further.
      if (stateRef.current.running) {
        applyTransition({
          ...stateRef.current,
          running: false,
          startedAtMs: null,
          accumulatedPhaseSec: 0,
          checkpointFlushedSec: 0,
          secondsLeft: stateRef.current.durationSec,
          sessionKey: null,
          sessionStartedAt: null,
          activeTaskId: null,
          activeTaskSnapshot: null,
        });
      }
    }
  }, [tasks, workspacesLoading, timerState.activeTaskId, applyTransition, runTransition, userId, dataUserId]);

  // Live 1-second tick while timer is running.
  useEffect(() => {
    if (!timerState.running) return undefined;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [timerState.running]);

  const secondsLeft = useMemo(
    () => (timerState.running ? getPhaseSecondsLeft(timerState, nowMs) : timerState.secondsLeft),
    [timerState, nowMs],
  );

  const liveTaskFocusSeconds = useMemo(
    () => (timerState.running ? getUnsavedCheckpointSeconds(timerState, nowMs) : 0),
    [timerState, nowMs],
  );

  const unfinalizedSessionSeconds = useMemo(
    () => getUnfinalizedSessionSeconds(timerState, nowMs),
    [timerState, nowMs],
  );

  // Handle phase completion when countdown reaches 0.
  useEffect(() => {
    if (!timerState.running || secondsLeft > 0) return;

    // Another tab may already have completed (or paused / stopped) this phase.
    const current = pullSharedState();
    if (!current.running) return;

    const now = Date.now();
    const result = completeFocusPhase(current, now);
    runTransition(result);
    if (soundEnabledRef.current) playGentleChime();

    if (current.phase === 'focus') {
      const mins = result.completedSession?.minutes || Math.max(1, Math.round(current.durationSec / 60));
      toast({
        type: 'success',
        title: lang === 'ar' ? 'اكتملت جلسة التركيز!' : 'Focus session complete!',
        description:
          lang === 'ar'
            ? `أحسنت — تم تسجيل ${mins} د. حان وقت استراحة قصيرة.`
            : `Great work — ${mins}m logged. Time for a short break.`,
      });
    } else {
      toast({
        type: 'info',
        title: lang === 'ar' ? 'انتهت الاستراحة' : 'Break finished',
        description: lang === 'ar' ? 'جاهز لجلسة التركيز التالية.' : 'Ready for your next focus session.',
      });
    }
  }, [timerState.running, secondsLeft, runTransition, pullSharedState, toast, lang]);

  const selectPreset = useCallback(
    (nextPreset, nextCustomMin) => {
      const result = selectFocusPreset(pullSharedState(), nextPreset, nextCustomMin, Date.now());
      runTransition(result);
    },
    [runTransition],
  );

  /** Work on a task never begins before the tasks it waits for are finished. Says which, and returns the error. */
  const refuseWaiting = useCallback((taskId) => {
    const before = taskId ? getOpenPrerequisites(taskId) : [];
    if (!before.length) return null;
    const error = new Error(taskErrorMessage(prerequisitesError(before.map((task) => task.title)), t));
    toast({ type: 'error', title: t('tasks.prerequisites.title'), description: error.message });
    return error;
  }, [getOpenPrerequisites, toast, t]);

  const toggleRunning = useCallback(() => {
    const current = pullSharedState();
    // Pausing is always possible, and so is a break.
    if (!current.running && current.phase === 'focus' && refuseWaiting(current.activeTaskId)) return;
    const result = toggleFocusTimer(current, Date.now());
    runTransition(result);
  }, [runTransition, pullSharedState, refuseWaiting]);

  const pauseTimer = useCallback(() => {
    const current = pullSharedState();
    if (!current.running) return;
    const result = pauseFocusTimer(current, Date.now());
    runTransition(result);
  }, [runTransition]);

  const stopTimer = useCallback(() => {
    const result = stopFocusTimer(pullSharedState(), Date.now());
    runTransition(result);
  }, [runTransition]);

  const resetTimer = useCallback(() => {
    const result = resetFocusTimer(pullSharedState(), Date.now());
    runTransition(result);
  }, [runTransition]);

  const skipPhase = useCallback(() => {
    const result = skipFocusPhase(pullSharedState(), Date.now());
    runTransition(result);
  }, [runTransition]);

  const setActiveTask = useCallback(
    (task) => {
      if (refuseWaiting(task?.id)) return false;
      const result = selectFocusTask(pullSharedState(), task || null, Date.now());
      runTransition(result);
      return true;
    },
    [runTransition, pullSharedState, refuseWaiting],
  );

  /** The waiting timer takes the length its task needs (see timerFit); a length picked by hand stays. */
  const fitTimer = useCallback((fit) => {
    const current = pullSharedState();
    const next = fitFocusTimer(current, fit);
    if (next !== current) applyTransition(next);
  }, [pullSharedState, applyTransition]);

  /** More time on the clock of the session being worked. */
  const extendTimer = useCallback((seconds) => {
    const current = pullSharedState();
    const next = extendFocusTimer(current, seconds);
    if (next !== current) applyTransition(next);
  }, [pullSharedState, applyTransition]);

  const startTaskFocus = useCallback(
    (task, planSession = null) => {
      if (refuseWaiting(task?.id)) return;
      const result = startFocusForTask(pullSharedState(), task || null, Date.now(), planSession);
      runTransition(result);
    },
    [runTransition, pullSharedState, refuseWaiting],
  );

  // Work of this account: saved rows, and what still waits on this device to be sent.
  const allWork = useCallback((rows) => {
    const uid = userIdRef.current;
    const saved = new Set((rows || []).map((s) => s.client_session_key));
    const waiting = readPendingFocus(uid)
      .filter(({ kind, session }) => kind === 'task' && !saved.has(session.clientSessionKey))
      .map(({ session }) => ({
        user_id: uid,
        waiting: true,
        task_id: session.taskId,
        preset: session.preset,
        elapsed_seconds: session.sessionElapsedSeconds,
        client_session_key: session.clientSessionKey,
        started_at: session.startedAt,
        ended_at: session.endedAt,
      }));
    return [...(rows || []), ...waiting];
  }, []);

  /** Ends the timer if it is on this session, saves it, and returns all saved work, fresh from the database. */
  const settleTaskWork = useCallback(async (taskId, sessionId) => {
    const state = pullSharedState();
    const owner = focusStateOwner(state);
    if (owner && state.phase === 'focus' && state.activeTaskId === String(taskId) && state.sessionKey
      && (sessionOfKey(state.sessionKey) ?? sessionId) === sessionId) {
      const result = stopFocusTimer(state, Date.now());
      applyTransition(result.state);
      await dispatchSideEffects(result, owner);
    }
    const rows = await loadFocusHistory();
    return rows ? allWork(rows) : null;
  }, [pullSharedState, applyTransition, dispatchSideEffects, loadFocusHistory, allWork]);

  /** Saves time typed by hand. It takes the same way as the timer: once, and later if offline. */
  const recordManualWork = useCallback(async ({ task, seconds, key, reason }) => {
    const owner = userIdRef.current;
    if (!owner) return { error: new Error('Not signed in') };
    const refused = refuseWaiting(task.id);
    if (refused) return { error: refused, refused: true };
    const endedAt = new Date();
    const res = await sendFinishedSession('task', {
      taskId: String(task.id),
      workspaceId: task.workspace_id || null,
      preset: MANUAL_PRESET,
      plannedSeconds: seconds,
      sessionElapsedSeconds: seconds,
      unsavedFocusSeconds: seconds,
      checkpointSeconds: 0,
      endedReason: reason,
      clientSessionKey: key,
      startedAt: new Date(endedAt - seconds * 1000).toISOString(),
      endedAt: endedAt.toISOString(),
      taskSnapshot: null,
    }, owner);
    await loadFocusHistory();
    return res || { error: null };
  }, [sendFinishedSession, loadFocusHistory, refuseWaiting]);

  // Called before signing out on purpose: the running session is stopped and saved for
  // its owner while still signed in (Stop semantics). The timer is detached first, so
  // nothing can continue it; if saving does not finish within a few seconds, sign-out
  // goes ahead and the session waits on this device for the owner's next sign-in.
  const prepareSignOut = useCallback(async () => {
    const prev = pullSharedState();
    const owner = focusStateOwner(prev);
    const cleared = createInitialFocusState();
    pendingRestoreRef.current = null;
    stateRef.current = cleared;
    clearStoredSession();
    setTimerState(cleared);
    setNowMs(Date.now());
    // Result for the caller: was there a session, and did it reach the database?
    if (!owner || !prev.sessionKey) return { hadSession: false, saved: true };
    const now = Date.now();
    const result = stopFocusTimer(prev, now);
    const untasked = endedUntaskedSession(prev, result.state, now);
    // Same writes as dispatchSideEffects / logUntaskedSession, but their outcome is
    // returned: the timer is already detached, so no toast could be shown from there.
    const ok = (res) => Boolean(res) && !res.skipped && !res.error;
    const saves = [];
    if (result.finalizedFocus) {
      saves.push(
        sendFinishedSession('task', result.finalizedFocus, owner)
          .then((res) => ok(res) || Boolean(res?.deleted)), // a deleted task has nothing left to save
      );
    }
    if (untasked) {
      saves.push(sendFinishedSession('untasked', untasked, owner).then(ok));
    }
    if (saves.length === 0) return { hadSession: true, saved: true };
    const work = Promise.all(saves).then((all) => all.every(Boolean)).catch(() => false);
    const timedOut = new Promise((resolve) => setTimeout(() => resolve(false), 4000));
    const saved = await Promise.race([work, timedOut]);
    return { hadSession: true, saved };
  }, [sendFinishedSession, pullSharedState]);

  const setSessionGoal = useCallback(
    (goal) => {
      const nextVal = typeof goal === 'function' ? goal(stateRef.current.sessionGoal) : String(goal || '');
      applyTransition({ ...stateRef.current, sessionGoal: nextVal });
    },
    [applyTransition],
  );

  const activeTask = useMemo(() => {
    if (!timerState.activeTaskId) return null;
    return (
      tasks.find((t) => String(t.id) === timerState.activeTaskId) ||
      timerState.activeTaskSnapshot ||
      null
    );
  }, [timerState.activeTaskId, timerState.activeTaskSnapshot, tasks]);

  // Today's Focus Time = the user's own recorded sessions for the local day (all
  // finalized focus time: completed, stopped, skipped). Falls back to this device's
  // per-user counter only while the records cannot be read.
  const todayKey = localDayKey(new Date(nowMs));
  const stats = useMemo(() => {
    if (!focusHistory) return localStats.date === todayKey ? localStats : { date: todayKey, sessions: 0, minutes: 0 };
    const totals = focusTotalsForDay(focusHistory, userId, new Date(`${todayKey}T12:00:00`));
    return { date: todayKey, sessions: totals.sessions, minutes: totals.minutes, source: 'sessions' };
  }, [focusHistory, localStats, todayKey, userId]);

  const value = useMemo(
    () => ({
      preset: timerState.preset,
      sessionKey: timerState.sessionKey,
      phase: timerState.phase,
      customMinutes: timerState.customMinutes,
      durationSec: timerState.durationSec,
      secondsLeft,
      running: timerState.running,
      liveTaskFocusSeconds,
      unfinalizedSessionSeconds,
      activeTask,
      sessionGoal: timerState.sessionGoal,
      stats,
      focusHistory,
      timerIdle: isTimerIdle(timerState),
      usualSeconds: usualFocusSeconds(timerState),
      planSessionId: timerState.phase === 'focus' ? sessionOfKey(timerState.sessionKey) : null,
      sessionStartedAt: timerState.sessionStartedAt,
      workHistory,
      loadFocusHistory,
      allWork,
      savingWork,
      settleTaskWork,
      recordManualWork,
      refuseWaiting,
      selectPreset,
      toggleRunning,
      pauseTimer,
      stopTimer,
      resetTimer,
      reset: resetTimer,
      skipPhase,
      setActiveTask,
      fitTimer,
      extendTimer,
      setSessionGoal,
      startTaskFocus,
      prepareSignOut,
    }),
    [
      timerState,
      secondsLeft,
      liveTaskFocusSeconds,
      unfinalizedSessionSeconds,
      activeTask,
      stats,
      focusHistory,
      workHistory,
      loadFocusHistory,
      allWork,
      savingWork,
      settleTaskWork,
      recordManualWork,
      refuseWaiting,
      selectPreset,
      toggleRunning,
      pauseTimer,
      stopTimer,
      resetTimer,
      skipPhase,
      setActiveTask,
      fitTimer,
      extendTimer,
      setSessionGoal,
      startTaskFocus,
      prepareSignOut,
    ],
  );

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export function useFocus() {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error('useFocus must be used inside <FocusProvider>');
  return ctx;
}
