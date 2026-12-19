/**
 * MultiSpace · Planning engine · Important Event preparation summary.
 * Pure: reads tasks, links and a plan from buildPlan(); changes nothing.
 *
 * Progress is work-based: a finished task counts its original estimate (or its
 * tracked focus time); an open task counts the part of its original estimate that
 * is no longer remaining. estimated_minutes is the remaining time, as everywhere.
 */
import { MINUTE_MS, toMs } from './time.js';

const DONE = new Set(['done', 'completed']);
const DROPPED = new Set(['cancelled', 'canceled']);
const INACTIVE_EVENT = new Set(['cancelled', 'canceled', 'completed', 'done']);

/** eventId -> [taskId] from rows of important_event_tasks. */
export function groupPrepLinks(links = []) {
  const map = new Map();
  for (const l of Array.isArray(links) ? links : []) {
    const eventId = String(l.event_id ?? l.eventId ?? '');
    const taskId = String(l.task_id ?? l.taskId ?? '');
    if (!eventId || !taskId) continue;
    if (!map.has(eventId)) map.set(eventId, []);
    map.get(eventId).push(taskId);
  }
  return map;
}

/** Preparation cut-off: event start minus its lead time (ms), or null. */
export function prepCutoff(event) {
  const start = toMs(event?.starts_at);
  if (start === null) return null;
  return start - Math.max(0, Number(event.prep_lead_minutes) || 0) * MINUTE_MS;
}

/**
 * Can this task prepare for this event? Returns null when it fits, otherwise why not:
 * - event_started:  the event has already started
 * - window_passed:  the event's "ready by" time has passed
 * - starts_after:   the task only becomes available at or after that time
 * - deadline_after: the task's deadline is later than that time (fixable: move it)
 */
export function prepLinkIssue(event, task, now = Date.now()) {
  const start = toMs(event?.starts_at);
  const cutoff = prepCutoff(event);
  if (start === null || INACTIVE_EVENT.has(String(event.status || '').toLowerCase())) return null;
  if (start <= now) return { type: 'event_started', cutoff };
  if (cutoff <= now) return { type: 'window_passed', cutoff };
  const arrival = toMs(task?.arrival_at);
  if (arrival !== null && arrival >= cutoff) return { type: 'starts_after', cutoff, arrival };
  const deadline = toMs(task?.deadline);
  if (deadline !== null && deadline > cutoff) return { type: 'deadline_after', cutoff, deadline };
  return null;
}

/**
 * @returns {{eventId, state, taskIds, openTaskIds, doneCount, openCount, totalMinutes,
 *   doneMinutes, remainingMinutes, scheduledMinutes, unscheduledMinutes, needsEstimate,
 *   progress, cutoff}}
 * state: 'none' (no preparation tasks) | 'ready' (all done) | 'past' | 'inactive'
 *        | 'at_risk' (not all remaining work fits before the cut-off) | 'on_track'
 */
export function summarizePreparation(event, tasks = [], taskIds = [], plan = null, now = Date.now()) {
  const byId = new Map((Array.isArray(tasks) ? tasks : []).map((t) => [String(t.id), t]));
  const results = new Map((plan?.tasks || []).map((r) => [String(r.taskId), r]));
  const ids = taskIds.map(String).filter((id) => byId.has(id) && !DROPPED.has(String(byId.get(id).status || '').toLowerCase()));
  const out = {
    eventId: String(event?.id ?? ''),
    taskIds: ids,
    openTaskIds: [],
    doneCount: 0,
    openCount: 0,
    totalMinutes: 0,
    doneMinutes: 0,
    remainingMinutes: 0,
    scheduledMinutes: 0,
    unscheduledMinutes: 0,
    needsEstimate: 0,
    progress: null,
    cutoff: prepCutoff(event),
    state: 'none',
  };
  for (const id of ids) {
    const t = byId.get(id);
    const remaining = Math.max(0, Math.round(Number(t.estimated_minutes) || 0));
    const original = Math.max(0, Math.round(Number(t.original_estimated_minutes) || 0));
    const tracked = Math.round((Number(t.focus_seconds) || 0) / 60);
    if (DONE.has(String(t.status || '').toLowerCase())) {
      const worth = original || tracked || remaining;
      out.doneCount += 1;
      out.totalMinutes += worth;
      out.doneMinutes += worth;
      continue;
    }
    out.openCount += 1;
    out.openTaskIds.push(id);
    if (remaining <= 0) out.needsEstimate += 1;
    const total = Math.max(original, remaining);
    out.totalMinutes += total;
    out.doneMinutes += total - remaining;
    out.remainingMinutes += remaining;
    const r = results.get(id);
    if (r && remaining > 0) {
      out.scheduledMinutes += r.scheduledMinutes || 0;
      out.unscheduledMinutes += r.outcome === 'deferred_focus' ? 0 : Math.max(0, remaining - (r.scheduledMinutes || 0));
    } else if (remaining > 0) {
      out.unscheduledMinutes += remaining;
    }
  }
  if (out.totalMinutes > 0) out.progress = out.doneMinutes / out.totalMinutes;
  else if (ids.length) out.progress = out.doneCount / ids.length;

  const start = toMs(event?.starts_at);
  if (!ids.length) out.state = 'none';
  else if (out.openCount === 0) out.state = 'ready';
  else if (INACTIVE_EVENT.has(String(event?.status || '').toLowerCase())) out.state = 'inactive';
  else if (start !== null && start <= now) out.state = 'past';
  else if (out.unscheduledMinutes > 0 || out.needsEstimate > 0) out.state = 'at_risk';
  else out.state = 'on_track';
  return out;
}
