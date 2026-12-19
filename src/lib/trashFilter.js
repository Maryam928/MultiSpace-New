/**
 * Trash rule: an item in the Trash does not exist anywhere else in the app.
 * Its links (journey milestone, schedule, file -> task…) are kept in the database
 * but ignored, so restoring the item brings them back. They are never deleted on
 * trashing: in a shared Space that would remove them for the other members too.
 *
 * `trash` = { task, file, space }: Sets of trashed ids. Pure functions.
 */
const inTrashedSpace = (row, trash) => Boolean(row.workspace_id && trash.space?.has(row.workspace_id));

/** Tasks, files or events without the trashed ones, nor anything inside a trashed Space. */
export function dropTrashed(type, rows, trash) {
  return (rows || [])
    .filter((row) => !trash[type]?.has(row.id) && !inTrashedSpace(row, trash))
    .map((row) => (row.linked_task_id && trash.task?.has(row.linked_task_id) ? { ...row, linked_task_id: null } : row));
}

/** Ids of every task to treat as missing: trashed itself, or inside a trashed Space. */
export function trashedTaskIds(tasks, trash) {
  const ids = new Set(trash.task);
  for (const task of tasks || []) if (inTrashedSpace(task, trash)) ids.add(task.id);
  return ids;
}

/** A journey whose milestones only list linked tasks that are not in the Trash. */
export function withoutTrashedLinks(journey, taskIds) {
  if (!journey || !taskIds?.size) return journey;
  return {
    ...journey,
    milestones: journey.milestones.map((m) => ({ ...m, task_ids: (m.task_ids || []).filter((id) => !taskIds.has(id)) })),
  };
}
