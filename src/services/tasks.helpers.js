/**
 * Pure helper utilities for task row normalization and Postgres constraint error mapping.
 * Kept separate from the Supabase client so Node unit tests can import it directly.
 */
import { normalizeAssignees } from '../lib/taskAssignees.js';
import { prerequisitesError } from '../lib/taskPrerequisites.js';

export {
  assigneeProgress,
  deriveCollectiveStatus,
  deriveTaskSummary,
  getMyAssignment,
  hasAssignees,
  isTaskAssignee,
  normalizeAssignees,
  personalTaskView,
  withAssignment,
} from '../lib/taskAssignees.js';

/**
 * Normalizes a task record returned by Supabase to canonical app status values.
 * Live databases using 'canceled' (1 L) are mapped seamlessly to 'cancelled' (2 Ls).
 */
export function normalizeTaskRow(row) {
  if (!row || typeof row !== 'object') return row;
  // Embedded `task_assignees(...)` from PostgREST becomes `assignees`.
  if (Object.prototype.hasOwnProperty.call(row, 'task_assignees')) {
    const { task_assignees: embedded, ...rest } = row;
    return normalizeTaskRow({ ...rest, assignees: normalizeAssignees(embedded) });
  }
  const normalizedStatus = row.status === 'canceled' ? 'cancelled' : row.status;
  const focusSeconds = Math.max(0, Math.round(Number(row.focus_seconds) || 0));
  const est = Math.max(0, Math.round(Number(row.estimated_minutes) || 0));
  const origEst =
    row.original_estimated_minutes !== undefined && row.original_estimated_minutes !== null
      ? Math.max(0, Math.round(Number(row.original_estimated_minutes) || 0))
      : Math.max(est, est + Math.floor(focusSeconds / 60));

  if (
    normalizedStatus === row.status &&
    row.focus_seconds === focusSeconds &&
    row.original_estimated_minutes === origEst
  ) {
    return row;
  }
  return {
    ...row,
    status: normalizedStatus,
    focus_seconds: focusSeconds,
    original_estimated_minutes: origEst,
  };
}

export function isMissingFocusColumnError(error) {
  const combined = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
  return (
    error?.code === 'PGRST202' ||
    error?.code === '42883' ||
    error?.code === '42P01' ||
    (/(focus_seconds|original_estimated_minutes|focus_sessions|record_task_focus_session)/i.test(combined) &&
      /column|schema cache|does not exist|could not find/i.test(combined))
  );
}

/** The assignee table/relationship is not in the database yet (migration not applied). */
export function isMissingAssigneesError(error) {
  const combined = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
  return (
    error?.code === 'PGRST200' ||
    error?.code === 'PGRST202' ||
    error?.code === '42P01' ||
    (/(task_assignees|set_task_assignees|update_my_task_assignment)/i.test(combined) &&
      /relationship|schema cache|does not exist|could not find/i.test(combined))
  );
}

export function normalizeTaskRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map(normalizeTaskRow);
}

/**
 * Returns true when a Postgres 23514 check constraint failure looks like a status check
 * mismatch while attempting to save status = 'cancelled' (allowing one retry with 'canceled').
 */
export function shouldRetryCanceledStatus(error, attemptedStatus) {
  if (attemptedStatus !== 'cancelled' || !error) return false;
  const message = String(error?.message || '');
  const details = String(error?.details || '');
  const combined = `${message} ${details}`;

  if (/tasks_title_check|tasks_priority_check|tasks_estimated_minutes_check/i.test(combined)) {
    return false;
  }

  return (
    error.code === '23514' ||
    /tasks_status_check|status_check|check constraint/i.test(combined)
  );
}

/**
 * Maps Supabase/Postgres task errors to accurate, human-friendly messages.
 * Never assumes every 23514 constraint violation is a title length error.
 */
export function friendlyTaskError(error) {
  const rawMessage = String(error?.message || 'Failed to save task.');
  const details = String(error?.details || '');
  const combined = `${rawMessage} ${details}`;
  const hint = String(error?.hint || '');
  // Already translated to one of the app's own codes.
  if (/^(space_suspended|task_[a-z_]+)$/.test(String(error?.code || ''))) return error;

  // Suspended Space: frozen by 20261231150000_space_suspension_freeze.sql.
  if (/space_suspended/.test(`${combined} ${hint}`)) {
    return Object.assign(new Error('This Space is suspended. Resume it to make changes.'), { code: 'space_suspended' });
  }

  // Multi-assignee rules (20261219120000_task_assignees.sql). `code` lets the UI translate.
  if (hint === 'task_not_assignee') {
    return Object.assign(new Error('Only the people assigned to this task can update their own progress.'), { code: 'task_not_assignee' });
  }
  // Adding / taking off time (20261231300000_estimate_adjust_and_part_done_notice.sql).
  if (hint === 'estimate_delta_over_left') {
    return Object.assign(new Error('You can take off at most the time that is left.'), { code: 'task_estimate_over_left' });
  }
  if (hint === 'estimate_delta_empty' || hint === 'estimate_delta_too_big') {
    return Object.assign(new Error('Choose how many minutes to add or take off.'), { code: 'task_estimate_delta_invalid' });
  }
  if (hint === 'task_assignee_not_eligible') {
    return Object.assign(new Error('Only the Space owner and editors can be assigned to a task.'), { code: 'task_assignee_not_eligible' });
  }
  if (hint === 'task_assignees_empty') {
    return Object.assign(new Error('A task needs at least one assignee.'), { code: 'task_assignees_empty' });
  }
  if (hint === 'task_assignees_forbidden') {
    return Object.assign(new Error('Only the Space owner and editors can manage assignees.'), { code: 'task_assignees_forbidden' });
  }

  if (hint === 'task_prerequisites_open') {
    let titles = [];
    try { titles = JSON.parse(details); } catch { /* the message still says what is wrong */ }
    return prerequisitesError(Array.isArray(titles) ? titles : []);
  }
  if (hint === 'task_conflict') {
    return Object.assign(new Error('Someone else changed this task after it was opened. Nothing was overwritten.'), { code: 'task_conflict' });
  }
  if (hint === 'task_dates_order') {
    return Object.assign(new Error('The deadline must be after the "Available from" time.'), { code: 'task_dates_order' });
  }

  if (/tasks_title_check|title_check/i.test(combined)) {
    return new Error('Task title must be between 1 and 200 characters.');
  }
  if (/tasks_status_check|status_check|\bstatus\b/i.test(combined)) {
    return new Error(
      'This task status is rejected by the database status check constraint. Run the tasks status migration (20261201120000_fix_tasks_status_check.sql) in Supabase.',
    );
  }
  if (/tasks_priority_check|priority_check/i.test(combined)) {
    return new Error('Task priority must be between 1 and 5.');
  }
  if (/tasks_estimated_minutes_check|estimated_minutes/i.test(combined)) {
    return new Error('Estimated duration must be 0 or greater.');
  }
  if (error?.code === '23514') {
    return new Error(rawMessage);
  }
  return error instanceof Error ? error : new Error(rawMessage);
}

/**
 * Message for the UI in the current language: multi-assignee errors are translated
 * (keys `tasks.assignees.error.<code>`), anything else keeps its friendly message.
 */
export function taskErrorMessage(error, t) {
  const friendly = friendlyTaskError(error);
  if (friendly?.code === 'space_suspended' && typeof t === 'function') {
    const text = t('spacePrefs.frozenError');
    if (text && text !== 'spacePrefs.frozenError') return text;
  }
  if (friendly?.code === 'task_prerequisites_open' && typeof t === 'function') {
    return t('tasks.prerequisites.open', { tasks: (friendly.titles || []).map((title) => `“${title}”`).join(t('tasks.prerequisites.join')) });
  }
  if (friendly?.code && typeof t === 'function') {
    const key = `tasks.assignees.error.${friendly.code}`;
    const text = t(key);
    if (text && text !== key) return text;
  }
  return friendly?.message || '';
}
