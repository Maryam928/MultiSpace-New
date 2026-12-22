/**
 * Hundreds of random situations, checked against rules that must always hold.
 * The seeds are fixed, so a failure is always the same one and names its seed.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFreeSlots, buildPlan, defaultAvailability, giveBackRoom, makeRoom, planRangeEnd, sessionKeepBlocks, subtractIntervals, syncSessions } from '../src/lib/planning/index.js';
import * as F from '../src/features/focus/focusTracking.js';

const M = 6e4;
const H = 36e5;
const D = 864e5;
const ms = (x) => Date.parse(x);
const iso = (x) => new Date(x).toISOString();
function dice(seed) {
  let a = seed | 0;
  const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (from, to) => from + Math.floor(r() * (to - from + 1));
  return { r, int, pick: (list) => list[int(0, list.length - 1)] };
}

describe('the plan, whatever the tasks', () => {
  const task = (id, minutes, priority, deadline, arrival = null) => ({ id, title: id, user_id: 'u', workspace_id: 'w', status: 'todo', priority, estimated_minutes: minutes, deadline, arrival_at: arrival });
  function sound(plan, tasks, o, label) {
    const free = buildFreeSlots(o.availability, { fromMs: o.now, toMs: o.rangeEnd, busy: o.busy });
    plan.blocks.forEach((b, i) => {
      const [s, e] = [ms(b.start), ms(b.end)];
      assert.equal((e - s) / M, b.minutes, `${label}: length`);
      assert.ok(free.some((f) => f.start <= s && f.end >= e), `${label}: outside free working time`);
      const { arrival_at: from } = tasks.find((t) => t.id === b.taskId);
      assert.ok(!from || s >= ms(from), `${label}: before it is available`);
      assert.ok(!plan.blocks.some((x, j) => j > i && ms(x.start) < e && ms(x.end) > s), `${label}: two at once`);
    });
    for (const t of tasks) {
      const [row, ...more] = plan.tasks.filter((x) => x.taskId === t.id);
      assert.ok(row && !more.length, `${label}: every task once`);
      assert.equal(row.scheduledMinutes + row.unscheduledMinutes, t.estimated_minutes, `${label}: no minute lost`);
      assert.equal(plan.blocks.filter((b) => b.taskId === t.id).reduce((n, b) => n + b.minutes, 0), row.scheduledMinutes, `${label}: or invented`);
    }
  }
  const late = (plan, now) => plan.tasks.filter((x) => x.deadline && ms(x.deadline) > now && (x.unscheduledMinutes > x.laterMinutes || ms(x.finishAt) > ms(x.deadline))).map((x) => x.taskId);

  it('never two at once, no minute lost, and accepted times stay by themselves', () => {
    for (let seed = 1; seed <= 90; seed += 1) {
      const { r, int, pick } = dice(seed);
      const now = Date.UTC(2026, 11, int(20, 24), int(0, 23), int(0, 59));
      const availability = defaultAvailability(pick(['UTC', 'Africa/Cairo']));
      const tasks = Array.from({ length: int(2, 9) }, (_, i) => task(`t${i}`, int(1, r() < 0.2 ? 600 : 180), int(1, 5), r() < 0.15 ? null : iso(now + int(-10, 240) * H), r() < 0.25 ? iso(now + int(-100, 70) * H) : null));
      const busy = Array.from({ length: int(0, 4) }, () => { const s = now + int(-2, 150) * H; return { start: iso(s), end: iso(s + int(15, 180) * M), source: 'important_event' }; });
      const o = { now, availability, userId: 'u', busy, rangeEnd: planRangeEnd(now, availability), sessionMinutes: pick([25, 30, 60, 90]), reservePercent: pick([0, 20, 30]), taskSessions: pick(['smart', 'single', 'split']), balance: pick(['even', 'early']), holdCurrent: true };
      const plan = buildPlan(tasks, o);
      sound(plan, tasks, o, `seed ${seed}`);
      assert.deepEqual(buildPlan([...tasks].reverse(), o).blocks, plan.blocks, `seed ${seed}: the order they load in changes nothing`);
      const sessions = syncSessions([], plan, { userId: 'u', now, accepted: true });
      const keepBlocks = sessionKeepBlocks(sessions, now);
      if (!late(plan, now).length) {
        const again = syncSessions(sessions, buildPlan(tasks, { ...o, keepBlocks }), { userId: 'u', now, accepted: true });
        assert.deepEqual(again.map((s) => [s.id, s.start]), sessions.map((s) => [s.id, s.start]), `seed ${seed}: accepted times moved`);
      }
      const all = [...tasks, task('urgent', int(20, 300), int(1, 5), iso(now + int(1, 30) * H))];
      sound(buildPlan(all, { ...o, keepBlocks }), all, o, `seed ${seed}, with urgent work`);
    }
  });

  // Tuesday 2026-12-22, working 09:00–17:00.
  const at = (day, h, m = 0) => iso(Date.UTC(2026, 11, day, h, m));
  const base = { availability: defaultAvailability('UTC'), userId: 'u', busy: [], sessionMinutes: 60, reservePercent: 20, holdCurrent: true };
  const inTime = (plan, id, due) => plan.blocks.filter((b) => b.taskId === id && b.start < due).reduce((n, b) => n + b.minutes, 0);
  it('work due today that can no longer be finished still gets all the time there is, before what can wait', () => {
    const now = ms(at(22, 14, 45));
    const o = { ...base, now, busy: [{ start: at(22, 16), end: at(22, 17), source: 'important_event' }] };
    const others = [task('client', 60, 2, at(23, 12)), task('sheet', 60, 3, at(23, 17)), task('report', 45, 3, at(24, 14)), task('slides', 60, 2, at(27, 10))];
    const keepBlocks = buildPlan(others, o).blocks.map((b, i) => ({ id: `s${i}`, taskId: b.taskId, start: b.start, end: b.end, minutes: b.minutes }));
    for (const way of ['smart', 'single', 'split']) {
      const plan = buildPlan([...others, task('design', 120, 2, at(22, 23, 23))], { ...o, keepBlocks, taskSessions: way });
      assert.equal(inTime(plan, 'design', at(22, 23, 23)), 75, way);
      assert.deepEqual(late(plan, now), ['design'], `${way}: nobody else pays for it`);
    }
  });
  it('but not the time of work that can still be on time', () => {
    const plan = buildPlan([task('lost', 200, 1, at(22, 17)), task('possible', 60, 5, at(22, 17))], { ...base, now: ms(at(22, 14, 45)) });
    assert.equal(inTime(plan, 'possible', at(22, 17)), 60);
    assert.equal(inTime(plan, 'lost', at(22, 17)), 75);
  });
  it('of two that can not be finished, the one due first comes first', () => {
    const plan = buildPlan([task('b', 600, 1, at(23, 12)), task('a', 300, 5, at(22, 17))], { ...base, now: ms(at(22, 14, 45)) });
    assert.equal(inTime(plan, 'a', at(22, 17)), 135);
  });
  it('what is left of late work comes next, before work that can wait, even in a plan accepted already', () => {
    for (const [now, due] of [[at(22, 17, 30), at(22, 23, 23)], [at(22, 16, 30), at(22, 23, 23)], [at(23, 8), at(22, 23, 23)]]) {
      const o = { ...base, now: ms(now) };
      const others = [task('client', 60, 2, at(23, 14)), task('sheet', 60, 3, at(23, 23)), task('report', 45, 3, at(24, 14)), task('slides', 60, 2, at(27, 10))];
      const design = task('design', 120, 2, due);
      let sessions = syncSessions([], buildPlan(others, o), { userId: 'u', now: o.now, accepted: true });
      const plan = buildPlan([...others, design], { ...o, keepBlocks: sessionKeepBlocks(sessions, o.now) });
      const last = Math.max(...plan.blocks.filter((b) => b.taskId === 'design').map((b) => ms(b.end)));
      assert.ok(plan.blocks.every((b) => b.taskId === 'design' || ms(b.start) >= last), `${now}: ${plan.blocks.map((b) => b.taskId)}`);
      assert.deepEqual(late(plan, o.now).filter((id) => id !== 'design'), [], 'nobody else is late for it');
      sessions = syncSessions(sessions, plan, { userId: 'u', now: o.now, accepted: true });
      assert.deepEqual(buildPlan([...others, design], { ...o, keepBlocks: sessionKeepBlocks(sessions, o.now) }).blocks.map((b) => [b.taskId, b.start]), plan.blocks.map((b) => [b.taskId, b.start]), 'and it stays there');
    }
  });
  it('work due sooner is not made late by it', () => {
    const plan = buildPlan([task('soon', 60, 3, at(23, 10)), task('design', 120, 2, at(22, 23, 23))], { ...base, now: ms(at(22, 17, 30)) });
    assert.equal(plan.blocks[0].taskId, 'soon');
  });
  it('late work that fits before work that can still be on time goes first, even when not all of it fits', () => {
    const o = { ...base, now: ms(at(22, 20)), availability: { ...base.availability, breaks: [{ start: '11:30', end: '12:00' }] } };
    const client = task('client', 60, 2, at(23, 12));
    const design = task('design', 120, 2, at(22, 19));
    const order = (plan) => plan.blocks.filter((b, i, all) => b.taskId !== all[i - 1]?.taskId).map((b) => b.taskId);
    const list = [task('graphics', 58, 1, at(22, 18)), client, design];
    const plan = buildPlan(list, o);
    assert.deepEqual(order(plan), ['graphics', 'client', 'design']);
    assert.deepEqual(late(plan, o.now), []);
    // A plan accepted with the client first is put right, and then stays.
    let start = ms(at(23, 9));
    const old = ['client', 'graphics'].map((id) => { const minutes = list.find((t) => t.id === id).estimated_minutes; const b = { id, taskId: id, start: iso(start), end: iso(start + minutes * M), minutes }; start += minutes * M; return b; });
    const next = buildPlan(list, { ...o, keepBlocks: old });
    assert.deepEqual(order(next), ['graphics', 'client', 'design']);
    const sessions = syncSessions([], next, { userId: 'u', now: o.now, accepted: true });
    assert.deepEqual(buildPlan(list, { ...o, keepBlocks: sessionKeepBlocks(sessions, o.now) }).blocks.map((b) => [b.taskId, b.start]), next.blocks.map((b) => [b.taskId, b.start]));
    // No room before the client's deadline: it stays first.
    assert.equal(order(buildPlan([task('graphics', 120, 1, at(22, 18)), client, design], o))[0], 'client');
  });
  it('an accepted plan comes to rest: it never goes back and forth by itself', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const { r, int, pick } = dice(seed * 7919);
      const now = Date.UTC(2026, 11, int(20, 24), int(0, 23), int(0, 59));
      const availability = defaultAvailability('UTC');
      const o = { now, availability, userId: 'u', busy: [], rangeEnd: planRangeEnd(now, availability), sessionMinutes: 60, reservePercent: pick([0, 20]), taskSessions: pick(['smart', 'single', 'split']), balance: pick(['even', 'early']), holdCurrent: true };
      const tasks = Array.from({ length: int(3, 9) }, (_, i) => task(`t${i}`, int(10, 240), int(1, 5), r() < 0.15 ? null : iso(now + int(-20, 120) * H)));
      let sessions = syncSessions([], buildPlan(tasks, o), { userId: 'u', now, accepted: true });
      const all = [...tasks, task('urgent', int(20, 300), int(1, 5), iso(now + int(1, 30) * H))];
      let still = false;
      for (let round = 0; round < 6 && !still; round += 1) {
        const next = syncSessions(sessions, buildPlan(all, { ...o, keepBlocks: sessionKeepBlocks(sessions, now) }), { userId: 'u', now, accepted: true });
        still = JSON.stringify(next.map((s) => [s.taskId, s.start])) === JSON.stringify(sessions.map((s) => [s.taskId, s.start]));
        sessions = next;
      }
      assert.ok(still, `seed ${seed}: still moving`);
    }
  });
});

describe('room for the task on the timer, whatever is after it', () => {
  it('never two at once, never before its own time, nothing lost', () => {
    for (let seed = 1; seed <= 250; seed += 1) {
      const { r, int } = dice(seed);
      const day = Date.UTC(2026, 11, int(20, 23));
      const start = day + int(9, 14) * H;
      const now = start + int(1, 50) * M;
      const events = Array.from({ length: int(0, 3) }, () => { const s = day + int(0, 2) * D + int(36, 64) * 15 * M; return { start: iso(s), end: iso(s + int(1, 6) * 15 * M) }; }).filter((e) => ms(e.end) <= start || ms(e.start) >= start + H);
      const free = (from) => buildFreeSlots(defaultAvailability('UTC'), { fromMs: from, toMs: from + 14 * D, busy: events });
      const session = (id, taskId, s, minutes) => ({ id, taskId, workspaceId: 'w', start: iso(s), end: iso(s + minutes * M), minutes, pinId: null, accepted: true, done: 0, next: null });
      const sessions = [session('W', 'W', start, 60)];
      let last = start + H;
      for (let i = int(1, 7); i > 0; i -= 1) {
        const minutes = int(15, 90);
        const gap = r() < 0.5 ? 0 : int(5, 60);
        const slot = subtractIntervals(free(start), sessions.map((s) => ({ start: ms(s.start), end: ms(s.end) }))).map((f) => ({ s: Math.max(f.start, last + gap * M), e: f.end })).find((f) => f.s + minutes * M <= f.e);
        if (!slot) break;
        last = slot.s + minutes * M;
        sessions.push(session(`s${i}`, `T${int(0, 4)}`, slot.s, minutes));
      }
      const own = new Map(sessions.map((s) => [s.id, s]));
      const check = (list, label) => {
        assert.equal(list.filter((s) => own.has(s.id)).length, sessions.length, `seed ${seed} ${label}: lost`);
        list.forEach((s, i) => {
          assert.ok(!list.some((x, j) => j > i && ms(x.start) < ms(s.end) && ms(x.end) > ms(s.start)), `seed ${seed} ${label}: two at once`);
          if (s.id !== 'W' && own.has(s.id)) assert.ok(s.start >= own.get(s.id).start, `seed ${seed} ${label}: before its own time`);
        });
      };
      const added = int(1, 150);
      const args = { now, taskId: 'W', sessionId: 'W', until: start + H + added * M, free: free(now), fixed: events };
      const more = makeRoom(sessions, { ...args, addMinutes: added });
      check(more.sessions, 'added');
      assert.equal(makeRoom(more.sessions, args).sessions, more.sessions, `seed ${seed}: settles`);
      const stop = Math.min(args.until, now + int(0, 60) * M);
      const left = r() < 0.5 ? 0 : int(1, 120);
      const back = giveBackRoom(more.sessions, { now: stop, userId: 'u', leftOf: () => left, free: free(stop), closed: new Set(left ? [] : ['W']) });
      check(back.sessions, 'back');
      assert.ok(back.sessions.every((s) => !s.pushed));
    }
  });
});

describe('the timer, whatever is pressed', () => {
  it('every second worked is saved once, on the right task, at the time it was worked', () => {
    for (let seed = 1; seed <= 4000; seed += 1) {
      const { r, int, pick } = dice(seed);
      let now = Date.UTC(2026, 11, 22, 9);
      let state = F.createInitialFocusState();
      const tasks = Object.fromEntries(['A', 'B'].map((id) => [id, { id, title: id, status: 'todo', estimated_minutes: int(1, 200), focus_seconds: 0 }]));
      const first = { A: tasks.A.estimated_minutes, B: tasks.B.estimated_minutes };
      const worked = { A: 0, B: 0, none: 0 };
      const saved = { A: 0, B: 0, none: 0 };
      const keys = new Set();
      const processed = new Set();
      const log = [];
      const apply = (result) => {
        const before = state;
        const elapsed = before.phase === 'focus' && before.sessionKey ? F.getPhaseElapsedSeconds(before, now) : 0;
        const loose = F.endedUntaskedSession(before, result.state, now);
        const done = result.finalizedFocus;
        const label = () => `seed ${seed}: ${log.join(' ')}`;
        if (before.sessionKey && result.state.sessionKey !== before.sessionKey) worked[before.activeTaskId || 'none'] += elapsed;
        assert.ok(!(loose && done), label());
        const row = done ? { id: done.taskId, seconds: done.sessionElapsedSeconds, ...done } : loose && { id: 'none', seconds: loose.elapsedSeconds, ...loose };
        if (row?.seconds) {
          assert.ok(!keys.has(row.clientSessionKey), label());
          keys.add(row.clientSessionKey);
          saved[row.id] += row.seconds;
          assert.ok(ms(row.endedAt) - ms(row.startedAt) >= row.seconds * 1000 - 1000, `${label()}: longer than it took`);
          if (before.running) assert.ok(Math.abs(ms(row.endedAt) - Math.min(now, before.startedAtMs + (before.durationSec - before.accumulatedPhaseSec) * 1000)) < 1500, `${label()}: wrong end`);
        }
        if (result.pauseCheckpoint) tasks[result.pauseCheckpoint.taskId] = F.applyFocusCheckpointToTask(tasks[result.pauseCheckpoint.taskId], result.pauseCheckpoint.deltaSeconds);
        if (done) tasks[done.taskId] = { ...F.applyFinalizedFocusToTask(tasks[done.taskId], done, processed).task, status: 'todo' };
        state = result.state;
        assert.ok(state.durationSec > 0 && state.secondsLeft >= 0 && state.secondsLeft <= state.durationSec, label());
      };
      for (let step = int(5, 30); step > 0; step -= 1) {
        const op = pick(['tick', 'tick', 'tick', 'away', 'toggle', 'toggle', 'stop', 'reset', 'skip', 'preset', 'task', 'untask', 'start', 'fit', 'reload']);
        log.push(op);
        if (op === 'tick' || op === 'away') now += (op === 'away' ? int(600, 90000) : int(1, 900)) * 1000;
        if (state.running && F.getPhaseSecondsLeft(state, now) === 0) apply(op === 'reload' ? F.restoreFocusState(JSON.parse(JSON.stringify(state)), now) : F.completeFocusPhase(state, now));
        else if (op === 'toggle') apply(F.toggleFocusTimer(state, now));
        else if (op === 'stop') apply(F.stopFocusTimer(state, now));
        else if (op === 'reset') apply(F.resetFocusTimer(state, now));
        else if (op === 'skip') apply(F.skipFocusPhase(state, now));
        else if (op === 'preset') apply(F.selectFocusPreset(state, pick(['pomodoro', 'deep', 'custom']), int(1, 200), now));
        else if (op === 'task') apply(F.selectFocusTask(state, tasks[pick(['A', 'B'])], now));
        else if (op === 'untask') apply(F.selectFocusTask(state, null, now));
        else if (op === 'start') apply(F.startFocusForTask(state, tasks[pick(['A', 'B'])], now, r() < 0.5 ? { id: 'S1', seconds: int(1, 7200) } : null));
        else if (op === 'fit') apply({ state: F.fitFocusTimer(state, r() < 0.3 ? null : { seconds: int(1, 7200), sessionId: pick([null, 'S1']) }) });
        else if (op === 'reload') apply(F.restoreFocusState(JSON.parse(JSON.stringify(state)), now));
      }
      apply(F.stopFocusTimer(state, now));
      assert.deepEqual(saved, worked, `seed ${seed}: ${log.join(' ')}`);
      for (const id of ['A', 'B']) {
        assert.equal(tasks[id].focus_seconds, saved[id], `seed ${seed}: total of ${id}`);
        assert.equal(tasks[id].estimated_minutes, Math.max(0, first[id] - Math.floor(saved[id] / 60)), `seed ${seed}: left on ${id}`);
      }
    }
  });
  it('a skipped session without a task counts the time worked, not its whole length', () => {
    const t0 = Date.UTC(2026, 11, 22, 9);
    const running = F.startFocusTimer(F.createInitialFocusState(), t0).state;
    const row = F.endedUntaskedSession(running, F.skipFocusPhase(running, t0 + 11 * M).state, t0 + 11 * M);
    assert.equal(row.elapsedSeconds, 660);
    assert.equal(row.endedReason, 'stopped');
  });
  it('a session that ran out while the page was closed belongs to the day it ran out', () => {
    const t0 = Date.UTC(2026, 11, 22, 21);
    const running = F.startFocusForTask(F.createInitialFocusState(), { id: 'A', title: 'A', estimated_minutes: 60 }, t0).state;
    const { finalizedFocus } = F.restoreFocusState(running, t0 + 12 * H);
    assert.equal(finalizedFocus.endedAt, iso(t0 + 25 * M));
    assert.equal(finalizedFocus.sessionElapsedSeconds, 1500);
  });
});
