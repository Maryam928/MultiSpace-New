/**
 * Pure Focus Timer & Task Lifecycle State Engine
 * ----------------------------------------------
 * Manages Focus Timer phases, Start / Pause / Resume / Stop / Skip / Reset /
 * Task Switching / Refresh Recovery, and produces deterministic pause
 * checkpoints and atomic finalization payloads without side effects.
 */

import { sessionTimerKey } from '../../lib/planning/sessions.js';

export const FOCUS_PRESETS = {
  pomodoro: { id: 'pomodoro', focusMin: 25, breakMin: 5 },
  deep:     { id: 'deep',     focusMin: 50, breakMin: 10 },
  sprint:   { id: 'sprint',   focusMin: 15, breakMin: 3 },
};

export function createSessionKey(nowMs = Date.now()) {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `fs_${globalThis.crypto.randomUUID()}`;
  }
  return `fs_${nowMs}_${Math.random().toString(36).slice(2, 10)}`;
}

export function clampCustomMinutes(value, fallback = 25) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(1, Math.min(180, Math.round(num)));
}

export function getPresetDurationSeconds(preset, phase, customMinutes = 25) {
  if (phase === 'break') {
    return (FOCUS_PRESETS[preset]?.breakMin || 5) * 60;
  }
  const focusMin =
    preset === 'custom'
      ? clampCustomMinutes(customMinutes, 25)
      : (FOCUS_PRESETS[preset]?.focusMin || 25);
  return focusMin * 60;
}

/**
 * Extracts a minimal immutable snapshot of a task for persistence across refreshes.
 */
export function buildTaskSnapshot(task) {
  if (!task || task.id === undefined || task.id === null) return null;
  const est = Math.max(0, Math.round(Number(task.estimated_minutes) || 0));
  const orig =
    task.original_estimated_minutes !== undefined && task.original_estimated_minutes !== null
      ? Math.max(0, Math.round(Number(task.original_estimated_minutes) || 0))
      : est;
  return {
    id: String(task.id),
    title: task.title || 'Task',
    workspace_id: task.workspace_id || null,
    priority: Number(task.priority) || 3,
    estimated_minutes: est,
    original_estimated_minutes: orig,
    focus_seconds: Math.max(0, Math.round(Number(task.focus_seconds) || 0)),
    status: task.status === 'canceled' ? 'cancelled' : (task.status || 'todo'),
  };
}

export function createInitialFocusState(overrides = {}) {
  const preset = overrides.preset || 'pomodoro';
  const customMinutes = clampCustomMinutes(overrides.customMinutes, 25);
  const phase = overrides.phase === 'break' ? 'break' : 'focus';
  const durationSec =
    Number.isFinite(Number(overrides.durationSec)) && Number(overrides.durationSec) > 0
      ? Math.round(Number(overrides.durationSec))
      : getPresetDurationSeconds(preset, phase, customMinutes);

  return {
    preset,
    phase,
    customMinutes,
    durationSec,
    secondsLeft:
      Number.isFinite(Number(overrides.secondsLeft)) && Number(overrides.secondsLeft) >= 0
        ? Math.min(durationSec, Math.round(Number(overrides.secondsLeft)))
        : durationSec,
    running: Boolean(overrides.running),
    startedAtMs: overrides.startedAtMs ?? null,
    accumulatedPhaseSec: Math.max(0, Math.round(Number(overrides.accumulatedPhaseSec) || 0)),
    checkpointFlushedSec: Math.max(
      0,
      Math.round(Number(overrides.checkpointFlushedSec ?? overrides.flushedTaskSec) || 0),
    ),
    sessionKey: overrides.sessionKey || null,
    sessionStartedAt: overrides.sessionStartedAt || null,
    activeTaskId: overrides.activeTaskId ? String(overrides.activeTaskId) : null,
    activeTaskSnapshot: overrides.activeTaskSnapshot || null,
    planPreset: overrides.planPreset || null,
    // The schedule session the next start belongs to, and whether this length was picked by hand.
    planSessionId: overrides.planSessionId || null,
    chosenLength: Boolean(overrides.chosenLength),
    sessionGoal: typeof overrides.sessionGoal === 'string' ? overrides.sessionGoal : '',
  };
}

/**
 * The timer choices to go back to after a session of the schedule, which uses its own
 * length. Empty when the timer wasn't started from the schedule.
 */
function ownPreset(state) {
  return state.planPreset ? { ...state.planPreset, planPreset: null, planSessionId: null } : {};
}

/**
 * Total elapsed seconds in the current timer phase (excluding paused gaps).
 */
export function getPhaseElapsedSeconds(state, nowMs = Date.now()) {
  if (!state) return 0;
  const durationSec = Math.max(0, Number(state.durationSec) || 0);
  const base = Math.max(0, Number(state.accumulatedPhaseSec) || 0);

  if (!state.running || state.startedAtMs === null || state.startedAtMs === undefined) {
    return Math.min(durationSec, base);
  }

  const slice = Math.max(0, Math.floor((nowMs - state.startedAtMs) / 1000));
  return Math.min(durationSec, base + slice);
}

/**
 * Remaining seconds on the countdown clock at `nowMs`.
 */
export function getPhaseSecondsLeft(state, nowMs = Date.now()) {
  if (!state) return 0;
  const durationSec = Math.max(0, Number(state.durationSec) || 0);
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  return Math.max(0, durationSec - elapsed);
}

/**
 * Active unsaved focus seconds since the last pause checkpoint.
 * Always 0 during break phases or when no task is linked.
 */
export function getUnsavedCheckpointSeconds(state, nowMs = Date.now()) {
  if (!state || state.phase !== 'focus' || !state.activeTaskId) return 0;
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const checkpointed = Math.max(0, Number(state.checkpointFlushedSec) || 0);
  return Math.max(0, elapsed - checkpointed);
}

/**
 * Total elapsed seconds in the current unfinalized focus session (for live UI display).
 */
export function getUnfinalizedSessionSeconds(state, nowMs = Date.now()) {
  if (!state || state.phase !== 'focus' || !state.activeTaskId) return 0;
  return getPhaseElapsedSeconds(state, nowMs);
}

/**
 * When the work of this session ended: now, unless its countdown reached 00:00 before that.
 * A session that ran out while the page was closed ended then, not when the page was
 * opened again (that may be another day).
 */
function sessionEndMs(state, nowMs) {
  if (!state.running || state.startedAtMs === null || state.startedAtMs === undefined) return nowMs;
  const remaining = Math.max(0, (Number(state.durationSec) || 0) - (Number(state.accumulatedPhaseSec) || 0));
  return Math.min(nowMs, state.startedAtMs + remaining * 1000);
}

/**
 * A focus session with no linked task ended between `prev` and `next` (Stop, Reset,
 * Skip, natural completion or a preset change all clear the session key). Returns the
 * row to log in `focus_sessions` (task_id = null), or null. It reuses the session's own
 * key, so a refresh or a second tab cannot log it twice. Task-linked sessions are
 * logged by `buildFinalizedFocusPayload` and are never returned here.
 */
export function endedUntaskedSession(prev, next, nowMs = Date.now()) {
  if (!prev || prev.phase !== 'focus' || prev.activeTaskId || !prev.sessionKey) return null;
  if (next && next.sessionKey === prev.sessionKey) return null; // paused or still running
  const elapsed = getPhaseElapsedSeconds(prev, nowMs);
  if (elapsed <= 0) return null;
  // A skipped session goes to the break too, but only the time really worked counts.
  const completed = Boolean(next && next.phase === 'break') && elapsed >= (Number(prev.durationSec) || 0);
  const endMs = sessionEndMs(prev, nowMs);
  return {
    clientSessionKey: prev.sessionKey,
    preset: prev.preset,
    plannedSeconds: Math.max(0, Number(prev.durationSec) || 0),
    elapsedSeconds: elapsed,
    endedReason: completed ? 'completed' : 'stopped',
    startedAt: prev.sessionStartedAt || new Date(Math.max(0, endMs - elapsed * 1000)).toISOString(),
    endedAt: new Date(endMs).toISOString(),
  };
}

function buildFinalizedFocusPayload(state, endedReason, elapsedSeconds, nowMs) {
  if (!state || state.phase !== 'focus' || !state.activeTaskId) return null;
  const elapsed = Math.max(0, Math.round(Number(elapsedSeconds) || 0));
  const checkpointed = Math.max(0, Math.round(Number(state.checkpointFlushedSec) || 0));
  const hasSessionWork =
    elapsed > 0 || state.running || Boolean(state.sessionKey) || checkpointed > 0;
  if (!hasSessionWork) return null;
  const endMs = sessionEndMs(state, nowMs);

  return {
    taskId: state.activeTaskId,
    workspaceId: state.activeTaskSnapshot?.workspace_id || null,
    preset: state.preset,
    plannedSeconds: Math.max(0, Number(state.durationSec) || 0),
    sessionElapsedSeconds: elapsed,
    unsavedFocusSeconds: Math.max(0, elapsed - checkpointed),
    checkpointSeconds: checkpointed,
    endedReason,
    clientSessionKey: state.sessionKey || createSessionKey(nowMs),
    startedAt: state.sessionStartedAt || new Date(Math.max(0, endMs - elapsed * 1000)).toISOString(),
    endedAt: new Date(endMs).toISOString(),
    taskSnapshot: state.activeTaskSnapshot,
  };
}

function newSessionKey(state, nowMs) {
  const key = createSessionKey(nowMs);
  return state.activeTaskId && state.planSessionId ? sessionTimerKey(state.planSessionId, key) : key;
}

/** The length this person works for when the task asks for none. */
export function usualFocusSeconds(state) {
  const own = { ...state, ...ownPreset(state) };
  return getPresetDurationSeconds(own.preset, 'focus', own.customMinutes);
}

/** Nothing started yet (or everything saved): the length may still follow the task. */
export function isTimerIdle(state) {
  return state.phase === 'focus' && !state.running && !state.sessionKey && !state.accumulatedPhaseSec;
}

/**
 * Sets the waiting timer to the length its task needs; `fit` null means the person's usual
 * length. A length picked by hand stays. Returns the same state when nothing changes.
 * @param {{ seconds: number, sessionId: string|null }|null} fit  see timerFit
 */
export function fitFocusTimer(state, fit) {
  if (!isTimerIdle(state) || (state.chosenLength && state.activeTaskId)) return state;
  const own = { ...state, ...ownPreset(state) };
  if (!fit) {
    if (!state.planPreset && !state.planSessionId) return state;
    const seconds = getPresetDurationSeconds(own.preset, 'focus', own.customMinutes);
    return { ...own, planSessionId: null, durationSec: seconds, secondsLeft: seconds };
  }
  const seconds = Math.max(1, Math.round(fit.seconds));
  if (state.planPreset && state.durationSec === seconds && state.planSessionId === (fit.sessionId || null)) return state;
  return {
    ...own,
    preset: 'custom',
    customMinutes: clampCustomMinutes(seconds / 60),
    planPreset: { preset: own.preset, customMinutes: own.customMinutes },
    planSessionId: fit.sessionId || null,
    durationSec: seconds,
    secondsLeft: seconds,
  };
}

/** More time on the clock of a focus session that is running or paused. */
export function extendFocusTimer(state, seconds) {
  const more = Math.max(0, Math.round(Number(seconds) || 0));
  if (!more || state.phase !== 'focus' || !state.sessionKey) return state;
  return { ...state, durationSec: state.durationSec + more, secondsLeft: state.secondsLeft + more };
}

/**
 * Starts or resumes the timer. When starting or resuming a focus phase linked to
 * a To Do task, transitions status -> 'in_progress' without changing estimates.
 */
export function startFocusTimer(state, nowMs = Date.now()) {
  if (state.running) {
    return { state, statusTransition: null, pauseCheckpoint: null, finalizedFocus: null, completedSession: null };
  }

  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const secondsLeft = Math.max(0, state.durationSec - elapsed);
  if (secondsLeft === 0) {
    return { state, statusTransition: null, pauseCheckpoint: null, finalizedFocus: null, completedSession: null };
  }

  const isFocusWithTask = state.phase === 'focus' && Boolean(state.activeTaskId);
  const startsFocusSession = state.phase === 'focus';
  const sessionKey = startsFocusSession ? (state.sessionKey || newSessionKey(state, nowMs)) : state.sessionKey;
  const sessionStartedAt = startsFocusSession
    ? (state.sessionStartedAt || new Date(nowMs).toISOString())
    : state.sessionStartedAt;

  return {
    state: {
      ...state,
      running: true,
      startedAtMs: nowMs,
      accumulatedPhaseSec: elapsed,
      secondsLeft,
      sessionKey,
      sessionStartedAt,
    },
    statusTransition: isFocusWithTask
      ? { taskId: state.activeTaskId, status: 'in_progress' }
      : null,
    pauseCheckpoint: null,
    finalizedFocus: null,
    completedSession: null,
  };
}

/**
 * Pauses the timer: saves a pause checkpoint to `focus_seconds`, keeps the task
 * status as 'in_progress', and does NOT deduct from `estimated_minutes` yet.
 */
export function pauseFocusTimer(state, nowMs = Date.now()) {
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const unsaved = getUnsavedCheckpointSeconds(state, nowMs);
  const isFocusWithTask = state.phase === 'focus' && Boolean(state.activeTaskId);
  const nextCheckpoint = isFocusWithTask ? elapsed : state.checkpointFlushedSec;

  return {
    state: {
      ...state,
      running: false,
      startedAtMs: null,
      accumulatedPhaseSec: elapsed,
      secondsLeft: Math.max(0, state.durationSec - elapsed),
      checkpointFlushedSec: nextCheckpoint,
    },
    statusTransition: null,
    pauseCheckpoint:
      isFocusWithTask && unsaved > 0
        ? {
            taskId: state.activeTaskId,
            deltaSeconds: unsaved,
            // Total of this session saved after this checkpoint (lets the server
            // count each interval once, whichever tab reports it).
            flushedTotalSec: nextCheckpoint,
            sessionKey: state.sessionKey,
            taskSnapshot: state.activeTaskSnapshot,
          }
        : null,
    finalizedFocus: null,
    completedSession: null,
  };
}

export function toggleFocusTimer(state, nowMs = Date.now()) {
  return state.running ? pauseFocusTimer(state, nowMs) : startFocusTimer(state, nowMs);
}

/**
 * Explicit Stop: finalizes the current focus session, deducts actual elapsed time
 * from `estimated_minutes`, updates status ('todo' or 'done'), and resets countdown
 * back to the preset focus duration. Does not alter tasks during break phase.
 */
export function stopFocusTimer(state, nowMs = Date.now()) {
  const own = { ...state, ...ownPreset(state) };
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const finalizedFocus = buildFinalizedFocusPayload(state, 'stopped', elapsed, nowMs);
  const focusSec = getPresetDurationSeconds(own.preset, 'focus', own.customMinutes);

  return {
    state: {
      ...own,
      phase: 'focus',
      durationSec: focusSec,
      secondsLeft: focusSec,
      running: false,
      startedAtMs: null,
      accumulatedPhaseSec: 0,
      checkpointFlushedSec: 0,
      sessionKey: null,
      sessionStartedAt: null,
    },
    statusTransition: null,
    pauseCheckpoint: null,
    finalizedFocus,
    completedSession: null,
  };
}

/**
 * Resets the timer session:
 * - Never erases previously recorded focus time or restores deducted duration.
 * - If used during an active/in-progress focus phase, finalizes the actual elapsed
 *   focus time and applies remaining-duration/status rules ('todo' or 'done').
 */
export function resetFocusTimer(state, nowMs = Date.now()) {
  const own = { ...state, ...ownPreset(state) };
  const durationSec = state.planPreset ? getPresetDurationSeconds(own.preset, 'focus', own.customMinutes) : state.durationSec;
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const finalizedFocus = buildFinalizedFocusPayload(state, 'reset', elapsed, nowMs);

  return {
    state: {
      ...own,
      running: false,
      startedAtMs: null,
      accumulatedPhaseSec: 0,
      checkpointFlushedSec: 0,
      durationSec,
      secondsLeft: durationSec,
      sessionKey: null,
      sessionStartedAt: null,
    },
    statusTransition: null,
    pauseCheckpoint: null,
    finalizedFocus,
    completedSession: null,
  };
}

/**
 * Completes the current phase naturally (timer hits 00:00):
 * - Focus phase: finalizes elapsed focus work, deducts `estimated_minutes`, updates
 *   status ('todo' if remaining > 0 else 'done'), and advances to break phase.
 * - Break phase: never modifies task time or status, returns to focus phase.
 */
export function completeFocusPhase(state, nowMs = Date.now()) {
  const own = { ...state, ...ownPreset(state) };
  if (state.phase === 'focus') {
    const completedMin = Math.max(1, Math.round(state.durationSec / 60));
    const finalizedFocus = buildFinalizedFocusPayload(state, 'completed', state.durationSec, nowMs);
    const breakSec = getPresetDurationSeconds(own.preset, 'break', own.customMinutes);

    return {
      state: {
        ...own,
        phase: 'break',
        durationSec: breakSec,
        secondsLeft: breakSec,
        running: false,
        startedAtMs: null,
        accumulatedPhaseSec: 0,
        checkpointFlushedSec: 0,
        sessionKey: null,
        sessionStartedAt: null,
      },
      statusTransition: null,
      pauseCheckpoint: null,
      finalizedFocus,
      completedSession: { minutes: completedMin },
    };
  }

  const focusSec = getPresetDurationSeconds(state.preset, 'focus', state.customMinutes);
  return {
    state: {
      ...state,
      phase: 'focus',
      durationSec: focusSec,
      secondsLeft: focusSec,
      running: false,
      startedAtMs: null,
      accumulatedPhaseSec: 0,
      checkpointFlushedSec: 0,
      sessionKey: null,
      sessionStartedAt: null,
    },
    statusTransition: null,
    pauseCheckpoint: null,
    finalizedFocus: null,
    completedSession: null,
  };
}

/**
 * Skips the current phase:
 * - Skipping focus saves ONLY actual elapsed focus time (never unused time),
 *   deducts it from `estimated_minutes`, and applies final status ('todo' or 'done').
 * - Skipping a break never modifies any task.
 */
export function skipFocusPhase(state, nowMs = Date.now()) {
  const own = { ...state, ...ownPreset(state) };
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const finalizedFocus =
    state.phase === 'focus' ? buildFinalizedFocusPayload(state, 'skipped', elapsed, nowMs) : null;
  const nextPhase = state.phase === 'focus' ? 'break' : 'focus';
  const nextDurationSec = getPresetDurationSeconds(own.preset, nextPhase, own.customMinutes);

  return {
    state: {
      ...own,
      phase: nextPhase,
      durationSec: nextDurationSec,
      secondsLeft: nextDurationSec,
      running: false,
      startedAtMs: null,
      accumulatedPhaseSec: 0,
      checkpointFlushedSec: 0,
      sessionKey: null,
      sessionStartedAt: null,
    },
    statusTransition: null,
    pauseCheckpoint: null,
    finalizedFocus,
    completedSession: null,
  };
}

/**
 * Selects a preset or custom duration, finalizing any active focus session first.
 */
export function selectFocusPreset(state, nextPreset, nextCustomMin, nowMs = Date.now()) {
  const own = { ...state, ...ownPreset(state) };
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const finalizedFocus = buildFinalizedFocusPayload(state, 'stopped', elapsed, nowMs);
  const customMinutes =
    nextPreset === 'custom' && nextCustomMin !== undefined
      ? clampCustomMinutes(nextCustomMin, state.customMinutes)
      : own.customMinutes;
  const focusSec = getPresetDurationSeconds(nextPreset, 'focus', customMinutes);

  return {
    state: {
      ...own,
      preset: nextPreset,
      customMinutes,
      phase: 'focus',
      durationSec: focusSec,
      secondsLeft: focusSec,
      running: false,
      startedAtMs: null,
      accumulatedPhaseSec: 0,
      checkpointFlushedSec: 0,
      sessionKey: null,
      sessionStartedAt: null,
      planSessionId: null,
      chosenLength: true,
    },
    statusTransition: null,
    pauseCheckpoint: null,
    finalizedFocus,
    completedSession: null,
  };
}

/**
 * Selects/links/unlinks/switches the active task.
 * - Linking a task alone NEVER changes its status (stays To Do until Start is pressed).
 * - If a previous task had an active focus session, finalizes & deducts its elapsed time
 *   before associating the timer with the newly selected task (reset to fresh focus phase).
 * - A focus session started without a task keeps its key when a task is chosen: it stays
 *   ONE session, and all of its time goes to that task (a new key would log it twice).
 */
export function selectFocusTask(state, nextTask, nowMs = Date.now()) {
  const nextTaskId = nextTask?.id !== undefined && nextTask?.id !== null ? String(nextTask.id) : null;
  const nextSnapshot = buildTaskSnapshot(nextTask);

  if (nextTaskId === state.activeTaskId) {
    return {
      state: nextSnapshot ? { ...state, activeTaskSnapshot: nextSnapshot } : state,
      statusTransition: null,
      pauseCheckpoint: null,
      finalizedFocus: null,
      completedSession: null,
    };
  }

  const own = { ...state, ...ownPreset(state) };
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const finalizedFocus = buildFinalizedFocusPayload(state, 'switched', elapsed, nowMs);
  const focusSec = getPresetDurationSeconds(own.preset, 'focus', own.customMinutes);
  // The old length was made for the old task.
  const fresh = Boolean(finalizedFocus) || (Boolean(state.planPreset) && isTimerIdle(state));
  const continuesSession = state.phase === 'focus' && !state.activeTaskId && Boolean(state.sessionKey);

  return {
    state: {
      ...own,
      phase: finalizedFocus ? 'focus' : state.phase,
      durationSec: fresh ? focusSec : state.durationSec,
      secondsLeft: fresh ? focusSec : state.secondsLeft,
      running: finalizedFocus ? false : state.running,
      startedAtMs: finalizedFocus ? null : state.startedAtMs,
      accumulatedPhaseSec: finalizedFocus ? 0 : state.accumulatedPhaseSec,
      checkpointFlushedSec: 0,
      sessionKey: continuesSession ? state.sessionKey : null,
      sessionStartedAt: continuesSession ? state.sessionStartedAt : null,
      activeTaskId: nextTaskId,
      activeTaskSnapshot: nextSnapshot,
      planSessionId: null,
      chosenLength: false,
    },
    // The timer is already running on it: same status as pressing Start.
    statusTransition: continuesSession && state.running && nextTaskId
      ? { taskId: nextTaskId, status: 'in_progress' }
      : null,
    pauseCheckpoint: null,
    finalizedFocus,
    completedSession: null,
  };
}

/**
 * Links a task and immediately starts a focus session (moving it to 'in_progress'),
 * finalizing any previous task's active session first.
 * @param {{id: string, seconds: number}|null} [planSession]  the schedule session being worked
 */
export function startFocusForTask(state, nextTask, nowMs = Date.now(), planSession = null) {
  const nextTaskId = nextTask?.id !== undefined && nextTask?.id !== null ? String(nextTask.id) : null;
  const nextSnapshot = buildTaskSnapshot(nextTask);
  const elapsed = getPhaseElapsedSeconds(state, nowMs);
  const finalizedFocus = buildFinalizedFocusPayload(state, 'switched', elapsed, nowMs);
  // A session of the schedule runs for what is left of it, whatever preset is chosen.
  const own = { ...state, ...ownPreset(state) };
  const focusSec = planSession ? Math.max(1, Math.round(planSession.seconds)) : getPresetDurationSeconds(own.preset, 'focus', own.customMinutes);
  const timer = planSession
    ? { preset: 'custom', customMinutes: clampCustomMinutes(focusSec / 60), planPreset: { preset: own.preset, customMinutes: own.customMinutes } }
    : {};

  const sessionKey = nextTaskId ? (planSession ? sessionTimerKey(planSession.id, createSessionKey(nowMs)) : createSessionKey(nowMs)) : null;
  const sessionStartedAt = nextTaskId ? new Date(nowMs).toISOString() : null;

  return {
    state: {
      ...own,
      ...timer,
      phase: 'focus',
      durationSec: focusSec,
      secondsLeft: focusSec,
      running: true,
      startedAtMs: nowMs,
      accumulatedPhaseSec: 0,
      checkpointFlushedSec: 0,
      sessionKey,
      sessionStartedAt,
      activeTaskId: nextTaskId,
      activeTaskSnapshot: nextSnapshot,
      planSessionId: null,
      chosenLength: false,
    },
    statusTransition: nextTaskId ? { taskId: nextTaskId, status: 'in_progress' } : null,
    pauseCheckpoint: null,
    finalizedFocus,
    completedSession: null,
  };
}

/**
 * Restores a persisted focus session after page refresh:
 * - Paused sessions stay paused with zero extra time counted.
 * - Active sessions still within countdown restore running wall-clock remaining time.
 * - Active sessions whose countdown completed offline finalize once with idempotent sessionKey.
 */
export function restoreFocusState(rawState, nowMs = Date.now()) {
  if (!rawState || typeof rawState !== 'object') {
    return {
      state: createInitialFocusState(),
      statusTransition: null,
      pauseCheckpoint: null,
      finalizedFocus: null,
      completedSession: null,
    };
  }

  const base = createInitialFocusState(rawState);
  if (!base.running || base.startedAtMs === null) {
    return {
      state: {
        ...base,
        running: false,
        startedAtMs: null,
        secondsLeft: Math.max(0, base.durationSec - base.accumulatedPhaseSec),
      },
      statusTransition: null,
      pauseCheckpoint: null,
      finalizedFocus: null,
      completedSession: null,
    };
  }

  const elapsed = getPhaseElapsedSeconds(base, nowMs);
  if (elapsed >= base.durationSec) {
    return completeFocusPhase(base, nowMs);
  }

  return {
    state: {
      ...base,
      secondsLeft: Math.max(0, base.durationSec - elapsed),
    },
    statusTransition: null,
    pauseCheckpoint: null,
    finalizedFocus: null,
    completedSession: null,
  };
}

/**
 * Pure mirror of Pause Checkpoint task update (keeps `estimated_minutes` untouched and
 * keeps task status as `'in_progress'`).
 */
export function applyFocusCheckpointToTask(task, deltaSeconds) {
  if (!task) return task;
  const delta = Math.max(0, Math.round(Number(deltaSeconds) || 0));
  const origEst =
    task.original_estimated_minutes !== undefined && task.original_estimated_minutes !== null
      ? Math.max(0, Math.round(Number(task.original_estimated_minutes) || 0))
      : Math.max(0, Math.round(Number(task.estimated_minutes) || 0));
  const nextFocusSeconds = Math.max(0, Math.round(Number(task.focus_seconds) || 0)) + delta;

  if (task.status === 'done' || task.status === 'cancelled' || task.status === 'canceled') {
    return {
      ...task,
      original_estimated_minutes: origEst,
      focus_seconds: nextFocusSeconds,
    };
  }

  return {
    ...task,
    original_estimated_minutes: origEst,
    focus_seconds: nextFocusSeconds,
    status: 'in_progress',
  };
}

/**
 * Pure mirror of atomic `record_task_focus_session` business rules:
 * - Prevents duplicate application when `processedKeys` already contains `clientSessionKey`.
 * - Increments `focus_seconds`, deducts whole elapsed minutes from `estimated_minutes`
 *   (clamped >= 0), preserves `original_estimated_minutes`, and sets status:
 *   - preserves manual `'done'` / `'cancelled'`
 *   - `'done'` when this session uses up the estimate
 *   - `'todo'` otherwise (a task with no estimate is never completed by the timer)
 */
export function applyFinalizedFocusToTask(task, finalizedFocus, processedKeys = null) {
  if (!task || !finalizedFocus) {
    return { task, recorded: false, duplicate: false, deductedMinutes: 0 };
  }

  const key = finalizedFocus.clientSessionKey;
  if (processedKeys && key && processedKeys.has(key)) {
    return { task, recorded: false, duplicate: true, deductedMinutes: 0 };
  }

  const origEst =
    task.original_estimated_minutes !== undefined && task.original_estimated_minutes !== null
      ? Math.max(0, Math.round(Number(task.original_estimated_minutes) || 0))
      : Math.max(0, Math.round(Number(task.estimated_minutes) || 0));
  const currentEst = Math.max(0, Math.round(Number(task.estimated_minutes) || 0));
  const currentFocusSec = Math.max(0, Math.round(Number(task.focus_seconds) || 0));
  const elapsedSec = Math.max(0, Math.round(Number(finalizedFocus.sessionElapsedSeconds) || 0));

  if (elapsedSec === 0) {
    let nextStatus = task.status === 'canceled' ? 'cancelled' : (task.status || 'todo');
    let nextCompletedAt = task.completed_at || null;
    if (nextStatus !== 'done' && nextStatus !== 'cancelled') {
      nextStatus = 'todo';
      nextCompletedAt = null;
    }
    return {
      task: {
        ...task,
        original_estimated_minutes: origEst,
        status: nextStatus,
        completed_at: nextCompletedAt,
      },
      recorded: false,
      duplicate: false,
      deductedMinutes: 0,
    };
  }

  if (processedKeys && key) {
    processedKeys.add(key);
  }

  const checkpointSec = Math.max(0, Math.round(Number(finalizedFocus.checkpointSeconds) || 0));
  const unsavedFocusSec = Math.max(0, Math.round(Number(finalizedFocus.unsavedFocusSeconds) || 0));
  const priorFinalizedSec = Math.max(0, currentFocusSec - checkpointSec);
  const nextFocusSec = currentFocusSec + unsavedFocusSec;
  const deductMinutes = Math.max(
    0,
    Math.floor(nextFocusSec / 60) - Math.floor(priorFinalizedSec / 60),
  );
  const nextEstimated = Math.max(0, currentEst - deductMinutes);

  let nextStatus = task.status === 'canceled' ? 'cancelled' : (task.status || 'todo');
  let nextCompletedAt = task.completed_at || null;
  if (nextStatus !== 'done' && nextStatus !== 'cancelled') {
    if (nextEstimated <= 0 && currentEst > 0) {
      nextStatus = 'done';
      nextCompletedAt = nextCompletedAt || finalizedFocus.endedAt || new Date().toISOString();
    } else {
      nextStatus = 'todo';
      nextCompletedAt = null;
    }
  }

  return {
    task: {
      ...task,
      original_estimated_minutes: origEst,
      estimated_minutes: nextEstimated,
      focus_seconds: nextFocusSec,
      status: nextStatus,
      completed_at: nextCompletedAt,
    },
    recorded: true,
    duplicate: false,
    deductedMinutes: deductMinutes,
  };
}

/**
 * Computes consistent display metrics for a task:
 * - `originalEstimatedMinutes`: initial estimate before deductions
 * - `currentEstimatedMinutes`: active `estimated_minutes` remaining on the task
 * - `totalSpentSeconds`: persisted `focus_seconds` + active unsaved seconds
 * - `remainingSeconds`: live remaining time (`max(0, currentEstimatedMinutes * 60 - unfinalizedSessionSeconds)`), 0 once done
 * - `plannedSeconds`: the task's time as shown = worked + left (0 without an estimate)
 */
export function computeTaskFocusMetrics(
  task,
  liveUnsavedCheckpointSeconds = 0,
  unfinalizedSessionSeconds = 0,
) {
  const currentEstimatedMinutes = Math.max(0, Math.round(Number(task?.estimated_minutes) || 0));
  const persistedFocusSeconds = Math.max(0, Math.round(Number(task?.focus_seconds) || 0));
  const liveUnsaved = Math.max(0, Math.round(Number(liveUnsavedCheckpointSeconds) || 0));
  const totalSpentSeconds = persistedFocusSeconds + liveUnsaved;
  const spentMinutes = Math.floor(totalSpentSeconds / 60);

  const originalEstimatedMinutes =
    task?.original_estimated_minutes !== undefined && task?.original_estimated_minutes !== null
      ? Math.max(0, Math.round(Number(task.original_estimated_minutes) || 0))
      : Math.max(currentEstimatedMinutes, currentEstimatedMinutes + Math.floor(persistedFocusSeconds / 60));

  const originalEstimatedSeconds = originalEstimatedMinutes * 60;
  const currentEstimatedSeconds = currentEstimatedMinutes * 60;
  const activeUnfinalized = Math.max(0, Math.round(Number(unfinalizedSessionSeconds) || 0));
  // A finished task has nothing left, whatever minutes stayed on it.
  const finished = task?.status === 'done';
  const remainingSeconds = finished ? 0 : Math.max(0, currentEstimatedSeconds - activeUnfinalized);
  const remainingMinutes = Math.max(0, Math.ceil(remainingSeconds / 60));

  const hasEstimate = originalEstimatedSeconds > 0 || currentEstimatedSeconds > 0;
  // The planned time is always what was worked + what is left: adding or taking off time
  // moves both, and working moves time from "left" to "worked" (never "over").
  // A task finished by hand before any work keeps showing what was planned for it.
  const plannedSeconds = !hasEstimate
    ? 0
    : finished && totalSpentSeconds === 0
      ? currentEstimatedSeconds || originalEstimatedSeconds
      : totalSpentSeconds + remainingSeconds;

  let progressPct = 0;
  if (plannedSeconds > 0) {
    progressPct = Math.max(0, Math.min(100, Math.round((totalSpentSeconds / plannedSeconds) * 100)));
  } else if (totalSpentSeconds > 0 && currentEstimatedMinutes === 0) {
    progressPct = 100;
  }

  return {
    originalEstimatedMinutes,
    originalEstimatedSeconds,
    currentEstimatedMinutes,
    currentEstimatedSeconds,
    persistedFocusSeconds,
    totalSpentSeconds,
    spentMinutes,
    remainingSeconds,
    remainingMinutes,
    hasEstimate,
    plannedSeconds,
    progressPct,
  };
}

/**
 * Formats seconds cleanly in EN and AR (e.g., "0m", "45s", "1m", "1m 30s", "29m", "1h 5m").
 */
export function formatFocusDuration(totalSeconds, lang = 'en') {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const isAr = lang === 'ar';

  if (sec === 0) return isAr ? '0 د' : '0m';
  if (sec < 60) return isAr ? `${sec} ث` : `${sec}s`;

  const totalMin = Math.floor(sec / 60);
  const remSec = sec % 60;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;

  if (hours > 0) {
    if (isAr) {
      return mins ? `${hours} س ${mins} د` : `${hours} س`;
    }
    return mins ? `${hours}h ${mins}m` : `${hours}h`;
  }

  if (remSec > 0) {
    return isAr ? `${totalMin} د ${remSec} ث` : `${totalMin}m ${remSec}s`;
  }
  return isAr ? `${totalMin} د` : `${totalMin}m`;
}
