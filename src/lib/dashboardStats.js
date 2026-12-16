/**
 * Pure Dashboard calculations (no React, no Supabase), so they can be tested
 * deterministically under any time zone (`TZ=Africa/Cairo node --test ...`).
 *
 * "Local day" always means the device's calendar day. Never derive a day from
 * `toISOString()`: that is the UTC day, one day off for part of every day east or
 * west of UTC (this was audit finding DASH-01).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function toDate(value) {
  if (value == null || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** `YYYY-MM-DD` of the device-local calendar day, or '' for a missing/invalid date. */
export function localDayKey(value) {
  const d = toDate(value);
  if (!d) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Local midnight of the day `offsetDays` away from `now` (calendar-safe across DST and month ends). */
export function startOfLocalDay(now = new Date(), offsetDays = 0) {
  const d = toDate(now) || new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offsetDays, 0, 0, 0, 0);
}

/** The last `days` local days, oldest first, each `{ key, timestamp }`. */
export function lastLocalDays(days, now = new Date()) {
  const count = Math.max(1, Math.floor(Number(days) || 1));
  const out = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = startOfLocalDay(now, -i);
    out.push({ key: localDayKey(d), timestamp: d.getTime() });
  }
  return out;
}

// ── Completed tasks (DASH-04) ──────────────────────────────────────────────
// Input is the caller's personal task view (see lib/taskAssignees.personalTaskView):
// `status` and `completed_at` are this person's own assignment. The database sets
// `completed_at` once when that person finishes, keeps it on later edits and clears
// it on reopen, so it is the only reliable completion time. `updated_at` is not.

/** The personal completion time of a finished task, or null. */
export function completionTime(task) {
  if (!task || task.status !== 'done') return null;
  return toDate(task.completed_at);
}

/** Number of tasks this person completed on the local day of `now`. */
export function countCompletedOnDay(tasks = [], now = new Date()) {
  const key = localDayKey(now);
  const seen = new Set();
  let n = 0;
  for (const task of tasks) {
    const at = completionTime(task);
    if (!at || localDayKey(at) !== key) continue;
    const id = task.id ?? `${n}:${at.getTime()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    n += 1;
  }
  return n;
}

/** Number of tasks completed from local midnight `days - 1` days ago up to now. */
export function countCompletedInLastDays(tasks = [], days = 7, now = new Date()) {
  const since = startOfLocalDay(now, -(Math.max(1, days) - 1)).getTime();
  const end = (toDate(now) || new Date()).getTime();
  const seen = new Set();
  let n = 0;
  for (const task of tasks) {
    const at = completionTime(task);
    if (!at) continue;
    const t = at.getTime();
    if (t < since || t > end) continue;
    const id = task.id ?? `${n}:${t}`;
    if (seen.has(id)) continue;
    seen.add(id);
    n += 1;
  }
  return n;
}

/** Completed-per-day series for a chart: every day present, empty days are 0. */
export function completedSeries(tasks = [], days = 7, now = new Date()) {
  const buckets = lastLocalDays(days, now).map((b) => ({ ...b, completed: 0 }));
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  const seen = new Set();
  for (const task of tasks) {
    const at = completionTime(task);
    if (!at) continue;
    const id = task.id ?? null;
    if (id != null) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    const bucket = byKey.get(localDayKey(at));
    if (bucket) bucket.completed += 1;
  }
  return buckets;
}

// ── Focus sessions (DASH-02) ───────────────────────────────────────────────

/**
 * Removes duplicate session rows (same `client_session_key`, e.g. a second tab or a
 * retry) and rows that belong to another user.
 */
export function uniqueSessions(sessions = [], userId = null) {
  const seen = new Set();
  const out = [];
  for (const s of sessions) {
    if (!s) continue;
    if (userId && s.user_id && String(s.user_id) !== String(userId)) continue;
    const key = s.client_session_key || s.id;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    out.push(s);
  }
  return out;
}

/** Focused minutes and session count for the local day of `now`. Counts every finalized session's elapsed time. */
export function focusTotalsForDay(sessions = [], userId = null, now = new Date()) {
  const key = localDayKey(now);
  let seconds = 0;
  let count = 0;
  for (const s of uniqueSessions(sessions, userId)) {
    const at = s.ended_at || s.started_at;
    if (localDayKey(at) !== key) continue;
    const elapsed = Math.max(0, Math.round(Number(s.elapsed_seconds) || 0));
    if (elapsed <= 0) continue;
    seconds += elapsed;
    count += 1;
  }
  return { minutes: Math.round(seconds / 60), seconds, sessions: count };
}

// ── Day streak (DASH-03) ───────────────────────────────────────────────────
// A day counts when the person finished at least one focus session or completed at
// least one task that day (the rule the Dashboard already used). Duplicates on one
// day count once. If today has no activity yet, the streak still runs up to
// yesterday, so it does not drop to 0 every morning.

/** Set of local day keys with qualifying activity. */
export function activityDayKeys({ tasks = [], sessions = [], userId = null } = {}) {
  const days = new Set();
  for (const task of tasks) {
    const at = completionTime(task);
    if (at) days.add(localDayKey(at));
  }
  for (const s of uniqueSessions(sessions, userId)) {
    if ((Number(s.elapsed_seconds) || 0) <= 0) continue;
    const key = localDayKey(s.ended_at || s.started_at);
    if (key) days.add(key);
  }
  return days;
}

/** Consecutive active local days ending today (or yesterday when today is not active yet). */
export function computeStreak(dayKeys, now = new Date(), maxDays = 366) {
  const days = dayKeys instanceof Set ? dayKeys : new Set(dayKeys || []);
  if (!days.size) return 0;
  let offset = days.has(localDayKey(startOfLocalDay(now, 0))) ? 0 : -1;
  let streak = 0;
  while (streak < maxDays && days.has(localDayKey(startOfLocalDay(now, offset)))) {
    streak += 1;
    offset -= 1;
  }
  return streak;
}

// ── Today's goal (DASH-05) ─────────────────────────────────────────────────

export const DEFAULT_DAILY_GOAL = 3;
export const MAX_DAILY_GOAL = 50;

/** A safe goal: whole number 1..50; anything missing, zero, negative or invalid becomes 3. */
export function normalizeGoal(raw) {
  if (raw == null || raw === '') return DEFAULT_DAILY_GOAL;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return DEFAULT_DAILY_GOAL;
  return Math.min(MAX_DAILY_GOAL, n);
}

/** `{ done, goal, percent }` with percent always a whole number 0..100 (never NaN/Infinity). */
export function goalProgress(done, goal) {
  const safeGoal = normalizeGoal(goal);
  const safeDone = Math.max(0, Math.floor(Number(done) || 0));
  const percent = Math.min(100, Math.round((safeDone / safeGoal) * 100));
  return { done: safeDone, goal: safeGoal, percent };
}

/** Per-user storage key for the goal on this device (accounts sharing a browser stay separate). */
export function dailyGoalStorageKey(userId) {
  return userId ? `ms-daily-goal:${userId}` : 'ms-daily-goal';
}

/**
 * The Focus page has its own goal, counted in focus sessions (the Dashboard goal counts
 * completed tasks). Separate key per user so the two numbers never borrow from each other.
 */
export function focusGoalStorageKey(userId) {
  return userId ? `ms-focus-goal:${userId}` : 'ms-focus-goal';
}

// ── Today's agenda (DASH-06) ───────────────────────────────────────────────

function overlapsDay(start, end, dayStart, dayEnd) {
  const s = start.getTime();
  const e = (end || start).getTime();
  return s < dayEnd && e >= dayStart;
}

/**
 * One list for "On your calendar", sorted by start time:
 * - Important events overlapping today (own, or shared through a Space the person can read).
 * - The person's pinned blocks today (time they fixed for a task).
 * - Their open tasks due today that have no pinned block today.
 * A task is listed once. A preparation task linked to an event is shown under that
 * event (`prepFor`) instead of as a separate deadline when the event is also listed.
 * Items from `excludedSpaceIds` (isolated Spaces) are left out.
 */
export function buildTodayAgenda({
  events = [],
  pinnedBlocks = [],
  dueTasks = [],
  prepLinks = [],
  excludedSpaceIds = new Set(),
  now = new Date(),
} = {}) {
  const dayStart = startOfLocalDay(now, 0).getTime();
  const dayEnd = startOfLocalDay(now, 1).getTime();
  const excluded = (spaceId) => spaceId != null && excludedSpaceIds.has(String(spaceId));
  const items = [];

  const eventIds = new Set();
  for (const ev of events) {
    const start = toDate(ev.starts_at);
    if (!start || excluded(ev.workspace_id)) continue;
    if (ev.status === 'cancelled') continue;
    const minutes = Number(ev.duration_minutes);
    const end = toDate(ev.ends_at) || (Number.isFinite(minutes) && minutes > 0 ? new Date(start.getTime() + minutes * 60000) : null);
    if (!overlapsDay(start, end, dayStart, dayEnd)) continue;
    if (eventIds.has(ev.id)) continue;
    eventIds.add(ev.id);
    items.push({ kind: 'event', id: ev.id, title: ev.title, start, end, workspaceId: ev.workspace_id || null, prep: [] });
  }

  const tasksById = new Map(dueTasks.map((t) => [String(t.id), t]));
  const listedTaskIds = new Set();

  // Preparation tasks are shown with their event.
  for (const link of prepLinks) {
    const event = items.find((i) => i.kind === 'event' && String(i.id) === String(link.event_id));
    const task = tasksById.get(String(link.task_id));
    if (event && task && !listedTaskIds.has(String(task.id))) {
      event.prep.push(task);
      listedTaskIds.add(String(task.id));
    }
  }

  const pinnedTaskIds = new Set();
  for (const block of pinnedBlocks) {
    const start = toDate(block.starts_at);
    if (!start || excluded(block.workspace_id)) continue;
    const end = toDate(block.ends_at);
    if (!overlapsDay(start, end, dayStart, dayEnd)) continue;
    const taskId = String(block.task_id);
    if (pinnedTaskIds.has(taskId)) continue;
    const task = tasksById.get(taskId) || block.task || null;
    if (!task || task.status === 'done' || task.status === 'cancelled' || task.status === 'canceled') continue;
    pinnedTaskIds.add(taskId);
    if (listedTaskIds.has(taskId)) continue;
    listedTaskIds.add(taskId);
    items.push({ kind: 'block', id: `block:${block.id}`, task, start, end, workspaceId: block.workspace_id || task.workspace_id || null });
  }

  for (const task of dueTasks) {
    const id = String(task.id);
    if (listedTaskIds.has(id) || excluded(task.workspace_id)) continue;
    if (task.status === 'done' || task.status === 'cancelled' || task.status === 'canceled') continue;
    const due = toDate(task.deadline || task.due_at);
    if (!due || due.getTime() < dayStart || due.getTime() >= dayEnd) continue;
    listedTaskIds.add(id);
    items.push({ kind: 'task', id: `task:${id}`, task, start: due, end: null, workspaceId: task.workspace_id || null });
  }

  return items.sort((a, b) => a.start - b.start || String(a.id).localeCompare(String(b.id)));
}

export { DAY_MS };
