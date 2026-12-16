/**
 * Task dependencies (space-shared) and pinned planner blocks (personal).
 * Tables come from migration 20261217120000. Until it is applied every call
 * returns `missing: true` and the planner simply works without them.
 */
import { supabase } from '../lib/supabase';
import { forgetShared, sharedRead } from '../lib/requestDedupe';

function isMissingTable(error, table) {
  if (!error) return false;
  const message = error.message || '';
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (message.includes(table) && /not find|does not exist/i.test(message))
  );
}

function wrap(table, { data, error }) {
  if (isMissingTable(error, table)) return { data: [], missing: true, error: null };
  return { data: data || [], missing: false, error: error || null };
}

/* ── Dependencies ─────────────────────────────────────────── */
export async function listTaskDependencies() {
  const res = await supabase.from('task_dependencies').select('task_id, depends_on_task_id, workspace_id, created_at').limit(2000);
  return wrap('task_dependencies', res);
}

/** taskId waits for dependsOnTaskId. Both must be in workspaceId. */
export async function addTaskDependency({ taskId, dependsOnTaskId, workspaceId }) {
  const res = await supabase
    .from('task_dependencies')
    .insert({ task_id: taskId, depends_on_task_id: dependsOnTaskId, workspace_id: workspaceId })
    .select('task_id, depends_on_task_id, workspace_id, created_at')
    .single();
  if (isMissingTable(res.error, 'task_dependencies')) return { data: null, missing: true, error: null };
  return { data: res.data || null, missing: false, error: res.error || null };
}

export async function removeTaskDependency(taskId, dependsOnTaskId) {
  const { error } = await supabase
    .from('task_dependencies')
    .delete()
    .eq('task_id', taskId)
    .eq('depends_on_task_id', dependsOnTaskId);
  return { error: error || null };
}

/* ── Pinned blocks ────────────────────────────────────────── */
/** The signed-in user's pins that have not ended more than a day ago. */
export function listPinnedBlocks(userId) {
  if (!userId) return Promise.resolve({ data: [], missing: false, error: null });
  return sharedRead('planning_pinned_blocks', userId, () => fetchPinnedBlocks(userId));
}

async function fetchPinnedBlocks(userId) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const res = await supabase
    .from('planning_pinned_blocks')
    .select('id, task_id, workspace_id, starts_at, ends_at')
    .eq('user_id', userId)
    .gte('ends_at', since)
    .order('starts_at', { ascending: true })
    .limit(500);
  return wrap('planning_pinned_blocks', res);
}

export async function pinBlock({ taskId, workspaceId, start, end }) {
  forgetShared('planning_pinned_blocks|');
  const res = await supabase
    .from('planning_pinned_blocks')
    .insert({ task_id: taskId, workspace_id: workspaceId, starts_at: start, ends_at: end })
    .select('id, task_id, workspace_id, starts_at, ends_at')
    .single();
  if (isMissingTable(res.error, 'planning_pinned_blocks')) return { data: null, missing: true, error: null };
  return { data: res.data || null, missing: false, error: res.error || null };
}

export async function unpinBlock(id) {
  forgetShared('planning_pinned_blocks|');
  const { error } = await supabase.from('planning_pinned_blocks').delete().eq('id', id);
  return { error: error || null };
}
