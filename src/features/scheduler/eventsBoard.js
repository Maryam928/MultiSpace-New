import { MINUTE_MS, eventMinutes, toMs, zonedParts } from '../../lib/planning/index.js';

const DAY = 864e5;
const CLOSED = new Set(['cancelled', 'canceled', 'completed', 'done']);

export const EMPTY_EVENT_FILTERS = { query: '', type: 'all', space: 'all', importantOnly: false, prepOnly: false };

export const isImportantEvent = (event) => ['high', 'critical'].includes(event?.impact);
const endOf = (event) => toMs(event.starts_at) + eventMinutes(event) * MINUTE_MS;

/** Events still ahead (or happening now), soonest first; then the finished and cancelled ones, newest first. */
export function splitEvents(events, now) {
  const coming = [];
  const ended = [];
  for (const event of events || []) {
    if (toMs(event?.starts_at) === null) continue;
    const closed = CLOSED.has(String(event.status || '').toLowerCase()) || endOf(event) <= now;
    (closed ? ended : coming).push(event);
  }
  coming.sort((a, b) => toMs(a.starts_at) - toMs(b.starts_at));
  ended.sort((a, b) => toMs(b.starts_at) - toMs(a.starts_at));
  return { coming, ended };
}

/**
 * The first open event that shares time with `draft`, or null. Back-to-back events are fine.
 * It looks at the person's own events in every Space, plus the events of the draft's Space.
 * An edit that leaves the time alone is never refused, so an older clash can still be renamed.
 */
export function findEventClash(draft, events, { userId, id = null } = {}) {
  const isClosed = (event) => CLOSED.has(String(event.status || '').toLowerCase());
  const start = toMs(draft?.starts_at);
  if (start === null || isClosed(draft)) return null;
  const end = endOf(draft);
  const saved = id == null ? null : (events || []).find((e) => String(e.id) === String(id));
  if (saved && !isClosed(saved) && toMs(saved.starts_at) === start && endOf(saved) === end) return null;
  return (events || [])
    .filter((e) => String(e.id) !== String(id) && !isClosed(e) && toMs(e.starts_at) !== null
      && (String(e.user_id) === String(userId) || (draft.workspace_id && String(e.workspace_id) === String(draft.workspace_id)))
      && toMs(e.starts_at) < end && endOf(e) > start)
    .sort((a, b) => toMs(a.starts_at) - toMs(b.starts_at))[0] || null;
}

/** `prepOf(event)` is the preparation summary: "needs preparation" means linked tasks are still open. */
export function filterEvents(events, filters, prepOf = () => null) {
  const query = (filters.query || '').trim().toLowerCase();
  return (events || []).filter((event) => (
    (!query || `${event.title || ''} ${event.location || ''}`.toLowerCase().includes(query))
    && (filters.type === 'all' || (event.event_type || 'other') === filters.type)
    && (filters.space === 'all' || String(event.workspace_id || 'personal') === String(filters.space))
    && (!filters.importantOnly || isImportantEvent(event))
    && (!filters.prepOnly || (prepOf(event)?.openCount || 0) > 0)
  ));
}

/** Calendar days between today and the event in the schedule's time zone (tonight to 1 AM is 1, not 0). */
export function daysUntil(ms, now, timeZone) {
  const dayOf = (value) => {
    const p = zonedParts(value, timeZone);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  return Math.round((dayOf(ms) - dayOf(now)) / DAY);
}

/** Which "how long left" text fits: Arabic words 2, 3–10 and 11+ differently. */
export function countdownKey(event, now, timeZone) {
  const start = toMs(event.starts_at);
  if (start <= now) return { key: 'now', n: 0 };
  const n = daysUntil(start, now, timeZone);
  if (n <= 0) return { key: 'today', n: 0 };
  if (n === 1) return { key: 'tomorrow', n };
  const form = new Intl.PluralRules('ar').select(n);
  return { key: form === 'two' || form === 'few' ? form : 'many', n };
}
