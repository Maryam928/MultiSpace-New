/**
 * MultiSpace · Focus & Timer Context
 * -----------------------------------
 * Global Pomodoro / Deep-Work timer that keeps ticking across route changes.
 * Tracks today's completed focus sessions and minutes in localStorage.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from './ToastContext';

const FocusContext = createContext(null);
const STATS_KEY = 'ms-focus-stats';

export const FOCUS_PRESETS = {
  pomodoro: { id: 'pomodoro', focusMin: 25, breakMin: 5 },
  deep:     { id: 'deep',     focusMin: 50, breakMin: 10 },
  sprint:   { id: 'sprint',   focusMin: 15, breakMin: 3 },
};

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
  const [preset, setPresetState] = useState('pomodoro');
  const [phase, setPhase] = useState('focus'); // 'focus' | 'break'
  const [customMinutes, setCustomMinutes] = useState(25);
  const [durationSec, setDurationSec] = useState(25 * 60);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [activeTask, setActiveTask] = useState(null);
  const [sessionGoal, setSessionGoal] = useState('');
  const [stats, setStats] = useState(readTodayStats);
  const soundEnabledRef = useRef(true);

  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  // Handle session completion when secondsLeft reaches 0
  useEffect(() => {
    if (secondsLeft !== 0 || !running) return;
    setRunning(false);
    if (soundEnabledRef.current) playGentleChime();

    if (phase === 'focus') {
      const completedMin = Math.max(1, Math.round(durationSec / 60));
      setStats((prev) => {
        const today = todayIso();
        const base = prev.date === today ? prev : { date: today, sessions: 0, minutes: 0 };
        const next = { date: today, sessions: base.sessions + 1, minutes: base.minutes + completedMin };
        try { localStorage.setItem(STATS_KEY, JSON.stringify(next)); } catch {}
        return next;
      });
      toast({
        type: 'success',
        title: 'Focus session complete!',
        description: `Great work — ${completedMin}m logged. Time for a short break.`,
      });
      const breakMin = FOCUS_PRESETS[preset]?.breakMin || 5;
      setPhase('break');
      setDurationSec(breakMin * 60);
      setSecondsLeft(breakMin * 60);
    } else {
      toast({
        type: 'info',
        title: 'Break finished',
        description: 'Ready for your next focus session.',
      });
      const focusMin = preset === 'custom' ? customMinutes : (FOCUS_PRESETS[preset]?.focusMin || 25);
      setPhase('focus');
      setDurationSec(focusMin * 60);
      setSecondsLeft(focusMin * 60);
    }
  }, [secondsLeft, running, phase, durationSec, preset, customMinutes, toast]);

  const selectPreset = useCallback((nextPreset, nextCustomMin) => {
    setRunning(false);
    setPhase('focus');
    setPresetState(nextPreset);
    const mins = nextPreset === 'custom'
      ? Math.max(1, Math.min(180, Number(nextCustomMin) || customMinutes))
      : (FOCUS_PRESETS[nextPreset]?.focusMin || 25);
    if (nextPreset === 'custom' && nextCustomMin) setCustomMinutes(mins);
    setDurationSec(mins * 60);
    setSecondsLeft(mins * 60);
  }, [customMinutes]);

  const toggleRunning = useCallback(() => setRunning((r) => !r), []);

  const resetTimer = useCallback(() => {
    setRunning(false);
    setSecondsLeft(durationSec);
  }, [durationSec]);

  const skipPhase = useCallback(() => {
    setRunning(false);
    if (phase === 'focus') {
      const breakMin = FOCUS_PRESETS[preset]?.breakMin || 5;
      setPhase('break');
      setDurationSec(breakMin * 60);
      setSecondsLeft(breakMin * 60);
    } else {
      const focusMin = preset === 'custom' ? customMinutes : (FOCUS_PRESETS[preset]?.focusMin || 25);
      setPhase('focus');
      setDurationSec(focusMin * 60);
      setSecondsLeft(focusMin * 60);
    }
  }, [phase, preset, customMinutes]);

  const startTaskFocus = useCallback((task) => {
    setActiveTask(task || null);
    setPhase('focus');
    const focusMin = preset === 'custom' ? customMinutes : (FOCUS_PRESETS[preset]?.focusMin || 25);
    setDurationSec(focusMin * 60);
    setSecondsLeft(focusMin * 60);
    setRunning(true);
  }, [preset, customMinutes]);

  const value = useMemo(
    () => ({
      preset,
      phase,
      customMinutes,
      durationSec,
      secondsLeft,
      running,
      activeTask,
      sessionGoal,
      stats,
      selectPreset,
      toggleRunning,
      resetTimer,
      skipPhase,
      setActiveTask,
      setSessionGoal,
      startTaskFocus,
    }),
    [
      preset,
      phase,
      customMinutes,
      durationSec,
      secondsLeft,
      running,
      activeTask,
      sessionGoal,
      stats,
      selectPreset,
      toggleRunning,
      resetTimer,
      skipPhase,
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
