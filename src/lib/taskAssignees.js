/**
 * Multi-assignee tasks — pure helpers shared by the services, the UI and the
 * planning engine (no Supabase import, so Node tests can use them).
 *
 * A task row keeps the SHARED fields. `task.assignees` holds each person's own
 * execution data: { user_id, status, estimated_minutes, original_estimated_minutes,
 * focus_seconds, completed_at }. The database derives `task.status` from them
 * (see 20261219120000_task_assignees.sql); `deriveCollectiveStatus` mirrors that
 * rule for optimistic UI updates and tests.
 *
 * Rows loaded before the migration have no `assignees`: they keep the old
 * meaning (the creator, `user_id`, is the only person working on the task).
 */

export const ASSIGNEE_STATUSES = ['todo', 'in_progress', 'done'];

const CANCELLED = new Set(['cancelled', 'canceled']);

const toInt = (v, fallback = 0) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
};

export function normalizeAssignee(row) {
  if (!row || !row.user_id) return null;
  const est = toInt(row.estimated_minutes);
  return {
    user_id: String(row.user_id),
    status: ASSIGNEE_STATUSES.includes(row.status) ? row.status : 'todo',
    estimated_minutes: est,
    original_estimated_minutes:
      row.original_estimated_minutes === null || row.original_estimated_minutes === undefined
        ? est
        : toInt(row.original_estimated_minutes, est),
    focus_seconds: toInt(row.focus_seconds),
    completed_at: row.completed_at || null,
    created_at: row.created_at || null,
  };
}

/** Normalised, de-duplicated list, oldest assignment first. */
export function normalizeAssignees(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const row of list) {
    const a = normalizeAssignee(row);
    if (!a || seen.has(a.user_id)) continue;
    seen.add(a.user_id);
    out.push(a);
  }
  return out.sort((x, y) => String(x.created_at || '').localeCompare(String(y.created_at || '')));
}

/** True when the task carries assignee data (the migration is applied). */
export function hasAssignees(task) {
  return Array.isArray(task?.assignees) && task.assignees.length > 0;
}

export function getMyAssignment(task, userId) {
  if (!userId || !hasAssignees(task)) return null;
  return task.assignees.find((a) => String(a.user_id) === String(userId)) || null;
}

/**
 * Is this person responsible for the task? Without assignee data the creator is.
 */
export function isTaskAssignee(task, userId) {
  if (!task || !userId) return false;
  if (hasAssignees(task)) return Boolean(getMyAssignment(task, userId));
  return !task.user_id || String(task.user_id) === String(userId);
}

/** Same rule as the database: done only when EVERY assignee is done. */
export function deriveCollectiveStatus(assignees, currentStatus = null) {
  if (CANCELLED.has(currentStatus)) return currentStatus;
  const list = Array.isArray(assignees) ? assignees : [];
  if (!list.length) return currentStatus || 'todo';
  if (list.every((a) => a.status === 'done')) return 'done';
  if (list.every((a) => a.status === 'todo')) return 'todo';
  return 'in_progress';
}

/** Shared summary fields derived from the assignments (mirrors the database). */
export function deriveTaskSummary(task) {
  if (!hasAssignees(task)) return task;
  const list = task.assignees;
  const open = list.filter((a) => a.status !== 'done');
  const status = deriveCollectiveStatus(list, task.status);
  const doneTimes = list.map((a) => a.completed_at).filter(Boolean).sort();
  return {
    ...task,
    status,
    // The database keeps the shared summary within 1..100000 (tasks_estimated_minutes_check).
    estimated_minutes: Math.min(100000, Math.max(1, ...(open.length ? open : list).map((a) => a.estimated_minutes))),
    original_estimated_minutes: Math.max(0, ...list.map((a) => a.original_estimated_minutes)),
    focus_seconds: list.reduce((sum, a) => sum + a.focus_seconds, 0),
    completed_at: status === 'done' ? doneTimes[doneTimes.length - 1] || task.completed_at || null : CANCELLED.has(status) ? task.completed_at : null,
  };
}

/** Returns a copy of the task with one person's assignment replaced (optimistic UI). */
export function withAssignment(task, userId, patch) {
  if (!hasAssignees(task)) return task;
  const assignees = task.assignees.map((a) => {
    if (String(a.user_id) !== String(userId)) return a;
    const next = { ...a, ...patch };
    next.completed_at = next.status === 'done' ? next.completed_at || new Date().toISOString() : null;
    return next;
  });
  return deriveTaskSummary({ ...task, assignees });
}

/**
 * The task as ONE person sees it in their own schedule: their status, their
 * estimate and remaining time. `shared_status` keeps the collective status
 * (used for dependencies). Returns null when the person is not an assignee.
 */
export function personalTaskView(task, userId) {
  if (!task) return null;
  if (!hasAssignees(task)) {
    return isTaskAssignee(task, userId) ? { ...task, shared_status: task.status } : null;
  }
  const mine = getMyAssignment(task, userId);
  if (!mine) return null;
  return {
    ...task,
    status: CANCELLED.has(task.status) ? task.status : mine.status,
    estimated_minutes: mine.estimated_minutes,
    original_estimated_minutes: mine.original_estimated_minutes,
    focus_seconds: mine.focus_seconds,
    completed_at: mine.completed_at,
    shared_status: task.status,
    my_assignment: mine,
  };
}

/**
 * "My tasks" for every global count (Dashboard, Tasks, Spaces totals, Resources "All spaces"):
 * tasks in Spaces where the person is Owner or Editor, leaving out read-only / suspended
 * Spaces and the Spaces the person isolated, each shown with the person's own status
 * (personalTaskView). One rule, so the pages cannot disagree.
 */
export function myActiveTasks(tasks = [], workspaces = [], userId, isolatedIds = new Set()) {
  const spaces = new Map(workspaces.map((space) => [String(space.id), space]));
  return tasks.flatMap((task) => {
    const id = task?.workspace_id ? String(task.workspace_id) : null;
    const space = id ? spaces.get(id) : null;
    if (!space || space.is_readonly || space.is_suspended || isolatedIds.has(id)) return [];
    if (!['owner', 'editor'].includes(space.my_role)) return [];
    const mine = personalTaskView(task, userId);
    return mine ? [mine] : [];
  });
}

/** Progress of a task as counts, e.g. { done: 1, total: 3 }. */
export function assigneeProgress(task) {
  if (!hasAssignees(task)) return { done: task?.status === 'done' ? 1 : 0, total: 1 };
  return { done: task.assignees.filter((a) => a.status === 'done').length, total: task.assignees.length };
}
