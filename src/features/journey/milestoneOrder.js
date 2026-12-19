// True when every milestone before this one is completed, so this one may start.
export function earlierMilestonesDone(milestones = [], id) {
  const ordered = [...milestones].sort((a, b) => a.position - b.position);
  const index = ordered.findIndex((row) => row.id === id);
  return index >= 0 && ordered.slice(0, index).every((row) => row.status === 'completed');
}
