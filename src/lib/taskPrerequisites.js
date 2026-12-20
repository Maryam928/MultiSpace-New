/**
 * "Task X waits for task Y": may X be started or finished yet?
 * The database has the final word (20261231280000_dependency_execution_guard.sql); this is the
 * same rule for what happens on the device first, like starting the timer.
 */
const CLOSED = new Set(['done', 'completed', 'cancelled', 'canceled']);

/**
 * The open tasks `taskId` waits for. Everyone assigned to a prerequisite has to finish it
 * (its shared status). One that is not in `tasks` was deleted or is in the Trash: ignored, as in the plan.
 */
export function openPrerequisites(taskId, dependencies, tasks) {
  const id = String(taskId ?? '');
  const before = new Set((dependencies || []).filter((d) => String(d.task_id) === id).map((d) => String(d.depends_on_task_id)));
  if (!id || !before.size) return [];
  return (tasks || []).filter((task) => before.has(String(task.id)) && !CLOSED.has(String(task.status || 'todo')));
}

/** The refusal, with the titles to name in the message (see taskErrorMessage). */
export function prerequisitesError(titles) {
  const names = (titles || []).filter(Boolean);
  return Object.assign(new Error(`Finish this first: ${names.join(', ')}`), { code: 'task_prerequisites_open', titles: names });
}
