/**
 * MultiSpace · Planning engine · checking a time the user chose
 * ------------------------------------------------------------
 * Before a drag, a swap or a typed time is saved, the plan is built with it and
 * compared with the current one. Anything the new time would break is a blocker
 * (nothing is saved); anything worth knowing is a caution (saved, and said).
 * Pure: reads only.
 */
import { buildFreeSlots } from './availability.js';
import { buildPlan } from './planner.js';
import { DAY_MS, MINUTE_MS, toMs } from './time.js';

export const PLACEMENT_BLOCKERS = Object.freeze([
  'pinned_after_event',
  'pinned_conflict',
  'pinned_before_available',
  'pinned_before_prerequisite',
  'pinned_exceeds_estimate',
]);
const CAUTIONS = ['pinned_after_deadline', 'prep_at_risk', 'deadline_at_risk', 'deadline_infeasible'];

const keyOf = (w) => [w.type, w.taskId || '', w.eventId || '', w.pinId || ''].join('|');

/**
 * @param {Array<object>} tasks
 * @param {object} options          buildPlan options, with the current `pinnedBlocks`
 * @param {Array<{taskId, workspaceId?, start, end}>} adds   times to add
 * @param {string[]} [removeIds]    pins they replace
 * @returns {{ ok: boolean, blockers: object[], cautions: object[] }}
 */
export function checkPlacement(tasks, options, adds, removeIds = [], currentPlan = null) {
  const gone = new Set(removeIds.map(String));
  const pins = Array.isArray(options.pinnedBlocks) ? options.pinnedBlocks : [];
  const fresh = adds.map((a, i) => ({ id: `new-${i}`, task_id: a.taskId, starts_at: a.start, ends_at: a.end }));
  const before = new Set((currentPlan || buildPlan(tasks, options)).warnings.map(keyOf));
  const after = buildPlan(tasks, { ...options, pinnedBlocks: [...pins.filter((p) => !gone.has(String(p.id))), ...fresh] });
  const added = after.warnings.filter((w) => !before.has(keyOf(w)));
  const blockers = added
    .filter((w) => PLACEMENT_BLOCKERS.includes(w.type))
    .sort((a, b) => PLACEMENT_BLOCKERS.indexOf(a.type) - PLACEMENT_BLOCKERS.indexOf(b.type));
  const cautions = added.filter((w) => CAUTIONS.includes(w.type));
  for (const a of adds) {
    const start = toMs(a.start);
    const end = toMs(a.end);
    const free = buildFreeSlots(options.availability, { fromMs: start - DAY_MS, toMs: end + DAY_MS });
    if (!free.some((s) => s.start <= start && s.end >= end)) cautions.push({ type: 'outside_hours', taskId: String(a.taskId) });
  }
  return { ok: blockers.length === 0, blockers, cautions };
}

/**
 * Start times after two sessions swap. Each takes the other's start; when their
 * lengths differ and they would overlap, the later one starts as the earlier ends.
 */
export function swapTimes(a, b) {
  const aStart = toMs(a.start);
  const bStart = toMs(b.start);
  let nextA = bStart;
  let nextB = aStart;
  if (nextA < nextB && nextA + a.minutes * MINUTE_MS > nextB) nextB = nextA + a.minutes * MINUTE_MS;
  else if (nextB < nextA && nextB + b.minutes * MINUTE_MS > nextA) nextA = nextB + b.minutes * MINUTE_MS;
  return { a: nextA, b: nextB };
}

/** Pins of one task to drop so `minutes` more still fit its remaining estimate. */
export function pinsToReplace(pins, taskId, minutes, remaining, now = Date.now()) {
  const mine = pins
    .filter((p) => String(p.task_id) === String(taskId) && toMs(p.ends_at) > now)
    .sort((x, y) => toMs(x.starts_at) - toMs(y.starts_at));
  let used = mine.reduce((sum, p) => sum + (toMs(p.ends_at) - Math.max(toMs(p.starts_at), now)) / MINUTE_MS, 0);
  const out = [];
  for (const p of mine) {
    if (used + minutes <= remaining) break;
    used -= (toMs(p.ends_at) - Math.max(toMs(p.starts_at), now)) / MINUTE_MS;
    out.push(p.id);
  }
  return out;
}
