/**
 * MultiSpace · Tasks Service
 * --------------------------
 * Handles task management for individual spaces using Supabase.
 */
import { supabase } from '../lib/supabase';
import {
  applyFinalizedFocusToTask,
  applyFocusCheckpointToTask,
} from '../features/focus/focusTracking';
import {
  friendlyTaskError,
  isMissingFocusColumnError,
  normalizeTaskRow,
  normalizeTaskRows,
  shouldRetryCanceledStatus,
} from './tasks.helpers';

export { friendlyTaskError, isMissingFocusColumnError, normalizeTaskRow, normalizeTaskRows, shouldRetryCanceledStatus };

const TASK_COLUMNS_LEGACY = 'id, user_id, workspace_id, title, description, status, priority, estimated_minutes, deadline, arrival_at, completed_at, created_at, updated_at';
const TASK_COLUMNS = 'id, user_id, workspace_id, title, description, status, priority, estimated_minutes, original_estimated_minutes, focus_seconds, deadline, arrival_at, completed_at, created_at, updated_at';

const LOCAL_FOCUS_KEY = 'ms-task-focus-seconds';
const LOCAL_ORIG_EST_KEY = 'ms-task-orig-estimates';
const LOCAL_SESSIONS_KEY = 'ms-focus-sessions-local';
const PROCESSED_KEYS_KEY = 'ms-focus-processed-keys';

function readJsonMap(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}');
  } catch {
    return {};
  }
}

function readJsonArray(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getLocalFocusSeconds(taskId) {
  if (!taskId) return 0;
  return Math.max(0, Math.round(Number(readJsonMap(LOCAL_FOCUS_KEY)[taskId]) || 0));
}

function setLocalFocusSeconds(taskId, seconds) {
  if (!taskId) return;
  try {
    const map = readJsonMap(LOCAL_FOCUS_KEY);
    map[taskId] = Math.max(0, Math.round(Number(seconds) || 0));
    localStorage.setItem(LOCAL_FOCUS_KEY, JSON.stringify(map));
  } catch {}
}

function getLocalOriginalEstimate(taskId, fallbackEst) {
  if (!taskId) return fallbackEst;
  const val = readJsonMap(LOCAL_ORIG_EST_KEY)[taskId];
  return val !== undefined && val !== null ? Math.max(0, Math.round(Number(val) || 0)) : fallbackEst;
}

function setLocalOriginalEstimate(taskId, minutes) {
  if (!taskId || minutes === undefined || minutes === null) return;
  try {
    const map = readJsonMap(LOCAL_ORIG_EST_KEY);
    map[taskId] = Math.max(0, Math.round(Number(minutes) || 0));
    localStorage.setItem(LOCAL_ORIG_EST_KEY, JSON.stringify(map));
  } catch {}
}

function hasProcessedSessionKey(key) {
  if (!key) return false;
  return readJsonArray(PROCESSED_KEYS_KEY).includes(key);
}

function markProcessedSessionKey(key) {
  if (!key) return;
  try {
    const existing = readJsonArray(PROCESSED_KEYS_KEY).filter((k) => k !== key);
    existing.unshift(key);
    localStorage.setItem(PROCESSED_KEYS_KEY, JSON.stringify(existing.slice(0, 200)));
  } catch {}
}

function appendLocalFocusSession(session) {
  try {
    const existing = readJsonArray(LOCAL_SESSIONS_KEY);
    if (session.client_session_key && existing.some((s) => s.client_session_key === session.client_session_key)) {
      return false;
    }
    existing.unshift(session);
    localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(existing.slice(0, 300)));
    return true;
  } catch {
    return true;
  }
}

function hydrateLegacyFocusRows(rows) {
  return rows.map((row) => {
    const focusSeconds = getLocalFocusSeconds(row.id);
    const est = Math.max(0, Math.round(Number(row.estimated_minutes) || 0));
    const origEst = getLocalOriginalEstimate(row.id, Math.max(est, est + Math.floor(focusSeconds / 60)));
    return normalizeTaskRow({
      ...row,
      focus_seconds: focusSeconds,
      original_estimated_minutes: origEst,
    });
  });
}

export async function getTasksForWorkspace(workspaceId) {
  if (!supabase || !workspaceId) return { data: [], error: null };
  let res = await supabase
    .from('tasks')
    .select(TASK_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });

  if (res.error && isMissingFocusColumnError(res.error)) {
    res = await supabase
      .from('tasks')
      .select(TASK_COLUMNS_LEGACY)
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });
    return res.data ? { ...res, data: hydrateLegacyFocusRows(res.data) } : res;
  }

  return res.data ? { ...res, data: normalizeTaskRows(res.data) } : res;
}

export async function getAllTasksForUser(userId) {
  if (!supabase || !userId) return { data: [], error: null };
  let res = await supabase
    .from('tasks')
    .select(TASK_COLUMNS)
    .order('created_at', { ascending: false });

  if (res.error && isMissingFocusColumnError(res.error)) {
    res = await supabase
      .from('tasks')
      .select(TASK_COLUMNS_LEGACY)
      .order('created_at', { ascending: false });
    return res.data ? { ...res, data: hydrateLegacyFocusRows(res.data) } : res;
  }

  return res.data ? { ...res, data: normalizeTaskRows(res.data) } : res;
}

export async function createTask({ userId, workspaceId, title, description, status, priority, estimatedMinutes, deadline, arrivalAt }) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  const est = estimatedMinutes !== undefined ? Math.max(0, Number(estimatedMinutes) || 0) : 30;
  const baseRow = {
    user_id: userId,
    workspace_id: workspaceId,
    title: (title || '').trim(),
    description: description ? description.trim() : null,
    status: status || 'todo',
    priority: priority ? Number(priority) : 3,
    estimated_minutes: est,
    deadline: deadline ? new Date(deadline).toISOString() : null,
    arrival_at: arrivalAt ? new Date(arrivalAt).toISOString() : new Date().toISOString(),
  };

  let res = await supabase
    .from('tasks')
    .insert({ ...baseRow, original_estimated_minutes: est, focus_seconds: 0 })
    .select(TASK_COLUMNS)
    .single();

  if (res.error && isMissingFocusColumnError(res.error)) {
    res = await supabase
      .from('tasks')
      .insert(baseRow)
      .select(TASK_COLUMNS_LEGACY)
      .single();
  }

  if (res.error && shouldRetryCanceledStatus(res.error, baseRow.status)) {
    const retry = await supabase
      .from('tasks')
      .insert({ ...baseRow, status: 'canceled' })
      .select(TASK_COLUMNS_LEGACY)
      .single();
    if (!retry.error) res = retry;
  }

  if (res.data?.id) {
    setLocalOriginalEstimate(res.data.id, est);
  }

  return res.data ? { ...res, data: normalizeTaskRow(res.data) } : res;
}

export async function updateTask(taskId, userId, patch) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  const updates = {
    updated_at: new Date().toISOString(),
  };

  if (patch.title !== undefined) updates.title = patch.title.trim();
  if (patch.description !== undefined) updates.description = patch.description ? patch.description.trim() : null;
  if (patch.status !== undefined) {
    updates.status = patch.status;
    if (patch.status === 'done') updates.completed_at = new Date().toISOString();
    else updates.completed_at = null;
  }
  if (patch.priority !== undefined) updates.priority = Number(patch.priority);
  if (patch.estimatedMinutes !== undefined) updates.estimated_minutes = Math.max(0, Number(patch.estimatedMinutes) || 0);
  if (patch.estimated_minutes !== undefined) updates.estimated_minutes = Math.max(0, Number(patch.estimated_minutes) || 0);
  if (patch.originalEstimatedMinutes !== undefined) {
    updates.original_estimated_minutes = Math.max(0, Number(patch.originalEstimatedMinutes) || 0);
  }
  if (patch.deadline !== undefined) updates.deadline = patch.deadline ? new Date(patch.deadline).toISOString() : null;
  if (patch.arrivalAt !== undefined || patch.arrival_at !== undefined) {
    const rawArr = patch.arrivalAt ?? patch.arrival_at;
    updates.arrival_at = rawArr ? new Date(rawArr).toISOString() : new Date().toISOString();
  }

  let res = await supabase
    .from('tasks')
    .update(updates)
    .eq('id', taskId)
    .select(TASK_COLUMNS)
    .single();

  let usedLegacy = false;
  if (res.error && isMissingFocusColumnError(res.error)) {
    usedLegacy = true;
    const { original_estimated_minutes: _orig, ...legacyUpdates } = updates;
    res = await supabase
      .from('tasks')
      .update(legacyUpdates)
      .eq('id', taskId)
      .select(TASK_COLUMNS_LEGACY)
      .single();
  }

  // Compatibility fallback for live databases whose tasks_status_check expects 'canceled' (1 L).
  if (res.error && shouldRetryCanceledStatus(res.error, updates.status)) {
    const { original_estimated_minutes: _orig, ...legacyUpdates } = updates;
    const retry = await supabase
      .from('tasks')
      .update({ ...legacyUpdates, status: 'canceled' })
      .eq('id', taskId)
      .select(TASK_COLUMNS_LEGACY)
      .single();
    if (!retry.error) res = retry;
  }

  if (res.data?.id && updates.original_estimated_minutes !== undefined) {
    setLocalOriginalEstimate(res.data.id, updates.original_estimated_minutes);
  }

  if (res.data && usedLegacy) {
    return { ...res, data: hydrateLegacyFocusRows([res.data])[0] };
  }

  return res.data ? { ...res, data: normalizeTaskRow(res.data) } : res;
}

/**
 * Transitions a linked task to 'in_progress' when starting or resuming a focus session.
 * Never reopens a manually completed or cancelled task.
 */
export async function setTaskStatusForFocus(taskId, userId, targetStatus = 'in_progress', fallbackTask = null) {
  if (!taskId) return { data: null, error: null };
  if (fallbackTask && (fallbackTask.status === 'done' || fallbackTask.status === 'cancelled')) {
    return { data: fallbackTask, error: null };
  }
  if (!supabase) {
    return { data: fallbackTask ? { ...fallbackTask, status: targetStatus } : { id: taskId, status: targetStatus }, error: null };
  }

  return updateTask(taskId, userId, { status: targetStatus });
}

/**
 * Saves an active Pause checkpoint onto `focus_seconds` WITHOUT deducting `estimated_minutes`
 * and WITHOUT changing status away from `in_progress`.
 */
export async function saveTaskFocusCheckpoint(taskId, userId, deltaSeconds, fallbackTask = null) {
  const delta = Math.max(0, Math.round(Number(deltaSeconds) || 0));
  if (!taskId || delta <= 0) {
    return { data: null, error: null, addedSeconds: 0 };
  }

  const fallbackUpdated = applyFocusCheckpointToTask(fallbackTask || { id: taskId, focus_seconds: 0 }, delta);

  if (!supabase) {
    setLocalFocusSeconds(taskId, fallbackUpdated.focus_seconds);
    return { data: fallbackUpdated, error: null, addedSeconds: delta };
  }

  const currentRes = await supabase
    .from('tasks')
    .select('id, status, estimated_minutes, original_estimated_minutes, focus_seconds')
    .eq('id', taskId)
    .single();

  if (currentRes.error && isMissingFocusColumnError(currentRes.error)) {
    const baseSec = Math.max(Number(fallbackTask?.focus_seconds) || 0, getLocalFocusSeconds(taskId));
    const nextSec = baseSec + delta;
    setLocalFocusSeconds(taskId, nextSec);
    return {
      data: { ...(fallbackTask || {}), id: taskId, focus_seconds: nextSec, status: 'in_progress' },
      error: null,
      addedSeconds: delta,
    };
  }

  if (currentRes.error) {
    // Graceful exit if the task was deleted mid-session.
    if (currentRes.error.code === 'PGRST116') {
      return { data: null, error: null, deleted: true, addedSeconds: 0 };
    }
    return { data: null, error: currentRes.error, addedSeconds: 0 };
  }

  const updated = applyFocusCheckpointToTask(currentRes.data, delta);
  const updateRes = await supabase
    .from('tasks')
    .update({
      focus_seconds: updated.focus_seconds,
      status: updated.status,
      updated_at: new Date().toISOString(),
    })
    .eq('id', taskId)
    .select(TASK_COLUMNS)
    .single();

  if (updateRes.error) {
    return { data: null, error: updateRes.error, addedSeconds: 0 };
  }

  return {
    data: normalizeTaskRow(updateRes.data),
    error: null,
    addedSeconds: delta,
  };
}

/**
 * Atomically finalizes a focus session (Stop / Complete / Skip / Reset / Switch):
 * 1. Inserts an idempotent `focus_sessions` row keyed by `clientSessionKey`.
 * 2. Increments `focus_seconds` by unsaved checkpoint delta.
 * 3. Deducts whole elapsed minutes from `estimated_minutes` (never < 0).
 * 4. Sets status -> 'todo' if remaining > 0 or 'done' if remaining === 0.
 * Preserves existing data and falls back gracefully if the migration hasn't been run yet.
 */
export async function finalizeTaskFocusSession(finalizedFocus, userId, fallbackTask = null) {
  if (!finalizedFocus || !finalizedFocus.taskId) {
    return { data: null, error: null, recorded: false };
  }

  const key = finalizedFocus.clientSessionKey;
  if (key && hasProcessedSessionKey(key)) {
    return { data: fallbackTask || null, error: null, recorded: false, duplicate: true };
  }

  if (!supabase) {
    const processed = new Set(readJsonArray(PROCESSED_KEYS_KEY));
    const result = applyFinalizedFocusToTask(
      fallbackTask || { id: finalizedFocus.taskId, estimated_minutes: 30, focus_seconds: 0, status: 'in_progress' },
      finalizedFocus,
      processed,
    );
    if (result.recorded && key) {
      markProcessedSessionKey(key);
      setLocalFocusSeconds(finalizedFocus.taskId, result.task.focus_seconds);
      setLocalOriginalEstimate(finalizedFocus.taskId, result.task.original_estimated_minutes);
      appendLocalFocusSession({
        id: key,
        user_id: userId || null,
        task_id: finalizedFocus.taskId,
        workspace_id: finalizedFocus.workspaceId,
        preset: finalizedFocus.preset,
        planned_seconds: finalizedFocus.plannedSeconds,
        elapsed_seconds: finalizedFocus.sessionElapsedSeconds,
        ended_reason: finalizedFocus.endedReason,
        client_session_key: key,
        started_at: finalizedFocus.startedAt,
        ended_at: finalizedFocus.endedAt,
      });
    }
    return { data: result.task, error: null, recorded: result.recorded, duplicate: result.duplicate };
  }

  // Try atomic Postgres RPC first (SECURITY INVOKER — enforces existing RLS policies).
  const rpcRes = await supabase.rpc('record_task_focus_session', {
    p_task_id: finalizedFocus.taskId,
    p_workspace_id: finalizedFocus.workspaceId || fallbackTask?.workspace_id || null,
    p_preset: finalizedFocus.preset || 'pomodoro',
    p_planned_seconds: finalizedFocus.plannedSeconds || 0,
    p_session_elapsed_sec: finalizedFocus.sessionElapsedSeconds || 0,
    p_unsaved_focus_sec: finalizedFocus.unsavedFocusSeconds || 0,
    p_checkpoint_sec: finalizedFocus.checkpointSeconds || 0,
    p_ended_reason: finalizedFocus.endedReason || 'stopped',
    p_client_session_key: key,
    p_started_at: finalizedFocus.startedAt,
    p_ended_at: finalizedFocus.endedAt,
  });

  if (!rpcRes.error && rpcRes.data) {
    if (key) markProcessedSessionKey(key);
    if (rpcRes.data.reason === 'task_not_found') {
      return { data: null, error: null, deleted: true, recorded: false };
    }
    return {
      data: rpcRes.data.task ? normalizeTaskRow(rpcRes.data.task) : null,
      error: null,
      recorded: Boolean(rpcRes.data.recorded),
      duplicate: Boolean(rpcRes.data.duplicate),
    };
  }

  // Non-schema error (e.g. RLS read-only viewer rejection or network outage).
  if (rpcRes.error && !isMissingFocusColumnError(rpcRes.error)) {
    return { data: null, error: rpcRes.error, recorded: false };
  }

  // Graceful client fallback when live DB has not yet applied 20261201190000_focus_task_lifecycle.sql.
  const currentRes = await supabase
    .from('tasks')
    .select(TASK_COLUMNS_LEGACY)
    .eq('id', finalizedFocus.taskId)
    .single();

  if (currentRes.error) {
    if (currentRes.error.code === 'PGRST116') {
      return { data: null, error: null, deleted: true, recorded: false };
    }
    return { data: null, error: currentRes.error, recorded: false };
  }

  const hydrated = hydrateLegacyFocusRows([currentRes.data])[0];
  const processed = new Set(readJsonArray(PROCESSED_KEYS_KEY));
  const result = applyFinalizedFocusToTask(hydrated, finalizedFocus, processed);
  if (result.duplicate) {
    return { data: hydrated, error: null, recorded: false, duplicate: true };
  }

  const updRes = await updateTask(finalizedFocus.taskId, userId, {
    estimated_minutes: result.task.estimated_minutes,
    status: result.task.status,
  });
  if (updRes.error) {
    return { data: null, error: updRes.error, recorded: false };
  }

  if (key) markProcessedSessionKey(key);
  setLocalFocusSeconds(finalizedFocus.taskId, result.task.focus_seconds);
  setLocalOriginalEstimate(finalizedFocus.taskId, result.task.original_estimated_minutes);
  if (result.recorded) {
    appendLocalFocusSession({
      id: key || `${Date.now()}`,
      user_id: userId || null,
      task_id: finalizedFocus.taskId,
      workspace_id: finalizedFocus.workspaceId,
      preset: finalizedFocus.preset,
      planned_seconds: finalizedFocus.plannedSeconds,
      elapsed_seconds: finalizedFocus.sessionElapsedSeconds,
      ended_reason: finalizedFocus.endedReason,
      client_session_key: key,
      started_at: finalizedFocus.startedAt,
      ended_at: finalizedFocus.endedAt,
    });
  }

  return {
    data: {
      ...updRes.data,
      focus_seconds: result.task.focus_seconds,
      original_estimated_minutes: result.task.original_estimated_minutes,
    },
    error: null,
    recorded: result.recorded,
    duplicate: false,
  };
}

/**
 * Fetches recorded focus session history for a task (ordered newest first).
 */
export async function getFocusSessionsForTask(taskId) {
  if (!taskId) return { data: [], error: null };
  if (!supabase) {
    const local = readJsonArray(LOCAL_SESSIONS_KEY).filter((s) => s.task_id === taskId);
    return { data: local, error: null };
  }

  const res = await supabase
    .from('focus_sessions')
    .select('id, task_id, workspace_id, preset, planned_seconds, elapsed_seconds, ended_reason, started_at, ended_at')
    .eq('task_id', taskId)
    .order('ended_at', { ascending: false })
    .limit(20);

  if (res.error && isMissingFocusColumnError(res.error)) {
    const local = readJsonArray(LOCAL_SESSIONS_KEY).filter((s) => s.task_id === taskId);
    return { data: local, error: null };
  }

  return { data: res.data || [], error: res.error };
}

const TRASH_TASKS_KEY = 'ms-trash-tasks';

export function getLocalTrashTasks() {
  try {
    return JSON.parse(localStorage.getItem(TRASH_TASKS_KEY) || '[]');
  } catch {
    return [];
  }
}

export function softDeleteTaskLocally(task) {
  try {
    const list = getLocalTrashTasks().filter((t) => t.id !== task.id);
    list.unshift({ ...task, deleted_at: new Date().toISOString() });
    localStorage.setItem(TRASH_TASKS_KEY, JSON.stringify(list));
  } catch {}
}

export function restoreTaskLocally(taskId) {
  try {
    const list = getLocalTrashTasks().filter((t) => t.id !== taskId);
    localStorage.setItem(TRASH_TASKS_KEY, JSON.stringify(list));
  } catch {}
}

export function permanentlyDeleteTaskLocally(taskId) {
  restoreTaskLocally(taskId);
}

export async function deleteTask(taskId, userId) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  return supabase
    .from('tasks')
    .delete()
    .eq('id', taskId);
}

export async function softDeleteTask(task, userId) {
  softDeleteTaskLocally(task);
  if (!supabase) return { error: null };
  await supabase.from('tasks').update({ updated_at: new Date().toISOString() }).eq('id', task.id);
  return { error: null };
}

export async function restoreTask(taskId, userId) {
  restoreTaskLocally(taskId);
  return { error: null };
}
