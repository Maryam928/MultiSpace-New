/**
 * Space Suspend and Isolate. Two independent settings:
 *
 *  - Suspended (shared, on the Space row, owner only): the Space is FROZEN
 *    for every member. Everything stays readable; the database refuses any
 *    change until it is resumed. It is left out of global planning and the
 *    Dashboard's active counters, and still listed (read-only) elsewhere.
 *  - Isolated (personal, per user): the Space works normally inside, but is
 *    left out of this person's global Task Manager, global Smart Scheduler,
 *    Dashboard totals and global Focus list. Other members are not affected.
 */

/** True when the Space rows carry the shared suspension column (freeze migration applied). */
export function hasSharedSuspension(workspaces = []) {
  return workspaces.some((space) => space && Object.prototype.hasOwnProperty.call(space, 'is_suspended'));
}

/**
 * Applies this person's isolation rows to Spaces. Suspension comes from the
 * Space row; before the freeze migration it falls back to the old
 * browser-only list.
 */
export function mergeSpacePreferences(workspaces = [], rows = null, legacySuspendedIds = []) {
  const byId = new Map((rows || []).map((row) => [String(row.workspace_id), row]));
  const legacy = new Set((legacySuspendedIds || []).map(String));
  const shared = hasSharedSuspension(workspaces);
  return workspaces.map((space) => {
    const row = byId.get(String(space.id));
    const isSuspended = shared ? Boolean(space.is_suspended) : legacy.has(String(space.id));
    return { ...space, is_suspended: isSuspended, is_isolated: Boolean(row?.is_isolated) };
  });
}

/** A suspended Space is read-only for everyone until the owner resumes it. */
export function isSpaceFrozen(space) {
  return Boolean(space?.is_suspended);
}

/** Spaces whose tasks stay out of this person's global lists and totals. */
export function isolatedSpaceIds(workspaces = []) {
  return new Set(workspaces.filter((space) => space?.is_isolated).map((space) => String(space.id)));
}

/** Spaces that do not take part in this person's global planning. */
export function planningExcludedSpaceIds(workspaces = []) {
  return new Set(
    workspaces.filter((space) => space?.is_isolated || space?.is_suspended).map((space) => String(space.id)),
  );
}

/** Drops tasks of the excluded Spaces. Tasks without a Space are kept. Never mutates. */
export function withoutSpaces(tasks = [], excludedIds = new Set()) {
  if (!excludedIds || excludedIds.size === 0) return tasks;
  return tasks.filter((task) => !task?.workspace_id || !excludedIds.has(String(task.workspace_id)));
}

/**
 * Old suspensions lived only in this browser. Once the Space rows carry the
 * shared column, returns the owned ones still to copy into the database.
 */
export function legacySuspensionsToMigrate(workspaces = [], legacySuspendedIds = [], userId = null) {
  if (!hasSharedSuspension(workspaces)) return [];
  const legacy = new Set((legacySuspendedIds || []).map(String));
  return workspaces
    .filter((space) => legacy.has(String(space.id)) && !space.is_suspended)
    .filter((space) => userId && String(space.user_id) === String(userId))
    .map((space) => String(space.id));
}
