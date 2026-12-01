/**
 * Pure helper utilities for task row normalization and Postgres constraint error mapping.
 * Kept separate from the Supabase client so Node unit tests can import it directly.
 */

/**
 * Normalizes a task record returned by Supabase to canonical app status values.
 * Live databases using 'canceled' (1 L) are mapped seamlessly to 'cancelled' (2 Ls).
 */
export function normalizeTaskRow(row) {
  if (!row || typeof row !== 'object') return row;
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
