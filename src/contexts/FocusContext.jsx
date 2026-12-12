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
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from './ToastContext';
import { useWorkspaces } from './WorkspaceContext';
import { useT } from './LanguageContext';
import {
  FOCUS_PRESETS,
  completeFocusPhase,
  getPhaseSecondsLeft,
  getUnfinalizedSessionSeconds,
  getUnsavedCheckpointSeconds,
  pauseFocusTimer,
  resetFocusTimer,
  restoreFocusState,
  selectFocusPreset,
  selectFocusTask,
  skipFocusPhase,
  startFocusForTask,
  stopFocusTimer,
  toggleFocusTimer,
} from '../features/focus/focusTracking';

export { FOCUS_PRESETS };

const FocusContext = createContext(null);
const STATS_KEY = 'ms-focus-stats';
const SESSION_KEY = 'ms-focus-session';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function readTodayStats() {
  const today = todayIso();
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.date === today) {
        return { date: today, sessions: parsed.sessions || 0, minutes: parsed.minutes || 0 };
      }
    }
  } catch {}
  return { date: today, sessions: 0, minutes: 0 };
}

function writeTodayStats(next) {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(next));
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

function writeStoredSession(state) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(state));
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
  } = useWorkspaces();
  const { lang } = useT();

  const initialRestoreRef = useRef(null);
  if (!initialRestoreRef.current) {
    initialRestoreRef.current = restoreFocusState(readStoredSession(), Date.now());
    writeStoredSession(initialRestoreRef.current.state);
  }

  const [timerState, setTimerState] = useState(() => initialRestoreRef.current.state);
  const stateRef = useRef(timerState);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [stats, setStats] = useState(readTodayStats);
  const soundEnabledRef = useRef(true);
  const handledInitialFlushRef = useRef(false);

  const commitSessionStats = useCallback((completedMinutes) => {
    const mins = Math.max(1, Math.round(Number(completedMinutes) || 0));
    setStats((prev) => {
      const today = todayIso();
      const base = prev.date === today ? prev : { date: today, sessions: 0, minutes: 0 };
      const next = { date: today, sessions: base.sessions + 1, minutes: base.minutes + mins };
      writeTodayStats(next);
      return next;
    });
  }, []);

  const applyTransition = useCallback((nextState) => {
    stateRef.current = nextState;
    writeStoredSession(nextState);
    setTimerState(nextState);
    setNowMs(Date.now());
  }, []);

  const dispatchSideEffects = useCallback(
    async ({ statusTransition, pauseCheckpoint, finalizedFocus, completedSession }) => {
      if (completedSession) {
        commitSessionStats(completedSession.minutes);
      }

      if (finalizedFocus) {
        const res = await finalizeFocusSession(finalizedFocus);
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
          toast({
            type: 'error',
            title: lang === 'ar' ? 'تعذر حفظ جلسة التركيز' : 'Could not save focus session',
            description: res.error.message,
          });
          return;
        }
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
        const res = await saveFocusCheckpoint(pauseCheckpoint.taskId, pauseCheckpoint.deltaSeconds);
        if (res?.error) {
          toast({
            type: 'error',
            title: lang === 'ar' ? 'تعذر حفظ تقدم التركيز' : 'Could not save focus checkpoint',
            description: res.error.message,
          });
        }
      }

      if (statusTransition && statusTransition.status === 'in_progress') {
        const res = await startTaskFocusSession(statusTransition.taskId);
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
      finalizeFocusSession,
      saveFocusCheckpoint,
      startTaskFocusSession,
      applyTransition,
      toast,
      lang,
    ],
  );

  // Flush any session completion recovered from refresh once.
  useEffect(() => {
    if (handledInitialFlushRef.current || workspacesLoading) return;
    handledInitialFlushRef.current = true;
    const initial = initialRestoreRef.current;
    if (initial.completedSession || initial.finalizedFocus) {
      dispatchSideEffects(initial);
    }
  }, [workspacesLoading, dispatchSideEffects]);

  // If a linked task is deleted (or manually marked done/cancelled) externally, keep state safe.
  useEffect(() => {
    if (workspacesLoading || !timerState.activeTaskId) return;
    const found = tasks.find((t) => String(t.id) === timerState.activeTaskId);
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
  }, [tasks, workspacesLoading, timerState.activeTaskId, applyTransition]);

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

    const current = stateRef.current;
    if (!current.running) return;

    const now = Date.now();
    const result = completeFocusPhase(current, now);
    applyTransition(result.state);
    if (soundEnabledRef.current) playGentleChime();

    dispatchSideEffects(result);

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
  }, [timerState.running, secondsLeft, applyTransition, dispatchSideEffects, toast, lang]);

  const selectPreset = useCallback(
    (nextPreset, nextCustomMin) => {
      const result = selectFocusPreset(stateRef.current, nextPreset, nextCustomMin, Date.now());
      applyTransition(result.state);
      dispatchSideEffects(result);
    },
    [applyTransition, dispatchSideEffects],
  );

  const toggleRunning = useCallback(() => {
    const result = toggleFocusTimer(stateRef.current, Date.now());
    applyTransition(result.state);
    dispatchSideEffects(result);
  }, [applyTransition, dispatchSideEffects]);

  const pauseTimer = useCallback(() => {
    if (!stateRef.current.running) return;
    const result = pauseFocusTimer(stateRef.current, Date.now());
    applyTransition(result.state);
    dispatchSideEffects(result);
  }, [applyTransition, dispatchSideEffects]);

  const stopTimer = useCallback(() => {
    const result = stopFocusTimer(stateRef.current, Date.now());
    applyTransition(result.state);
    dispatchSideEffects(result);
  }, [applyTransition, dispatchSideEffects]);

  const resetTimer = useCallback(() => {
    const result = resetFocusTimer(stateRef.current, Date.now());
    applyTransition(result.state);
    dispatchSideEffects(result);
  }, [applyTransition, dispatchSideEffects]);

  const skipPhase = useCallback(() => {
    const result = skipFocusPhase(stateRef.current, Date.now());
    applyTransition(result.state);
    dispatchSideEffects(result);
  }, [applyTransition, dispatchSideEffects]);

  const setActiveTask = useCallback(
    (task) => {
      const result = selectFocusTask(stateRef.current, task || null, Date.now());
      applyTransition(result.state);
      dispatchSideEffects(result);
    },
    [applyTransition, dispatchSideEffects],
  );

  const startTaskFocus = useCallback(
    (task) => {
      const result = startFocusForTask(stateRef.current, task || null, Date.now());
      applyTransition(result.state);
      dispatchSideEffects(result);
    },
    [applyTransition, dispatchSideEffects],
  );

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
      selectPreset,
      toggleRunning,
      pauseTimer,
      stopTimer,
      resetTimer,
      reset: resetTimer,
      skipPhase,
      setActiveTask,
      setSessionGoal,
      startTaskFocus,
    }),
    [
      timerState.preset,
      timerState.sessionKey,
      timerState.phase,
      timerState.customMinutes,
      timerState.durationSec,
      timerState.running,
      timerState.sessionGoal,
      secondsLeft,
      liveTaskFocusSeconds,
      unfinalizedSessionSeconds,
      activeTask,
      stats,
      selectPreset,
      toggleRunning,
      pauseTimer,
      stopTimer,
      resetTimer,
      skipPhase,
      setActiveTask,
      setSessionGoal,
      startTaskFocus,
    ],
  );

  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export function useFocus() {
  const ctx = useContext(FocusContext);
  if (!ctx) throw new Error('useFocus must be used inside <FocusProvider>');
  return ctx;
}
