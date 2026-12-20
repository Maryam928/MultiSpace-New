/**
 * MultiSpace · Planning engine · busy-time sources
 * ------------------------------------------------
 * Converts real data into busy intervals. Never invents availability:
 * when a source is unavailable, the engine reports it instead of assuming the time is free.
 */
import { MINUTE_MS, toMs } from './time.js';

const INACTIVE_EVENT_STATUSES = new Set(['cancelled', 'canceled', 'done', 'completed']);

/** An event saved without a duration takes this long, on the board and in the plan. */
export const DEFAULT_EVENT_MINUTES = 30;

export function eventMinutes(event) {
  const minutes = Number(event?.duration_minutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_EVENT_MINUTES;
}

/** important_events rows -> busy intervals (starts_at + duration). */
export function importantEventsToBusy(events = []) {
  const out = [];
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || INACTIVE_EVENT_STATUSES.has(String(event.status || '').toLowerCase())) continue;
    const start = toMs(event.starts_at);
    if (start === null) continue;
    out.push({
      start,
      end: start + eventMinutes(event) * MINUTE_MS,
      source: 'important_event',
      id: event.id ?? null,
      title: event.title || '',
      workspaceId: event.workspace_id ?? null,
    });
  }
  return out;
}
