const OPEN = new Set(['todo', 'in_progress', 'pending']);
const SEVEN_DAYS = 7 * 86400000;
const FORTY_EIGHT_HOURS = 48 * 60 * 60 * 1000;

function eventEnd(event) {
  return new Date(event.starts_at).getTime() + Math.max(0, Number(event.duration_minutes || 0)) * 60000;
}

function eventsOverlap(a, b) {
  const aStart = new Date(a.starts_at).getTime();
  const bStart = new Date(b.starts_at).getTime();
  const aEnd = eventEnd(a);
  const bEnd = eventEnd(b);
  const aInstant = aEnd === aStart;
  const bInstant = bEnd === bStart;

  if (aInstant && bInstant) return aStart === bStart;
  if (aInstant) return aStart >= bStart && aStart < bEnd;
  if (bInstant) return bStart >= aStart && bStart < aEnd;
  return aStart < bEnd && bStart < aEnd;
}

function reviewOrder(a, b) {
  const aDeadline = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
  const bDeadline = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
  return aDeadline - bDeadline || (Number(a.priority) || 3) - (Number(b.priority) || 3);
}

export function buildScheduleInsights(tasks = [], events = [], now = new Date()) {
  const openTasks = tasks.filter((task) => OPEN.has(task.status) && task.status !== 'cancelled' && task.status !== 'done');
  const validTasks = openTasks.map((task) => {
    const estimate = Number(task.estimated_minutes);
    return {
      ...task,
      // Missing estimates stay unknown; they are never converted to zero work.
      remainingMinutes: Number.isFinite(estimate) && estimate > 0 ? estimate : null,
    };
  });
  const nowMs = now.getTime();
  const validEvents = events.filter((event) => {
    if (event.status !== 'scheduled' || !event.starts_at) return false;
    const start = new Date(event.starts_at).getTime();
    return Number.isFinite(start) && (start >= nowMs || eventEnd(event) >= nowMs);
  });
  const orderedEvents = [...validEvents].sort(
    (a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime() || String(a.id).localeCompare(String(b.id)),
  );
  const insights = [];

  for (const [eventIndex, event] of orderedEvents.entries()) {
    const at = new Date(event.starts_at);
    const relevant = validTasks.filter((task) => {
      if (!task.deadline) return false;
      const due = new Date(task.deadline).getTime();
      return Number.isFinite(due) && Math.abs(at.getTime() - due) <= SEVEN_DAYS;
    });
    // Report each pair once, so the same calendar collision does not appear twice.
    const overlaps = orderedEvents.slice(eventIndex + 1).filter((other) => eventsOverlap(event, other));
    const imminent = at.getTime() - nowMs <= FORTY_EIGHT_HOURS;
    if (!overlaps.length && !(imminent && relevant.length > 0)) continue;

    const prioritizedTasks = [...relevant].sort(reviewOrder);
    const knownPreparationMinutes = relevant.reduce((sum, task) => sum + (task.remainingMinutes || 0), 0);
    const missingEstimates = relevant.filter((task) => task.remainingMinutes === null).length;
    const hasRecordedOverlap = overlaps.length > 0;
    const explanation = hasRecordedOverlap
      ? `${overlaps.length} scheduled event${overlaps.length === 1 ? '' : 's'} have recorded times that overlap ${event.title}. This is a calendar-time overlap between events.`
      : `${relevant.length} unfinished task deadline${relevant.length === 1 ? ' is' : 's are'} within seven days of ${event.title}, which starts within 48 hours. This is potential workload pressure, not a confirmed time overlap; available work hours are unknown.`;
    const estimateNote = missingEstimates
      ? ` ${missingEstimates} related task${missingEstimates === 1 ? ' has' : 's have'} no estimate; ${knownPreparationMinutes} minutes is only the known minimum and total preparation time is unknown.`
      : relevant.length
        ? ` The related tasks have ${knownPreparationMinutes} estimated minutes in total; available work hours are unknown.`
        : '';

    insights.push({
      id: `event-${event.id}`,
      kind: hasRecordedOverlap ? 'event_overlap' : 'deadline_pressure',
      event,
      overlaps,
      tasks: prioritizedTasks,
      title: event.title,
      explanation: `${explanation}${estimateNote}`,
      impact: hasRecordedOverlap
        ? `${overlaps.length} recorded event time${overlaps.length === 1 ? '' : 's'} overlap.`
        : `${relevant.length} nearby unfinished task deadline${relevant.length === 1 ? '' : 's'}; preparation time may be incomplete.`,
      suggestedTaskId: prioritizedTasks[0]?.id || null,
      recommendation: prioritizedTasks.length
        ? `Review “${prioritizedTasks[0].title}” first based on its deadline and priority. Choose an earlier work time only after checking your availability.`
        : 'Review the overlapping event times and adjust a commitment only if your actual availability requires it.',
      suggestedDeadline: null,
    });
  }

  const dated = validTasks.filter((task) => task.deadline);
  const buckets = new Map();
  for (const task of dated) {
    const deadline = new Date(task.deadline);
    if (!Number.isFinite(deadline.getTime())) continue;
    const key = new Date(deadline.getTime() - deadline.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const day = buckets.get(key) || [];
    day.push(task);
    buckets.set(key, day);
  }

  for (const [day, dayTasks] of buckets) {
    if (dayTasks.length < 2) continue;
    const knownMinutes = dayTasks.reduce((sum, task) => sum + (task.remainingMinutes || 0), 0);
    const missingEstimates = dayTasks.filter((task) => task.remainingMinutes === null).length;
    if (knownMinutes < 240 && missingEstimates === 0) continue;
    const lowerPriorityTask = [...dayTasks].sort((a, b) => (Number(b.priority) || 3) - (Number(a.priority) || 3))[0];
    const estimateNote = missingEstimates
      ? `${missingEstimates} task duration${missingEstimates === 1 ? ' is' : 's are'} unknown, so the total workload cannot be calculated.`
      : `${knownMinutes} estimated minutes of work fall on that date.`;
    insights.push({
      id: `load-${day}`,
      kind: 'workload_cluster',
      title: day,
      tasks: dayTasks,
      explanation: `${dayTasks.length} unfinished tasks are due on ${day}. ${estimateNote} Available time is unknown, so this is a potential workload flag, not a confirmed conflict.`,
      recommendation: `Review lower-priority tasks such as “${lowerPriorityTask.title}” and consider spreading work earlier if your availability allows.`,
      impact: `${knownMinutes} known estimated minutes${missingEstimates ? `; ${missingEstimates} missing estimate${missingEstimates === 1 ? '' : 's'}` : ''}.`,
      suggestedTaskId: lowerPriorityTask.id || null,
      suggestedDeadline: null,
    });
  }

  return insights;
}
