/**
 * MultiSpace · Planning engine · making room for the task being worked on
 * ----------------------------------------------------------------------
 * Starting, pausing or running late moves nobody: the session being worked may only grow into
 * free time (`growOwnSession`). When the person adds time and asks to keep working now, the
 * sessions after it move by just as much and remember where they were (`pushed`). When the timer ends, they go back as early as they can, never
 * before the time they had. Fixed times and events never move; nothing else is touched.
 *
 * `free`: free working time as buildFreeSlots gives it (events and fixed times taken out).
 * Pure: nothing here reads the clock, the browser or the database.
 */
import { MINUTE_MS, toMs } from './time.js';
import { subtractIntervals } from './availability.js';
import { minutesLeft } from './sessions.js';

const iso = (ms) => new Date(ms).toISOString();
const ceilMinute = (ms) => Math.ceil(ms / MINUTE_MS) * MINUTE_MS;
const span = (s) => ({ start: toMs(s.start), end: toMs(s.end) });
const isOpen = (s, now, done, closed) => toMs(s.end) > now && !s.cut && !closed.has(s.taskId) && minutesLeft(s, done) > 0;
const begun = (s, done) => (done?.get(s.id)?.seconds ?? s.done ?? 0) > 0;
const firstFit = (free, from, length) => {
  for (const slot of free) {
    const start = Math.max(slot.start, from);
    if (start + length <= slot.end) return { start, end: start + length, day: slot.day };
  }
  return null;
};
const move = (s, to) => ({ taskId: s.taskId, workspaceId: s.workspaceId ?? null, id: s.id, from: s.start, start: iso(to.start), end: iso(to.end) });

/** The session a timer on this task is working in: the one it names, or the one whose time is now. */
export function sessionAtWork(sessions, { taskId, sessionId = null, now }) {
  return sessions.find((s) => s.id === sessionId && !s.cut)
    || sessions.find((s) => s.taskId === String(taskId) && !s.cut && toMs(s.start) <= now && toMs(s.end) > now)
    || null;
}

/**
 * The timer runs past the end of its session: that session is drawn until the timer ends, or
 * until the next one, a fixed time or an event begins. No other session is touched.
 */
export function growOwnSession(sessions, { now, taskId, sessionId = null, until, fixed = [], closed = new Set() }) {
  const current = sessionAtWork(sessions, { taskId, sessionId, now });
  if (!current || toMs(current.start) > now) return sessions;
  const from = toMs(current.end);
  const next = [...sessions.filter((s) => s !== current && !s.cut && !closed.has(s.taskId)), ...fixed].map(span).filter((x) => x.end > from).map((x) => x.start);
  const end = Math.min(ceilMinute(until), ...next);
  return end > from ? sessions.map((s) => (s === current ? { ...s, end: iso(end) } : s)) : sessions;
}

/**
 * Work on `taskId` goes on until `until`: what stood in that time moves after it.
 * @returns {{ sessions, moves: object[], late: string[], clash: boolean }}
 *   late: tasks this puts past their deadline; clash: a fixed time is in the way
 */
export function makeRoom(sessions, { now, taskId, sessionId = null, until, addMinutes = 0, free, fixed = [], done = null, deadlines = {}, closed = new Set() }) {
  const end = ceilMinute(until);
  const current = sessionAtWork(sessions, { taskId, sessionId, now });
  const changed = new Map();
  const moves = [];
  const late = [];
  if (current && toMs(current.start) <= now) {
    const next = { ...current, minutes: current.minutes + addMinutes, end: toMs(current.end) >= end ? current.end : iso(end) };
    if (next.minutes !== current.minutes || next.end !== current.end) {
      changed.set(current.id, next);
      if (next.end !== current.end) moves.push({ ...move(current, span(next)), own: true });
    }
  }
  const movable = sessions
    .filter((s) => s !== current && !s.pinId && isOpen(s, now, done, closed) && !begun(s, done))
    .sort((a, b) => toMs(a.start) - toMs(b.start));
  const put = (s, to) => {
    changed.set(s.id, { ...s, start: iso(to.start), end: iso(to.end), pushed: { ...(s.pushed || { start: s.start, end: s.end }), by: String(taskId), session: current?.id ?? null } });
    moves.push(move(s, to));
    const deadline = toMs(deadlines[s.taskId]);
    if (deadline !== null && to.end > deadline && toMs(s.end) <= deadline) late.push(s.taskId);
  };
  const dayOf = (ms) => free.find((x) => x.start <= ms && x.end > ms)?.day ?? null;
  let cursor = end;
  const elsewhere = [];
  for (const s of movable) {
    const at = span(s);
    if (at.start >= cursor) break;
    const to = firstFit(free, cursor, at.end - at.start);
    // Its own working day has no more room: it looks for a gap of its own on another one.
    const day = dayOf(at.start) ?? dayOf(cursor) ?? free[0]?.day;
    if (!to || to.day !== day) {
      elsewhere.push(s);
      continue;
    }
    put(s, to);
    cursor = to.end;
  }
  for (const s of elsewhere) {
    const taken = sessions.filter((x) => x !== s && !(elsewhere.includes(x) && !changed.has(x.id)) && toMs(x.end) > now).map((x) => span(changed.get(x.id) || x));
    const at = span(s);
    const to = firstFit(subtractIntervals(free, taken), Math.max(end, at.start), at.end - at.start);
    if (to) put(s, to);
  }
  return {
    sessions: changed.size ? sessions.map((s) => changed.get(s.id) || s) : sessions,
    moves,
    late: [...new Set(late)],
    clash: fixed.some((x) => toMs(x.start) < end && toMs(x.end) > now && String(x.taskId ?? '') !== String(taskId)),
  };
}

/** Time for a task in the nearest gap, without moving anything. `made` is null when there is none. */
export function placeInGap(sessions, { now, from = now, userId, taskId, workspaceId = null, minutes, free, accepted = false, closed = new Set() }) {
  const taken = sessions.filter((s) => toMs(s.end) > now && !s.cut && !closed.has(s.taskId)).map(span);
  const to = minutes > 0 ? firstFit(subtractIntervals(free, taken), ceilMinute(from), minutes * MINUTE_MS) : null;
  if (!to) return { sessions, made: null };
  const base = `${userId}.${taskId}.${Math.round(to.start / 1000).toString(36)}`;
  let id = base;
  for (let n = 2; sessions.some((s) => s.id === id); n += 1) id = `${base}.${n}`;
  const at = { start: iso(to.start), end: iso(to.end), minutes };
  const made = {
    id, taskId: String(taskId), workspaceId, ...at,
    plannedStart: at.start, plannedEnd: at.end, plannedMinutes: minutes,
    pinId: null, accepted, placed: true, madeRoom: false, done: 0, next: null, createdAt: iso(now),
  };
  return { sessions: [...sessions, made].sort((a, b) => toMs(a.start) - toMs(b.start)), made };
}

/**
 * The timer ended: moved sessions go back as early as they can, and what is left of the
 * task (`leftOf(taskId)` minutes, 0 when it is finished) takes the nearest gap.
 * @returns {{ sessions, moves: object[], made: object|null }}
 */
export function giveBackRoom(sessions, { now, userId, leftOf = () => 0, free, done = null, closed = new Set() }) {
  const pushed = sessions.filter((s) => s.pushed);
  if (!pushed.length) return { sessions, moves: [], made: null };
  const at = ceilMinute(now);
  const waiting = pushed
    .filter((s) => toMs(s.start) > now && !s.pinId && isOpen(s, now, done, closed) && !begun(s, done))
    .sort((a, b) => toMs(a.pushed.start) - toMs(b.pushed.start));
  const { by, session } = pushed[pushed.length - 1].pushed;
  const current = session ? sessions.find((s) => s.id === session && !s.cut) : null;
  const works = current && toMs(current.start) <= now ? current : null;
  const others = sessions.filter((s) => !waiting.includes(s) && s !== works && toMs(s.end) > now && !s.cut && !closed.has(s.taskId)).map(span);
  const room = subtractIntervals(free, others);
  const changed = new Map();
  const moves = [];
  // Each goes back as far as it can without touching the others; one going back can clear the
  // way for another, so this goes on until none can. Times only get earlier, so it ends.
  const place = new Map(waiting.map((s) => [s.id, span(s)]));
  for (let again = true; again;) {
    again = false;
    for (const s of waiting) {
      const old = place.get(s.id);
      const rest = waiting.filter((x) => x !== s).map((x) => place.get(x.id));
      const to = firstFit(subtractIntervals(room, rest), Math.max(at, toMs(s.pushed.start)), old.end - old.start);
      if (!to || to.start >= old.start) continue;
      place.set(s.id, { start: to.start, end: to.end });
      again = true;
    }
  }
  for (const s of waiting) {
    const best = place.get(s.id);
    if (best.start !== toMs(s.start)) moves.push(move(s, best));
    changed.set(s.id, { ...s, start: iso(best.start), end: iso(best.end) });
  }
  // Its time is over; otherwise what is left of it would hold the time just given back.
  if (works && toMs(works.end) > at && toMs(works.start) < at) changed.set(works.id, { ...works, end: iso(at), cut: true });
  const back = sessions.map((s) => {
    const { pushed: _gone, ...rest } = changed.get(s.id) || s;
    return s.pushed || changed.has(s.id) ? rest : s;
  });
  const leftMinutes = by ? leftOf(by) : 0;
  if (!works || !leftMinutes || closed.has(works.taskId)) return { sessions: back, moves, made: null };
  const planned = back.filter((s) => s.taskId === works.taskId && s.id !== works.id && isOpen(s, now, done, closed)).reduce((sum, s) => sum + minutesLeft(s, done), 0);
  const placed = placeInGap(back, { now, from: at, userId, taskId: works.taskId, workspaceId: works.workspaceId, minutes: leftMinutes - planned, free, accepted: works.accepted, closed });
  return {
    sessions: placed.made ? placed.sessions.map((s) => (s.id === works.id ? { ...s, next: placed.made.id } : s)) : back,
    moves,
    made: placed.made,
  };
}

/**
 * How long the timer should run for a task: what is left of its nearest session (the one
 * whose time is now, else the next one, whatever its day), and never more than the task has left.
 * @returns {{ seconds: number, sessionId: string|null } | null}  null: the usual length fits
 */
export function timerFit({ sessions = [], done = null, taskId, leftMinutes, now, usualSeconds }) {
  const left = Math.max(0, Number(leftMinutes) || 0) * 60;
  const session = sessions
    .filter((s) => s.taskId === String(taskId) && !s.cut && toMs(s.end) > now && minutesLeft(s, done) > 0)
    .sort((a, b) => toMs(a.start) - toMs(b.start))[0];
  if (session) {
    const own = Math.max(60, session.minutes * 60 - (done?.get(session.id)?.seconds ?? session.done ?? 0));
    return { seconds: left ? Math.min(own, left) : own, sessionId: session.id };
  }
  return left && left < usualSeconds ? { seconds: left, sessionId: null } : null;
}

/**
 * Which part of the task a session is: { index, total }, counting the ones worked in and
 * the ones still ahead. Null when the session is not known.
 */
export function sessionPlace({ sessions = [], done = null, taskId, sessionId = null, now }) {
  const parts = sessions
    .filter((s) => s.taskId === String(taskId) && (s.id === sessionId || begun(s, done) || isOpen(s, now, done, new Set())))
    .sort((a, b) => toMs(a.start) - toMs(b.start));
  const index = parts.findIndex((s) => (sessionId ? s.id === sessionId : isOpen(s, now, done, new Set())));
  return index < 0 ? null : { index: index + 1, total: parts.length };
}
