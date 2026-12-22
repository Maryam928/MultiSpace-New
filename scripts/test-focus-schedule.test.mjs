import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFreeSlots, buildPlan, defaultAvailability, giveBackRoom, makeRoom, placeInGap, sessionKeepBlocks, sessionPlace, timerFit } from '../src/lib/planning/index.js';
import { createInitialFocusState, extendFocusTimer, fitFocusTimer, selectFocusPreset, selectFocusTask, startFocusTimer, stopFocusTimer } from '../src/features/focus/focusTracking.js';

// Sunday 2026-12-06, working 09:00–17:00 UTC.
const T = (h, m = 0) => Date.UTC(2026, 11, 6, h, m);
const at = (h, m = 0) => new Date(T(h, m)).toISOString();
const AV = defaultAvailability('UTC');
const S = (id, h, m, minutes, more = {}) => ({ id, taskId: id[0], workspaceId: 'w', start: at(h, m), end: new Date(T(h, m) + minutes * 6e4).toISOString(), minutes, plannedStart: at(h, m), plannedEnd: at(h, m), plannedMinutes: minutes, pinId: null, accepted: true, done: 0, next: null, createdAt: at(8), ...more });
const world = (now, fixed = []) => ({ now, fixed, userId: 'u', free: buildFreeSlots(AV, { fromMs: now, toMs: now + 14 * 864e5, busy: fixed }) });
const hours = (list) => Object.fromEntries(list.map((s) => [s.id, `${s.start.slice(5, 16)}-${s.end.slice(11, 16)}`]));
const day = () => [S('A1', 9, 0, 60), S('B1', 10, 0, 60), S('C1', 11, 0, 60), S('D1', 15, 0, 60)];

describe('Room for added time', () => {
  it('the sessions after it wait exactly as long, and later ones are not touched', () => {
    const list = day();
    const res = makeRoom(list, { ...world(T(9, 55)), taskId: 'A', sessionId: 'A1', until: T(10, 30), addMinutes: 30 });
    assert.deepEqual(hours(res.sessions), { A1: '12-06T09:00-10:30', B1: '12-06T10:30-11:30', C1: '12-06T11:30-12:30', D1: '12-06T15:00-16:00' });
    assert.equal(res.sessions[0].minutes, 90);
    assert.equal(res.sessions[3], list[3]);
    assert.deepEqual(res.moves.filter((m) => !m.own).map((m) => m.id), ['B1', 'C1']);
  });
  it('a gap absorbs it: nothing moves', () => {
    const res = makeRoom([S('A1', 9, 0, 60), S('D1', 15, 0, 60)], { ...world(T(9, 55)), taskId: 'A', until: T(10, 30), addMinutes: 30 });
    assert.deepEqual(res.moves.filter((m) => !m.own), []);
  });
  it('asked twice, the second time changes nothing', () => {
    const args = { ...world(T(9, 55)), taskId: 'A', sessionId: 'A1', until: T(10, 30) };
    const once = makeRoom(day(), args).sessions;
    assert.equal(makeRoom(once, args).sessions, once);
  });
  it('fixed times and events never move; the rest goes around them', () => {
    const event = { start: at(10, 30), end: at(11, 30) };
    const list = [S('A1', 9, 0, 60), S('B1', 10, 0, 30), S('P1', 12, 0, 60, { pinId: 'p' })];
    const res = makeRoom(list, { ...world(T(9, 55), [event, { start: at(12), end: at(13), taskId: 'P' }]), taskId: 'A', until: T(10, 45), addMinutes: 45 });
    assert.deepEqual(hours(res.sessions), { A1: '12-06T09:00-10:45', B1: '12-06T11:30-12:00', P1: '12-06T12:00-13:00' });
    assert.equal(res.clash, true);
  });
  it('no room left today: it takes a free gap on another day, on top of nothing', () => {
    const list = [S('A1', 15, 0, 60), S('B1', 16, 0, 60), S('C1', 33, 0, 60)];
    const res = makeRoom(list, { ...world(T(15, 55)), taskId: 'A', until: T(16, 30), addMinutes: 30, deadlines: { B: at(18) } });
    assert.deepEqual(hours(res.sessions), { A1: '12-06T15:00-16:30', B1: '12-07T10:00-11:00', C1: '12-07T09:00-10:00' });
    assert.deepEqual(res.late, ['B']);
  });
  it('finished and deleted tasks are not in the way', () => {
    const res = makeRoom(day(), { ...world(T(9, 55)), taskId: 'A', until: T(10, 30), closed: new Set(['B']) });
    assert.deepEqual(res.moves.filter((m) => !m.own), []);
  });
  it('kept for later: nothing moves, the extra takes the nearest gap', () => {
    const res = placeInGap(day(), { ...world(T(9, 55)), from: T(10), taskId: 'A', minutes: 30, accepted: true });
    assert.equal(hours([res.made])[res.made.id], '12-06T12:00-12:30');
    assert.deepEqual(hours(res.sessions.filter((s) => s !== res.made)), hours(day()));
  });
});

describe('The timer ends', () => {
  const extended = () => makeRoom(day(), { ...world(T(9, 55)), taskId: 'A', sessionId: 'A1', until: T(10, 30), addMinutes: 30 }).sessions;
  it('finished early: the sessions that waited come back, not before their own time', () => {
    const res = giveBackRoom(extended(), { ...world(T(10, 10)), closed: new Set(['A']) });
    assert.deepEqual(hours(res.sessions), { A1: '12-06T09:00-10:10', B1: '12-06T10:10-11:10', C1: '12-06T11:10-12:10', D1: '12-06T15:00-16:00' });
    assert.equal(res.made, null);
    assert.ok(res.sessions.every((s) => !s.pushed));
    const early = giveBackRoom(extended(), { ...world(T(9, 58)), closed: new Set(['A']) });
    assert.equal(hours(early.sessions).B1, '12-06T10:00-11:00');
  });
  it('not finished: they come back too, and what is left takes the nearest gap, once', () => {
    const res = giveBackRoom(extended(), { ...world(T(10, 10)), leftOf: (id) => (id === 'A' ? 20 : 0) });
    assert.equal(hours(res.sessions).B1, '12-06T10:10-11:10');
    assert.equal(hours([res.made])[res.made.id], '12-06T12:10-12:30');
    assert.equal(res.sessions.find((s) => s.id === 'A1').next, res.made.id);
    assert.equal(giveBackRoom(res.sessions, world(T(10, 11))).sessions, res.sessions);
  });
  it('the planner leaves every one of them where it was put', () => {
    const task = (id, estimated_minutes) => ({ id, title: id, status: 'todo', priority: 3, estimated_minutes, user_id: 'me', workspace_id: 'w' });
    const plan = (now, sessions, left, focus) => hours(buildPlan(['A', 'B', 'C', 'D'].map((id) => task(id, id === 'A' ? left : 60)), {
      now, availability: AV, userId: 'me', busy: [], pinnedBlocks: [], sessionMinutes: 60, reservePercent: 20, holdCurrent: true, ...focus,
      keepBlocks: sessionKeepBlocks(sessions, now, { focusTaskId: focus ? 'A' : null }),
    }).blocks.map((b) => ({ ...b, id: b.taskId })));
    assert.deepEqual(plan(T(9, 55), extended(), 90, { unfinalizedFocusTaskId: 'A', focusMinutesLeft: 35 }), { B: '12-06T10:30-11:30', C: '12-06T11:30-12:30', D: '12-06T15:00-16:00' });
    const back = giveBackRoom(extended(), { ...world(T(10, 10)), leftOf: () => 20 }).sessions;
    assert.deepEqual(plan(T(10, 10), back, 20), { A: '12-06T12:10-12:30', B: '12-06T10:10-11:10', C: '12-06T11:10-12:10', D: '12-06T15:00-16:00' });
  });
});

describe('The length of the waiting timer', () => {
  const fit = (over) => timerFit({ sessions: day(), taskId: 'B', leftMinutes: 90, now: T(9), usualSeconds: 3000, ...over });
  it('takes the nearest session, then what is left of the task, then the usual length', () => {
    assert.deepEqual(fit(), { seconds: 3600, sessionId: 'B1' });
    assert.deepEqual(fit({ leftMinutes: 20 }), { seconds: 1200, sessionId: 'B1' });
    assert.deepEqual(fit({ sessions: [], leftMinutes: 30 }), { seconds: 1800, sessionId: null });
    assert.equal(fit({ sessions: [] }), null);
    assert.equal(fit({ sessions: [], leftMinutes: 0 }), null);
  });
  it('a later day counts too, and it says which part of the task this is', () => {
    const list = [S('B0', 8, 0, 60, { done: 3600 }), S('B1', 33, 0, 30), S('B2', 57, 0, 60)];
    assert.deepEqual(fit({ sessions: list }), { seconds: 1800, sessionId: 'B1' });
    assert.deepEqual(sessionPlace({ sessions: list, taskId: 'B', sessionId: 'B1', now: T(9) }), { index: 2, total: 3 });
    assert.deepEqual(sessionPlace({ sessions: list, taskId: 'B', now: T(9) }), { index: 2, total: 3 });
    assert.equal(sessionPlace({ sessions: list, taskId: 'X', now: T(9) }), null);
  });
  it('fits the task, stays out of the way of a length picked by hand, and goes back after', () => {
    const task = { id: 'B', title: 'B', estimated_minutes: 30 };
    const deep = selectFocusPreset(createInitialFocusState(), 'deep', undefined, T(9)).state;
    const linked = selectFocusTask(deep, task, T(9)).state;
    assert.equal(linked.durationSec, 3000);
    const fitted = fitFocusTimer(linked, { seconds: 1800, sessionId: 'B1' });
    assert.equal(fitted.secondsLeft, 1800);
    assert.equal(fitFocusTimer(fitted, { seconds: 1800, sessionId: 'B1' }), fitted);
    const running = startFocusTimer(fitted, T(9)).state;
    assert.match(running.sessionKey, /^ps:B1:t:/);
    assert.equal(fitFocusTimer(running, null), running);
    const longer = extendFocusTimer(running, 420);
    assert.equal(longer.durationSec, 2220);
    assert.equal(stopFocusTimer(longer, T(9, 35)).finalizedFocus.sessionElapsedSeconds, 2100);
    assert.equal(stopFocusTimer(longer, T(9, 35)).state.durationSec, 3000);
    assert.equal(selectFocusTask(fitted, null, T(9)).state.durationSec, 3000);
    const picked = selectFocusPreset(fitted, 'pomodoro', undefined, T(9)).state;
    assert.equal(fitFocusTimer(picked, { seconds: 1800, sessionId: 'B1' }), picked);
  });
});
