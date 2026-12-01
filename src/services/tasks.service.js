/**
 * MultiSpace · Tasks Service
 * --------------------------
 * Handles task management for individual spaces using Supabase.
 */
import { supabase } from '../lib/supabase';
import {
  friendlyTaskError,
  normalizeTaskRow,
  normalizeTaskRows,
  shouldRetryCanceledStatus,
} from './tasks.helpers';

export { friendlyTaskError, normalizeTaskRow, normalizeTaskRows, shouldRetryCanceledStatus };

const TASK_COLUMNS = 'id, user_id, workspace_id, title, description, status, priority, estimated_minutes, deadline, arrival_at, completed_at, created_at, updated_at';

export async function getTasksForWorkspace(workspaceId) {
  if (!supabase || !workspaceId) return { data: [], error: null };
  const res = await supabase
    .from('tasks')
    .select(TASK_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
  return res.data ? { ...res, data: normalizeTaskRows(res.data) } : res;
}

export async function getAllTasksForUser(userId) {
  if (!supabase || !userId) return { data: [], error: null };
  const res = await supabase
    .from('tasks')
    .select(TASK_COLUMNS)
    .order('created_at', { ascending: false });
  return res.data ? { ...res, data: normalizeTaskRows(res.data) } : res;
}

export async function createTask({ userId, workspaceId, title, description, status, priority, estimatedMinutes, deadline, arrivalAt }) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  const row = {
    user_id: userId,
    workspace_id: workspaceId,
    title: (title || '').trim(),
    description: description ? description.trim() : null,
    status: status || 'todo',
    priority: priority ? Number(priority) : 3,
    estimated_minutes: estimatedMinutes ? Number(estimatedMinutes) : 30,
    deadline: deadline ? new Date(deadline).toISOString() : null,
    arrival_at: arrivalAt ? new Date(arrivalAt).toISOString() : new Date().toISOString(),
  };

  let res = await supabase
    .from('tasks')
    .insert(row)
    .select(TASK_COLUMNS)
    .single();

  if (res.error && shouldRetryCanceledStatus(res.error, row.status)) {
    const retry = await supabase
      .from('tasks')
      .insert({ ...row, status: 'canceled' })
      .select(TASK_COLUMNS)
      .single();
    if (!retry.error) res = retry;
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
  if (patch.estimatedMinutes !== undefined) updates.estimated_minutes = Number(patch.estimatedMinutes);
  if (patch.estimated_minutes !== undefined) updates.estimated_minutes = Number(patch.estimated_minutes);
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

  // Compatibility fallback for live databases whose tasks_status_check expects 'canceled' (1 L).
  if (res.error && shouldRetryCanceledStatus(res.error, updates.status)) {
    const retry = await supabase
      .from('tasks')
      .update({ ...updates, status: 'canceled' })
      .eq('id', taskId)
      .select(TASK_COLUMNS)
      .single();
    if (!retry.error) res = retry;
  }

  return res.data ? { ...res, data: normalizeTaskRow(res.data) } : res;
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
