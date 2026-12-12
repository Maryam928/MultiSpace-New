/**
 * MultiSpace · Planning engine · availability
 * -------------------------------------------
 * Local, user-editable working hours. Phase 1 keeps these in the browser only
 * (no database table yet). Default: Sunday–Thursday, 09:00–17:00.
 *
 * Shape:
 * {
 *   timeZone: 'Africa/Cairo',
 *   days: { 0: [{ start: '09:00', end: '17:00' }], 1: [...], ... }   // 0 = Sunday
 *   breaks: [{ start: '13:00', end: '13:30' }],                       // every working day
 *   unavailable: [{ start: ISO, end: ISO, label? }],                  // one-off time off
 * }
 */
import { DAY_MS, MINUTE_MS, defaultTimeZone, isValidTimeZone, localDates, parseClock, toMs, zonedTimeToUtc } from './time.js';

export const AVAILABILITY_STORAGE_KEY = 'ms-planning-availability';
const WORKDAY = [{ start: '09:00', end: '17:00' }];

export function defaultAvailability(timeZone = defaultTimeZone()) {
  return {
    timeZone,
    days: { 0: WORKDAY, 1: WORKDAY, 2: WORKDAY, 3: WORKDAY, 4: WORKDAY, 5: [], 6: [] },
    breaks: [],
    unavailable: [],
  };
}

/** Accepts "HH:MM" or minutes since midnight, so normalizing twice is safe. */
function clockOrMinutes(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0 && value <= 1440 ? value : null;
  return parseClock(value);
}

function cleanRanges(ranges) {
  if (!Array.isArray(ranges)) return [];
  return ranges
    .map((r) => ({ start: clockOrMinutes(r?.start), end: clockOrMinutes(r?.end) }))
    .filter((r) => r.start !== null && r.end !== null && r.end > r.start)
    .sort((a, b) => a.start - b.start)
    .map((r) => ({ start: r.start, end: r.end }));
}

/**
 * Validates any stored/edited value into a safe availability object.
 * Unknown or malformed pieces fall back to the default instead of throwing.
 * Clock ranges are returned as minutes since midnight.
 */
export function normalizeAvailability(input) {
  const fallback = defaultAvailability();
  const src = input && typeof input === 'object' ? input : {};
  const timeZone = isValidTimeZone(src.timeZone) ? src.timeZone : fallback.timeZone;
  const days = {};
  for (let d = 0; d < 7; d += 1) {
    const raw = src.days && Object.prototype.hasOwnProperty.call(src.days, d) ? src.days[d] : fallback.days[d];
    days[d] = cleanRanges(raw);
  }
  const breaks = cleanRanges(src.breaks);
  const unavailable = (Array.isArray(src.unavailable) ? src.unavailable : [])
    .map((u) => ({ start: toMs(u?.start), end: toMs(u?.end), label: typeof u?.label === 'string' ? u.label : '' }))
    .filter((u) => u.start !== null && u.end !== null && u.end > u.start);
  return { timeZone, days, breaks, unavailable };
}

/** Reads availability from localStorage (browser only). Never throws. */
export function loadAvailability(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(AVAILABILITY_STORAGE_KEY);
    return raw ? JSON.parse(raw) : defaultAvailability();
  } catch {
    return defaultAvailability();
  }
}

export function saveAvailability(value, storage = globalThis.localStorage) {
  try {
    storage?.setItem(AVAILABILITY_STORAGE_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Subtracts busy intervals from free intervals. Both are sorted [{start,end}] in ms. */
export function subtractIntervals(free, busy) {
  let result = free.map((f) => ({ ...f }));
  for (const b of busy) {
    const next = [];
    for (const f of result) {
      if (b.end <= f.start || b.start >= f.end) {
        next.push(f);
        continue;
      }
      if (b.start > f.start) next.push({ start: f.start, end: b.start });
      if (b.end < f.end) next.push({ start: b.end, end: f.end });
    }
    result = next;
  }
  return result.filter((f) => f.end > f.start);
}

/**
 * Free working intervals between `fromMs` and `toMs`, after removing breaks,
 * one-off unavailable periods and every busy interval (calendar, important events).
 *
 * @returns {Array<{start:number,end:number,minutes:number}>}
 */
export function buildFreeSlots(availabilityInput, { fromMs, toMs: untilMs, busy = [] }) {
  const availability = normalizeAvailability(availabilityInput);
  const { timeZone } = availability;
  const span = Math.ceil((untilMs - fromMs) / DAY_MS) + 2;
  const raw = [];
  for (const date of localDates(fromMs - DAY_MS, span, timeZone)) {
    const ranges = availability.days[date.weekday] || [];
    for (const r of ranges) {
      raw.push({
        start: zonedTimeToUtc(date.year, date.month, date.day, r.start, timeZone),
        end: zonedTimeToUtc(date.year, date.month, date.day, r.end, timeZone),
      });
    }
    if (ranges.length) {
      for (const br of availability.breaks) {
        busy = busy.concat({
          start: zonedTimeToUtc(date.year, date.month, date.day, br.start, timeZone),
          end: zonedTimeToUtc(date.year, date.month, date.day, br.end, timeZone),
        });
      }
    }
  }
  const window = raw
    .map((r) => ({ start: Math.max(r.start, fromMs), end: Math.min(r.end, untilMs) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const allBusy = busy
    .concat(availability.unavailable)
    .map((b) => ({ start: toMs(b.start), end: toMs(b.end) }))
    .filter((b) => b.start !== null && b.end !== null && b.end > b.start)
    .sort((a, b) => a.start - b.start);
  return subtractIntervals(window, allBusy).map((s) => ({ ...s, minutes: Math.floor((s.end - s.start) / MINUTE_MS) }));
}
