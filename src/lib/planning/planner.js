/**
 * MultiSpace · Planning engine · proposal builder
 * -----------------------------------------------
 * Turns real tasks + real availability into a *proposal* of time blocks.
 * It never mutates task objects and never writes anything: saving/accepting a
 * proposal is a separate, explicit step.
 *
 * Rules (OS-scheduling analogies in brackets):
 * - Eligible: 'todo' and 'in_progress' with a positive remaining estimate
 *   (estimated_minutes is already the remaining time; focus_seconds is never deducted again).
 * - A task whose focus session is still running is deferred (its remaining time is not final yet).
 * - A task cannot start before arrival_at ("Available From") [arrival time].
 * - Order: effective priority [priority scheduling] → earlier deadline → shorter task [SJF]
 *   → earlier arrival [FCFS] → id. Waiting tasks gain priority over time [aging], and
 *   tasks due within the urgent window are treated as top priority.
 * - Tasks may be split across free slots [preemption at slot boundaries], never into
 *   pieces shorter than minBlockMinutes unless that is all that remains.
 * - How the person likes to work decides the shape of the plan (see TASK_SESSIONS and
 *   BALANCES): one sitting or several, even days or finishing early. The rules here only
 *   settle who gets the time when several tasks want it, and no preference makes a task late.
 * - With a session length, long tasks are cut into sessions, spread over the week: tasks of
 *   equal importance take turns, one session each [round robin]. A task gets one session a
 *   day, and a second one only when the other days it could use have their fair share of
 *   the week's work already [load balancing].
 * - Part of every day can be held back for surprises [resource allocation]. Only a task
 *   that would otherwise be late, or have no place at all, may use it.
 * - A task others wait for takes over their importance and deadline [priority inheritance].
 * - When a task that can still make its deadline would be late, it goes first and may take
 *   accepted times from others [preemption]. Times the user fixed are never touched.
 * - A task that can't be finished before its deadline any more still gets as much time before
 *   it as there is, and what is left of it (or of a task already overdue) comes right after,
 *   before work that can wait: as long as that makes no other task late.
 * - Deadlines are never changed; the engine only reports risk or infeasibility.
 * - Multi-assignee tasks: each person gets an independent plan. A shared task is planned
 *   only for its assignees, with THEIR status and remaining estimate. Other members'
 *   tasks are returned as read-only `teammateTasks` (never planned) when includeOthers is on.
 *   Dependencies always use the shared status: a prerequisite stays open until every
 *   assignee has finished it.
 */
import { buildFreeSlots, normalizeAvailability, subtractIntervals } from './availability.js';
import { DAY_MS, MINUTE_MS, toMs, zonedParts, zonedTimeToUtc } from './time.js';
import { hasAssignees, personalTaskView } from '../taskAssignees.js';

/**
 * How the person likes to work through a task:
 * - smart:  the engine decides, from the task's length, its deadline and how full the days are.
 * - single: the whole task in one sitting. When no free stretch before its deadline is long
 *           enough: one day with breaks, else as few sittings as possible, and it says so.
 * - split:  one session a day, on as many days as the task has; a second one on the same
 *           day only when its deadline leaves no other.
 */
export const TASK_SESSIONS = Object.freeze(['smart', 'single', 'split']);
/** even: every day gets its fair share of the work. early: the first days are filled first. */
export const BALANCES = Object.freeze(['even', 'early']);
export const SESSION_LENGTHS = Object.freeze([25, 30, 45, 60, 90, 120, 180]);
export const RESERVE_PERCENTS = Object.freeze([0, 10, 20, 30]);
/** What the app plans with until the person chooses (the engine itself applies neither). */
export const DEFAULT_SESSION_MINUTES = 60;
export const DEFAULT_RESERVE_PERCENT = 20;
/** How far ahead a deadline is checked against free time; further than this is never called impossible. */
const FEASIBILITY_DAYS = 60;
/** How far ahead the balanced style evens out the work. */
const BALANCE_DAYS = 7;
/** Tries at saving tasks that would be late; each one re-plans, so keep it small. */
const RESCUE_ROUNDS = 8;
const LATE_FIRST_ROUNDS = 4;
const LATE_FIRST_TRIES = 6;
const INACTIVE_EVENT = new Set(['cancelled', 'canceled', 'completed', 'done']);

export const PLAN_DEFAULTS = Object.freeze({
  horizonDays: 14,
  taskSessions: 'smart',
  balance: 'even',
  minBlockMinutes: 15,
  agingDays: 3,
  urgentWindowHours: 48,
});

function normalizeStatus(status) {
  const s = String(status || 'todo').toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'canceled') return 'cancelled';
  if (s === 'completed') return 'done';
  return s;
}

function clampPriority(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 3;
  return Math.min(5, Math.max(1, Math.round(n)));
}

function sumMinutesBetween(slots, fromMs, untilMs) {
  let total = 0;
  for (const s of slots) {
    const start = Math.max(s.start, fromMs);
    const end = Math.min(s.end, untilMs);
    if (end > start) total += (end - start) / MINUTE_MS;
  }
  return Math.floor(total);
}

const iso = (ms) => new Date(ms).toISOString();

/**
 * Where the plan stops: the end of the 14th day, today included, in the person's time zone.
 * Fixed for the whole day and the same for everyone who asks, whatever is planned or shown,
 * so work that doesn't fit stays visible as unscheduled.
 */
export function planRangeEnd(now, availability) {
  const { timeZone } = normalizeAvailability(availability);
  const today = zonedParts(now, timeZone);
  const end = new Date(Date.UTC(today.year, today.month - 1, today.day + PLAN_DEFAULTS.horizonDays));
  return zonedTimeToUtc(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate(), 0, timeZone);
}

/**
 * @param {Array<object>} tasks  rows from `tasks` (not modified)
 * @param {object} options
 * @param {number|string|Date} [options.now=Date.now()]
 * @param {object} [options.availability]          see availability.js (defaults to Sun–Thu 09:00–17:00)
 * @param {Array<{start,end,source?}>} [options.busy]  busy intervals (important events, sessions of other Spaces…)
 * @param {number} [options.rangeEnd]  where the plan stops (see planRangeEnd); default: now + horizonDays
 * @param {string|null} [options.userId]            current user; with includeOthers=false only their tasks are planned
 * @param {boolean} [options.includeOthers=false]
 * @param {string|null} [options.workspaceId]       plan a single space
 * @param {string|null} [options.unfinalizedFocusTaskId]
 * @param {boolean} [options.focusRunning=true]  false while that session is paused: now is free again
 * @param {Array<{task_id, depends_on_task_id}>} [options.dependencies]  task_id waits for depends_on_task_id
 * @param {Array<{id?, task_id, starts_at, ends_at}>} [options.pinnedBlocks]  times the user fixed
 * @param {Array<{taskId, start, end}>} [options.keepBlocks]  future blocks of the accepted plan
 * @param {number|null} [options.sessionMinutes]  longest single session; null = no limit
 * @param {number} [options.focusMinutesLeft]  what the running timer still has to go
 * @param {Object<string, number>} [options.pausedMinutes]  task id -> minutes of its paused focus session
 * @param {Set<string>|'none'} [options.mayTake]  who may take accepted times from others: these
 *   tasks, or nobody. Left out: any task that would be late.
 * @param {boolean} [options.holdCurrent]  a session keeps its time until it is over
 * @param {boolean} [options.quick]  one pass, no second tries: for feedback while dragging
 * @param {number} [options.reservePercent=0]  share of each day's hours kept free
 */
export function buildPlan(rows = [], options = {}) {
  // The same tasks give the same plan, whatever order they were loaded in.
  const tasks = (Array.isArray(rows) ? rows : []).filter(Boolean).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const now = toMs(options.now) ?? Date.now();
  const horizonEnd = options.rangeEnd ?? now + (options.horizonDays ?? PLAN_DEFAULTS.horizonDays) * DAY_MS;
  // What was accepted for work that now waits for something with no known end stays where it is:
  // it can't be done yet, but it is not this plan's to give away.
  const waiting = waitingTasks(tasks, options);
  const keepBlocks = (Array.isArray(options.keepBlocks) ? options.keepBlocks : [])
    .map((b) => (b.accepted && waiting.has(String(b.taskId)) ? { ...b, stay: true, waiting: true } : b));
  // The same for every try below, and the slowest part, so worked out once.
  const range = { fromMs: now, toMs: horizonEnd };
  const freeSlots = buildFreeSlots(options.availability, { ...range, busy: options.busy || [] });
  const workSlots = options.reservePercent ? buildFreeSlots(options.availability, range) : [];
  // Work with a deadline after the plan's range still has the time between the two: nothing is
  // planned there, it only tells a task that comes later from one that really can't be done.
  let later = null;
  const laterMinutes = (from, deadline) => {
    if (deadline === null || deadline <= horizonEnd) return 0;
    const until = now + FEASIBILITY_DAYS * DAY_MS;
    if (deadline > until) return Infinity;
    later ??= buildFreeSlots(options.availability, { fromMs: horizonEnd, toMs: until, busy: options.busy || [] });
    return sumMinutesBetween(later, from, deadline);
  };
  const shared = { ...options, now, horizonEnd, laterMinutes, freeSlots, workSlots };
  if (options.quick) return planOnce(tasks, { ...shared, keepBlocks }, new Set(), new Set());
  // Accepted times stay where they are: a missed session, a timer or another page is no reason to
  // move them. Only a task the person added or changed since may still ask for one of them.
  if (options.mayTake && keepBlocks.some((b) => b.accepted)) {
    const still = settle(tasks, { ...shared, asIs: true, keepBlocks: keepBlocks.map((b) => (b.accepted || b.begun ? { ...b, stay: true, waiting: b.waiting || options.mayTake === 'none' } : b)) });
    const asks = (id) => options.mayTake !== 'none' && options.mayTake.has(id);
    if (![...lateTasks(still, now).map((r) => r.taskId), ...lateWork(still)].some(asks)) return { ...still, rearranged: [] };
  }
  let used = { ...shared, keepBlocks };
  let best = settle(tasks, used);
  // Something is still late that need not be. Give up, one step at a time, what is in its way:
  // accepted sessions up to the last missed deadline, all of them, the time kept free until then.
  const steps = [['soon', false], ['all', false], ['none', true], ['all', true]];
  for (const [drop, openReserve] of steps) {
    const late = lateTasks(best, now);
    if (!late.length) break;
    if (openReserve ? !options.reservePercent : !keepBlocks.length) continue;
    const until = Math.max(...late.map((r) => toMs(r.deadline)));
    const kept = drop === 'none' ? keepBlocks : keepBlocks.filter((b) => b.begun || b.stay || (drop === 'soon' && toMs(b.start) >= until));
    const attempt = { ...shared, keepBlocks: kept, noReserveUntil: openReserve ? until : now };
    const plan = settle(tasks, attempt);
    if (lateness(plan, now) >= lateness(best, now)) continue;
    best = drop === 'none' ? plan : { ...plan, rearranged: movedTasks(plan, keepBlocks, now) };
    used = attempt;
  }
  // Too late to finish these in time: they come first all the same, the first due before the
  // others, when that gives them more time before the deadline and makes nobody else late.
  const minBlock = options.minBlockMinutes ?? PLAN_DEFAULTS.minBlockMinutes;
  const { ids, short } = outOfTime(best, minBlock);
  // Before the work that can still be on time, or else only before the rest; and when the
  // accepted times leave no way to do that, by planning them again.
  const begunOnly = used.keepBlocks.filter((b) => b.begun || b.stay || toMs(b.start) <= now);
  const ways = !short ? [] : [
    ...ids.slice(0, 4).flatMap((_, i) => [true, false].map((ahead) => ({ n: ids.length - i, ahead }))),
    ...(begunOnly.length < used.keepBlocks.length ? [{ n: ids.length, ahead: true, keepBlocks: begunOnly }] : []),
  ];
  for (const { n, ...way } of ways) {
    const plan = settle(tasks, { ...used, ...way, first: new Set(ids.slice(0, n)) });
    const change = ids.map((id) => minutesInTime(plan, id) - minutesInTime(best, id)).find((x) => Math.abs(x) >= minBlock) || 0;
    if (change <= 0 || lateness(plan, now) > lateness(best, now)) continue;
    best = { ...plan, rearranged: [...new Set([...best.rearranged, ...plan.rearranged, ...(way.keepBlocks ? movedTasks(plan, keepBlocks, now) : [])])] };
    used = { ...used, ...way, first: new Set(ids.slice(0, n)) };
    break;
  }
  const next = lateFirst(tasks, best, used, keepBlocks, minBlock);
  if (!keepBlocks.length) return next;
  // The accepted times stay as they are unless the new ones are really better. Both are
  // measured the same way every time, so a plan can't go back and forth between two answers.
  const asIs = planOnce(tasks, { ...shared, keepBlocks, asIs: true }, new Set(), new Set());
  const unplanned = (plan) => plan.tasks.reduce((sum, r) => sum + (r.unscheduledMinutes || 0), 0);
  const whole = asIs.blocks.every((b) => b.kept || b.pinned) && unplanned(asIs) <= unplanned(next);
  return whole && !isBetter(next, asIs, now) ? { ...asIs, rearranged: [] } : next;
}

/** Fewer or less important delays; then, for late work (first due first), more time before the deadline; then sooner. */
function isBetter(a, b, now) {
  const less = lateness(a, now) - lateness(b, now);
  if (less) return less < 0;
  const ids = lateWork(b);
  const step = PLAN_DEFAULTS.minBlockMinutes;
  for (const measure of [(plan, id) => -Math.floor(minutesInTime(plan, id) / step), (plan, id) => Math.floor(waitOf(plan, id) / (step * MINUTE_MS))]) {
    for (const id of ids) {
      const [x, y] = [measure(a, id), measure(b, id)];
      if (x !== y) return x < y;
    }
  }
  return false;
}

/** Tasks already overdue or that can't be done in time, the first due first. */
function lateWork(plan) {
  return plan.tasks
    .filter((r) => r.deadline && r.outcome !== 'blocked' && r.blocks?.length
      && plan.warnings.some((w) => w.taskId === r.taskId && (w.type === 'overdue' || w.type === 'deadline_infeasible')))
    .sort((a, b) => toMs(a.deadline) - toMs(b.deadline) || a.taskId.localeCompare(b.taskId))
    .map((r) => r.taskId);
}

/** How long the work of a task waits, on average. */
function waitOf(plan, id) {
  const r = plan.tasks.find((x) => x.taskId === id);
  if (!r?.blocks?.length || r.unscheduledMinutes) return Infinity;
  return r.blocks.reduce((sum, b) => sum + ((toMs(b.start) + toMs(b.end)) / 2) * b.minutes, 0) / Math.max(1, r.blocks.reduce((sum, b) => sum + b.minutes, 0));
}

/**
 * What is late already, or can't be done in time, comes before work that can wait. Tasks this
 * would make late keep the times they have, and it goes around them.
 */
function lateFirst(tasks, start, used, accepted, minBlock) {
  const { now } = used;
  const chosen = new Set(accepted.filter((b) => b.placed).map((b) => String(b.taskId))); // its time was asked for
  const ids = lateWork(start).filter((id) => !chosen.has(id));
  if (!ids.length) return start;
  const others = start.tasks.filter((r) => r.deadline && !ids.includes(r.taskId)).map((r) => r.taskId);
  /** `front` before everything but the `guarded`, which stay where they are in `from`. */
  const place = (from, front, guarded) => settle(tasks, {
    ...used,
    keepBlocks: [
      ...used.keepBlocks.filter((b) => !guarded.has(String(b.taskId))),
      ...from.blocks.filter((b) => guarded.has(b.taskId) && !b.pinned).map((b) => {
        const { begun, stay, waiting } = used.keepBlocks.find((k) => k.id && k.id === b.sessionId) || {};
        return { ...b, id: b.sessionId ?? null, begun, stay, waiting };
      }),
    ],
    first: new Set(front),
    ahead: true,
    front: true,
    guarded,
  });
  /** No late task loses time before its deadline, and nobody else becomes late. */
  const harmless = (plan, from) => {
    const already = new Set(lateTasks(from, now).map((r) => r.taskId));
    return ids.every((id) => minutesInTime(plan, id) - minutesInTime(from, id) > -1) && lateTasks(plan, now).every((r) => already.has(r.taskId));
  };
  /** The late task due first, among those whose times change, waits less. */
  const isSooner = (plan, from) => (ids.map((id) => waitOf(from, id) - waitOf(plan, id)).find((x) => Math.abs(x) >= minBlock * MINUTE_MS) || 0) > 0;
  /** All the late tasks first, around those they would make late. */
  const allFirst = (from) => {
    const guarded = new Set();
    for (let round = 0; round < LATE_FIRST_ROUNDS; round += 1) {
      const plan = place(from, ids, guarded);
      if (harmless(plan, from)) return { plan: isSooner(plan, from) ? plan : from, guarded };
      const size = guarded.size;
      lateTasks(plan, now).forEach((r) => { if (!ids.includes(r.taskId)) guarded.add(r.taskId); });
      // Still not enough: nobody with a deadline moves.
      if (guarded.size === size || round === LATE_FIRST_ROUNDS - 2) others.forEach((id) => guarded.add(id));
      if (guarded.size === size) break;
    }
    return { plan: from, guarded };
  };

  let { plan: best, guarded } = allFirst(start);
  // They don't all fit before a task that can still be on time. Those that do fit, whole, go
  // before it all the same: it only moves later, still in time, and the rest goes around it.
  if (guarded.size && ids.length > 1) {
    let front = [];
    let moved = null;
    for (const id of ids.slice(0, LATE_FIRST_TRIES)) {
      const plan = place(start, [...front, id], new Set());
      if (!harmless(plan, start)) continue;
      front = [...front, id];
      moved = plan;
    }
    if (moved) {
      const { plan } = allFirst(moved);
      if (harmless(plan, best) && isSooner(plan, best)) best = plan;
    }
  }
  if (best === start) return start;
  return { ...best, rearranged: [...new Set([...start.rearranged, ...movedTasks(best, accepted, now)])].filter((id) => !ids.includes(id)) };
}

/** Finished for everyone on it, or cancelled: nothing has to wait for it. */
function isFinished(task) {
  const status = normalizeStatus(task?.status);
  if (status === 'cancelled') return true;
  return hasAssignees(task) ? task.assignees.every((a) => a.status === 'done') : status === 'done';
}

/** Somebody else still has a part of this shared task to do, however much of mine is left. */
const othersAreWorking = (task, userId) => Boolean(userId) && hasAssignees(task) && task.assignees.some((a) => String(a.user_id) !== String(userId) && a.status !== 'done');

/**
 * Tasks that wait, directly or through others, for work with no end this plan can know:
 * someone else's part, the task on the timer, or one without a length.
 */
function waitingTasks(tasks, { dependencies = [], userId = null, unfinalizedFocusTaskId = null }) {
  const byId = new Map(tasks.map((t) => [String(t.id), t]));
  const unknown = (task) => {
    const mine = userId ? personalTaskView(task, userId) : task;
    return !mine || othersAreWorking(task, userId) || String(task.id) === String(unfinalizedFocusTaskId) || !(Number(mine.estimated_minutes) > 0);
  };
  const links = (Array.isArray(dependencies) ? dependencies : [])
    .map((d) => [String(d.task_id ?? d.taskId ?? ''), byId.get(String(d.depends_on_task_id ?? d.dependsOnTaskId ?? ''))])
    .filter(([id, before]) => id && before && String(before.id) !== id && !isFinished(before));
  const waiting = new Set();
  for (let size = -1; size !== waiting.size;) {
    size = waiting.size;
    for (const [id, before] of links) if (waiting.has(String(before.id)) || unknown(before)) waiting.add(id);
  }
  return waiting;
}

/** Tasks whose accepted times ahead are not in this plan any more. */
function movedTasks(plan, keepBlocks, now) {
  const still = new Set(plan.blocks.map((b) => `${b.taskId}|${b.start}`));
  const moved = keepBlocks.filter((b) => toMs(b.start) > now && !still.has(`${b.taskId}|${iso(toMs(b.start))}`)).map((b) => String(b.taskId));
  return [...new Set(moved)].filter((id) => plan.tasks.some((r) => r.taskId === id));
}

/** Minutes a task gets before its deadline. */
function minutesInTime(plan, id) {
  const r = plan.tasks.find((x) => x.taskId === id);
  const due = toMs(r?.deadline);
  return due === null ? 0 : (r.blocks || []).reduce((sum, b) => sum + Math.max(0, Math.min(toMs(b.end), due) - toMs(b.start)) / MINUTE_MS, 0);
}

/** Tasks that can't be finished in time, the first due first; `short`: one of them could still get more time. */
function outOfTime(plan, minBlock) {
  const late = plan.warnings
    .filter((w) => w.type === 'deadline_infeasible' && plan.tasks.find((r) => r.taskId === w.taskId)?.outcome !== 'blocked')
    .sort((a, b) => toMs(a.deadline) - toMs(b.deadline) || a.taskId.localeCompare(b.taskId));
  return { ids: late.map((w) => w.taskId), short: late.some((w) => w.availableMinutes - minutesInTime(plan, w.taskId) >= minBlock) };
}

/** Plans, then re-plans with the tasks in trouble first: late ones, then ones eating the time kept free. */
function settle(tasks, options) {
  const { now } = options;
  const rush = new Set(options.first);
  const urgent = new Set(options.first); // may also take accepted times
  const givenUp = new Set();
  let plan = planOnce(tasks, options, rush, urgent);
  let best = plan;
  const better = (a, b) => lateness(a, now) - lateness(b, now) || a.totals.reserveMinutes - b.totals.reserveMinutes;
  for (let round = 0; round < RESCUE_ROUNDS; round += 1) {
    const before = rush.size + urgent.size;
    const byId = new Map(plan.tasks.map((r) => [r.taskId, r]));
    const add = (id, isLate) => {
      if ((rush.has(id) && (!isLate || urgent.has(id))) || givenUp.has(id) || !byId.has(id)) return;
      rush.add(id);
      if (isLate) urgent.add(id);
      (byId.get(id).waitsFor || []).forEach((x) => add(x, isLate));
    };
    const late = lateTasks(plan, now);
    late.forEach((r) => add(r.taskId, true));
    if (!late.length) plan.tasks.filter((r) => r.usesReserve && r.deadline).forEach((r) => add(r.taskId, false));
    if (rush.size + urgent.size === before) {
      if (!late.length) break;
      // They don't all fit: give up the least important one, if it is less important.
      const top = Math.min(...late.map((r) => r.priority));
      const needed = new Set([...rush].flatMap((id) => byId.get(id).waitsFor || []));
      const [victim] = [...rush].map((id) => byId.get(id)).filter((r) => r.priority > top && !needed.has(r.taskId))
        .sort((x, y) => y.priority - x.priority || y.remainingMinutes - x.remainingMinutes);
      if (!victim) break;
      rush.delete(victim.taskId);
      urgent.delete(victim.taskId);
      givenUp.add(victim.taskId);
    }
    plan = planOnce(tasks, options, rush, urgent);
    if (better(plan, best) < 0) best = plan;
  }
  return best;
}

/** Tasks that miss a deadline they have enough free time for. */
function lateTasks(plan, now) {
  const hopeless = new Set(plan.warnings.filter((w) => w.type === 'deadline_infeasible').map((w) => w.taskId));
  return plan.tasks.filter((r) => r.deadline && toMs(r.deadline) > now && !hopeless.has(r.taskId) && r.outcome !== 'blocked'
    && (r.unscheduledMinutes > r.laterMinutes || toMs(r.finishAt) > toMs(r.deadline)));
}

/** How bad a plan's delays are: an important late task weighs more. */
const lateness = (plan, now) => lateTasks(plan, now).reduce((sum, r) => sum + 6 - r.priority, 0);

/** One pass over all tasks. `rush`: tasks to place first; `urgent`: those that may take accepted times. */
function planOnce(tasks, options, rush, urgentNow) {
  const { now, horizonEnd, laterMinutes } = options;
  const minBlock = Math.max(1, options.minBlockMinutes ?? PLAN_DEFAULTS.minBlockMinutes);
  const agingDays = options.agingDays ?? PLAN_DEFAULTS.agingDays;
  const urgentWindowMs = (options.urgentWindowHours ?? PLAN_DEFAULTS.urgentWindowHours) * 60 * MINUTE_MS;
  const { userId = null, includeOthers = false, workspaceId = null, unfinalizedFocusTaskId = null } = options;
  const taskSessions = TASK_SESSIONS.includes(options.taskSessions) ? options.taskSessions : PLAN_DEFAULTS.taskSessions;
  const balance = BALANCES.includes(options.balance) ? options.balance : PLAN_DEFAULTS.balance;
  const single = taskSessions === 'single';
  const inSessions = Number(options.sessionMinutes) > 0; // without a length the plan just fills in order
  const session = inSessions && !single ? Math.max(minBlock, Math.round(options.sessionMinutes)) : null;
  const reserveShare = Math.min(90, Math.max(0, Number(options.reservePercent) || 0)) / 100;
  const balancing = balance === 'even' && inSessions;
  const timeZone = normalizeAvailability(options.availability).timeZone;

  // Important Event preparation: task -> the (active, future) event it prepares for.
  // Its preparation must be finished by event start minus prep_lead_minutes.
  const eventsById = new Map((Array.isArray(options.events) ? options.events : []).filter((e) => e && e.id != null).map((e) => [String(e.id), e]));
  const prepOf = new Map();
  for (const link of Array.isArray(options.eventPrep) ? options.eventPrep : []) {
    const event = eventsById.get(String(link.event_id ?? link.eventId ?? ''));
    const start = toMs(event?.starts_at);
    if (!event || start === null || INACTIVE_EVENT.has(String(event.status || '').toLowerCase()) || start <= now) continue;
    const lead = Math.max(0, Number(event.prep_lead_minutes) || 0);
    prepOf.set(String(link.task_id ?? link.taskId), { eventId: String(event.id), cutoff: start - lead * MINUTE_MS });
  }

  const warnings = [];
  const results = [];

  // 1) Scope: one space or all, and only the current user's work is scheduled.
  //    A Space view may still show the other tasks as reference rows.
  const scoped = [];
  const teammateTasks = [];
  for (const t of Array.isArray(tasks) ? tasks : []) {
    if (!t || t.id === undefined || t.id === null) continue;
    if (workspaceId && String(t.workspace_id) !== String(workspaceId)) continue;
    if (hasAssignees(t)) {
      const mine = userId ? personalTaskView(t, userId) : t;
      if (mine) {
        scoped.push(mine);
      } else if (includeOthers) {
        teammateTasks.push({
          taskId: String(t.id),
          title: t.title || '',
          workspaceId: t.workspace_id ?? null,
          taskStatus: normalizeStatus(t.status),
          deadline: t.deadline || null,
          assignees: t.assignees.length,
          creatorId: t.user_id || null,
        });
      }
      continue;
    }
    // Legacy rows without assignment data belong to their creator only. In a
    // Space plan, show other creators' tasks as reference, never schedule them
    // against the signed-in member's work hours.
    const mine = userId ? personalTaskView(t, userId) : t;
    if (mine) scoped.push(mine);
    else if (includeOthers) {
      teammateTasks.push({
        taskId: String(t.id),
        title: t.title || '',
        workspaceId: t.workspace_id ?? null,
        taskStatus: normalizeStatus(t.status),
        deadline: t.deadline || null,
        assignees: 0,
        creatorId: t.user_id || null,
      });
    }
  }

  // 2) Classify.
  const candidates = [];
  let focusNow = 0; // minutes the running focus session is expected to take from now
  for (const task of scoped) {
    const id = String(task.id);
    const status = normalizeStatus(task.status);
    const base = { taskId: id, title: task.title || '', workspaceId: task.workspace_id ?? null, taskStatus: status };
    if (status === 'done' || status === 'cancelled') continue;
    if (prepOf.has(id)) base.prepEventId = prepOf.get(id).eventId;

    const deadline = toMs(task.deadline);
    if (deadline !== null && deadline < now) {
      warnings.push({ type: 'overdue', taskId: id, deadline: iso(deadline) });
    }
    // Preparing for an event means being done before it, whatever the task's own deadline says.
    if (prepOf.has(id) && deadline !== null && deadline > prepOf.get(id).cutoff) {
      warnings.push({ type: 'prep_deadline_after_event', taskId: id, eventId: prepOf.get(id).eventId, deadline: iso(deadline), cutoff: iso(prepOf.get(id).cutoff) });
    }
    if (unfinalizedFocusTaskId !== null && String(unfinalizedFocusTaskId) === id) {
      results.push({ ...base, outcome: 'deferred_focus', scheduledMinutes: 0, remainingMinutes: null, blocks: [] });
      if (options.focusRunning !== false) focusNow = options.focusMinutesLeft ?? Math.min(session ?? 0, Math.max(0, Number(task.estimated_minutes) || 0));
      continue;
    }
    // Minutes of a paused focus session are worked, though not taken off the task yet.
    const paused = options.pausedMinutes?.[id] || 0;
    const remaining = Number(task.estimated_minutes) - paused;
    if (paused > 0 && remaining <= 0) {
      results.push({ ...base, outcome: 'deferred_focus', scheduledMinutes: 0, remainingMinutes: null, blocks: [] });
      continue;
    }
    if (!Number.isFinite(remaining) || remaining <= 0) {
      results.push({ ...base, outcome: 'needs_estimate', scheduledMinutes: 0, remainingMinutes: null, blocks: [] });
      warnings.push({ type: 'needs_estimate', taskId: id });
      continue;
    }
    const arrival = toMs(task.arrival_at);
    const earliestStart = Math.max(now, arrival ?? now);
    const priority = clampPriority(task.priority);
    const prep = prepOf.get(id) || null;
    // A preparation task's cut-off acts as its deadline, and it is a hard limit.
    const due = prep ? Math.min(deadline ?? Infinity, prep.cutoff) : deadline;
    const waitedDays = arrival !== null && arrival < now ? (now - arrival) / DAY_MS : 0;
    const aged = agingDays > 0 ? Math.floor(waitedDays / agingDays) : 0;
    const urgent = due !== null && due - now <= urgentWindowMs;
    const effectivePriority = urgent ? 1 : Math.max(1, priority - aged);
    if (prep && prep.cutoff <= earliestStart) {
      warnings.push({ type: 'prep_window_passed', taskId: id, eventId: prep.eventId });
    }
    candidates.push({
      base,
      hardEnd: prep ? prep.cutoff : Infinity,
      ownDeadline: deadline,
      remaining: Math.round(remaining),
      arrival,
      earliestStart,
      deadline: due,
      priority,
      effectivePriority,
      urgent,
      // Used for ordering; a task others wait for takes these from them (step 4).
      rank: effectivePriority,
      dueBy: due ?? Infinity,
      rush: rush.has(id),
      forgiven: 0,
      held: 0, // minutes of the session whose time is now that passed without work
    });
  }

  // 3) Free time.
  const originalSlots = options.freeSlots;
  let slots = originalSlots.map((s) => ({ start: s.start, end: s.end, day: s.day }));
  const blocks = [];
  const byId = new Map(candidates.map((c) => [c.base.taskId, c]));
  const allById = new Map((Array.isArray(tasks) ? tasks : []).filter((t) => t && t.id != null).map((t) => [String(t.id), t]));

  // Dependencies: task -> tasks it waits for. Only links between known tasks count.
  const prereqsOf = new Map();
  for (const d of Array.isArray(options.dependencies) ? options.dependencies : []) {
    const taskId = String(d.task_id ?? d.taskId ?? '');
    const before = String(d.depends_on_task_id ?? d.dependsOnTaskId ?? '');
    if (!taskId || !before || taskId === before || !allById.has(before)) continue;
    if (!prereqsOf.has(taskId)) prereqsOf.set(taskId, new Set());
    prereqsOf.get(taskId).add(before);
  }
  const openPrereqs = (taskId) => [...(prereqsOf.get(taskId) || [])].filter((id) => !isFinished(allById.get(id)));
  // Its end is known only when it is planned here and nobody else still has a part of it to do.
  const hasKnownEnd = (id) => byId.has(id) && !othersAreWorking(allById.get(id), userId);

  // 4) Order. First, a task takes over the importance of the tasks waiting for it, and
  //    must be done while they can still make their own deadline.
  const latestStart = (dueMs, minutes) => {
    let need = minutes * MINUTE_MS;
    for (let i = originalSlots.length - 1; i >= 0; i -= 1) {
      const end = Math.min(originalSlots[i].end, dueMs);
      const length = end - originalSlots[i].start;
      if (length <= 0) continue;
      if (length >= need) return end - need;
      need -= length;
    }
    return now;
  };
  for (let changed = true, pass = 0; changed && pass <= candidates.length; pass += 1) {
    changed = false;
    for (const c of candidates) {
      const startBy = Number.isFinite(c.dueBy) && c.dueBy > now ? latestStart(c.dueBy, c.remaining) : Infinity;
      for (const id of openPrereqs(c.base.taskId)) {
        const before = byId.get(id);
        if (!before || (before.rank <= c.rank && before.dueBy <= startBy)) continue;
        before.rank = Math.min(before.rank, c.rank);
        before.dueBy = Math.min(before.dueBy, startBy);
        changed = true;
      }
    }
  }
  const isShort = (c) => Boolean(options.first?.has(c.base.taskId));
  candidates.sort((a, b) =>
    Number(b.rush) - Number(a.rush) ||
    // Among those, the ones that can still be on time before the ones that can't.
    (a.rush ? Number(isShort(a)) - Number(isShort(b)) : 0) || (a.rush ? a.dueBy - b.dueBy : 0) ||
    a.rank - b.rank ||
    a.dueBy - b.dueBy ||
    a.remaining - b.remaining ||
    (a.arrival ?? -Infinity) - (b.arrival ?? -Infinity) ||
    a.base.taskId.localeCompare(b.base.taskId),
  );

  // Removes [start,end) from the free slots.
  const reserve = (start, end) => {
    const next = [];
    for (const slot of slots) {
      if (end <= slot.start || start >= slot.end) {
        next.push(slot);
        continue;
      }
      if (start > slot.start) next.push({ ...slot, end: start });
      if (end < slot.end) next.push({ ...slot, start: end });
    }
    slots = next;
  };
  // A session that should have begun minutes ago: those minutes don't become a session of their own.
  const forgiveLateStart = (c, plannedStart, unplanned) => {
    const late = Math.floor((now - plannedStart) / MINUTE_MS);
    if (late > 0 && late < minBlock && unplanned > 0 && unplanned <= late) c.forgiven = unplanned;
  };

  // With `holdCurrent`, a session keeps its time until it is over: what it lost so far is
  // planned again then, and not minute by minute.
  const hold = (x) => Boolean(options.holdCurrent) && x.start < now;
  const owed = (x) => Math.min(x.minutes, Math.round((x.end - x.start) / MINUTE_MS));

  // 4a) Pinned blocks: the user fixed this time themselves, so it is used as-is
  //     (even outside working hours). Conflicts are reported, never silently moved.
  const fixedByTask = new Map();
  const busyList = (options.busy || []).map((x) => ({ start: toMs(x.start), end: toMs(x.end), kind: x.source === 'important_event' ? 'event' : 'busy', title: x.inScope === false ? '' : x.title || '' })).filter((x) => x.start !== null && x.end !== null);
  const fixedTimes = []; // pins already placed
  const pins = (Array.isArray(options.pinnedBlocks) ? options.pinnedBlocks : [])
    .map((p) => ({ id: p.id ?? null, taskId: String(p.task_id ?? p.taskId ?? ''), start: toMs(p.starts_at ?? p.start), end: toMs(p.ends_at ?? p.end), minutes: p.minutes ?? Infinity }))
    .filter((p) => p.start !== null && p.end !== null && p.end > now && p.end > p.start)
    .sort((x, y) => x.start - y.start);
  for (const pin of pins) {
    const c = byId.get(pin.taskId);
    if (!c) {
      if (pin.taskId === String(unfinalizedFocusTaskId)) reserve(Math.max(pin.start, now), pin.end);
      continue;
    }
    const already = fixedByTask.get(pin.taskId) || [];
    const used = already.reduce((sum, x) => sum + x.minutes, 0);
    const start = Math.max(pin.start, now);
    const minutes = Math.min(Math.max(hold(pin) ? 1 : 0, Math.floor((pin.end - start) / MINUTE_MS)), c.remaining - used, pin.minutes);
    if (minutes <= 0) {
      warnings.push({ type: 'pinned_exceeds_estimate', taskId: c.base.taskId, pinId: pin.id });
      continue;
    }
    const end = Math.min(pin.end, start + minutes * MINUTE_MS);
    if (end > c.hardEnd) {
      warnings.push({ type: 'pinned_after_event', taskId: c.base.taskId, pinId: pin.id, eventId: c.base.prepEventId });
      continue;
    }
    // Fixed events and busy time first, then another time the user fixed.
    const clash = busyList.find((x) => x.start < end && x.end > start) || fixedTimes.find((x) => x.start < end && x.end > start);
    if (clash) {
      warnings.push({ type: 'pinned_conflict', taskId: c.base.taskId, pinId: pin.id, start: iso(start), with: clash.kind, withTitle: clash.title || '', withTaskId: clash.taskId ?? null });
    }
    fixedTimes.push({ start, end, kind: 'task', taskId: c.base.taskId });
    if (start < c.earliestStart) {
      warnings.push({ type: 'pinned_before_available', taskId: c.base.taskId, pinId: pin.id, start: iso(start) });
    }
    if (c.deadline !== null && end > c.deadline) {
      warnings.push({ type: 'pinned_after_deadline', taskId: c.base.taskId, pinId: pin.id, deadline: iso(c.deadline) });
    }
    reserve(start, end);
    already.push({ taskId: c.base.taskId, workspaceId: c.base.workspaceId, start: iso(start), end: iso(end), minutes, pinned: true, pinId: pin.id });
    fixedByTask.set(pin.taskId, already);
    if (hold(pin)) c.held += owed(pin) - minutes;
    else forgiveLateStart(c, pin.start, c.remaining - used - minutes);
  }

  /** The pieces the tasks that can't be on time would take of this free time, besides their sessions that stay. */
  function lateRoom(list, free, staying) {
    const out = [];
    let open = free;
    const sorted = [...list].sort((a, b) => a.dueBy - b.dueBy);
    const left = new Map(sorted.map((c) => [c, c.remaining - c.forgiven - (fixedByTask.get(c.base.taskId) || []).reduce((sum, x) => sum + x.minutes, 0)
      - staying.filter((x) => x.taskId === c.base.taskId).reduce((sum, x) => sum + owed(x), 0)]));
    const fill = (c, until) => {
      const fitsWhole = (slot) => Math.min(slot.end, until) - Math.max(slot.start, c.earliestStart) >= left.get(c) * MINUTE_MS;
      const whole = single && open.some(fitsWhole);
      for (const slot of open) {
        if (whole && !fitsWhole(slot)) continue;
        let start = Math.max(slot.start, c.earliestStart);
        for (;;) {
          const most = Math.min(Math.floor((Math.min(slot.end, until) - start) / MINUTE_MS), left.get(c));
          if (most <= 0 || most < Math.min(minBlock, left.get(c))) break;
          const minutes = session && most - session >= minBlock ? session : most;
          const end = start + minutes * MINUTE_MS;
          out.push({ c, start, end, minutes });
          left.set(c, left.get(c) - minutes);
          start = end;
        }
      }
      open = out.reduce((rest, x) => subtractIntervals(rest, [x]), free);
    };
    for (const c of sorted) if (c.dueBy > now) fill(c, Math.min(c.dueBy, c.hardEnd));
    if (options.front) for (const c of sorted) if (left.get(c) > 0) fill(c, c.hardEnd);
    return out;
  }

  // 4b) Keep blocks from the accepted plan that are still valid, so a small change
  //     (one new task, one edited estimate) doesn't reshuffle the whole schedule.
  //     A kept block must still be in the future, inside free time, after the task's
  //     Available From, before its deadline, and within the task's remaining estimate. Missed (past) blocks
  //     are never kept: their work is simply planned again below.
  const keepBlocks = (Array.isArray(options.keepBlocks) ? options.keepBlocks : [])
    .map((x) => ({ id: x.id ?? null, taskId: String(x.taskId), start: toMs(x.start), end: toMs(x.end), minutes: x.minutes ?? Infinity, begun: Boolean(x.begun), stay: Boolean(x.stay), waiting: Boolean(x.waiting) }))
    .filter((x) => x.start !== null && x.end !== null && x.end > now)
    .sort((x, y) => x.start - y.start);
  // The task in a running focus session keeps its time: now, and the sessions it has later.
  // Nothing new goes there; accepted times that must stay come first and are not pushed out by it.
  const holdFocus = () => { if (focusNow > 0) reserve(now, now + focusNow * MINUTE_MS); };
  if (!options.asIs) holdFocus();

  // Urgent work that has no room before its deadline takes accepted times from others,
  // the least important first, and no more than it needs.
  const released = new Set();
  /** Takes the time `lateRoom` gives to the tasks that can't be on time. */
  const takeLateRoom = (free, staying = []) => {
    const list = candidates.filter((x) => isShort(x) && !openPrereqs(x.base.taskId).length);
    const taken = lateRoom(list, free, staying);
    for (const { c, start, end, minutes } of taken) {
      reserve(start, end);
      if (!fixedByTask.has(c.base.taskId)) fixedByTask.set(c.base.taskId, []);
      fixedByTask.get(c.base.taskId).push({ taskId: c.base.taskId, workspaceId: c.base.workspaceId, start: iso(start), end: iso(end), minutes });
    }
    return taken;
  };
  // Late work that comes first (`front`) goes around what must stay; the accepted times it
  // lands on are given up, and no others.
  if (options.front) {
    const mayMove = (x) => !x.begun && !x.stay && !hold(x) && !(options.holdCurrent && x.start <= now && byId.has(x.taskId) && isShort(byId.get(x.taskId))) && !options.guarded.has(x.taskId) && byId.has(x.taskId);
    const staying = keepBlocks.filter((x) => !mayMove(x));
    const taken = takeLateRoom(staying.reduce((free, x) => subtractIntervals(free, [x]), slots), staying);
    keepBlocks.forEach((x) => { if (mayMove(x) && (isShort(byId.get(x.taskId)) || taken.some((y) => y.start < x.end && y.end > x.start))) released.add(x); });
  }
  for (const c of candidates.filter((x) => !(options.front && isShort(x)) && urgentNow.has(x.base.taskId) && Number.isFinite(x.dueBy))) {
    const until = Math.min(c.dueBy, c.hardEnd);
    const held = keepBlocks.filter((x) => !released.has(x) && x.taskId !== c.base.taskId && byId.has(x.taskId));
    const open = held.reduce((free, x) => subtractIntervals(free, [x]), slots);
    let missing = c.remaining - sumMinutesBetween(open, c.earliestStart, until);
    const rankOf = (x) => byId.get(x.taskId).rank;
    for (const x of held
      .filter((k) => k.end > c.earliestStart && k.start < until && !k.begun && !k.stay && (!urgentNow.has(k.taskId) || (options.ahead && isShort(c) && (!isShort(byId.get(k.taskId)) || byId.get(k.taskId).dueBy > c.dueBy))))
      .sort((a, b) => rankOf(b) - rankOf(a) || b.start - a.start)) {
      if (missing <= 0) break;
      released.add(x);
      missing -= (Math.min(x.end, until) - Math.max(x.start, c.earliestStart)) / MINUTE_MS;
    }
  }
  // A task waiting for another keeps its time only while the other one is fully placed before it.
  const doneBy = (id, ms) => {
    const before = byId.get(id);
    const placed = fixedByTask.get(id) || [];
    return hasKnownEnd(id) && placed.reduce((sum, x) => sum + x.minutes, before.forgiven + before.held) >= before.remaining && placed.every((x) => toMs(x.end) <= ms);
  };
  for (const kb of keepBlocks) {
    if (released.has(kb)) continue;
    const c = byId.get(kb.taskId);
    if (!c && kb.taskId === String(unfinalizedFocusTaskId)) reserve(Math.max(kb.start, now), kb.end);
    if (!c || !(kb.waiting || openPrereqs(kb.taskId).every((id) => doneBy(id, kb.start)))) continue;
    const already = fixedByTask.get(kb.taskId) || [];
    const used = already.reduce((sum, x) => sum + x.minutes, 0);
    const start = Math.max(kb.start, now, c.earliestStart);
    const minutes = Math.min(Math.max(hold(kb) ? 1 : 0, Math.floor((kb.end - start) / MINUTE_MS)), c.remaining - used, kb.minutes);
    if (minutes <= 0 || (!hold(kb) && minutes < Math.min(minBlock, c.remaining - used, kb.minutes))) continue;
    const end = Math.min(kb.end, start + minutes * MINUTE_MS);
    if (end > c.hardEnd) continue;
    // Never hold a task in a place that makes it late: look for an earlier one below.
    // (The one whose time is now stays: there is no earlier place than now.)
    if (c.deadline !== null && c.deadline > now && end > c.deadline && !hold(kb) && !options.asIs && !kb.stay) continue;
    if (!slots.some((x) => x.start <= start && x.end >= end)) continue;
    reserve(start, Number.isFinite(kb.minutes) ? kb.end : end);
    already.push({ taskId: c.base.taskId, workspaceId: c.base.workspaceId, start: iso(start), end: iso(end), minutes, kept: true, ...(kb.id ? { sessionId: kb.id } : {}) });
    fixedByTask.set(kb.taskId, already);
    if (hold(kb)) c.held += owed(kb) - minutes;
    else forgiveLateStart(c, kb.start, c.remaining - used - minutes);
  }
  if (options.asIs) holdFocus();
  for (const c of candidates) {
    if (!c.held) continue;
    const placed = (fixedByTask.get(c.base.taskId) || []).reduce((sum, x) => sum + x.minutes, 0);
    c.forgiven = Math.max(0, Math.min(c.held, c.remaining - placed));
  }

  // 4c) Tasks that can't be finished in time (`first`): all the time there is before their
  //     deadline, the first due first. What is left of them is placed below, in its turn,
  //     unless it comes before the other work (`front`, above).
  if (options.ahead && !options.front) takeLateRoom(slots);

  // 5) Allocate in priority order; a task waiting for others goes after them.
  //    finished: taskId -> finish time (ms) when fully planned, or null when its
  //    finish time is unknown (not planned / partly planned / not plannable).
  const finished = new Map();
  const pending = [...candidates];

  // What each day can take: its free time, less the part kept for surprises.
  const firstOf = new Map(originalSlots.map((s) => [s.day, s.start]).reverse());
  const sumByDay = (list) => {
    const out = new Map();
    for (const s of list) out.set(s.day, (out.get(s.day) || 0) + (s.end - s.start) / MINUTE_MS);
    return out;
  };
  const reserved = sumByDay(reserveShare ? options.workSlots : []);
  reserved.forEach((minutes, day) => reserved.set(day, firstOf.get(day) < options.noReserveUntil ? 0 : minutes * reserveShare));
  const freeAtFirst = sumByDay(originalSlots);
  const capacity = (day) => Math.max(0, (freeAtFirst.get(day) || 0) - (reserved.get(day) || 0));

  // Even days: how much work each day of the coming week should get. The same for
  // every day, however long it is; a day too short for that takes what it can, and all
  // days take more only when the deadlines up to some day demand it.
  const balanceEnd = now + BALANCE_DAYS * DAY_MS;
  const fairShare = new Map();
  if (balancing) {
    const week = [...new Map(originalSlots.filter((s) => s.start < balanceEnd).map((s) => [s.day, s.start]))];
    const need = (until) => {
      const work = candidates.filter((c) => (until === Infinity ? c.earliestStart < balanceEnd : c.dueBy <= until)).reduce((sum, c) => sum + c.remaining, 0);
      const rooms = week.filter(([, start]) => start < until).map(([day]) => capacity(day)).sort((x, y) => x - y);
      let left = work;
      for (const [i, room] of rooms.entries()) {
        const each = left / (rooms.length - i);
        if (room >= each) return each;
        left -= room;
      }
      return Infinity;
    };
    const pressure = [Infinity, ...new Set(candidates.map((c) => c.dueBy).filter((x) => x > now && x < balanceEnd))].map((until) => [until, need(until)]);
    for (const [day, start] of week) fairShare.set(day, Math.min(capacity(day), Math.max(...pressure.filter(([until]) => until > start).map(([, share]) => share))));
  }

  // Minutes of each task still to place, so a task with time to spare leaves the early
  // days to equally important ones that are due sooner.
  const toPlace = new Map(candidates.map((c) => [c, c.remaining]));
  const leavesRoom = (c, piece, used) => {
    const sooner = candidates.filter((x) => x !== c && x.rank <= c.rank && x.dueBy < c.dueBy && x.dueBy > piece.start && toPlace.get(x) > 0);
    return [...new Set(sooner.map((x) => x.dueBy))].every((until) => {
      const room = [...fairShare].filter(([day]) => firstOf.get(day) < until).reduce((sum, [day, share]) => sum + Math.max(0, share - used(day)), 0);
      return room - piece.minutes >= sooner.filter((x) => x.dueBy <= until).reduce((sum, x) => sum + toPlace.get(x), 0);
    });
  };

  /**
   * Distribution: the day of the next session of a task, among the days that can hold it
   * before its deadline. Who goes first when several tasks want time is decided separately,
   * by their order and turns (step 5).
   */
  const pickDay = (c, inTime, size, freeNow, perDay) => {
    const used = (day) => (freeAtFirst.get(day) || 0) - (freeNow.get(day) || 0);
    const sessions = (p) => perDay.get(p.day)?.count || 0;
    const fewest = (ps) => { const min = Math.min(...ps.map(sessions)); return ps.filter((p) => sessions(p) === min); };
    const whole = inTime.filter((p) => p.minutes === size);
    for (const all of [whole, inTime]) {
      // Split over days: a day without this task always comes first, however far it is.
      const list = taskSessions === 'split' && all.length ? fewest(all) : all;
      if (list.length && !balancing) return list[0];
      const week = list.filter((p) => p.start < balanceEnd);
      // Among the days below their fair share, those with the fewest sessions of this task,
      // earliest first; when every day has its share, the emptiest of them.
      const below = fewest(week.filter((p) => used(p.day) + p.minutes / 2 < (fairShare.get(p.day) || 0)));
      if (below.length) return below.find((p) => leavesRoom(c, p, used)) || below[0];
      const load = (p) => used(p.day) / (capacity(p.day) || 1);
      if (week.length) return fewest(week).sort((x, y) => load(x) - load(y) || x.start - y.start)[0];
      if (list.length) return fewest(list)[0];
    }
    return null;
  };

  /** One sitting: a stretch that holds it all; else one day with gaps; else the longest stretch. */
  const oneSitting = (c, inTime, left, freeNow, perDay) => {
    const whole = inTime.filter((p) => p.minutes >= left);
    const begun = whole.find((p) => perDay.has(p.day));
    if (begun) return begun;
    if (whole.length) return (balancing && !c.rush && pickDay(c, whole, left, freeNow, perDay)) || whole[0];
    const room = new Map();
    for (const p of inTime) room.set(p.day, (room.get(p.day) || 0) + p.minutes);
    const fits = (day) => Math.min(room.get(day), (freeNow.get(day) || 0) - (reserved.get(day) || 0)) >= left;
    const oneDay = inTime.find((p) => perDay.has(p.day) && fits(p.day)) || inTime.find((p) => fits(p.day));
    if (oneDay) return oneDay;
    const longest = inTime.reduce((best, p) => (p.minutes > best.minutes ? p : best));
    // Never leave a crumb for the next sitting.
    const crumb = minBlock - (left - longest.minutes);
    return crumb > 0 && crumb < minBlock && longest.minutes - crumb >= minBlock ? { ...longest, minutes: longest.minutes - crumb } : longest;
  };

  /** The next piece of a task: where it starts and how long it is, or null when nothing is left. */
  const nextPiece = (c, from, left, perDay) => {
    // A short remainder joins the last session instead of becoming a tiny one.
    const size = session && left - session >= minBlock ? session : left;
    const freeNow = sumByDay(slots);
    const pieces = (until, { reserve: useReserve = false } = {}) => {
      const out = [];
      for (const slot of slots) {
        const start = Math.max(slot.start, from);
        const fits = Math.min(size, Math.floor((Math.min(slot.end, c.hardEnd, until) - start) / MINUTE_MS));
        let minutes = fits;
        if (!useReserve && reserveShare) {
          const allowed = Math.floor((freeNow.get(slot.day) || 0) - (reserved.get(slot.day) || 0));
          // A few minutes over is better than cutting a session for them.
          if (allowed <= 0 || fits - allowed >= minBlock) minutes = Math.min(fits, allowed);
        }
        if (minutes > 0 && minutes >= Math.min(minBlock, left)) out.push({ start, minutes, day: slot.day, cut: minutes < fits, reserve: useReserve });
      }
      return out;
    };
    const due = c.dueBy > from ? c.dueBy : Infinity;

    const inTime = pieces(due);
    if (single && inTime.length) return oneSitting(c, inTime, left, freeNow, perDay);
    // First decide the day of the session, then its time in that day.
    if ((balancing || (taskSessions === 'split' && inSessions)) && !c.rush && (c.deadline === null || c.deadline > now)) {
      const piece = pickDay(c, inTime, size, freeNow, perDay);
      if (piece) return piece;
    }
    // A whole session on another day, rather than one cut short by the time kept free.
    const first = (list) => list.find((p) => !p.cut) || list[0];
    if (due === Infinity && c.dueBy === Infinity) return first(inTime) || pieces(Infinity, { reserve: true }).pop() || null;
    return first(inTime) || pieces(due, { reserve: true })[0] || first(pieces(Infinity)) || pieces(Infinity, { reserve: true })[0] || null;
  };

  const openWork = (c, notBefore) => {
    const taskBlocks = (fixedByTask.get(c.base.taskId) || []).slice();
    const work = { c, notBefore, from: Math.max(c.earliestStart, notBefore), taskBlocks, perDay: new Map(), left: c.remaining - c.forgiven - taskBlocks.reduce((sum, x) => sum + x.minutes, 0) };
    for (const x of taskBlocks) count(work, dayOf(toMs(x.start)), x.minutes);
    toPlace.set(c, work.left);
    return work;
  };
  const dayOf = (ms) => {
    const slot = originalSlots.find((s) => s.start <= ms && s.end > ms);
    if (slot) return slot.day;
    const p = zonedParts(ms, timeZone);
    return `${p.year}-${p.month}-${p.day}`;
  };
  const count = (work, day, minutes) => {
    const old = work.perDay.get(day) || { minutes: 0, count: 0 };
    work.perDay.set(day, { minutes: old.minutes + minutes, count: old.count + 1 });
  };
  const reserveUse = new Map(); // minutes each task takes from the time kept free
  /** Places one more piece of a task. False when it is finished or has no room left. */
  const placeNext = (work) => {
    const { c } = work;
    const piece = work.left > 0 ? nextPiece(c, work.from, work.left, work.perDay) : null;
    if (!piece) return false;
    const end = piece.start + piece.minutes * MINUTE_MS;
    reserve(piece.start, end);
    work.taskBlocks.push({ taskId: c.base.taskId, workspaceId: c.base.workspaceId, start: iso(piece.start), end: iso(end), minutes: piece.minutes });
    count(work, piece.day, piece.minutes);
    work.left -= piece.minutes;
    if (piece.reserve) reserveUse.set(c.base.taskId, (reserveUse.get(c.base.taskId) || 0) + piece.minutes);
    toPlace.set(c, work.left);
    return true;
  };
  const closeWork = ({ taskBlocks, left }) => {
    // Merge touching pieces of the same task (two passes can leave neighbours).
    taskBlocks.sort((x, y) => x.start.localeCompare(y.start));
    const merged = [];
    for (const x of taskBlocks) {
      const last = merged[merged.length - 1];
      if (last && !last.pinned && !last.kept && !x.pinned && !x.kept && last.end === x.start && (!session || last.minutes + x.minutes <= session)) {
        last.end = x.end;
        last.minutes += x.minutes;
      } else merged.push({ ...x });
    }
    return { taskBlocks: merged, left };
  };

  const finish = (c, { taskBlocks, left }, blockedBy = null) => {
    blocks.push(...taskBlocks);
    const scheduledMinutes = c.remaining - left;
    const finishMs = taskBlocks.length ? toMs(taskBlocks[taskBlocks.length - 1].end) : null;
    const afterRange = laterMinutes(c.earliestStart, c.deadline);
    const outcome = blockedBy
      ? 'blocked'
      : left === 0 ? 'scheduled' : scheduledMinutes > 0 ? 'partial' : 'unscheduled';
    finished.set(c.base.taskId, outcome === 'scheduled' ? finishMs : null);
    results.push({
      ...c.base,
      outcome,
      remainingMinutes: c.remaining,
      scheduledMinutes,
      unscheduledMinutes: left,
      laterMinutes: afterRange, // free time between the plan's range and the deadline
      priority: c.priority,
      effectivePriority: c.effectivePriority,
      urgent: c.urgent,
      earliestStart: iso(c.earliestStart),
      deadline: c.deadline !== null && Number.isFinite(c.deadline) ? iso(c.deadline) : null,
      ownDeadline: c.ownDeadline !== null ? iso(c.ownDeadline) : null,
      prepEventId: c.base.prepEventId ?? null,
      finishAt: outcome === 'scheduled' && finishMs !== null ? iso(finishMs) : null,
      waitsFor: [...(prereqsOf.get(c.base.taskId) || [])],
      blockedBy,
      usesReserve: reserveUse.has(c.base.taskId),
      blocks: taskBlocks,
    });

    if (blockedBy) {
      for (const p of blockedBy) warnings.push({ type: 'blocked_by_prerequisite', taskId: c.base.taskId, prerequisiteId: p });
    } else if (c.earliestStart >= horizonEnd) {
      warnings.push({ type: 'available_after_horizon', taskId: c.base.taskId, availableFrom: iso(c.earliestStart) });
    } else if (left > 0) {
      warnings.push({ type: 'insufficient_capacity', taskId: c.base.taskId, unscheduledMinutes: left });
    }
    const own = taskBlocks.filter((x) => !x.pinned && !keepBlocks.some((k) => k.begun && k.id && k.id === x.sessionId));
    if (single && own.length > 1) {
      // Asked for one sitting and it can't be: say what stands in the way, never hide it.
      const until = c.dueBy > now ? Math.min(c.dueBy, c.hardEnd) : Infinity;
      const longest = Math.max(0, ...originalSlots.map((s) => Math.floor((Math.min(s.end, until) - Math.max(s.start, c.earliestStart)) / MINUTE_MS)));
      warnings.push({ type: 'single_split', taskId: c.base.taskId, neededMinutes: c.remaining, longestMinutes: longest, sessions: taskBlocks.length });
    }
    if (c.deadline !== null && Number.isFinite(c.deadline) && c.deadline >= now) {
      // Infeasible even if this task had all free time to itself.
      const available = sumMinutesBetween(originalSlots, c.earliestStart, c.deadline) + afterRange;
      if (available < c.remaining && !taskBlocks.some((x) => x.pinned)) {
        warnings.push({
          type: 'deadline_infeasible',
          taskId: c.base.taskId,
          deadline: iso(c.deadline),
          neededMinutes: c.remaining,
          availableMinutes: available,
        });
      } else if (left > 0 ? left > afterRange : finishMs === null || finishMs > c.deadline) {
        warnings.push({ type: 'deadline_at_risk', taskId: c.base.taskId, deadline: iso(c.deadline) });
      }
    }
  };

  while (pending.length) {
    // First task (in priority order) whose open prerequisites are all decided.
    const index = pending.findIndex((c) =>
      openPrereqs(c.base.taskId).every((p) => finished.has(p) || !hasKnownEnd(p)),
    );
    if (index === -1) {
      // Only a loop is left (the database refuses loops; this guards old or local data).
      for (const c of pending.splice(0)) {
        finished.set(c.base.taskId, null);
        warnings.push({ type: 'dependency_cycle', taskId: c.base.taskId });
        finish(c, { taskBlocks: fixedByTask.get(c.base.taskId) || [], left: c.remaining - (fixedByTask.get(c.base.taskId) || []).reduce((sum, x) => sum + x.minutes, 0) }, []);
      }
      break;
    }
    const [c] = pending.splice(index, 1);
    const open = openPrereqs(c.base.taskId);
    // A prerequisite that is not plannable here (no estimate, focus running, someone
    // else's task, not fully planned) has no known finish time: the task must wait.
    const unknown = open.filter((p) => !hasKnownEnd(p) || finished.get(p) == null);
    const fixed = fixedByTask.get(c.base.taskId) || [];
    if (unknown.length) {
      for (const x of fixed) {
        if (x.pinned) warnings.push({ type: 'pinned_before_prerequisite', taskId: c.base.taskId, pinId: x.pinId, prerequisiteId: unknown[0], finishAt: null });
      }
      finish(c, { taskBlocks: fixed, left: c.remaining - fixed.reduce((sum, x) => sum + x.minutes, 0) }, unknown);
      continue;
    }
    // Equally important tasks that can start now take turns, one session each.
    const turn = [c];
    if (inSessions && !c.rush) {
      for (let i = 0; i < pending.length;) {
        const x = pending[i];
        if (x.rank === c.rank && !x.rush && openPrereqs(x.base.taskId).every((p) => hasKnownEnd(p) && finished.get(p) != null)) turn.push(...pending.splice(i, 1));
        else i += 1;
      }
    }
    const works = turn.map((x) => openWork(x, openPrereqs(x.base.taskId).reduce((max, p) => Math.max(max, finished.get(p)), now)));
    for (let active = works; active.length;) active = active.filter(placeNext);
    for (const work of works) {
      const outcome = closeWork(work);
      for (const x of outcome.taskBlocks) {
        if (x.pinned && toMs(x.start) < work.notBefore) {
          const last = openPrereqs(work.c.base.taskId).find((p) => finished.get(p) === work.notBefore);
          warnings.push({ type: 'pinned_before_prerequisite', taskId: work.c.base.taskId, pinId: x.pinId, prerequisiteId: last ?? null, finishAt: iso(work.notBefore) });
        }
      }
      finish(work.c, outcome);
    }
  }

  // 5b) Preparation that does not fully fit before its event.
  const prepGaps = new Map();
  for (const r of results) {
    if (!r.prepEventId) continue;
    const missing = r.outcome === 'needs_estimate' || r.outcome === 'deferred_focus' ? 0 : (r.unscheduledMinutes ?? 0);
    const unknown = r.outcome === 'needs_estimate' || r.outcome === 'blocked';
    if (missing > 0 || unknown) {
      const gap = prepGaps.get(r.prepEventId) || { minutes: 0, taskIds: [] };
      gap.minutes += missing;
      gap.taskIds.push(r.taskId);
      prepGaps.set(r.prepEventId, gap);
    }
  }
  for (const [eventId, gap] of prepGaps) {
    warnings.push({ type: 'prep_at_risk', eventId, unscheduledMinutes: gap.minutes, taskIds: gap.taskIds });
  }

  blocks.sort((a, b) => a.start.localeCompare(b.start));
  return {
    generatedAt: iso(now),
    horizon: { start: iso(now), end: iso(horizonEnd) },
    scope: { workspaceId, userId, includeOthers },
    taskSessions,
    balance,
    blocks,
    tasks: results,
    teammateTasks,
    warnings,
    // Tasks whose accepted times made room for urgent work.
    rearranged: [...new Set([...released].map((x) => x.taskId))],
    totals: {
      reserveMinutes: [...reserveUse.values()].reduce((sum, x) => sum + x, 0),
      freeMinutes: originalSlots.reduce((sum, s) => sum + s.minutes, 0),
      plannedMinutes: blocks.reduce((sum, b) => sum + b.minutes, 0),
      tasksPlanned: results.filter((r) => r.outcome === 'scheduled').length,
      pinnedMinutes: blocks.filter((x) => x.pinned).reduce((sum, x) => sum + x.minutes, 0),
    },
  };
}
