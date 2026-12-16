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

export function journeyProgressDetails(milestones = [], mode = 'equal') {
  const tasksByMilestone = uniqueMilestoneTasks(milestones);
  const tasks = tasksByMilestone.flat();
  const completed = tasks.filter((task) => task.status === 'done' || task.status === 'completed');
  const estimatedTasks = tasks.filter((task) => Number(task.estimated_minutes) > 0);
  const totalMinutes = estimatedTasks.reduce((sum, task) => sum + Number(task.estimated_minutes), 0);
  const completedMinutes = completed.reduce((sum, task) => sum + (Number(task.estimated_minutes) > 0 ? Number(task.estimated_minutes) : 0), 0);
  const missingEstimates = mode === 'weighted'
    ? tasks.filter((task) => !(Number(task.estimated_minutes) > 0)).length
    : 0;

  const milestoneShare = milestones.length ? 100 / milestones.length : 0;
  const milestoneBreakdown = milestones.map((milestone, index) => {
    const milestoneTasks = tasksByMilestone[index];
    const milestoneMissingEstimate = mode === 'weighted' && milestoneTasks.some((task) => !(Number(task.estimated_minutes) > 0));
    const milestoneTotalMinutes = milestoneTasks.reduce((sum, task) => sum + (Number(task.estimated_minutes) > 0 ? Number(task.estimated_minutes) : 0), 0);
    const completedMilestoneTasks = milestoneTasks.filter((task) => task.status === 'done' || task.status === 'completed');
    // A milestone with no linked tasks has nothing to measure: its own status decides (Completed = its full share).
    const markedComplete = milestoneTasks.length === 0 && milestone.status === 'completed';
    const localProgress = markedComplete ? 100 : mode === 'weighted'
      ? (milestoneMissingEstimate ? null : milestoneTotalMinutes
        ? (completedMilestoneTasks.reduce((sum, task) => sum + Number(task.estimated_minutes), 0) / milestoneTotalMinutes) * 100
        : 0)
      : milestoneTasks.length ? (completedMilestoneTasks.length / milestoneTasks.length) * 100 : 0;
    const taskContributions = milestoneTasks.map((task) => {
      const share = mode === 'weighted'
        ? (milestoneMissingEstimate || !milestoneTotalMinutes ? null : milestoneShare * Number(task.estimated_minutes) / milestoneTotalMinutes)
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
