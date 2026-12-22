// The life of a session: planned, worked by timer or by hand, missed, moved, planned again.
// Uses the real planner, session list, timer and time-saving rules; only the clock is ours.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  buildPlan, describeSession, finishedNow, manualSecondsToAdd, minutesLeft, moveSessions, pinsLeft, sessionKeepBlocks,
  sessionManualKey, sessionOfKey, sessionsFromBaseline, syncSessions, unfinishedSessions, withUnsavedWork, workedInSessions,
} from '../src/lib/planning/index.js';
import {
  applyFinalizedFocusToTask, completeFocusPhase, createInitialFocusState, pauseFocusTimer, startFocusForTask, stopFocusTimer,
} from '../src/features/focus/focusTracking.js';
import { readPlanSessions, savePlanSessions } from '../src/features/scheduler/planPreferences.js';

const at = (s) => Date.parse(`${s.replace(' ', 'T')}:00Z`);
const iso = (s) => new Date(at(s)).toISOString();
const NOW = at('2026-12-20 08:00'); // a Sunday
const WEEK = { timeZone: 'UTC', breaks: [], unavailable: [], days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ start: '09:00', end: '17:00' }]])) };
const task = (id, minutes, extra = {}) => ({ id, user_id: 'u', title: id, status: 'todo', priority: 3, estimated_minutes: minutes, focus_seconds: 0, deadline: iso('2026-12-26 17:00'), ...extra });

/** One account on one device, going through time the way the Schedule page does. */
class Desk {
  constructor(tasks, options = {}) {
    Object.assign(this, { tasks, options, now: NOW, sessions: [], rows: [], accepted: false, timer: createInitialFocusState(), processed: new Set() });
    this.settle();
  }

  /** What the open timer holds, as the page reads it. */
  context() {
    const t = this.timer;
    const seconds = t.sessionKey && t.phase === 'focus' ? t.accumulatedPhaseSec + (t.running ? Math.floor((this.now - t.startedAtMs) / 1000) : 0) : 0;
    const live = t.sessionKey && t.phase === 'focus' && (t.running || seconds) ? { task_id: t.activeTaskId, client_session_key: t.sessionKey, elapsed_seconds: Math.max(1, seconds), started_at: t.sessionStartedAt, ended_at: new Date(this.now).toISOString() } : null;
    const running = Boolean(live) && t.running;
    const saved = workedInSessions(this.sessions, this.rows);
    const done = live && !running ? workedInSessions(this.sessions, [...this.rows, live]) : saved;
    return { live, running, seconds, saved, done, runningTaskId: running ? t.activeTaskId : null, left: t.durationSec - seconds };
  }

  plan(fresh = false, restart = false) {
    const c = this.context();
    return buildPlan(this.tasks, {
      availability: WEEK, reservePercent: 20, sessionMinutes: 60, ...this.options,
      now: this.now,
      userId: 'u',
      busy: [...(this.options.busy || []), ...finishedNow(this.sessions, this.now, c.done)],
      pinnedBlocks: pinsLeft(this.options.pinnedBlocks || [], this.sessions, c.done),
      unfinalizedFocusTaskId: c.runningTaskId,
      focusMinutesLeft: Math.ceil(c.left / 60),
      pausedMinutes: c.live && !c.running ? { [this.timer.activeTaskId]: Math.floor(c.seconds / 60) } : undefined,
      holdCurrent: true,
      keepBlocks: sessionKeepBlocks(this.sessions, this.now, { fresh, restart, done: c.done, focusTaskId: c.runningTaskId }),
    });
  }

  sync(fresh = false, restart = false) {
    const c = this.context();
    const before = this.sessions;
    this.sessions = syncSessions(before, this.plan(fresh, restart), {
      restart,
      userId: 'u', now: this.now, done: c.done, accepted: this.accepted, runningTaskId: c.runningTaskId,
      closedTaskIds: new Set(this.tasks.filter((x) => ['done', 'cancelled'].includes(x.status)).map((x) => x.id)),
    });
    return this.sessions !== before;
  }

  settle() {
    let rounds = 0;
    while (this.sync()) assert.ok((rounds += 1) < 6, 'the list of sessions settles');
    return this;
  }

  /** The "Update plan" button. */
  update() {
    this.accepted = true;
    this.sync(true);
    return this.settle();
  }

  /** "How I work" saved with a new choice. */
  prefer(options) {
    this.options = { ...this.options, ...options };
    this.sync(true, true);
    return this.settle();
  }

  /** Time passes, with the page open and refreshing on its own. */
  to(when, step = 5) {
    const end = typeof when === 'number' ? when : at(when);
    while (this.now < end) {
      this.now = Math.min(end, this.now + step * 6e4);
      this.settle();
    }
    return this;
  }

  save(payload) {
    if (!payload) return false;
    const i = this.tasks.findIndex((x) => x.id === payload.taskId);
    const res = applyFinalizedFocusToTask(this.tasks[i], payload, this.processed);
    if (!res.recorded) return false;
    this.processed.add(payload.clientSessionKey);
    this.tasks = this.tasks.with(i, res.task);
    this.rows.push({ task_id: payload.taskId, preset: payload.preset, elapsed_seconds: payload.sessionElapsedSeconds, client_session_key: payload.clientSessionKey, started_at: payload.startedAt, ended_at: payload.endedAt });
    return true;
  }

  apply(result) {
    this.timer = result.state;
    this.save(result.finalizedFocus);
    if (result.pauseCheckpoint) {
      this.tasks = this.tasks.map((x) => (x.id === result.pauseCheckpoint.taskId ? { ...x, focus_seconds: x.focus_seconds + result.pauseCheckpoint.deltaSeconds } : x));
    }
    return this.settle();
  }

  start(id) {
    const s = this.view(id);
    return this.apply(startFocusForTask(this.timer, this.tasks.find((x) => x.id === s.taskId), this.now, { id, seconds: s.leftSeconds }));
  }
  pause() { return this.apply(pauseFocusTimer(this.timer, this.now)); }
  stop() { return this.apply(stopFocusTimer(this.timer, this.now)); }
  finish() { return this.apply(completeFocusPhase(this.timer, this.now)); }

  /** "Complete" (no minutes) or "Log part" (total minutes), as the page saves them. */
  log(id, total = null, savedSeen = null) {
    if (this.timer.sessionKey && sessionOfKey(this.timer.sessionKey) === id) this.stop();
    const s = this.sessions.find((x) => x.id === id);
    const saved = savedSeen ?? workedInSessions(this.sessions, this.rows).get(id).seconds;
    const seconds = manualSecondsToAdd(s, saved, total);
    const recorded = seconds > 0 && this.save({
      taskId: s.taskId, preset: 'manual', sessionElapsedSeconds: seconds, unsavedFocusSeconds: seconds, checkpointSeconds: 0,
      endedReason: total === null ? 'completed' : 'stopped', clientSessionKey: sessionManualKey(id, saved),
      startedAt: new Date(this.now - seconds * 1000).toISOString(), endedAt: new Date(this.now).toISOString(),
    });
    this.settle();
    return recorded;
  }

  view(id) { return this.list().find((s) => s.id === id); }
  list(taskId = null) {
    const c = this.context();
    const byId = new Map(this.sessions.map((s) => [s.id, s]));
    const timer = c.live ? { sessionId: sessionOfKey(c.live.client_session_key), running: c.running, seconds: c.seconds } : null;
    return this.sessions.filter((s) => !taskId || s.taskId === taskId).map((s) => describeSession(s, { done: c.saved, now: this.now, byId, timer }));
  }
  show(taskId) { return this.list(taskId).map((s) => `${s.start.slice(8, 16)} ${s.minutes} ${s.status}`); }
  left(id) { return this.tasks.find((x) => x.id === id).estimated_minutes; }
  /** Minutes still planned for a task. */
  ahead(id) { return this.sessions.filter((s) => s.taskId === id && !s.cut && Date.parse(s.end) > this.now).reduce((n, s) => n + minutesLeft(s, this.context().done), 0); }
  /** No two sessions still to be worked share a minute. */
  noOverlap() {
    const open = this.list().filter((s) => Date.parse(s.end) > this.now && ['scheduled', 'in_progress'].includes(s.status)).sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 1; i < open.length; i += 1) assert.ok(open[i].start >= open[i - 1].end, `${open[i - 1].id} and ${open[i].id} overlap`);
  }
}
const accepted = (tasks, options) => new Desk(tasks, options).update();

describe('the sixteen cases of a session', () => {
  test('1. a whole session by the timer, which runs for the session and not for 25 minutes', () => {
    const d = accepted([task('a', 60)]).to('2026-12-20 09:00');
    const [{ id }] = d.sessions;
    d.start(id);
    assert.equal(d.timer.durationSec, 3600);
    assert.equal(sessionOfKey(d.timer.sessionKey), id);
    assert.equal(d.view(id).status, 'in_progress');
    d.to('2026-12-20 10:00').finish();
    assert.equal(d.view(id).status, 'completed');
    assert.equal(d.left('a'), 0);
    assert.equal(d.timer.preset, 'pomodoro', 'the timer goes back to the usual choice');
    assert.equal(d.sessions.length, 1);
  });

  test('2. a whole session by hand', () => {
    const d = accepted([task('a', 120)]).to('2026-12-20 09:10');
    const [{ id }] = d.sessions;
    assert.ok(d.log(id));
    const s = d.view(id);
    assert.deepEqual([s.status, s.manualSeconds, s.focusSeconds], ['completed', 3600, 0]);
    assert.equal(d.left('a'), 60);
    assert.equal(d.ahead('a'), 60);
  });

  test('3. part of a session, then only what is left is planned again', () => {
    const d = accepted([task('a', 60)]).to('2026-12-20 09:00');
    const [first] = d.sessions;
    d.log(first.id, 25);
    assert.equal(d.left('a'), 35);
    assert.equal(d.view(first.id).status, 'in_progress');
    assert.equal(d.view(first.id).shown, 'started', 'no timer is running, so it is not shown as going on');
    d.to('2026-12-20 10:00');
    const s = d.view(first.id);
    assert.equal(s.status, 'rescheduled');
    assert.deepEqual([s.start, s.minutes, s.doneSeconds], [first.start, 60, 1500]);
    assert.equal(s.nextSession.minutes, 35);
    assert.equal(d.sessions.length, 2);
  });

  test('4. timer, then Complete: only the rest is added', () => {
    const d = accepted([task('a', 60)]).to('2026-12-20 09:00');
    const [{ id }] = d.sessions;
    d.start(id).to('2026-12-20 09:25', 1);
    assert.ok(d.log(id));
    const s = d.view(id);
    assert.deepEqual([s.status, s.focusSeconds, s.manualSeconds], ['completed', 1500, 2100]);
    assert.equal(d.left('a'), 0);
    assert.equal(d.tasks[0].focus_seconds, 3600);
  });

  test('5. Complete twice, or from two devices at once, counts once', () => {
    const d = accepted([task('a', 120)]).to('2026-12-20 09:10');
    const [{ id }] = d.sessions;
    assert.ok(d.log(id));
    assert.equal(d.log(id), false, 'again');
    assert.equal(d.log(id, null, 0), false, 'another device that had not seen the first');
    assert.equal(d.left('a'), 60);
    assert.equal(d.rows.length, 1);
  });

  test('6. a session that ends unworked is missed, stays, and its time is planned again', () => {
    const d = accepted([task('a', 60)]).to('2026-12-20 10:00');
    const [first, second] = d.list('a');
    assert.equal(first.status, 'missed');
    assert.equal(first.start, iso('2026-12-20 09:00'));
    assert.equal(first.nextSession.id, second.id);
    assert.equal(second.status, 'scheduled');
    assert.equal(d.left('a'), 60);
  });

  test('7. the clock alone never takes time off the task', () => {
    const d = accepted([task('a', 180), task('b', 60)]).to('2026-12-22 12:00', 20);
    assert.deepEqual([d.left('a'), d.left('b')], [180, 60]);
    assert.deepEqual(d.rows, []);
  });

  test('8. what is left is planned once, however often the page refreshes', () => {
    const d = accepted([task('a', 60)]).to('2026-12-20 09:00');
    d.log(d.sessions[0].id, 25);
    d.to('2026-12-20 10:00', 1);
    const once = d.sessions;
    for (let i = 0; i < 20; i += 1) d.settle();
    d.to('2026-12-20 10:30', 1);
    assert.equal(d.sessions.length, once.length);
    assert.equal(d.ahead('a'), 35);
  });

  test('9. finished and missed sessions stay after Update plan, and nothing is taken off again', () => {
    const d = accepted([task('a', 240), task('b', 120)]);
    d.to('2026-12-20 09:05');
    const doneId = d.sessions.find((s) => Date.parse(s.start) <= d.now).id;
    d.log(doneId);
    d.to('2026-12-21 17:00', 15);
    const history = d.list().filter((s) => Date.parse(s.end) <= d.now);
    assert.ok(history.some((s) => s.status === 'completed') && history.some((s) => s.status === 'missed'));
    const left = [d.left('a'), d.left('b')];
    d.update().update();
    const after = d.list().filter((s) => Date.parse(s.end) <= d.now);
    assert.deepEqual(after.map((s) => [s.id, s.start, s.status, s.doneSeconds]), history.map((s) => [s.id, s.start, s.status, s.doneSeconds]));
    assert.deepEqual([d.left('a'), d.left('b')], left);
    assert.deepEqual([d.ahead('a'), d.ahead('b')], left);
  });

  test('10. the sessions of a task stay while its timer runs and while it is paused', () => {
    const d = accepted([task('a', 180)]).to('2026-12-20 09:00');
    const ids = d.sessions.map((s) => s.id);
    d.start(ids[0]).to('2026-12-20 09:10', 1);
    assert.deepEqual(d.sessions.map((s) => s.id), ids);
    assert.equal(d.view(ids[0]).shown, 'in_progress');
    d.pause();
    assert.equal(d.view(ids[0]).shown, 'paused');
    assert.deepEqual(d.sessions.map((s) => s.id), ids);
    assert.deepEqual([d.view(ids[0]).status, d.view(ids[0]).paused], ['in_progress', true]);
    assert.equal(d.left('a'), 180, 'a pause takes nothing off');
  });

  test('11. a paused timer holds no time, a running one does', () => {
    // It runs past the end of its own session, into time another task could use.
    const tasks = [task('a', 60), task('urgent', 60, { priority: 1, deadline: iso('2026-12-20 11:00'), arrival_at: iso('2026-12-20 10:00') })];
    const d = accepted(tasks).to('2026-12-20 09:00');
    const a = d.sessions.find((s) => s.taskId === 'a');
    d.start(a.id).to('2026-12-20 09:30').pause().to('2026-12-20 10:00');
    assert.equal(d.list('urgent')[0].start, iso('2026-12-20 10:00'));
    d.noOverlap();
    const c = new Desk([task('a', 60), task('b', 60)]);
    c.to('2026-12-20 09:00').start(c.sessions.find((s) => s.start === iso('2026-12-20 09:00')).id);
    assert.ok(c.plan().blocks.every((b) => Date.parse(b.start) >= at('2026-12-20 10:00')));
  });

  test('12. each account has its own sessions on a shared device', () => {
    const box = new Map();
    const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
    const d = accepted([task('a', 60)]);
    savePlanSessions('u', d.sessions, storage);
    assert.deepEqual(readPlanSessions('u', 'all', storage), d.sessions);
    assert.deepEqual(readPlanSessions('other', 'all', storage), []);
    assert.deepEqual(readPlanSessions(null, 'all', storage), []);
    assert.ok(d.sessions.every((s) => s.id.startsWith('u.')), 'an id never matches the same task under another account');
    box.set('ms-planning-sessions:u', 'broken');
    assert.deepEqual(readPlanSessions('u', 'all', storage), []);
  });

  test('13. a task waiting for another stays after it when the first one slips', () => {
    const d = accepted([task('first', 60), task('then', 60)], { dependencies: [{ task_id: 'then', depends_on_task_id: 'first' }] });
    d.to('2026-12-20 12:00', 10);
    const open = (id) => d.list(id).find((s) => s.status === 'scheduled');
    assert.equal(d.list('first')[0].status, 'missed');
    assert.ok(open('then').start >= open('first').end);
    d.noOverlap();
  });

  test('14. fixed times, events and sessions of other Spaces keep their place', () => {
    const pin = { id: 'p', task_id: 'a', starts_at: iso('2026-12-21 11:00'), ends_at: iso('2026-12-21 12:00') };
    const busy = [{ start: iso('2026-12-20 09:00'), end: iso('2026-12-20 13:00'), source: 'important_event', title: 'Exam' }, { start: iso('2026-12-21 09:00'), end: iso('2026-12-21 11:00'), source: 'other_space', title: 'Class' }];
    const d = accepted([task('a', 180), task('b', 240)], { pinnedBlocks: [pin], busy });
    const fixed = () => d.list('a').find((s) => s.pinId === 'p');
    const { id } = fixed();
    d.update().to('2026-12-20 16:00', 15);
    assert.deepEqual([fixed().id, fixed().start], [id, pin.starts_at]);
    for (const s of d.sessions) for (const b of busy) assert.ok(s.end <= b.start || s.start >= b.end, `${s.start} is on ${b.title}`);
    d.noOverlap();
    d.to('2026-12-21 11:00', 15);
    d.log(id, 20);
    assert.equal(d.left('a'), 160);
    assert.equal(minutesLeft(d.sessions.find((s) => s.id === id)), 40, 'a fixed session keeps its rest too');
    assert.equal(d.ahead('a'), 160);
  });

  test('15. a long task with a far deadline is spread over the days', () => {
    const d = accepted([task('long', 480, { deadline: iso('2026-12-28 17:00') })]);
    const days = d.sessions.map((s) => s.start.slice(0, 10));
    assert.ok(new Set(days).size >= 6, days.join(' '));
    assert.ok(days.filter((x) => x === days[0]).length <= 2);
  });

  test('16. urgent work added later moves what it must, never finished or fixed sessions', () => {
    const pin = { id: 'p', task_id: 'b', starts_at: iso('2026-12-20 14:00'), ends_at: iso('2026-12-20 15:00') };
    const tasks = Array.from({ length: 8 }, (_, i) => task(`t${i}`, 60, { priority: 4, deadline: iso('2026-12-24 17:00') }));
    const d = accepted([...tasks, task('b', 60)], { pinnedBlocks: [pin], balance: 'early', reservePercent: 0 });
    d.to('2026-12-20 09:30');
    const doneId = d.sessions.find((s) => Date.parse(s.start) <= d.now).id;
    d.log(doneId);
    const before = new Map(d.sessions.map((s) => [s.id, s.start]));
    d.tasks = [...d.tasks, task('urgent', 240, { priority: 1, deadline: iso('2026-12-20 17:00') })];
    d.settle();
    assert.equal(d.ahead('urgent'), 240);
    assert.ok(d.sessions.filter((s) => s.taskId === 'urgent').every((s) => s.end <= iso('2026-12-20 17:00')));
    assert.equal(d.view(doneId).start, before.get(doneId));
    assert.equal(d.list('b')[0].start, pin.starts_at);
    const moved = d.list().filter((s) => before.has(s.id) && s.start !== before.get(s.id));
    assert.ok(moved.length > 0 && moved.every((s) => s.movedFrom === before.get(s.id)), 'moved sessions keep their id and first time');
    assert.ok(moved.every((s) => s.madeRoom), 'and say why, after the page refreshes too');
    assert.ok(moved.length < tasks.length, 'and only as many as needed');
    d.noOverlap();
  });
});

describe('edges', () => {
  test('one sitting that cannot be is still said after the plan is accepted, and not for work already begun', () => {
    const said = (desk) => desk.plan().warnings.filter((w) => w.type === 'single_split').map((w) => w.taskId);
    const d = accepted([task('big', 600), task('small', 60)], { taskSessions: 'single' });
    assert.deepEqual(said(d), ['big']);
    const e = accepted([task('small', 60)], { taskSessions: 'single' });
    e.log(e.sessions[0].id, 25);
    e.to('2026-12-20 12:00');
    assert.equal(e.ahead('small'), 35);
    assert.deepEqual(said(e), []);
  });
  test('a new way of working reshapes the session whose time is now, unless work was done in it', () => {
    const d = accepted([task('a', 240)]).to('2026-12-20 09:00');
    assert.equal(d.sessions.length, 4);
    const id = d.sessions[0].id;
    d.prefer({ taskSessions: 'single' });
    assert.deepEqual(d.sessions.map((s) => [s.id, s.minutes]), [[id, 240]]);
    d.prefer({ taskSessions: 'smart' });
    assert.deepEqual(d.sessions.map((s) => s.minutes), [60, 60, 60, 60]);
    d.log(id, 25);
    d.prefer({ taskSessions: 'single' });
    assert.deepEqual([d.sessions[0].id, d.sessions[0].minutes, d.sessions[0].done], [id, 60, 1500]);
    assert.equal(d.ahead('a'), 215);
    d.update();
    assert.equal(d.sessions[0].id, id);
  });
  test('work still waiting to be sent comes off the task once, for this person only', () => {
    const mine = { user_id: 'u', estimated_minutes: 60 };
    const other = { user_id: 'x', estimated_minutes: 60 };
    const tasks = [{ id: 'a', estimated_minutes: 60, assignees: [mine, other] }, { id: 'b', estimated_minutes: 20 }, { id: 'c', estimated_minutes: 5 }];
    const row = (task_id, seconds, waiting) => ({ task_id, elapsed_seconds: seconds, waiting });
    const [a, b, c] = withUnsavedWork(tasks, [row('a', 1500, true), row('b', 600, true), row('b', 600), row('c', 900)], 'u');
    assert.deepEqual(a.assignees.map((x) => x.estimated_minutes), [35, 60]);
    assert.equal(b.estimated_minutes, 10);
    assert.equal(c.estimated_minutes, 5);
    assert.equal(withUnsavedWork(tasks, [row('a', 1500)], 'u'), tasks);
  });
  test('work started from the Focus page counts for the task\'s next session, once', () => {
    const d = accepted([task('a', 120)]).to('2026-12-20 09:00');
    d.save({ taskId: 'a', preset: 'pomodoro', sessionElapsedSeconds: 4500, unsavedFocusSeconds: 4500, endedReason: 'stopped', clientSessionKey: 'fs_1', startedAt: iso('2026-12-20 09:00'), endedAt: iso('2026-12-20 10:15') });
    d.to('2026-12-20 10:15');
    assert.deepEqual(d.list('a').map((s) => s.doneSeconds), [3600, 900]);
    assert.equal(d.ahead('a'), d.left('a'));
  });

  test('time typed by hand earlier than the timer total adds nothing', () => {
    const s = { minutes: 60 };
    assert.equal(manualSecondsToAdd(s, 1500, 20), 0);
    assert.equal(manualSecondsToAdd(s, 1500, 40), 900);
    assert.equal(manualSecondsToAdd(s, 1500, 90), 2100);
    assert.equal(manualSecondsToAdd(s, 4000), 0);
  });

  test('seconds that make no whole minute are not lost', () => {
    const d = accepted([task('a', 60)]).to('2026-12-20 09:00');
    const [{ id }] = d.sessions;
    d.start(id);
    d.now += 90 * 1000;
    d.stop();
    assert.equal(d.left('a'), 59);
    d.log(id);
    assert.equal(d.left('a'), 0);
    assert.equal(d.view(id).status, 'completed');
  });

  test('a session the person drags keeps its id and first time', () => {
    const d = accepted([task('a', 60)]);
    const [s] = d.sessions;
    const to = { start: iso('2026-12-22 13:00'), end: iso('2026-12-22 14:00') };
    d.options.pinnedBlocks = [{ id: 'p', task_id: 'a', starts_at: to.start, ends_at: to.end }];
    d.sessions = moveSessions(d.sessions, [{ taskId: 'a', from: s.start, ...to }]);
    d.settle();
    assert.deepEqual(d.list('a').map((x) => [x.id, x.start, x.movedFrom]), [[s.id, to.start, s.start]]);
  });

  test('sessions of a finished task leave the days ahead and stay in the past', () => {
    const d = accepted([task('a', 180)]).to('2026-12-20 10:30');
    d.tasks = d.tasks.map((x) => ({ ...x, status: 'done' }));
    d.settle();
    assert.deepEqual(d.show('a'), ['20T09:00 60 missed']);
  });

  test('a plan accepted before sessions were remembered carries on', () => {
    const baseline = { version: 1, acceptedAt: iso('2026-12-19 08:00'), tasks: {}, blocks: [{ taskId: 'a', workspaceId: null, start: iso('2026-12-19 09:00'), end: iso('2026-12-19 10:00'), minutes: 60 }, { taskId: 'a', workspaceId: null, start: iso('2026-12-23 15:00'), end: iso('2026-12-23 16:00'), minutes: 60 }] };
    const d = new Desk([task('a', 120)]);
    d.sessions = sessionsFromBaseline(baseline, 'u');
    d.accepted = true;
    d.settle();
    assert.equal(d.list('a')[0].status, 'missed');
    assert.ok(d.sessions.some((s) => s.start === iso('2026-12-23 15:00')));
    assert.equal(d.ahead('a'), 120);
  });

  test('urgent work never moves a session already begun, and its rest is planned once', () => {
    const d = accepted([task('a', 60)]).to('2026-12-20 09:30');
    const [{ id }] = d.sessions;
    d.log(id, 20);
    d.tasks = [...d.tasks, task('urgent', 420, { priority: 1, deadline: iso('2026-12-20 17:00') })];
    d.settle();
    assert.equal(d.view(id).status, 'in_progress');
    assert.equal(d.ahead('a'), 40);
    // An event on top of it does take the time: what is left moves.
    d.options.busy = [{ start: iso('2026-12-20 09:30'), end: iso('2026-12-20 10:00'), source: 'important_event', title: 'Call' }];
    d.settle();
    assert.equal(d.view(id).status, 'rescheduled');
    assert.equal(d.view(id).nextSession.minutes, 40);
    assert.equal(d.ahead('a'), 40);
    d.noOverlap();
  });

  test('random weeks: planned time always equals what is left, and history never changes', () => {
    let seed = 11;
    const roll = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let week = 0; week < 25; week += 1) {
      const d = new Desk(Array.from({ length: 2 + roll(4) }, (_, i) => task(`t${i}`, 30 * (1 + roll(6)), { priority: 1 + roll(5), deadline: new Date(NOW + (1 + roll(6)) * 864e5).toISOString() })), { taskSessions: ['smart', 'single', 'split'][week % 3], balance: week % 2 ? 'early' : 'even' });
      if (roll(2)) d.update();
      const past = new Map();
      for (let step = 0; step < 24; step += 1) {
        const open = d.list().filter((s) => s.status === 'scheduled' || s.status === 'in_progress');
        const s = open[roll(open.length || 1)];
        if (step === 8) d.tasks = [...d.tasks, task('urgent', 60 * (1 + roll(6)), { priority: 1, deadline: new Date(d.now + 4 * 36e5).toISOString() })];
        if (step === 14) d.options = { ...d.options, busy: [{ start: new Date(d.now).toISOString(), end: new Date(d.now + 2 * 36e5).toISOString(), source: 'important_event', title: 'Call' }] };
        const move = roll(8);
        if (s && move === 0) d.start(s.id);
        else if (move === 1) d.pause();
        else if (move === 2) d.stop();
        else if (s && move === 3) d.log(s.id);
        else if (s && move === 4 && s.minutes > 20) d.log(s.id, 10 + roll(s.minutes - 10));
        else if (move === 5) d.update();
        if (d.timer.running && d.context().left <= 0) d.finish();
        d.to(d.now + (5 + roll(90)) * 6e4, 30);
        if (d.timer.running && d.context().left <= 0) d.finish();
        for (const x of d.list().filter((y) => Date.parse(y.end) <= d.now)) {
          const key = `${x.start}|${x.minutes}`;
          assert.equal(past.get(x.id) ?? key, key, 'a past session never moves');
          past.set(x.id, key);
        }
        for (const id of past.keys()) assert.ok(d.sessions.some((x) => x.id === id), 'or disappears');
        if (d.timer.sessionKey && d.timer.phase === 'focus') continue; // its task isn't settled
        const rowMinutes = (id) => Math.floor(d.rows.filter((r) => r.task_id === id).reduce((n, r) => n + r.elapsed_seconds, 0) / 60);
        for (const x of d.tasks) {
          assert.ok(Math.abs(x.original_estimated_minutes - rowMinutes(x.id) - x.estimated_minutes) <= 1 || x.estimated_minutes === 0 || x.original_estimated_minutes === undefined);
          const held = d.sessions.filter((s2) => s2.taskId === x.id && Date.parse(s2.start) < d.now && Date.parse(s2.end) > d.now).length;
          if (!held) assert.ok(Math.abs(d.ahead(x.id) - (x.status === 'done' ? 0 : x.estimated_minutes)) <= 1, `week ${week}: ${x.id} has ${x.estimated_minutes} left, ${d.ahead(x.id)} planned`);
        }
        if (!d.timer.running) d.noOverlap();
      }
    }
  });
});

describe('What the board draws', () => {
  const list = ['completed', 'scheduled', 'in_progress', 'missed', 'rescheduled'].map((status) => ({ id: status, taskId: 'a', status }));
  test('finished sessions leave it at once; everything still open stays', () => {
    assert.deepEqual(unfinishedSessions(list).map((s) => s.id), ['scheduled', 'in_progress', 'missed', 'rescheduled']);
  });
  test('a finished task leaves nothing behind, and other tasks are not touched', () => {
    const other = { id: 'other', taskId: 'b', status: 'missed' };
    assert.deepEqual(unfinishedSessions([...list, other], (id) => id === 'a'), [other]);
  });
});
