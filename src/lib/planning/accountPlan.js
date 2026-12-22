/**
 * MultiSpace · Planning engine · one plan per account
 * ---------------------------------------------------
 * The general schedule and every Space work out the same plan from the same tasks; a Space
 * only shows its own part (`planView`). An Isolated Space is the exception the person asked
 * for: it stays out of the account's plan and has one of its own.
 *
 * An accepted plan is moved only for something the person did. `planFacts` is what it was
 * last settled with; `mayTakeTimes` compares it with today's and says which tasks may ask for
 * an accepted time. The clock, a timer or a missed session are never in it.
 * Pure: nothing here reads the clock, the browser or the database.
 */
import { normalizeAvailability } from './availability.js';
import { eventMinutes } from './busy.js';
import { MINUTE_MS, toMs } from './time.js';

const INACTIVE = new Set(['done', 'completed', 'cancelled', 'canceled']);
const isOpen = (x) => !INACTIVE.has(String(x?.status || 'todo').toLowerCase());

/** The part of a plan that belongs to these tasks. */
export function planView(plan, taskIds) {
  const has = (id) => taskIds.has(String(id));
  return {
    ...plan,
    tasks: plan.tasks.filter((r) => has(r.taskId)),
    blocks: plan.blocks.filter((b) => has(b.taskId)),
    teammateTasks: plan.teammateTasks.filter((r) => has(r.taskId)),
    rearranged: plan.rearranged.filter(has),
    warnings: plan.warnings.filter((w) => (w.taskId ? has(w.taskId) : !w.taskIds || w.taskIds.some(has))),
  };
}

const short = (text) => {
  let n = 5381;
  for (let i = 0; i < text.length; i += 1) n = (Math.imul(n, 33) ^ text.charCodeAt(i)) >>> 0;
  return n.toString(36);
};

/**
 * What the person decides and a plan depends on. `minutes` counts the work already done too,
 * so working on a task doesn't change it.
 * @param {Array} tasks  each as this person sees it (personalTaskView)
 */
export function planFacts(tasks, { now, availability, events = [], pins = [], dependencies = [], prepLinks = [] }) {
  const around = [
    `hours|${JSON.stringify(normalizeAvailability(availability))}`,
    ...events.filter((e) => isOpen(e) && toMs(e.starts_at) + eventMinutes(e) * MINUTE_MS > now).map((e) => `event|${e.id}|${toMs(e.starts_at)}|${eventMinutes(e)}|${e.prep_lead_minutes || 0}`),
    ...pins.filter((p) => toMs(p.ends_at) > now).map((p) => `pin|${p.id}|${toMs(p.starts_at)}|${toMs(p.ends_at)}`),
    ...dependencies.map((d) => `after|${d.task_id}|${d.depends_on_task_id}`),
    ...prepLinks.map((l) => `prep|${l.event_id}|${l.task_id}`),
  ];
  return {
    tasks: Object.fromEntries(tasks.filter(isOpen).map((t) => [String(t.id), {
      deadline: toMs(t.deadline),
      from: toMs(t.arrival_at),
      minutes: (Number(t.estimated_minutes) || 0) + Math.floor((Number(t.focus_seconds) || 0) / 60),
      priority: Number(t.priority) || 3,
    }])),
    around: around.map(short).sort(),
  };
}

/** The facts of a plan accepted before they were remembered: what its snapshot has of them. */
export function factsOfBaselines(baselines) {
  const list = baselines.filter(Boolean).sort((a, b) => toMs(a.acceptedAt) - toMs(b.acceptedAt));
  if (!list.length) return null;
  return {
    tasks: Object.fromEntries(list.flatMap((b) => Object.entries(b.tasks)).map(([id, t]) => [id, {
      deadline: toMs(t.deadline),
      from: toMs(t.arrival_at),
      minutes: (Number(t.estimated_minutes) || 0) + Math.floor((Number(t.focus_seconds) || 0) / 60),
    }])),
    around: null,
  };
}

/**
 * Which tasks may take an accepted time from others (see `mayTake` in buildPlan): those added
 * or changed since. Undefined, everyone, when the time around them changed (work hours, an
 * event, a fixed time, an order between tasks).
 */
export function mayTakeTimes(facts, known) {
  if (!known) return undefined;
  if (known.around && facts.around.some((x) => !known.around.includes(x))) return undefined;
  return new Set(Object.entries(facts.tasks).filter(([id, t]) => {
    const old = known.tasks[id];
    // One minute of play: seconds that make no whole minute yet.
    return !old || t.deadline !== old.deadline || t.from !== old.from || t.minutes > old.minutes + 1 || t.priority < old.priority;
  }).map(([id]) => id));
}

/** Sessions nobody approved in another plan (an Isolated Space) give way to this one. */
export function withoutCoveredSuggestions(sessions, plan, inPlan, now) {
  const covered = (s) => !inPlan.has(s.taskId) && !s.accepted && !s.pinId && !s.done && toMs(s.start) > now
    && plan.blocks.some((b) => toMs(b.start) < toMs(s.end) && toMs(b.end) > toMs(s.start));
  return sessions.some(covered) ? sessions.filter((s) => !covered(s)) : sessions;
}
