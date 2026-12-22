/**
 * MultiSpace · Planning engine · accepted plan & changes
 * ------------------------------------------------------
 * When the user accepts a plan we keep a small snapshot ("baseline"):
 * its blocks plus, for each task, the values that matter for planning.
 * Comparing the baseline with today's data tells us what changed:
 *   - missed sessions: a planned block ended, the task is still open and the
 *     focus time recorded since the plan was accepted doesn't reach it
 *   - new tasks, finished/cancelled tasks
 *   - edited deadline / estimate / Available From
 *   - tasks whose first planned time moved noticeably
 * Nothing here changes tasks or history; it only describes differences.
 */
import { MINUTE_MS, toMs } from './time.js';

export const BASELINE_VERSION = 1;
const MOVE_THRESHOLD_MIN = 30;

const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
const isOpen = (status) => !['done', 'completed', 'cancelled', 'canceled'].includes(String(status || 'todo').toLowerCase());

function snapshotTask(task) {
  return {
    status: String(task.status || 'todo').toLowerCase(),
    estimated_minutes: Number(task.estimated_minutes) || 0,
    focus_seconds: Number(task.focus_seconds) || 0,
    deadline: iso(toMs(task.deadline)),
    arrival_at: iso(toMs(task.arrival_at)),
  };
}

/** Snapshot of an accepted plan. `tasks` are the rows the plan was built from. */
export function createBaseline(plan, tasks = [], acceptedAt = Date.now()) {
  const planned = new Set(plan.tasks.map((r) => r.taskId));
  const taskSnap = {};
  for (const task of tasks) {
    if (task && planned.has(String(task.id))) taskSnap[String(task.id)] = snapshotTask(task);
  }
  return {
    version: BASELINE_VERSION,
    acceptedAt: iso(toMs(acceptedAt)),
    blocks: plan.blocks.map((b) => ({ taskId: b.taskId, workspaceId: b.workspaceId ?? null, start: b.start, end: b.end, minutes: b.minutes })),
    tasks: taskSnap,
  };
}

export function isValidBaseline(value) {
  return Boolean(
    value && value.version === BASELINE_VERSION && Array.isArray(value.blocks) && value.tasks && typeof value.tasks === 'object',
  );
}

/** The part of an accepted plan that belongs to these tasks. */
export function baselineOfTasks(baseline, taskIds) {
  if (!isValidBaseline(baseline)) return null;
  return {
    ...baseline,
    blocks: baseline.blocks.filter((b) => taskIds.has(String(b.taskId))),
    tasks: Object.fromEntries(Object.entries(baseline.tasks).filter(([id]) => taskIds.has(id))),
  };
}

/** The account's accepted plan after the plan of these tasks was approved again on their Space's page. */
export function withPartBaseline(baseline, part, taskIds) {
  if (!isValidBaseline(baseline)) return baseline;
  const others = Object.entries(baseline.tasks).filter(([id]) => !taskIds.has(id));
  const blocks = [...baseline.blocks.filter((b) => !taskIds.has(String(b.taskId))), ...part.blocks].sort((x, y) => toMs(x.start) - toMs(y.start));
  return { ...baseline, blocks, tasks: { ...Object.fromEntries(others), ...part.tasks } };
}

/**
 * The accepted plan after the user moved sessions themselves, so the old times are
 * not kept next to the new ones and the move is not reported back as a change.
 * moves: [{ taskId, from, start, end, workspaceId? }]  (`from` null = a new time)
 */
export function relocateBaseline(baseline, moves = []) {
  if (!isValidBaseline(baseline) || !moves.length) return baseline;
  let blocks = baseline.blocks;
  for (const m of moves) {
    const from = toMs(m.from);
    if (from !== null) {
      blocks = blocks.filter((b) => !(String(b.taskId) === String(m.taskId) && toMs(b.start) <= from && toMs(b.end) > from));
    }
  }
  const added = moves.map((m) => ({
    taskId: String(m.taskId),
    workspaceId: m.workspaceId ?? null,
    start: m.start,
    end: m.end,
    minutes: Math.round((toMs(m.end) - toMs(m.start)) / MINUTE_MS),
  }));
  return { ...baseline, blocks: [...blocks, ...added].sort((a, b) => toMs(a.start) - toMs(b.start)) };
}

/**
 * Future blocks of the baseline, to pass to buildPlan({ keepBlocks }). A session that
 * ended after a deadline that has since passed was already given up for an earlier one.
 */
export function baselineKeepBlocks(baseline, now = Date.now()) {
  if (!isValidBaseline(baseline)) return [];
  const nowMs = toMs(now);
  const gaveUp = (b) => {
    const deadline = toMs(baseline.tasks[b.taskId]?.deadline);
    return deadline !== null && deadline > toMs(baseline.acceptedAt) && deadline <= nowMs && toMs(b.end) > deadline;
  };
  return baseline.blocks.filter((b) => toMs(b.end) > nowMs && !gaveUp(b));
}

/**
 * `focusTaskId` has an open focus session: its time is held, not moved, and while the
 * session runs (its minutes aren't saved yet) nothing of it counts as missed.
 * @returns {{
 *   missed: Array<{taskId,start,end,minutes}>,
 *   added: string[], finished: string[], removed: string[],
 *   edited: Array<{taskId, fields: string[]}>,
 *   moved: Array<{taskId, from: string, to: string|null}>,
 *   count: number
 * }}
 */
export function diffBaseline(baseline, plan, tasks = [], now = Date.now(), focusTaskId = null, focusRunning = true) {
  const empty = { missed: [], added: [], finished: [], removed: [], edited: [], moved: [], count: 0 };
  if (!isValidBaseline(baseline)) return empty;
  const nowMs = toMs(now);
  const byId = new Map(tasks.filter(Boolean).map((t) => [String(t.id), t]));
  const out = { missed: [], added: [], finished: [], removed: [], edited: [], moved: [], count: 0 };

  // Missed sessions. Recorded focus time covers a task's sessions in order, so working
  // on one of them doesn't hide the others that were skipped.
  const worked = new Map();
  for (const b of baseline.blocks) {
    if (toMs(b.end) > nowMs || (focusRunning && b.taskId === String(focusTaskId))) continue;
    const task = byId.get(b.taskId);
    const snap = baseline.tasks[b.taskId];
    if (!task || !snap || !isOpen(task.status)) continue;
    const left = worked.get(b.taskId) ?? ((Number(task.focus_seconds) || 0) - snap.focus_seconds) / 60;
    worked.set(b.taskId, left - b.minutes);
    if (left > 0) continue; // at least part of this session was worked
    out.missed.push({ taskId: b.taskId, start: b.start, end: b.end, minutes: b.minutes });
  }

  // Task-level changes.
  for (const [id, snap] of Object.entries(baseline.tasks)) {
    const task = byId.get(id);
    if (!task) {
      out.removed.push(id);
      continue;
    }
    if (!isOpen(task.status)) {
      if (isOpen(snap.status)) out.finished.push(id);
      continue;
    }
    const cur = snapshotTask(task);
    const fields = [];
    if (cur.deadline !== snap.deadline) fields.push('deadline');
    if (cur.arrival_at !== snap.arrival_at) fields.push('arrival_at');
    // A lower estimate with new focus time is normal progress, not an edit.
    const focusAdvanced = cur.focus_seconds > snap.focus_seconds;
    if (cur.estimated_minutes !== snap.estimated_minutes && !focusAdvanced) fields.push('estimated_minutes');
    if (fields.length) out.edited.push({ taskId: id, fields });
  }
  for (const r of plan.tasks) {
    if (!baseline.tasks[r.taskId]) out.added.push(r.taskId);
  }

  // Moved: first upcoming block start, before vs now.
  const firstUpcoming = (blocks) => {
    const map = new Map();
    for (const b of blocks) {
      const s = toMs(b.start);
      if (toMs(b.end) <= nowMs) continue;
      if (!map.has(b.taskId) || s < map.get(b.taskId)) map.set(b.taskId, s);
    }
    return map;
  };
  const before = firstUpcoming(baseline.blocks);
  const after = firstUpcoming(plan.blocks);
  for (const [id, from] of before) {
    const task = byId.get(id);
    if (!task || !isOpen(task.status) || id === String(focusTaskId)) continue;
    const to = after.has(id) ? after.get(id) : null;
    if (to === null || Math.abs(to - from) >= MOVE_THRESHOLD_MIN * MINUTE_MS) {
      out.moved.push({ taskId: id, from: iso(from), to: iso(to) });
    }
  }

  out.count = out.missed.length + out.added.length + out.finished.length + out.removed.length + out.edited.length + out.moved.length;
  return out;
}
