/**
 * MultiSpace · Planning engine · availability
 * -------------------------------------------
 * User-editable working hours, saved to the account (planning_availability) with
 * a per-account copy on this device. Default: Sunday–Thursday, 09:00–17:00.
 *
 * Shape:
 * {
 *   timeZone: 'Africa/Cairo',
 *   days: { 0: [{ start: '09:00', end: '17:00' }], 1: [...], ... }   // 0 = Sunday
 *   breaks: [{ start: '13:00', end: '13:30' }],                       // every working day (older saves)
 *   unavailable: [{ start: ISO, end: ISO, label? }],                  // one-off time off
 * }
 *
 * A day's own breaks are the gaps between its ranges: 09:00–17:00 with a break at
 * 13:00 is stored as [09:00–13:00, 13:30–17:00]. Each day can have several.
 *
 * Work past midnight belongs to the day it started on and counts on past 24:00:
 * 09:00 until 3 AM the next morning is stored as 09:00–27:00.
 */
import { DAY_MS, MINUTE_MS, defaultTimeZone, isValidTimeZone, localDates, toMs, zonedTimeToUtc } from './time.js';

// Device-wide key used before SEC-02 (full audit 2026-12-15). It was shared by
// every account on the browser, so a new account could import the previous
// account's hours and private labels. It is never read again, only removed.
export const AVAILABILITY_STORAGE_KEY = 'ms-planning-availability';

/** This device's copy of one account's availability. null without a user. */
export function availabilityStorageKey(userId) {
  return userId ? `${AVAILABILITY_STORAGE_KEY}:${userId}` : null;
}
const WORKDAY = [{ start: '09:00', end: '17:00' }];

export function defaultAvailability(timeZone = defaultTimeZone()) {
  return {
    timeZone,
    days: { 0: WORKDAY, 1: WORKDAY, 2: WORKDAY, 3: WORKDAY, 4: WORKDAY, 5: [], 6: [] },
    breaks: [],
    unavailable: [],
  };
}

const DAY_MINUTES = 1440;

/** Accepts "HH:MM" (up to 48:00) or minutes since midnight, so normalizing twice is safe. */
function clockOrMinutes(value) {
  let minutes = value;
  if (typeof value === 'string') {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(value.trim());
    minutes = match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= 2 * DAY_MINUTES ? minutes : null;
}

function cleanRanges(ranges) {
  if (!Array.isArray(ranges)) return [];
  return ranges
    .map((r) => ({ start: clockOrMinutes(r?.start), end: clockOrMinutes(r?.end) }))
    .filter((r) => r.start !== null && r.end !== null && r.end > r.start)
    .sort((a, b) => a.start - b.start)
    .map((r) => ({ start: r.start, end: r.end }));
}

/** Joins ranges that touch or overlap, so a day never counts the same hour twice. */
function mergeRanges(ranges) {
  const out = [];
  for (const r of ranges) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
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
    days[d] = mergeRanges(cleanRanges(raw));
  }
  const breaks = cleanRanges(src.breaks);
  const unavailable = (Array.isArray(src.unavailable) ? src.unavailable : [])
    .map((u) => ({ start: toMs(u?.start), end: toMs(u?.end), label: typeof u?.label === 'string' ? u.label : '' }))
    .filter((u) => u.start !== null && u.end !== null && u.end > u.start);
  return { timeZone, days, breaks, unavailable };
}

/**
 * Reads this account's device copy (browser only). Never throws. Without a
 * user, or without a copy, returns the defaults: never another account's data.
 */
export function loadAvailability(userId, storage = globalThis.localStorage) {
  const key = availabilityStorageKey(userId);
  if (!key) return defaultAvailability();
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : defaultAvailability();
  } catch {
    return defaultAvailability();
  }
}

/** Saves this account's device copy. Returns false without a user or storage. */
export function saveAvailability(userId, value, storage = globalThis.localStorage) {
  const key = availabilityStorageKey(userId);
  if (!key) return false;
  try {
    storage?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** True when this account already has a device copy (for example saved offline). */
export function hasStoredAvailability(userId, storage = globalThis.localStorage) {
  const key = availabilityStorageKey(userId);
  if (!key) return false;
  try {
    return Boolean(storage?.getItem(key));
  } catch {
    return false;
  }
}

/** Removes the old device-wide copy, whose owner cannot be known. Never throws. */
export function discardLegacyAvailability(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(AVAILABILITY_STORAGE_KEY);
  } catch {
    /* storage unavailable: nothing to remove */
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
      if (b.start > f.start) next.push({ ...f, end: b.start });
      if (b.end < f.end) next.push({ ...f, start: b.end });
    }
    result = next;
  }
  return result.filter((f) => f.end > f.start);
}

/**
 * One weekday of a normalized availability: its first and last working minute and
 * the breaks between them (gaps between ranges, plus older every-day breaks).
 * @returns {{ start:number, end:number, breaks:Array<{start,end}> } | null}  null on a day off
 */
export function dayHours(availability, weekday) {
  const ranges = availability.days[weekday] || [];
  if (!ranges.length) return null;
  const work = subtractIntervals(ranges, availability.breaks || []);
  if (!work.length) return null;
  const breaks = [];
  for (let i = 1; i < work.length; i += 1) breaks.push({ start: work[i - 1].end, end: work[i].start });
  return { start: work[0].start, end: work[work.length - 1].end, breaks };
}

/**
 * What one calendar day looks like, 00:00–24:00: its own hours cut at midnight, plus
 * the early hours that belong to the day before (its work that went past midnight).
 * @returns {{ work: Array<{start,end}>, breaks: Array<{start,end}> }}  in minutes, sorted
 */
export function calendarDayHours(availability, weekday) {
  const work = [];
  const breaks = [];
  for (const [day, shift] of [[(weekday + 6) % 7, DAY_MINUTES], [weekday, 0]]) {
    const cut = (r) => ({ start: Math.max(0, r.start - shift), end: Math.min(DAY_MINUTES, r.end - shift) });
    work.push(...subtractIntervals(availability.days[day] || [], availability.breaks || []).map(cut));
    breaks.push(...(dayHours(availability, day)?.breaks || []).map(cut));
  }
  const real = (list) => list.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const merged = mergeRanges(real(work));
  // Time that is a break for one day and work for the other is work.
  return { work: merged, breaks: subtractIntervals(real(breaks), merged) };
}

/** The ranges to store for a day with these hours and breaks (all in minutes). */
export function rangesWithBreaks(start, end, breaks = []) {
  return subtractIntervals([{ start, end }], [...breaks].sort((a, b) => a.start - b.start));
}

/**
 * Free working intervals between `fromMs` and `toMs`, after removing breaks,
 * one-off unavailable periods and every busy interval (calendar, important events).
 *
 * `day` is the day the work belongs to: 1 AM of a late night is still the day before.
 *
 * @returns {Array<{start:number,end:number,minutes:number,day:string}>}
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
        day: `${date.year}-${date.month}-${date.day}`,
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
    .map((r) => ({ ...r, start: Math.max(r.start, fromMs), end: Math.min(r.end, untilMs) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)
    // A late night can run into the next day's hours: never count that time twice.
    .reduce((out, r) => {
      const start = Math.max(r.start, out[out.length - 1]?.end ?? r.start);
      if (r.end > start) out.push({ ...r, start });
      return out;
    }, []);
  const allBusy = busy
    .concat(availability.unavailable)
    .map((b) => ({ start: toMs(b.start), end: toMs(b.end) }))
    .filter((b) => b.start !== null && b.end !== null && b.end > b.start)
    .sort((a, b) => a.start - b.start);
  return subtractIntervals(window, allBusy).map((s) => ({ ...s, minutes: Math.floor((s.end - s.start) / MINUTE_MS) }));
}
