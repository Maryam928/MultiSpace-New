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

/**
 * Google Calendar feed (app-feed `view` of kind 'google-calendar') -> busy intervals.
 * All-day events are not treated as busy (they are usually reminders/holidays);
 * they are returned separately so the UI can show them.
 *
 * @param {object|null} view  app-feed view, or null when the calendar is not connected
 * @param {object} [opts]
 * @param {'connected'|'not_connected'|'error'} [opts.status]
 * @returns {{ status: string, busy: Array, allDay: Array, coverageEnd: number|null }}
 */
export function calendarViewToBusy(view, { status } = {}) {
  if (!view || view.kind !== 'google-calendar' || !Array.isArray(view.events)) {
    return { status: status && status !== 'connected' ? status : 'not_connected', busy: [], allDay: [], coverageEnd: null };
  }
  const busy = [];
  const allDay = [];
  for (const e of view.events) {
    if (e?.allDay) {
      allDay.push({ id: e.id, title: e.title || '', date: e.start });
      continue;
    }
    const start = toMs(e?.start);
    const end = toMs(e?.end);
    if (start === null || end === null || end <= start) continue;
    busy.push({ start, end, source: 'google_calendar', id: e.id ?? null, title: e.title || '' });
  }
  // app-feed returns at most 30 events for the next 14 days. When the list is full,
  // the real coverage ends at the last returned event, not at day 14.
  const coverageEnd = view.events.length >= 30 && busy.length
    ? Math.max(...busy.map((b) => b.end))
    : null;
  return { status: 'connected', busy, allDay, coverageEnd };
}
