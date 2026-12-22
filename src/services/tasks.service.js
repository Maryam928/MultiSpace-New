/**
 * MultiSpace · Tasks Service
 * --------------------------
 * Handles task management for individual spaces using Supabase.
 */
import { supabase } from '../lib/supabase';
import { hideItem, unhideItem, purgeEntity, setOwnerSharedItemVisibility, isMissingSharedVisibilitySupport } from './hiddenItems.service';
import {
  applyFinalizedFocusToTask,
  applyFocusCheckpointToTask,
} from '../features/focus/focusTracking';
import { changedFields } from '../lib/taskSave';
import { fetchAllPages } from '../lib/fetchAllPages';
import {
  friendlyTaskError,
  getMyAssignment,
  hasAssignees,
  isMissingAssigneesError,
  isMissingFocusColumnError,
  normalizeTaskRow,
  normalizeTaskRows,
  shouldRetryCanceledStatus,
  taskErrorMessage,
} from './tasks.helpers';

export { friendlyTaskError, isMissingFocusColumnError, normalizeTaskRow, normalizeTaskRows, shouldRetryCanceledStatus, taskErrorMessage };

const TASK_COLUMNS_LEGACY = 'id, user_id, workspace_id, title, description, status, priority, estimated_minutes, deadline, arrival_at, completed_at, created_at, updated_at';
const TASK_COLUMNS = 'id, user_id, workspace_id, title, description, status, priority, estimated_minutes, original_estimated_minutes, focus_seconds, deadline, arrival_at, completed_at, created_at, updated_at';
// Each person's own execution data (20261219120000_task_assignees.sql).
const ASSIGNEE_EMBED = 'task_assignees(user_id, status, estimated_minutes, original_estimated_minutes, focus_seconds, completed_at, created_at)';
const TASK_COLUMNS_WITH_ASSIGNEES = `${TASK_COLUMNS}, ${ASSIGNEE_EMBED}`;

// Set once we know the database has no assignee table yet, so we stop asking for it.
let assigneesUnavailable = false;

/** Runs a select with assignees, falling back to the plain columns before the migration. */
async function selectTasks(build) {
  if (!assigneesUnavailable) {
    const res = await build(TASK_COLUMNS_WITH_ASSIGNEES);
    if (!res.error || !isMissingAssigneesError(res.error)) return res;
    assigneesUnavailable = true;
  }
  return build(TASK_COLUMNS);
}

/** Reloads one task with its assignees (after writes that return a bare row). */
export async function getTaskById(taskId) {
  if (!supabase || !taskId) return { data: null, error: null };
  const res = await selectTasks((cols) => supabase.from('tasks').select(cols).eq('id', taskId).single());
  return res.data ? { ...res, data: normalizeTaskRow(res.data) } : res;
}

/**
 * Replaces the people assigned to a task (Owner/Editor only; enforced by the database).
 * Adding someone to a finished task reopens it; removing the last unfinished person completes it.
 */
export async function setTaskAssignees(taskId, userIds) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  const res = await supabase.rpc('set_task_assignees', { p_task_id: taskId, p_user_ids: ids });
  if (res.error) return { data: null, error: res.error };
  return getTaskById(taskId);
}

/** Add the signed-in owner/editor to a shared task without replacing other assignees. */
export async function assignTaskToMe(task, userId) {
  if (!task?.id || !userId) return { data: null, error: new Error('Missing task or user') };
  const ids = hasAssignees(task)
    ? task.assignees.map((a) => String(a.user_id))
    : [task.user_id, userId].filter(Boolean).map(String);
  if (ids.includes(String(userId))) return getTaskById(task.id);
  return setTaskAssignees(task.id, [...ids, String(userId)]);
}

/** Remove only the signed-in user's assignment; keep one eligible assignee on the task. */
export async function removeMyTaskAssignment(task, userId) {
  if (!task?.id || !userId || !hasAssignees(task)) {
    return { data: null, error: new Error('This task has no removable personal assignment.') };
  }
  const ids = task.assignees.map((a) => String(a.user_id));
  if (!ids.includes(String(userId))) return { data: null, error: new Error('You are not assigned to this task.') };
  const remaining = ids.filter((id) => id !== String(userId));
  if (!remaining.length) {
    // The task model intentionally keeps at least one assignee. Return it to
    // its creator when possible; otherwise ask the user to assign someone first.
    const creatorId = task.user_id ? String(task.user_id) : null;
    if (!creatorId || creatorId === String(userId)) {
      return { data: null, error: new Error('Assign another person before removing yourself.') };
    }
    remaining.push(creatorId);
  }
  return setTaskAssignees(task.id, remaining);
}

/** Updates the caller's OWN part of a task: status ('todo'|'in_progress'|'done') and/or estimate. */
// Owner-guarded focus writes (migration 20261231180000_focus_session_owner_guard.sql).
// Until that migration is applied the function is missing and the old call is used.
function isMissingRpc(error) {
  return Boolean(error) && (error.code === 'PGRST202' || error.code === '42883');
}

// Best-effort client check used only on the old (pre-migration) path.
async function signedInAs(ownerUserId) {
  if (!ownerUserId || !supabase) return true;
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id === ownerUserId;
}

export async function updateMyTaskAssignment(taskId, { status, estimatedMinutes } = {}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  const res = await supabase.rpc('update_my_task_assignment', {
    p_task_id: taskId,
    p_status: status ?? null,
    p_estimated_minutes: estimatedMinutes === undefined || estimatedMinutes === null ? null : Math.max(0, Math.round(Number(estimatedMinutes) || 0)),
  });
  if (res.error) return { data: null, error: res.error };
  return getTaskById(taskId);
}

/**
 * Adds time to MY part of a task (`deltaMinutes` > 0) or takes time off it (< 0). Taking
 * off can never go below what is left; taking off all of it finishes my part, and adding
 * time to a finished part opens it again (migration 20261231300000).
 */
export async function adjustMyTaskEstimate(taskId, deltaMinutes) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  const delta = Math.round(Number(deltaMinutes) || 0);
  if (!taskId || !delta) return { data: null, error: Object.assign(new Error('Choose how many minutes to add or take off.'), { hint: 'estimate_delta_empty' }) };
  const res = await supabase.rpc('adjust_my_task_estimate', { p_task_id: taskId, p_delta_minutes: delta });
  if (!res.error) return getTaskById(taskId);
  if (!isMissingRpc(res.error)) return { data: null, error: res.error };
  // Older database: the same rule from here, on a fresh copy of my part.
  const fresh = await getTaskById(taskId);
  if (fresh.error || !fresh.data) return { data: null, error: fresh.error || new Error('Task not found') };
  const mine = getMyAssignment(fresh.data, (await supabase.auth.getUser()).data?.user?.id);
  if (!mine) return { data: null, error: Object.assign(new Error('You are not assigned to this task.'), { hint: 'task_not_assignee' }) };
  const left = Math.max(0, Number(mine.estimated_minutes) || 0);
  if (delta < 0 && -delta > left) return { data: null, error: Object.assign(new Error('You can take off at most the time that is left.'), { hint: 'estimate_delta_over_left' }) };
  const next = Math.min(100000, left + delta);
  return updateMyTaskAssignment(taskId, {
    estimatedMinutes: next,
    status: next === 0 ? 'done' : mine.status === 'done' ? 'todo' : undefined,
  });
}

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
  let res = await selectTasks((cols) => fetchAllPages((from, to) => supabase
    .from('tasks')
    .select(cols)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, to)));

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
  let res = await selectTasks((cols) => fetchAllPages((from, to) => supabase
    .from('tasks')
    .select(cols)
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, to)));

  if (res.error && isMissingFocusColumnError(res.error)) {
    res = await supabase
      .from('tasks')
      .select(TASK_COLUMNS_LEGACY)
      .order('created_at', { ascending: false });
    return res.data ? { ...res, data: hydrateLegacyFocusRows(res.data) } : res;
  }

  return res.data ? { ...res, data: normalizeTaskRows(res.data) } : res;
}

// "Available from" later than the deadline (the database refuses it too).
function datesError(deadline, arrivalAt) {
  if (!deadline || !arrivalAt) return null;
  const arrivalMs = new Date(arrivalAt).getTime();
  // A task that is available since (about) now can already be late; that is not a mistake.
  if (arrivalMs <= Date.now() + 5 * 60 * 1000 || new Date(deadline).getTime() > arrivalMs) return null;
  return Object.assign(new Error('The deadline must be after the "Available from" time.'), { code: 'task_dates_order' });
}

// Set once we know the database has no save_task yet.
let saveTaskUnavailable = false;

/**
 * Creates or edits a task in ONE database step: fields, my own part and assignees are all
 * saved or none is. Returns null when the database does not have save_task yet.
 */
async function saveTaskRpc({ taskId, fields, create = false, base = null, assigneeIds = null, myStatus = null, myEstimate = null }) {
  if (saveTaskUnavailable) return null;
  const call = (values) => supabase.rpc('save_task', {
    p_task_id: taskId ?? null,
    p_fields: values,
    p_create: create,
    p_base: base,
    p_assignee_ids: assigneeIds,
    p_my_status: myStatus,
    p_my_estimate: myEstimate,
  });
  let res = await call(fields);
  if (isMissingRpc(res.error)) {
    saveTaskUnavailable = true;
    return null;
  }
  // Compatibility: databases whose tasks_status_check expects 'canceled' (1 L).
  if (res.error && shouldRetryCanceledStatus(res.error, fields.status)) {
    const retry = await call({ ...fields, status: 'canceled' });
    if (!retry.error) res = retry;
  }
  if (res.error) return { data: null, error: res.error };
  const fresh = await getTaskById(res.data.id);
  // The task IS saved: a failed re-read must not look like a failed save.
  return fresh.data ? { data: fresh.data, error: null } : { data: normalizeTaskRow(res.data), error: null };
}

/** `requestId` is made once per form, so sending the same form again never makes a second task. */
export async function createTask({ requestId = null, userId, workspaceId, title, description, status, priority, estimatedMinutes, deadline, arrivalAt, assigneeIds }) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  const deadlineMs = deadline ? new Date(deadline).getTime() : NaN;
  if (!Number.isFinite(deadlineMs)) {
    return { data: null, error: new Error('A valid task deadline is required.') };
  }

  const est = estimatedMinutes !== undefined ? Math.max(0, Number(estimatedMinutes) || 0) : 30;
  const baseRow = {
    user_id: userId,
    workspace_id: workspaceId,
    title: (title || '').trim(),
    description: description ? description.trim() : null,
    status: status || 'todo',
    priority: priority ? Number(priority) : 3,
    estimated_minutes: est,
    deadline: new Date(deadlineMs).toISOString(),
    arrival_at: arrivalAt ? new Date(arrivalAt).toISOString() : new Date().toISOString(),
  };
  const badDates = datesError(baseRow.deadline, baseRow.arrival_at);
  if (badDates) return { data: null, error: badDates };
  // The creator is assigned by default; anything else replaces that list.
  const ids = [...new Set((assigneeIds || []).filter(Boolean).map(String))];

  const saved = await saveTaskRpc({
    taskId: requestId,
    create: true,
    fields: { ...baseRow, original_estimated_minutes: est },
    assigneeIds: ids.length ? ids : null,
  });
  if (saved) {
    if (saved.data?.id) setLocalOriginalEstimate(saved.data.id, est);
    return saved;
  }

  // ── Older database (save_task not applied yet) ──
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

  if (res.data?.id && !assigneesUnavailable && ids.length && !(ids.length === 1 && ids[0] === String(userId))) {
    const assigned = await setTaskAssignees(res.data.id, ids);
    if (assigned.error) {
      // Never leave a half-made task behind an error message.
      await supabase.from('tasks').delete().eq('id', res.data.id);
      return { data: null, error: assigned.error };
    }
    return assigned;
  }
  if (res.data?.id && !assigneesUnavailable) {
    const fresh = await getTaskById(res.data.id);
    if (fresh.data) return fresh;
  }

  return res.data ? { ...res, data: normalizeTaskRow(res.data) } : res;
}

/**
 * `patch.base` = the task as it was when the form opened (lib/taskSave taskBase). Fields equal
 * to it are not sent, and a field somebody else changed meanwhile gives error code
 * 'task_conflict'. `patch.overwrite` saves anyway, after the person was told.
 */
export async function updateTask(taskId, userId, patch) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  // Time added to / taken off MY part goes first: a refusal there (more than is left)
  // stops the save before anything else changed.
  const delta = Math.round(Number(patch?.estimateDelta) || 0);
  if (delta) {
    const adjusted = await adjustMyTaskEstimate(taskId, delta);
    if (adjusted.error) return { data: null, error: adjusted.error };
    // The base stays as the form opened: a status left untouched is still not sent, so it
    // cannot undo the status the adjustment set (finished, or opened again).
    patch = { ...patch, estimateDelta: undefined };
  }
  return updateTaskFields(taskId, userId, patch);
}

async function updateTaskFields(taskId, userId, patch) {

  if (patch.deadline !== undefined) {
    const deadlineMs = patch.deadline ? new Date(patch.deadline).getTime() : NaN;
    if (!Number.isFinite(deadlineMs)) {
      return { data: null, error: new Error('A valid task deadline is required.') };
    }
  }

  const updates = {
    updated_at: new Date().toISOString(),
  };

  // `myAssignment` present = a shared task edited from the task form: status/estimate are
  // personal and go to MY assignment below; the task row only gets shared fields.
  const sharedEdit = patch.myAssignment !== undefined && !assigneesUnavailable;
  if (sharedEdit) {
    patch = { ...patch, estimatedMinutes: undefined, estimated_minutes: undefined, originalEstimatedMinutes: undefined };
  }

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
  if (patch.deadline !== undefined) updates.deadline = new Date(patch.deadline).toISOString();
  if (patch.arrivalAt !== undefined || patch.arrival_at !== undefined) {
    const rawArr = patch.arrivalAt ?? patch.arrival_at;
    updates.arrival_at = rawArr ? new Date(rawArr).toISOString() : new Date().toISOString();
  }
  if (updates.deadline && updates.arrival_at) {
    const badDates = datesError(updates.deadline, updates.arrival_at);
    if (badDates) return { data: null, error: badDates };
  }

  const { updated_at: _updatedAt, completed_at: _completedAt, ...sent } = updates;
  const fields = changedFields(sent, patch.base);
  const saved = await saveTaskRpc({
    taskId,
    fields,
    base: patch.base && !patch.overwrite ? patch.base : null,
    assigneeIds: Array.isArray(patch.assigneeIds) ? patch.assigneeIds : null,
    myStatus: (sharedEdit && patch.myAssignment?.status) || null,
    myEstimate: sharedEdit && patch.myAssignment?.estimatedMinutes !== undefined && patch.myAssignment?.estimatedMinutes !== null
      ? Math.max(0, Math.round(Number(patch.myAssignment.estimatedMinutes) || 0))
      : null,
  });
  if (saved) {
    if (saved.data?.id && fields.original_estimated_minutes !== undefined) {
      setLocalOriginalEstimate(saved.data.id, fields.original_estimated_minutes);
    }
    return saved;
  }

  // ── Older database (save_task not applied yet) ──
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

  if (res.data && sharedEdit && patch.myAssignment) {
    const mine = await updateMyTaskAssignment(taskId, {
      status: patch.myAssignment.status,
      estimatedMinutes: patch.myAssignment.estimatedMinutes,
    });
    if (mine.error) return { data: null, error: mine.error };
  }
  if (res.data && Array.isArray(patch.assigneeIds) && !assigneesUnavailable) {
    return setTaskAssignees(taskId, patch.assigneeIds);
  }
  if (res.data && !assigneesUnavailable) {
    const fresh = await getTaskById(taskId);
    if (fresh.data) return fresh;
  }

  return res.data ? { ...res, data: normalizeTaskRow(res.data) } : res;
}

/**
 * Transitions a linked task to 'in_progress' when starting or resuming a focus session.
 * Never reopens a manually completed or cancelled task.
 */
export async function setTaskStatusForFocus(taskId, userId, targetStatus = 'in_progress', fallbackTask = null, { ownerUserId = null } = {}) {
  if (!taskId) return { data: null, error: null };
  if (fallbackTask && (fallbackTask.status === 'done' || fallbackTask.status === 'cancelled')) {
    return { data: fallbackTask, error: null };
  }
  // Shared task: only my own part changes, and only if it is still open.
  if (hasAssignees(fallbackTask)) {
    const mine = getMyAssignment(fallbackTask, userId);
    if (!mine || mine.status === 'done' || mine.status === targetStatus) return { data: fallbackTask, error: null };
    if (!supabase) return { data: fallbackTask, error: null };
    if (ownerUserId) {
      // The database refuses unless the session owner is the account making this call.
      const owned = await supabase.rpc('update_owned_task_assignment_status', {
        p_expected_user_id: ownerUserId,
        p_task_id: taskId,
        p_status: targetStatus,
      });
      if (!isMissingRpc(owned.error)) {
        if (owned.error) return { data: null, error: owned.error };
        if (owned.data?.reason === 'owner_mismatch') return { data: null, error: null, skipped: 'owner_mismatch' };
        return getTaskById(taskId);
      }
      if (!(await signedInAs(ownerUserId))) return { data: null, error: null, skipped: 'owner_mismatch' };
    }
    return updateMyTaskAssignment(taskId, { status: targetStatus });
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
export async function saveTaskFocusCheckpoint(taskId, userId, deltaSeconds, fallbackTask = null, { ownerUserId = null, sessionKey = null, flushedTotalSec = null } = {}) {
  const delta = Math.max(0, Math.round(Number(deltaSeconds) || 0));
  if (!taskId || delta <= 0) {
    return { data: null, error: null, addedSeconds: 0 };
  }

  // Not my task: the timer still runs, but nobody's progress changes.
  if (hasAssignees(fallbackTask) && !getMyAssignment(fallbackTask, userId)) {
    return { data: fallbackTask, error: null, addedSeconds: 0 };
  }

  const fallbackUpdated = applyFocusCheckpointToTask(fallbackTask || { id: taskId, focus_seconds: 0 }, delta);

  if (!supabase) {
    setLocalFocusSeconds(taskId, fallbackUpdated.focus_seconds);
    return { data: fallbackUpdated, error: null, addedSeconds: delta };
  }

  if (ownerUserId && sessionKey && Number.isFinite(Number(flushedTotalSec))) {
    // Owner-guarded and idempotent per session: the server adds only the part of
    // this session not counted yet, and only for the session owner.
    const owned = await supabase.rpc('save_owned_task_focus_checkpoint', {
      p_expected_user_id: ownerUserId,
      p_task_id: taskId,
      p_client_session_key: sessionKey,
      p_flushed_total_sec: Math.max(0, Math.round(Number(flushedTotalSec))),
    });
    if (!isMissingRpc(owned.error)) {
      if (owned.error) return { data: null, error: owned.error, addedSeconds: 0 };
      const out = owned.data || {};
      if (out.reason === 'owner_mismatch') return { data: null, error: null, skipped: 'owner_mismatch', addedSeconds: 0 };
      if (out.reason === 'task_not_found') return { data: null, error: null, deleted: true, addedSeconds: 0 };
      if (out.reason === 'not_assignee') return { data: fallbackTask, error: null, addedSeconds: 0 };
      let saved = out.task ? normalizeTaskRow(out.task) : fallbackTask;
      if (!assigneesUnavailable) {
        const fresh = await getTaskById(taskId);
        if (fresh.data) saved = fresh.data;
      }
      return { data: saved, error: null, addedSeconds: Number(out.added_seconds) || 0 };
    }
    if (!(await signedInAs(ownerUserId))) return { data: null, error: null, skipped: 'owner_mismatch', addedSeconds: 0 };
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

  let checkpointTask = normalizeTaskRow(updateRes.data);
  if (!assigneesUnavailable) {
    const fresh = await getTaskById(taskId);
    if (fresh.data) checkpointTask = fresh.data;
  }
  return {
    data: checkpointTask,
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
  const rpcArgs = {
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
  };
  let rpcRes = null;
  if (finalizedFocus.ownerUserId) {
    // The database refuses unless the session owner is the account making this call.
    rpcRes = await supabase.rpc('record_owned_task_focus_session', { p_expected_user_id: finalizedFocus.ownerUserId, ...rpcArgs });
    if (isMissingRpc(rpcRes.error)) {
      rpcRes = null;
      if (!(await signedInAs(finalizedFocus.ownerUserId))) return { data: null, error: null, recorded: false, skipped: 'owner_mismatch' };
    } else if (!rpcRes.error && rpcRes.data?.reason === 'owner_mismatch') {
      return { data: null, error: null, recorded: false, skipped: 'owner_mismatch' };
    }
  }
  if (!rpcRes) rpcRes = await supabase.rpc('record_task_focus_session', rpcArgs);

  if (!rpcRes.error && rpcRes.data) {
    if (key) markProcessedSessionKey(key);
    if (rpcRes.data.reason === 'task_not_found') {
      return { data: null, error: null, deleted: true, recorded: false };
    }
    // The RPC returns the bare task row; reload it with every assignee's progress.
    let finalized = rpcRes.data.task ? normalizeTaskRow(rpcRes.data.task) : null;
    if (finalized && !assigneesUnavailable) {
      const fresh = await getTaskById(finalizedFocus.taskId);
      if (fresh.data) finalized = fresh.data;
    }
    return {
      data: finalized,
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

/**
 * Logs a focus session that had no linked task (same table and lifecycle moment as
 * task sessions). `client_session_key` is unique, so retries and other tabs are no-ops.
 */
export async function recordUntaskedFocusSession(session, userId) {
  if (!session?.clientSessionKey || !userId) return { error: null, recorded: false };
  const row = {
    user_id: userId,
    task_id: null,
    workspace_id: null,
    preset: session.preset || 'pomodoro',
    planned_seconds: Math.max(0, Math.round(Number(session.plannedSeconds) || 0)),
    elapsed_seconds: Math.max(0, Math.round(Number(session.elapsedSeconds) || 0)),
    ended_reason: session.endedReason === 'completed' ? 'completed' : 'stopped',
    client_session_key: session.clientSessionKey,
    started_at: session.startedAt,
    ended_at: session.endedAt,
  };
  if (!supabase) {
    return { error: null, recorded: appendLocalFocusSession({ id: row.client_session_key, ...row }) };
  }
  const res = await supabase
    .from('focus_sessions')
    .upsert(row, { onConflict: 'client_session_key', ignoreDuplicates: true });
  return { error: res.error || null, recorded: !res.error };
}

/** The signed-in user's own focus sessions that ended since `sinceIso` (RLS: own rows only). */
export async function listMyFocusSessions(userId, sinceIso) {
  if (!userId) return { data: [], error: null };
  const localRows = () => readJsonArray(LOCAL_SESSIONS_KEY)
    .filter((s) => !s.user_id || String(s.user_id) === String(userId))
    .filter((s) => !sinceIso || String(s.ended_at || '') >= sinceIso);
  if (!supabase) return { data: localRows(), error: null };
  const res = await supabase
    .from('focus_sessions')
    .select('id, user_id, task_id, preset, elapsed_seconds, ended_reason, client_session_key, started_at, ended_at')
    .eq('user_id', userId)
    .gte('ended_at', sinceIso)
    .order('ended_at', { ascending: false })
    .limit(2000);
  if (res.error && isMissingFocusColumnError(res.error)) return { data: localRows(), error: null };
  return { data: res.data || [], error: res.error || null };
}

/** Permanently deletes a task for every member (shared). Uses the purge_entity RPC. */
export async function deleteTask(taskId, userId, options) {
  return purgeEntity('task', taskId, options);
}

/** Space writers hide a task for every member; read-only members hide it personally. */
export async function softDeleteTask(task, userId) {
  if (task?.workspace_id && userId) {
    const shared = await setOwnerSharedItemVisibility({ type: 'task', id: task.id, isHidden: true, userId });
    if (shared.error) return { error: shared.error };
    if (shared.shared) return { error: null, shared: true };
  }
  return hideItem({ type: 'task', id: task.id, workspaceId: task.workspace_id, userId });
}

/** Restores the owner's shared hide, or the caller's personal hide. */
export async function restoreTask(taskId, userId) {
  if (supabase && userId) {
    const hidden = await supabase
      .from('user_hidden_items')
      .select('workspace_id')
      .eq('user_id', userId)
      .eq('entity_type', 'task')
      .eq('entity_id', taskId)
      .maybeSingle();
    if (hidden.error) return { error: hidden.error };
    if (hidden.data?.workspace_id) {
      const shared = await setOwnerSharedItemVisibility({ type: 'task', id: taskId, isHidden: false, userId });
      if (shared.error) {
        if (isMissingSharedVisibilitySupport(shared.error)) return unhideItem({ type: 'task', id: taskId, userId });
        return { error: shared.error };
      }
      if (shared.shared) return { error: null };
    }
  }
  return unhideItem({ type: 'task', id: taskId, userId });
}
