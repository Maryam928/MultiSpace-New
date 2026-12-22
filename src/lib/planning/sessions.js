/**
 * MultiSpace · Planning engine · the life of a session
 * ----------------------------------------------------
 * The planner says where work fits. This file remembers the sessions it made: each one
 * keeps the same id, its original time, and what was really done in it.
 *
 * - The task's remaining time is the only source of how much is left to plan. A session
 *   never adds or removes minutes; it only says which minutes were planned or worked.
 * - Work is a saved `focus_sessions` row (timer, or typed by hand with preset "manual").
 *   Its key names the session, so the same work can't be saved twice and every device
 *   can tell what it belongs to.
 * - `pushed` (the time it had) and `placed` mark sessions the timer moved or added; see focusRoom.js.
 * - A session has `cut` when the rest of its time was needed by something else.
 * - Time passing never counts as work. A session that ends unfinished stays as it was;
 *   what is left is planned again once, because it is still in the task's remaining time.
 * Pure: nothing here reads the clock, the browser or the database.
 */
import { DAY_MS, MINUTE_MS, toMs } from './time.js';

export const SESSIONS_VERSION = 1;
export const MANUAL_PRESET = 'manual';
const HISTORY_DAYS = 45; // less than the saved work that is read back with it

const iso = (ms) => new Date(ms).toISOString();
const doneOf = (s, done) => done?.get(s.id)?.seconds ?? s.done ?? 0;

/** Whole minutes of the session not worked yet. */
export const minutesLeft = (s, done = null) => Math.max(0, s.minutes - Math.floor(doneOf(s, done) / 60));

/* ── keys: which session a saved piece of work belongs to ── */

export const sessionTimerKey = (sessionId, unique) => `ps:${sessionId}:t:${unique}`;
/** The same "done so far" gives the same key, so saving one entry twice changes nothing. */
export const sessionManualKey = (sessionId, secondsBefore) => `ps:${sessionId}:m:${Math.round(secondsBefore)}`;
export const sessionOfKey = (key) => /^ps:([^:]+):[tm]:/.exec(String(key || ''))?.[1] ?? null;

function newId(userId, taskId, startMs, taken) {
  const base = `${userId}.${taskId}.${Math.round(startMs / 1000).toString(36)}`;
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}.${n}`;
  taken.add(id);
  return id;
}

export function isValidSessions(value) {
  return Boolean(value && value.version === SESSIONS_VERSION && Array.isArray(value.sessions));
}

/** Sessions of a plan accepted before sessions were remembered. */
export function sessionsFromBaseline(baseline, userId) {
  const taken = new Set();
  return (baseline?.blocks || []).map((b) => ({
    id: newId(userId, b.taskId, toMs(b.start), taken),
    taskId: String(b.taskId),
    workspaceId: b.workspaceId ?? null,
    start: b.start,
    end: b.end,
    minutes: b.minutes,
    plannedStart: b.start,
    plannedEnd: b.end,
    plannedMinutes: b.minutes,
    pinId: null,
    accepted: true,
    madeRoom: false,
    done: 0,
    next: null,
    createdAt: baseline.acceptedAt,
  }));
}

/**
 * What was really worked in each session: Map id -> { seconds, focus, manual }.
 * Work saved without a session (started from the Focus page) goes to the task's sessions
 * that were not over yet, in order; so one hour never counts for two sessions.
 * @param {Array} rows  focus_sessions rows
 */
export function workedInSessions(sessions, rows = []) {
  const out = new Map(sessions.map((s) => [s.id, { seconds: 0, focus: 0, manual: 0 }]));
  const add = (id, seconds, row) => {
    const x = out.get(id);
    x.seconds += seconds;
    x[row.preset === MANUAL_PRESET ? 'manual' : 'focus'] += seconds;
  };
  const loose = [];
  const seen = new Set();
  for (const row of rows) {
    const key = row.client_session_key || row.id;
    if (key && seen.has(key)) continue;
    seen.add(key);
    const seconds = Math.max(0, Number(row.elapsed_seconds) || 0);
    if (!seconds || !row.task_id) continue;
    const id = sessionOfKey(row.client_session_key);
    if (id && out.has(id)) add(id, seconds, row);
    else loose.push({ row, seconds });
  }
  loose.sort((a, b) => toMs(a.row.ended_at) - toMs(b.row.ended_at));
  for (const { row, seconds } of loose) {
    let left = seconds;
    const from = toMs(row.started_at) ?? toMs(row.ended_at);
    const could = sessions
      .filter((s) => s.taskId === String(row.task_id) && toMs(s.end) > from && toMs(s.createdAt) <= toMs(row.ended_at))
      .sort((a, b) => toMs(a.start) - toMs(b.start));
    for (const s of could) {
      const take = Math.min(left, Math.max(0, s.minutes * 60 - out.get(s.id).seconds));
      if (take > 0) add(s.id, take, row);
      left -= take;
      if (left <= 0) break;
    }
  }
  return out;
}

/**
 * Work still on its way to the account (or waiting on this device for a connection) is
 * already in its session, so it comes off what the task has left too.
 */
export function withUnsavedWork(tasks, rows, userId) {
  const seconds = new Map();
  for (const r of rows || []) if (r.waiting) seconds.set(String(r.task_id), (seconds.get(String(r.task_id)) || 0) + (Number(r.elapsed_seconds) || 0));
  if (!seconds.size) return tasks;
  return tasks.map((t) => {
    const minutes = Math.floor((seconds.get(String(t.id)) || 0) / 60);
    if (!minutes) return t;
    const less = (x) => ({ ...x, estimated_minutes: Math.max(0, (Number(x.estimated_minutes) || 0) - minutes) });
    return t.assignees?.length ? { ...t, assignees: t.assignees.map((a) => (String(a.user_id) === String(userId) ? less(a) : a)) } : less(t);
  });
}

/**
 * The sessions the planner must not move: the one whose time is now, those already begun
 * and those of an accepted plan. `fresh` drops the last group, to plan the week again.
 * `restart` also drops the one whose time is now when nothing was done in it yet.
 */
export function sessionKeepBlocks(sessions, now, { fresh = false, restart = false, done = null, focusTaskId = null } = {}) {
  return sessions
    .filter((s) => toMs(s.end) > now && !s.cut && minutesLeft(s, done) > 0
      && ((!fresh && (s.accepted || s.pushed || s.placed)) || (!restart && toMs(s.start) <= now) || doneOf(s, done) > 0 || s.taskId === String(focusTaskId)))
    .map((s) => ({ id: s.id, taskId: s.taskId, start: s.start, end: s.end, minutes: minutesLeft(s, done), begun: doneOf(s, done) > 0 || s.taskId === String(focusTaskId), ...(s.placed ? { placed: true } : {}), ...(s.accepted || s.pushed || s.placed ? { accepted: true } : {}) }));
}

/** Fixed times without the part already worked in them. */
export function pinsLeft(pins, sessions, done = null) {
  return pins.flatMap((p) => {
    const s = sessions.find((x) => x.taskId === String(p.task_id) && toMs(x.start) === toMs(p.starts_at));
    if (!s || !doneOf(s, done)) return [p];
    const minutes = minutesLeft(s, done);
    return minutes > 0 ? [{ ...p, minutes }] : [];
  });
}

/** A session finished before its time is over keeps that time, so nothing lands on it. */
export function finishedNow(sessions, now, done = null) {
  return sessions
    .filter((s) => toMs(s.start) <= now && toMs(s.end) > now && minutesLeft(s, done) === 0)
    .map((s) => ({ start: s.start, end: s.end, source: 'finished_session' }));
}

/** The sessions after the person moved some of them (same shape of moves as relocateBaseline). */
export function moveSessions(sessions, moves = []) {
  return sessions.map((s) => {
    const m = moves.find((x) => x.from && String(x.taskId) === s.taskId && toMs(s.start) <= toMs(x.from) && toMs(s.end) > toMs(x.from) && !doneOf(s));
    return m ? { ...s, start: m.start, end: m.end, minutes: Math.round((toMs(m.end) - toMs(m.start)) / MINUTE_MS) } : s;
  });
}

/**
 * Brings the remembered sessions in line with a plan made from them.
 * Sessions that are over or finished are history and never change. The others keep their
 * id: where the plan left them, or moved to the time the plan gives them now. Work with no
 * session yet gets a new one, linked from the unfinished sessions it makes up for.
 * Returns the same array when nothing changed.
 * @param {object} ctx
 * @param {string} ctx.userId
 * @param {number} ctx.now
 * @param {Map} [ctx.done]             from workedInSessions
 * @param {boolean|((row) => boolean)} [ctx.accepted]  the plan is the accepted one (for all, or for these
 *   rows of it), so its sessions stay where they are
 * @param {boolean} [ctx.restart]      see sessionKeepBlocks
 * @param {string|null} [ctx.runningTaskId]  its timer is running, so its remaining time isn't final
 * @param {Set<string>} [ctx.closedTaskIds]  finished or cancelled tasks
 */
export function syncSessions(sessions, plan, { userId, now, done = null, accepted = false, restart = false, runningTaskId = null, closedTaskIds = new Set() }) {
  const taken = new Set(sessions.map((s) => s.id));
  const gone = new Set();
  const changed = new Map();
  const added = [];
  const current = (s) => changed.get(s.id) || s;
  // Accepted times given to more urgent work: said until the plan is accepted again.
  const isAccepted = typeof accepted === 'function' ? accepted : () => Boolean(accepted);
  const pushed = new Set(accepted ? plan.rearranged || [] : []);
  const planned = new Map(plan.tasks.map((r) => [String(r.taskId), r]));

  for (const s of sessions) {
    if (closedTaskIds.has(s.taskId) && toMs(s.end) > now && !doneOf(s, done)) gone.add(s.id);
  }
  for (const [taskId, r] of planned) {
    if (taskId === String(runningTaskId)) continue;
    const mine = sessions.filter((s) => s.taskId === taskId && !gone.has(s.id));
    const open = mine.filter((s) => toMs(s.end) > now && !s.cut && minutesLeft(s, done) > 0);
    const used = new Set();
    const loose = [];
    for (const b of [...(r.blocks || [])].sort((x, y) => toMs(x.start) - toMs(y.start))) {
      const s = open.find((x) => !used.has(x.id) && (x.id === b.sessionId || Math.max(toMs(x.start), now) === toMs(b.start)));
      if (!s) {
        loose.push(b);
        continue;
      }
      used.add(s.id);
      const next = { ...s, pinId: b.pinId ?? null };
      if (toMs(s.start) > now || (restart && !doneOf(s, done))) {
        // Partly logged before its time came: only the rest still needs the slot.
        Object.assign(next, { start: b.start, end: b.end, minutes: doneOf(s, done) ? Math.floor(doneOf(s, done) / 60) + b.minutes : b.minutes });
      }
      changed.set(s.id, next);
    }
    // Nothing was done in these and the plan no longer has them there: they move, or are not needed.
    const free = open.filter((s) => !used.has(s.id) && !doneOf(s, done)).sort((x, y) => toMs(x.start) - toMs(y.start));
    // Partly worked, and something else took the rest of its time: it ends here.
    // So does one worked ahead of its time when the task needs the rest of it no more.
    const settled = ['scheduled', 'partial', 'unscheduled'].includes(r.outcome);
    const cut = open.filter((s) => !used.has(s.id) && doneOf(s, done) > 0
      && ((settled && toMs(s.start) > now) || loose.length || plan.blocks.some((b) => b.taskId !== taskId && toMs(b.start) < toMs(s.end) && toMs(b.end) > Math.max(toMs(s.start), now))));
    cut.forEach((s) => changed.set(s.id, { ...s, cut: true }));
    const unfinished = mine
      .filter((s) => (toMs(s.end) <= now || s.cut || cut.includes(s)) && minutesLeft(s, done) > 0 && !(s.next && taken.has(s.next) && !gone.has(s.next)))
      .sort((x, y) => toMs(x.start) - toMs(y.start));
    // What is left of an unfinished session takes the nearest new time; the others follow.
    const count = Math.max(0, loose.length - free.length);
    const fresh = unfinished.length ? loose.splice(0, count) : loose.splice(loose.length - count, count);
    for (const b of loose) {
      const s = free.shift();
      changed.set(s.id, { ...s, start: b.start, end: b.end, minutes: b.minutes, pinId: b.pinId ?? null, madeRoom: s.madeRoom || (s.accepted && pushed.has(taskId)) });
    }
    free.forEach((s) => gone.add(s.id));
    const made = fresh.map((b) => ({
      id: newId(userId, taskId, toMs(b.start), taken),
      taskId,
      workspaceId: b.workspaceId ?? null,
      start: b.start,
      end: b.end,
      minutes: b.minutes,
      plannedStart: b.start,
      plannedEnd: b.end,
      plannedMinutes: b.minutes,
      pinId: b.pinId ?? null,
      accepted: isAccepted(r),
      madeRoom: false,
      done: 0,
      next: null,
      createdAt: iso(now),
    }));
    added.push(...made);
    // What is left of an unfinished session: the new session it went to, once.
    const room = made.map((s) => ({ id: s.id, minutes: s.minutes }));
    for (const s of unfinished) {
      let left = minutesLeft(s, done);
      const first = room.find((x) => x.minutes > 0);
      if (!first) break;
      changed.set(s.id, { ...current(s), next: first.id });
      for (const x of room) {
        const take = Math.min(left, x.minutes);
        x.minutes -= take;
        left -= take;
      }
    }
  }

  const oldest = now - HISTORY_DAYS * DAY_MS;
  let same = added.length === 0;
  const out = [];
  for (const s of sessions) {
    if (gone.has(s.id) || toMs(s.end) < oldest) {
      same = false;
      continue;
    }
    const next = { ...current(s), done: doneOf(s, done) };
    if (toMs(next.end) > now && planned.has(s.taskId)) next.accepted = s.accepted || isAccepted(planned.get(s.taskId));
    // Before the plan is accepted, a time the person didn't choose is only a suggestion.
    if (!s.accepted && !next.pinId && !next.done && toMs(next.start) > now) {
      Object.assign(next, { plannedStart: next.start, plannedEnd: next.end, plannedMinutes: next.minutes });
    }
    if (JSON.stringify(next) === JSON.stringify(s)) out.push(s);
    else {
      same = false;
      out.push(next);
    }
  }
  return same ? sessions : [...out, ...added].sort((x, y) => toMs(x.start) - toMs(y.start) || x.id.localeCompare(y.id));
}

/**
 * The session as the person sees it.
 * @param {object} ctx
 * @param {Map} [ctx.done]
 * @param {number} ctx.now
 * @param {Map} ctx.byId       all sessions by id, to find where the rest went
 * @param {{sessionId, running, seconds}|null} [ctx.timer]  the timer linked to a session;
 *        its seconds are not saved yet, so they are added here
 */
export function describeSession(s, { done = null, now, byId, timer = null }) {
  const worked = done?.get(s.id) || { seconds: s.done || 0, focus: 0, manual: 0 };
  const onTimer = timer && timer.sessionId === s.id ? timer : null;
  const seconds = worked.seconds + (onTimer ? onTimer.seconds : 0);
  const left = Math.max(0, s.minutes * 60 - seconds);
  const next = s.next ? byId?.get(s.next) || null : null;
  const ended = toMs(s.end) <= now || Boolean(s.cut);
  let status;
  if (!onTimer && left === 0) status = 'completed';
  else if (onTimer?.running) status = 'in_progress';
  else if (!ended) status = seconds > 0 || onTimer ? 'in_progress' : 'scheduled';
  else status = seconds > 0 && next ? 'rescheduled' : 'missed';
  const paused = Boolean(onTimer && !onTimer.running);
  return {
    ...s,
    status,
    // What is said about it: only a running timer is "in progress"; stopped halfway, it is partly done.
    shown: paused ? 'paused' : status === 'in_progress' && !onTimer ? 'started' : status,
    paused,
    running: Boolean(onTimer?.running),
    doneSeconds: seconds,
    savedSeconds: worked.seconds,
    focusSeconds: worked.focus + (onTimer ? onTimer.seconds : 0),
    manualSeconds: worked.manual,
    leftSeconds: left,
    movedFrom: toMs(s.plannedStart) !== toMs(s.start) ? s.plannedStart : null,
    nextSession: next,
  };
}

/**
 * The sessions to draw on the board: finished ones leave it at once, and so does whatever is
 * left of a finished task. They stay in the history; only the drawing leaves them out.
 * Expects described sessions.
 */
export function unfinishedSessions(sessions, isTaskDone = () => false) {
  return sessions.filter((s) => s.status !== 'completed' && !isTaskDone(s.taskId));
}

/** Seconds a hand-typed entry still has to add: never what the timer or an earlier entry saved. */
export function manualSecondsToAdd(s, savedSeconds, totalMinutes = null) {
  const goal = Math.min(s.minutes, totalMinutes ?? s.minutes) * 60;
  return Math.max(0, Math.round(goal - savedSeconds));
}
