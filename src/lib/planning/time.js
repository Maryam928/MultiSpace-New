/**
 * MultiSpace · Planning engine · time-zone helpers
 * ------------------------------------------------
 * Pure helpers (no React, no Supabase) for turning a user's local wall-clock
 * availability ("Sunday 09:00–17:00 in Africa/Cairo") into absolute UTC instants.
 * All instants inside the engine are epoch milliseconds.
 */

export const MINUTE_MS = 60 * 1000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

export function defaultTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const formatterCache = new Map();
function partsFormatter(timeZone) {
  if (!formatterCache.has(timeZone)) {
    formatterCache.set(
      timeZone,
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
  }
  return formatterCache.get(timeZone);
}

/** Local calendar parts of an instant in a time zone. month is 1-12, weekday 0=Sunday. */
export function zonedParts(ms, timeZone) {
  const parts = partsFormatter(timeZone).formatToParts(new Date(ms));
  const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  return {
    year,
    month,
    day,
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** Offset (ms) of a time zone from UTC at a given instant. */
// Clocks only change on quarter hours, so one lookup serves each 15 minutes.
const QUARTER_MS = 15 * MINUTE_MS;
const offsetCache = new Map();
function offsetAt(ms, timeZone) {
  const at = Math.floor(ms / QUARTER_MS) * QUARTER_MS;
  const key = `${timeZone}|${at}`;
  let offset = offsetCache.get(key);
  if (offset === undefined) {
    const p = zonedParts(at, timeZone);
    offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at;
    if (offsetCache.size > 20000) offsetCache.clear();
    offsetCache.set(key, offset);
  }
  return offset;
}

/** UTC instant of a local wall-clock time (y, m 1-12, d, minutesOfDay) in a time zone. */
export function zonedTimeToUtc(year, month, day, minutesOfDay, timeZone) {
  const naive = Date.UTC(year, month - 1, day, 0, minutesOfDay);
  let result = naive - offsetAt(naive, timeZone);
  // Second pass settles DST transitions.
  result = naive - offsetAt(result, timeZone);
  return result;
}

/** "HH:MM" -> minutes since midnight, or null when malformed. "24:00" is allowed as end of day. */
export function parseClock(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (m > 59 || h > 24 || (h === 24 && m !== 0)) return null;
  return h * 60 + m;
}

/** Epoch ms from an ISO string / Date / number, or null when invalid. */
export function toMs(value) {
  if (value === null || value === undefined || value === '') return null;
  const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** Value for a datetime-local input, shown in `timeZone`. */
export function toZonedInput(ms, timeZone) {
  if (!Number.isFinite(ms)) return '';
  const p = zonedParts(ms, timeZone);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Instant of a datetime-local value typed in `timeZone`, or null when incomplete. */
export function fromZonedInput(value, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(value || ''));
  if (!m) return null;
  return zonedTimeToUtc(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]) * 60 + Number(m[5]), timeZone);
}

/** Local calendar dates (in timeZone) from the day containing `fromMs` for `days` days. */
export function localDates(fromMs, days, timeZone) {
  const start = zonedParts(fromMs, timeZone);
  const base = Date.UTC(start.year, start.month - 1, start.day);
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(base + i * DAY_MS);
    out.push({
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      weekday: d.getUTCDay(),
      key: d.toISOString().slice(0, 10),
    });
  }
  return out;
}
