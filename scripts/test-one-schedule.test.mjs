/**
 * One schedule per account: the timer, the clock and the page being looked at never move an
 * approved session, and work that waits for another person is never planned before it can start.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlan, createBaseline, baselineOfTasks, withPartBaseline, defaultAvailability, finishedNow, growOwnSession, mayTakeTimes, factsOfBaselines,
  planFacts, planRangeEnd, planView, sessionKeepBlocks, syncSessions, withoutCoveredSuggestions,
} from '../src/lib/planning/index.js';
import { commitPlanSessions, readPlanBaselines, readPlanFacts, readPlanSessions, savePlanBaselines, savePlanSessions, updateStoredBaselines } from '../src/features/scheduler/planPreferences.js';

const M = 6e4;
const H = 36e5;
const ms = (x) => Date.parse(x);
const iso = (x) => new Date(x).toISOString();
const at = (day, h, m = 0) => iso(Date.UTC(2026, 11, day, h, m)); // Sunday the 20th, working 09:00–17:00
const AV = defaultAvailability('UTC');
const task = (id, minutes, priority, deadline, more = {}) => ({ id, title: id, user_id: 'u', workspace_id: 'w', status: 'todo', priority, estimated_minutes: minutes, focus_seconds: 0, deadline, arrival_at: null, ...more });
const shared = (id, parts, priority, deadline, more = {}) => task(id, 60, priority, deadline, { assignees: Object.entries(parts).map(([user_id, [estimated_minutes, status = 'todo']]) => ({ user_id, status, estimated_minutes, original_estimated_minutes: estimated_minutes, focus_seconds: 0 })), ...more });
const base = (now, more = {}) => ({ now, availability: AV, userId: 'u', busy: [], rangeEnd: planRangeEnd(now, AV), sessionMinutes: 60, reservePercent: 20, holdCurrent: true, ...more });
const approve = (tasks, o) => syncSessions([], buildPlan(tasks, o), { userId: 'u', now: o.now, accepted: true });
const spots = (list) => list.map((s) => `${s.id} ${s.start} ${s.end}`);
const minutes = (plan, id) => plan.blocks.filter((b) => b.taskId === id).reduce((n, b) => n + b.minutes, 0);
/** One turn of the schedule page. */
const turn = (tasks, sessions, o, { running = null, done = null, mayTake = new Set() } = {}) => syncSessions(sessions, buildPlan(tasks, {
  ...o, mayTake, busy: [...o.busy, ...finishedNow(sessions, o.now, done)], unfinalizedFocusTaskId: running?.id ?? null, focusMinutesLeft: running?.left,
  keepBlocks: sessionKeepBlocks(sessions, o.now, { done, focusTaskId: running?.id ?? null }),
}), { userId: 'u', now: o.now, done, accepted: mayTake !== 'none', runningTaskId: running?.id ?? null });

describe('a timer and the approved sessions of other tasks', () => {
  const week = [task('thesis', 240, 1, at(24, 17)), task('essay', 60, 2, at(20, 17)), task('mail', 120, 2, at(22, 17)), task('tidy', 60, 3, null)];
  it('started two minutes late, it runs three minutes into the next one, which stays', () => {
    const sessions = approve(week, base(ms(at(20, 8, 50))));
    const next = sessions.find((s) => s.start === at(20, 10));
    assert.ok(next && next.taskId !== 'essay');
    const after = turn(week, sessions, base(ms(at(20, 9, 2))), { running: { id: 'essay', left: 61 }, mayTake: 'none' });
    assert.deepEqual(spots(after), spots(sessions));
  });
  it('random weeks: whatever is on the timer, and however long, none of the others moves or goes', () => {
    for (let seed = 1; seed <= 150; seed += 1) {
      let a = seed * 7919;
      const r = () => { a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff; return a / 0x7fffffff; };
      const int = (x, y) => x + Math.floor(r() * (y - x + 1));
      const now = ms(at(int(20, 23), 8, int(0, 59)));
      const tasks = Array.from({ length: int(3, 9) }, (_, i) => task(`t${i}`, int(15, 240), int(1, 5), r() < 0.2 ? null : iso(now + int(2, 150) * H)));
      const deps = r() < 0.5 ? [{ task_id: 't1', depends_on_task_id: 't0' }, { task_id: 't2', depends_on_task_id: 't1' }] : [];
      let sessions = approve(tasks, base(now, { dependencies: deps }));
      const first = new Map(sessions.map((s) => [s.id, `${s.start} ${s.end}`]));
      const id = `t${int(0, tasks.length - 1)}`;
      for (let t = now + int(0, 90) * M, end = t + int(10, 200) * M; t < end; t += int(1, 25) * M) {
        sessions = turn(tasks, sessions, base(t, { dependencies: deps }), { running: { id, left: Math.ceil((end - t) / M) }, mayTake: 'none' });
        for (const [key, was] of first) {
          const s = sessions.find((x) => x.id === key);
          assert.ok(s, `seed ${seed}: an approved session of ${key} is gone`);
          assert.equal(`${s.start} ${s.end}`, was, `seed ${seed}: moved`);
        }
        const open = sessions.filter((s) => ms(s.end) > t).sort((x, y) => x.start.localeCompare(y.start));
        assert.ok(open.every((s, i) => !i || s.start >= open[i - 1].end), `seed ${seed}: two at once`);
      }
      // It stops with nothing worked: what was missed goes to free times, around the others.
      const t = now + 5 * H;
      const ahead = sessions.filter((s) => s.accepted && ms(s.end) > t);
      if (!deps.length) {
        const after = turn(tasks, sessions, base(t));
        for (const s of ahead) assert.equal(after.find((x) => x.id === s.id)?.start, s.start, `seed ${seed}: moved after the timer`);
      }
    }
  });
  it('its own session grows into free time only', () => {
    const s = (id, h, m, length, more) => ({ id, taskId: id, start: at(20, h, m), end: iso(ms(at(20, h, m)) + length * M), minutes: length, ...more });
    const args = { now: ms(at(20, 9, 30)), taskId: 'a', sessionId: 'a', until: ms(at(20, 10, 20)) };
    const grown = (list, more) => growOwnSession(list, { ...args, ...more });
    const next = s('b', 10, 10, 60);
    assert.deepEqual(grown([s('a', 9, 0, 60), next]).map((x) => x.end), [at(20, 10, 10), next.end]);
    assert.equal(grown([s('a', 9, 0, 60), s('b', 12, 0, 60)])[0].end, at(20, 10, 20));
    assert.equal(grown([s('a', 9, 0, 60)], { fixed: [{ start: at(20, 10, 5), end: at(20, 11) }] })[0].end, at(20, 10, 5));
    const touching = [s('a', 9, 0, 60), s('b', 10, 0, 60)];
    assert.equal(grown(touching), touching);
    const later = [s('b', 9, 0, 60), s('a', 14, 0, 60)]; // its session is in the afternoon
    assert.equal(grown(later), later);
  });
});

describe('who may take an approved time', () => {
  const others = [task('a', 240, 4, at(22, 17)), task('b', 240, 4, at(22, 17)), task('c', 480, 4, at(24, 17))];
  const now = ms(at(20, 9));
  const o = base(now, { reservePercent: 0, balance: 'early' });
  const sessions = approve(others, o);
  const urgent = task('urgent', 240, 1, at(20, 17));
  const facts = (tasks, more = {}) => planFacts(tasks, { now, availability: AV, ...more });
  it('a new or changed task still does, as before; then everything rests', () => {
    const all = [...others, urgent];
    const mayTake = mayTakeTimes(facts(all), facts(others));
    assert.deepEqual([...mayTake], ['urgent']);
    const next = turn(all, sessions, o, { mayTake });
    assert.equal(next.filter((s) => s.taskId === 'urgent' && s.end <= at(20, 17)).reduce((n, s) => n + s.minutes, 0), 240);
    assert.deepEqual([...mayTakeTimes(facts(all), facts(all))], []);
    assert.deepEqual(spots(turn(all, next, o)), spots(next));
  });
  it('time passing, work done and a missed session are not a change; a decision is', () => {
    const [a] = others;
    const taking = (t, more) => mayTakeTimes(facts([t]), facts([a], more));
    assert.deepEqual([...taking({ ...a, estimated_minutes: 200, focus_seconds: 2400 })], []);
    assert.deepEqual([...taking({ ...a, estimated_minutes: 201, focus_seconds: 2399 })], []);
    assert.deepEqual([...taking({ ...a, priority: 1 })], ['a']);
    assert.deepEqual([...taking({ ...a, priority: 5 })], []);
    assert.deepEqual([...taking({ ...a, deadline: at(21, 17) })], ['a']);
    assert.deepEqual([...taking({ ...a, estimated_minutes: 300 })], ['a']);
    const event = { id: 'e', starts_at: at(21, 9), duration_minutes: 60, status: 'scheduled' };
    assert.equal(mayTakeTimes(facts([a], { events: [event] }), facts([a])), undefined, 'a new event');
    assert.deepEqual([...mayTakeTimes(facts([a]), facts([a], { events: [event] }))], [], 'one that is over or gone');
  });
  it('a plan approved before this was remembered carries on', () => {
    const plan = buildPlan(others, o);
    const known = factsOfBaselines([createBaseline(plan, others, now)]);
    assert.deepEqual([...mayTakeTimes(facts(others), known)], []);
    assert.deepEqual([...mayTakeTimes(facts([...others, urgent]), known)], ['urgent']);
    assert.equal(mayTakeTimes(facts(others), null), undefined);
  });
});

describe('work that waits for someone else', () => {
  const now = ms(at(20, 8));
  const deps = [{ task_id: 'review', depends_on_task_id: 'joint' }, { task_id: 'send', depends_on_task_id: 'review' }];
  const rest = [task('review', 60, 1, at(23, 17)), task('send', 30, 2, at(24, 17))];
  const plan = (joint, more = {}) => buildPlan([joint, ...rest], base(now, { dependencies: deps, ...more }));
  it('is not planned while any part but mine is open, and each person plans only their own part', () => {
    const joint = shared('joint', { u: [120], omar: [300] }, 2, at(22, 17));
    const mine = plan(joint);
    assert.deepEqual(['joint', 'review', 'send'].map((id) => minutes(mine, id)), [120, 0, 0]);
    assert.deepEqual(mine.tasks.find((r) => r.taskId === 'review').blockedBy, ['joint']);
    assert.equal(minutes(plan(joint, { userId: 'omar' }), 'joint'), 300);
    // My part done, Omar's not; and a task that is only his.
    assert.equal(minutes(plan(shared('joint', { u: [0, 'done'], omar: [300] }, 2, at(22, 17), { status: 'in_progress' })), 'review'), 0);
    assert.equal(minutes(plan(shared('joint', { omar: [300] }, 2, at(22, 17))), 'review'), 0);
  });
  it('is planned as soon as the others are done: after my own part, or at once', () => {
    const one = plan(shared('joint', { u: [120], omar: [0, 'done'] }, 2, at(22, 17), { status: 'in_progress' }));
    const end = one.blocks.filter((b) => b.taskId === 'joint').at(-1).end;
    assert.equal(minutes(one, 'review'), 60);
    assert.ok(one.blocks.find((b) => b.taskId === 'review').start >= end);
    assert.equal(minutes(plan(shared('joint', { u: [0, 'done'], omar: [0, 'done'] }, 2, at(22, 17), { status: 'done' })), 'review'), 60);
    assert.equal(minutes(plan(shared('joint', { u: [120], omar: [300] }, 2, at(22, 17), { status: 'cancelled' })), 'review'), 60);
  });
  it('reads the same whether a row is the shared task or my own view of it', () => {
    const joint = shared('joint', { u: [0, 'done'], omar: [300] }, 2, at(22, 17), { status: 'in_progress' });
    assert.equal(minutes(plan({ ...joint, status: 'done' }), 'review'), 0);
  });
  it('keeps its approved sessions where they are, even when urgent work is added', () => {
    const free = [task('joint', 60, 2, at(22, 17)), ...rest];
    const o = base(now, { dependencies: [] });
    const sessions = approve(free, o);
    const held = (list) => spots(list.filter((s) => ['review', 'send'].includes(s.taskId)));
    const joint = shared('joint', { u: [60], omar: [300] }, 2, at(22, 17));
    const waiting = { ...o, dependencies: deps };
    for (const mayTake of ['none', new Set(), undefined]) assert.deepEqual(held(turn([joint, ...rest], sessions, waiting, { mayTake })), held(sessions));
    const urgent = task('urgent', 420, 1, at(20, 17));
    const next = turn([joint, ...rest, urgent], sessions, waiting, { mayTake: new Set(['urgent']) });
    assert.deepEqual(held(next), held(sessions));
  });
});

describe('one plan for the account, one saved list', () => {
  const box = () => { const s = {}; Object.defineProperties(s, { getItem: { value: (k) => s[k] ?? null }, setItem: { value: (k, v) => { s[k] = String(v); } }, removeItem: { value: (k) => { delete s[k]; } } }); return s; };
  const now = ms(at(20, 8));
  const tasks = [task('a', 120, 1, at(21, 17)), task('b', 180, 2, at(22, 17), { workspace_id: 'x' }), task('c', 60, 3, null)];
  const plan = buildPlan(tasks, base(now));
  it('a Space shows its own rows of it', () => {
    const part = planView(plan, new Set(['b']));
    assert.deepEqual(part.blocks, plan.blocks.filter((b) => b.taskId === 'b'));
    assert.deepEqual(part.tasks.map((r) => r.taskId), ['b']);
  });
  it('approving one Space approves only its sessions, and its part of the general plan', () => {
    const list = syncSessions([], plan, { userId: 'u', now, accepted: (r) => r.workspaceId === 'x' });
    assert.ok(list.every((s) => s.accepted === (s.taskId === 'b')));
    const all = createBaseline(plan, tasks, now);
    const mine = baselineOfTasks(all, new Set(['b']));
    assert.deepEqual(Object.keys(mine.tasks), ['b']);
    assert.deepEqual(withPartBaseline(all, mine, new Set(['b'])), all);
  });
  it('a page never writes its old list over a newer one', () => {
    const storage = box();
    const old = approve(tasks, base(now));
    assert.ok(commitPlanSessions('u', [], old, { storage, facts: { account: { tasks: { a: { minutes: 120 } }, around: [] } } }));
    const moved = old.with(0, { ...old[0], start: at(23, 9), end: at(23, 10) });
    savePlanSessions('u', moved, storage);
    assert.equal(commitPlanSessions('u', old, old.slice(1), { storage }), false);
    assert.deepEqual(readPlanSessions('u', 'all', storage), moved);
    assert.equal(readPlanFacts('u', 'account', storage).tasks.a.minutes, 120, 'a save without facts keeps them');
    updateStoredBaselines('u', { taskId: 'a', addMinutes: 30 }, storage);
    assert.equal(readPlanFacts('u', 'account', storage).tasks.a.minutes, 150, 'time added on the timer');
    assert.equal(commitPlanSessions(null, [], old, { storage }), false);
  });
  it('approvals are read and removed by Space, for this account only', () => {
    const storage = box();
    const all = createBaseline(plan, tasks, now);
    savePlanBaselines('u', { all, 'x:team': all }, storage);
    savePlanBaselines('other', { all }, storage);
    assert.deepEqual(Object.keys(readPlanBaselines('u', storage)).sort(), ['all', 'x:team']);
    savePlanBaselines('u', { 'x:team': null }, storage);
    assert.deepEqual(Object.keys(readPlanBaselines('u', storage)), ['all']);
  });
  it('a suggestion of a plan that stands apart gives way; an approved one never does', () => {
    const over = { id: 'z', taskId: 'z', start: plan.blocks[0].start, end: plan.blocks[0].end, minutes: 60, accepted: false, pinId: null, done: 0 };
    const inPlan = new Set(['a', 'b', 'c']);
    assert.deepEqual(withoutCoveredSuggestions([over], plan, inPlan, now - H), []);
    const kept = [{ ...over, accepted: true }];
    assert.equal(withoutCoveredSuggestions(kept, plan, inPlan, now - H), kept);
  });
});
