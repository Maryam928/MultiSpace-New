/**
 * The whole size of a task in minutes, which is its weight in a Journey.
 * `estimated_minutes` is what REMAINS: Focus deducts from it, so once there is focus
 * time the original estimate is used. With zero focus time nothing was deducted.
 */
export function taskSizeMinutes(task) {
  const remaining = Math.max(0, Number(task?.estimated_minutes) || 0);
  if (Number(task?.focus_seconds ?? NaN) === 0) return remaining;
  return Math.max(remaining, Number(task?.original_estimated_minutes) || 0);
}

const isDone = (task) => task.status === 'done' || task.status === 'completed';

/**
 * Focus seconds that count for a task, with `liveSeconds` from a running timer not saved yet.
 * An unfinished task stays just under its size: only finishing it gives the full weight.
 */
export function taskFocusCredit(task, liveSeconds = 0) {
  const size = taskSizeMinutes(task) * 60;
  if (isDone(task)) return size;
  const spent = Math.max(0, Number(task?.focus_seconds) || 0) + Math.max(0, Number(liveSeconds) || 0);
  return Math.min(spent, size * 0.99);
}

function uniqueMilestoneTasks(milestones = []) {
  const seenJourneyTasks = new Set();
  return milestones.map((milestone) => {
    const unique = new Map();
    for (const task of milestone.linkedTasks || []) {
      if (task?.id && !unique.has(task.id) && !seenJourneyTasks.has(task.id)) {
        unique.set(task.id, task);
        seenJourneyTasks.add(task.id);
      }
    }
    return [...unique.values()];
  });
}

/**
 * `focusCredit(task)` (seconds) makes weighted progress also count the time already spent on
 * unfinished tasks. Without it only finished tasks count.
 */
export function journeyProgressDetails(milestones = [], mode = 'equal', focusCredit = null) {
  const credit = (task) => (isDone(task) ? taskSizeMinutes(task) : mode === 'weighted' && focusCredit ? focusCredit(task) / 60 : 0);
  const tasksByMilestone = uniqueMilestoneTasks(milestones);
  const tasks = tasksByMilestone.flat();
  const completed = tasks.filter(isDone);
  const totalMinutes = tasks.reduce((sum, task) => sum + taskSizeMinutes(task), 0);
  const completedMinutes = tasks.reduce((sum, task) => sum + credit(task), 0);
  const missingEstimates = mode === 'weighted'
    ? tasks.filter((task) => !taskSizeMinutes(task)).length
    : 0;

  const milestoneShare = milestones.length ? 100 / milestones.length : 0;
  const milestoneBreakdown = milestones.map((milestone, index) => {
    const milestoneTasks = tasksByMilestone[index];
    const milestoneMissingEstimate = mode === 'weighted' && milestoneTasks.some((task) => !taskSizeMinutes(task));
    const milestoneTotalMinutes = milestoneTasks.reduce((sum, task) => sum + taskSizeMinutes(task), 0);
    const completedMilestoneTasks = milestoneTasks.filter((task) => task.status === 'done' || task.status === 'completed');
    // A milestone with no linked tasks has nothing to measure: its own status decides (Completed = its full share).
    const markedComplete = milestoneTasks.length === 0 && milestone.status === 'completed';
    const localProgress = markedComplete ? 100 : mode === 'weighted'
      ? (milestoneMissingEstimate ? null : milestoneTotalMinutes
        ? (milestoneTasks.reduce((sum, task) => sum + credit(task), 0) / milestoneTotalMinutes) * 100
        : 0)
      : milestoneTasks.length ? (completedMilestoneTasks.length / milestoneTasks.length) * 100 : 0;
    const taskContributions = milestoneTasks.map((task) => {
      const share = mode === 'weighted'
        ? (milestoneMissingEstimate || !milestoneTotalMinutes ? null : milestoneShare * taskSizeMinutes(task) / milestoneTotalMinutes)
        : (milestoneTasks.length ? milestoneShare / milestoneTasks.length : 0);
      const isComplete = task.status === 'done' || task.status === 'completed';
      return { taskId: task.id, share, completedContribution: isComplete && share !== null ? share : 0 };
    });
    const contribution = localProgress === null ? null : milestoneShare * localProgress / 100;

    return {
      milestoneId: milestone.id,
      share: milestoneShare,
      progress: localProgress,
      contribution,
      taskContributions,
    };
  });

  const progress = mode === 'weighted' && missingEstimates
    ? null
    : Math.round(milestoneBreakdown.reduce((sum, milestone) => sum + (milestone.contribution || 0), 0) * 10) / 10;

  return {
    progress,
    totalTasks: tasks.length,
    completedTasks: completed.length,
    totalMinutes,
    completedMinutes,
    missingEstimates,
    milestoneCount: milestones.length,
    milestones: milestoneBreakdown,
  };
}

export function journeyProgress(milestones = [], mode = 'equal') {
  return journeyProgressDetails(milestones, mode).progress;
}

/** After the last one, even when a milestone in the middle was deleted. */
export function nextMilestonePosition(milestones = []) {
  return milestones.reduce((max, m) => Math.max(max, Number(m.position) || 0), -1) + 1;
}
