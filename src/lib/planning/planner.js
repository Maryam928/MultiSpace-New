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
 * - Deadlines are never changed; the engine only reports risk or infeasibility.
 * - Multi-assignee tasks: each person gets an independent plan. A shared task is planned
 *   only for its assignees, with THEIR status and remaining estimate. Other members'
 *   tasks are returned as read-only `teammateTasks` (never planned) when includeOthers is on.
 *   Dependencies always use the shared status: a prerequisite stays open until every
 *   assignee has finished it.
 */
import { buildFreeSlots, normalizeAvailability } from './availability.js';
import { DAY_MS, MINUTE_MS, toMs, zonedParts } from './time.js';
import { hasAssignees, personalTaskView } from '../taskAssignees.js';

/**
 * Scheduling styles (user-facing names live in i18n, never algorithm names):
 * - balanced: priority with aging, urgent deadlines first, then shorter work.
 * - priority: strict priority; no aging and no urgency boost.
 * - deadline: earliest deadline first (preparation cut-offs count as deadlines).
 * - spread:   balanced order, but at most SPREAD_DAILY_CAP minutes of one task per
 *             day while that is still possible before its deadline.
 */
export const PLAN_STYLES = Object.freeze(['balanced', 'priority', 'deadline', 'spread']);
export const SPREAD_DAILY_CAP = 120;
const INACTIVE_EVENT = new Set(['cancelled', 'canceled', 'completed', 'done']);

export const PLAN_DEFAULTS = Object.freeze({
  horizonDays: 14,
  style: 'balanced',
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
 * @param {Array<object>} tasks  rows from `tasks` (not modified)
 * @param {object} options
 * @param {number|string|Date} [options.now=Date.now()]
 * @param {object} [options.availability]          see availability.js (defaults to Sun–Thu 09:00–17:00)
 * @param {Array<{start,end,source?}>} [options.busy]  busy intervals (important events, calendar…)
 * @param {{status:string, coverageEnd?:number|null}} [options.calendar]  calendar source state
 * @param {string|null} [options.userId]            current user; with includeOthers=false only their tasks are planned
 * @param {boolean} [options.includeOthers=false]
 * @param {string|null} [options.workspaceId]       plan a single space
 * @param {string|null} [options.unfinalizedFocusTaskId]
 * @param {Array<{task_id, depends_on_task_id}>} [options.dependencies]  task_id waits for depends_on_task_id
 * @param {Array<{id?, task_id, starts_at, ends_at}>} [options.pinnedBlocks]  times the user fixed
 * @param {Array<{taskId, start, end}>} [options.keepBlocks]  future blocks of the accepted plan
 */
export function buildPlan(tasks = [], options = {}) {
  const now = toMs(options.now) ?? Date.now();
  const horizonDays = options.horizonDays ?? PLAN_DEFAULTS.horizonDays;
  const minBlock = Math.max(1, options.minBlockMinutes ?? PLAN_DEFAULTS.minBlockMinutes);
  const agingDays = options.agingDays ?? PLAN_DEFAULTS.agingDays;
  const urgentWindowMs = (options.urgentWindowHours ?? PLAN_DEFAULTS.urgentWindowHours) * 60 * MINUTE_MS;
  const horizonEnd = now + horizonDays * DAY_MS;
  const { userId = null, includeOthers = false, workspaceId = null, unfinalizedFocusTaskId = null } = options;
  const style = PLAN_STYLES.includes(options.style) ? options.style : 'balanced';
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
      continue;
    }
    const remaining = Number(task.estimated_minutes);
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
    const aged = agingDays > 0 && style !== 'priority' ? Math.floor(waitedDays / agingDays) : 0;
    const urgent = style !== 'priority' && due !== null && due - now <= urgentWindowMs;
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
    });
  }

  // 3) Order.
  candidates.sort((a, b) =>
    (style === 'deadline' ? (a.deadline ?? Infinity) - (b.deadline ?? Infinity) : 0) ||
    a.effectivePriority - b.effectivePriority ||
    (a.deadline ?? Infinity) - (b.deadline ?? Infinity) ||
    a.remaining - b.remaining ||
    (a.arrival ?? -Infinity) - (b.arrival ?? -Infinity) ||
    a.base.taskId.localeCompare(b.base.taskId),
  );

  // 4) Free time.
  const originalSlots = buildFreeSlots(options.availability, { fromMs: now, toMs: horizonEnd, busy: options.busy || [] });
  let slots = originalSlots.map((s) => ({ start: s.start, end: s.end }));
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
  const openPrereqs = (taskId) =>
    [...(prereqsOf.get(taskId) || [])].filter((id) => {
      const st = normalizeStatus(allById.get(id)?.status);
      return st !== 'done' && st !== 'cancelled';
    });

  // Removes [start,end) from the free slots.
  const reserve = (start, end) => {
    const next = [];
    for (const slot of slots) {
      if (end <= slot.start || start >= slot.end) {
        next.push(slot);
        continue;
      }
      if (start > slot.start) next.push({ start: slot.start, end: start });
      if (end < slot.end) next.push({ start: end, end: slot.end });
    }
    slots = next;
  };

  // 4a) Pinned blocks: the user fixed this time themselves, so it is used as-is
  //     (even outside working hours). Conflicts are reported, never silently moved.
  const fixedByTask = new Map();
  const busyList = (options.busy || []).map((x) => ({ start: toMs(x.start), end: toMs(x.end), kind: x.source === 'important_event' ? 'event' : 'busy', title: x.inScope === false ? '' : x.title || '' })).filter((x) => x.start !== null && x.end !== null);
  const fixedTimes = []; // pins already placed
  const pins = (Array.isArray(options.pinnedBlocks) ? options.pinnedBlocks : [])
    .map((p) => ({ id: p.id ?? null, taskId: String(p.task_id ?? p.taskId ?? ''), start: toMs(p.starts_at ?? p.start), end: toMs(p.ends_at ?? p.end) }))
    .filter((p) => p.start !== null && p.end !== null && p.end > now && p.end > p.start)
    .sort((x, y) => x.start - y.start);
  for (const pin of pins) {
    const c = byId.get(pin.taskId);
    if (!c) continue;
    const already = fixedByTask.get(pin.taskId) || [];
    const used = already.reduce((sum, x) => sum + x.minutes, 0);
    const start = Math.max(pin.start, now);
    const minutes = Math.min(Math.floor((pin.end - start) / MINUTE_MS), c.remaining - used);
    if (minutes <= 0) {
      warnings.push({ type: 'pinned_exceeds_estimate', taskId: c.base.taskId, pinId: pin.id });
      continue;
    }
    const end = start + minutes * MINUTE_MS;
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
  }

  // 4b) Keep blocks from the accepted plan that are still valid, so a small change
  //     (one new task, one edited estimate) doesn't reshuffle the whole schedule.
  //     A kept block must still be in the future, inside free time, after the task's
  //     Available From, and within the task's remaining estimate. Missed (past) blocks
  //     are never kept: their work is simply planned again below. Tasks still waiting
  //     for another task are re-placed after it instead.
  const keepBlocks = (Array.isArray(options.keepBlocks) ? options.keepBlocks : [])
    .map((x) => ({ taskId: String(x.taskId), start: toMs(x.start), end: toMs(x.end) }))
    .filter((x) => x.start !== null && x.end !== null && x.end > now)
    .sort((x, y) => x.start - y.start);
  for (const kb of keepBlocks) {
    const c = byId.get(kb.taskId);
    if (!c || openPrereqs(kb.taskId).length) continue;
    const already = fixedByTask.get(kb.taskId) || [];
    const used = already.reduce((sum, x) => sum + x.minutes, 0);
    const start = Math.max(kb.start, now, c.earliestStart);
    const minutes = Math.min(Math.floor((kb.end - start) / MINUTE_MS), c.remaining - used);
    if (minutes <= 0 || minutes < Math.min(minBlock, c.remaining - used)) continue;
    const end = start + minutes * MINUTE_MS;
    if (end > c.hardEnd) continue;
    if (!slots.some((x) => x.start <= start && x.end >= end)) continue;
    reserve(start, end);
    already.push({ taskId: c.base.taskId, workspaceId: c.base.workspaceId, start: iso(start), end: iso(end), minutes, kept: true });
    fixedByTask.set(kb.taskId, already);
  }

  // 5) Allocate in priority order; a task waiting for others goes after them.
  //    finished: taskId -> finish time (ms) when fully planned, or null when its
  //    finish time is unknown (not planned / partly planned / not plannable).
  const finished = new Map();
  const pending = [...candidates];

  const dayKey = (ms) => {
    const p = zonedParts(ms, timeZone);
    return `${p.year}-${p.month}-${p.day}`;
  };

  const allocate = (c, notBefore) => {
    const fixed = (fixedByTask.get(c.base.taskId) || []).slice();
    const taskBlocks = [...fixed];
    let left = c.remaining - fixed.reduce((sum, x) => sum + x.minutes, 0);
    const from = Math.max(c.earliestStart, notBefore);
    const perDay = new Map();
    for (const x of fixed) perDay.set(dayKey(toMs(x.start)), (perDay.get(dayKey(toMs(x.start))) || 0) + x.minutes);
    // "Spread out" first tries a daily cap, then fills any rest without it.
    for (const capped of style === 'spread' ? [true, false] : [false]) {
      if (left <= 0) break;
      const nextSlots = [];
      for (const slot of slots) {
        // The capped pass stays before the deadline so spreading never causes lateness.
        const limit = Math.min(slot.end, c.hardEnd, capped && c.deadline !== null ? c.deadline : Infinity);
        if (left <= 0 || limit <= from) {
          nextSlots.push(slot);
          continue;
        }
        const start = Math.max(slot.start, from);
        let available = Math.floor((limit - start) / MINUTE_MS);
        if (capped) available = Math.min(available, SPREAD_DAILY_CAP - (perDay.get(dayKey(start)) || 0));
        if (available <= 0 || available < Math.min(minBlock, left)) {
          nextSlots.push(slot);
          continue;
        }
        const take = Math.min(available, left);
        const end = start + take * MINUTE_MS;
        taskBlocks.push({ taskId: c.base.taskId, workspaceId: c.base.workspaceId, start: iso(start), end: iso(end), minutes: take });
        perDay.set(dayKey(start), (perDay.get(dayKey(start)) || 0) + take);
        left -= take;
        if (start > slot.start) nextSlots.push({ start: slot.start, end: start });
        if (end < slot.end) nextSlots.push({ start: end, end: slot.end });
      }
      slots = nextSlots.sort((x, y) => x.start - y.start);
    }
    // Merge touching pieces of the same task (two passes can leave neighbours).
    taskBlocks.sort((x, y) => x.start.localeCompare(y.start));
    const merged = [];
    for (const x of taskBlocks) {
      const last = merged[merged.length - 1];
      if (last && !last.pinned && !last.kept && !x.pinned && !x.kept && last.end === x.start) {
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
      blocks: taskBlocks,
    });

    if (blockedBy) {
      for (const p of blockedBy) warnings.push({ type: 'blocked_by_prerequisite', taskId: c.base.taskId, prerequisiteId: p });
    } else if (c.earliestStart >= horizonEnd) {
      warnings.push({ type: 'available_after_horizon', taskId: c.base.taskId, availableFrom: iso(c.earliestStart) });
    } else if (left > 0) {
      warnings.push({ type: 'insufficient_capacity', taskId: c.base.taskId, unscheduledMinutes: left });
    }
    if (c.deadline !== null && Number.isFinite(c.deadline) && c.deadline >= now) {
      // Infeasible even if this task had all free time to itself.
      const capacity = sumMinutesBetween(originalSlots, c.earliestStart, c.deadline);
      if (capacity < c.remaining && !taskBlocks.some((x) => x.pinned)) {
        warnings.push({
          type: 'deadline_infeasible',
          taskId: c.base.taskId,
          deadline: iso(c.deadline),
          neededMinutes: c.remaining,
          availableMinutes: capacity,
        });
      } else if (finishMs === null || left > 0 || finishMs > c.deadline) {
        warnings.push({ type: 'deadline_at_risk', taskId: c.base.taskId, deadline: iso(c.deadline) });
      }
    }
  };

  while (pending.length) {
    // First task (in priority order) whose open prerequisites are all decided.
    const index = pending.findIndex((c) =>
      openPrereqs(c.base.taskId).every((p) => finished.has(p) || !byId.has(p)),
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
    const unknown = open.filter((p) => !byId.has(p) || finished.get(p) == null);
    const fixed = fixedByTask.get(c.base.taskId) || [];
    if (unknown.length) {
      for (const x of fixed) {
        if (x.pinned) warnings.push({ type: 'pinned_before_prerequisite', taskId: c.base.taskId, pinId: x.pinId, prerequisiteId: unknown[0], finishAt: null });
      }
      finish(c, { taskBlocks: fixed, left: c.remaining - fixed.reduce((sum, x) => sum + x.minutes, 0) }, unknown);
      continue;
    }
    const notBefore = open.reduce((max, p) => Math.max(max, finished.get(p)), now);
    const outcome = allocate(c, notBefore);
    for (const x of outcome.taskBlocks) {
      if (x.pinned && toMs(x.start) < notBefore) {
        const last = open.find((p) => finished.get(p) === notBefore);
        warnings.push({ type: 'pinned_before_prerequisite', taskId: c.base.taskId, pinId: x.pinId, prerequisiteId: last ?? null, finishAt: iso(notBefore) });
      }
    }
    finish(c, outcome);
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

  // 6) Calendar source state: never pretend unknown time is free.
  const calendar = options.calendar || { status: 'not_connected' };
  if (calendar.status !== 'connected') {
    warnings.push({ type: 'calendar_unavailable', status: calendar.status || 'not_connected' });
  } else if (calendar.coverageEnd && calendar.coverageEnd < horizonEnd) {
    warnings.push({ type: 'calendar_partial', coveredUntil: iso(calendar.coverageEnd) });
  }

  blocks.sort((a, b) => a.start.localeCompare(b.start));
  return {
    generatedAt: iso(now),
    horizon: { start: iso(now), end: iso(horizonEnd) },
    scope: { workspaceId, userId, includeOthers },
    style,
    blocks,
    tasks: results,
    teammateTasks,
    warnings,
    totals: {
      freeMinutes: originalSlots.reduce((sum, s) => sum + s.minutes, 0),
      plannedMinutes: blocks.reduce((sum, b) => sum + b.minutes, 0),
      tasksPlanned: results.filter((r) => r.outcome === 'scheduled').length,
      pinnedMinutes: blocks.filter((x) => x.pinned).reduce((sum, x) => sum + x.minutes, 0),
    },
  };
}
