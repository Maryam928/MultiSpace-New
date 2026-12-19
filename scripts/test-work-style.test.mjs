// The same tasks for people who work differently, and the rules that run behind every choice.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../src/lib/planning/index.js';
import { normalizePlanPreferences, readPlanPreferences, savePlanPreferences } from '../src/features/scheduler/planPreferences.js';

const at = (s) => Date.parse(`${s.replace(' ', 'T')}:00Z`);
const iso = (s) => new Date(at(s)).toISOString();
const NOW = at('2026-12-20 09:00'); // Sunday
const week = (start = '09:00', end = '17:00', breaks = []) => ({
  timeZone: 'UTC', breaks, unavailable: [],
  days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, d === 5 ? [] : [{ start, end }]])),
});
const task = (id, minutes, due = null, over = {}) => ({
  id, title: id, status: 'todo', priority: 3, estimated_minutes: minutes, arrival_at: iso('2026-12-20 08:00'), deadline: due ? iso(due) : null, ...over,
});
const plan = (tasks, preferences = {}, over = {}) => buildPlan(tasks, { now: NOW, availability: week(), calendar: { status: 'connected' }, ...normalizePlanPreferences(preferences), ...over });
const of = (p, id) => p.blocks.filter((b) => b.taskId === id);
const shape = (p, id) => of(p, id).map((b) => [b.start.slice(5, 16), b.minutes]);
const days = (p, id = null) => new Set(p.blocks.filter((b) => !id || b.taskId === id).map((b) => b.start.slice(0, 10)));
const warning = (p, type) => p.warnings.find((w) => w.type === type);

describe('Two people, the same task', () => {
  const big = [task('essay', 240, '2026-12-26 17:00')];
  it('one sitting: the whole task, one session, one day', () => {
    assert.deepEqual(shape(plan(big, { taskSessions: 'single' }), 'essay'), [['12-20T09:00', 240]]);
  });
  it('split over days: the same work on four different days', () => {
    const p = plan(big, { taskSessions: 'split' });
    assert.deepEqual(of(p, 'essay').map((b) => b.minutes), [60, 60, 60, 60]);
    assert.equal(days(p).size, 4);
  });
  it('the preferred length decides how many sessions', () => {
    assert.deepEqual(of(plan(big, { taskSessions: 'split', sessionMinutes: 120 }), 'essay').map((b) => b.minutes), [120, 120]);
    assert.equal(of(plan(big, { taskSessions: 'split', sessionMinutes: 30 }), 'essay').reduce((n, b) => n + b.minutes, 0), 240);
  });
  it('even days share the work; finishing early fills the first days', () => {
    const many = Array.from({ length: 12 }, (_, i) => task(`t${i}`, 60));
    const even = plan(many, { balance: 'even' });
    const early = plan(many, { balance: 'early' });
    assert.ok(days(even).size > days(early).size, `${days(even).size} ${days(early).size}`);
    assert.ok(Math.max(...early.blocks.map((b) => Date.parse(b.end))) < Math.max(...even.blocks.map((b) => Date.parse(b.end))));
  });
  it('the time kept free is the person\'s choice', () => {
    const many = Array.from({ length: 14 }, (_, i) => task(`t${i}`, 60));
    const first = (p) => p.blocks.filter((b) => b.start.startsWith('2026-12-20')).reduce((n, b) => n + b.minutes, 0);
    assert.equal(first(plan(many, { balance: 'early', reservePercent: 0 })), 480);
    assert.ok(first(plan(many, { balance: 'early', reservePercent: 20 })) <= 384);
  });
  it('own hours and breaks are kept, whatever the way of working', () => {
    for (const taskSessions of ['smart', 'single', 'split']) {
      const p = plan(big, { taskSessions }, { availability: week('14:00', '20:00', [{ start: '16:00', end: '16:30' }]) });
      for (const b of p.blocks) {
        const [s, e] = [b.start.slice(11, 16), b.end.slice(11, 16)];
        assert.ok(s >= '14:00' && e <= '20:00' && (e <= '16:00' || s >= '16:30'), `${taskSessions} ${s}-${e}`);
      }
      assert.equal(of(p, 'essay').reduce((n, b) => n + b.minutes, 0), 240);
    }
  });
});

describe('One sitting that cannot be', () => {
  const single = { taskSessions: 'single', reservePercent: 0 };
  it('waits for a day with room instead of cutting the task', () => {
    const p = plan([task('a', 300)], single, { busy: [{ start: at('2026-12-20 12:30'), end: at('2026-12-20 13:30'), source: 'important_event' }] });
    assert.deepEqual(shape(p, 'a'), [['12-21T09:00', 300]]);
    assert.ok(!warning(p, 'single_split'));
  });
  it('longer than any free stretch: says so, with both lengths, and loses nothing', () => {
    const p = plan([task('a', 600)], single);
    const w = warning(p, 'single_split');
    assert.deepEqual([w.neededMinutes, w.longestMinutes, w.sessions], [600, 480, 2]);
    assert.deepEqual(of(p, 'a').map((b) => b.minutes), [480, 120]);
  });
  it('before the deadline only short stretches: splits, on time, and says why', () => {
    const p = plan([task('a', 180, '2026-12-20 14:00')], single, { busy: [{ start: at('2026-12-20 11:00'), end: at('2026-12-20 12:00'), source: 'important_event' }] });
    assert.deepEqual(shape(p, 'a'), [['12-20T09:00', 120], ['12-20T12:00', 60]]);
    assert.equal(warning(p, 'single_split').longestMinutes, 120);
  });
  it('too big for its deadline: the time left over is shown, not hidden', () => {
    const p = plan([task('a', 900, '2026-12-20 17:00')], single);
    const r = p.tasks.find((x) => x.taskId === 'a');
    assert.ok(warning(p, 'deadline_infeasible') || warning(p, 'deadline_at_risk'));
    assert.equal(of(p, 'a').reduce((n, b) => n + b.minutes, 0) + r.unscheduledMinutes, 900);
  });
  it('never warns people who did not ask for one sitting', () => {
    for (const taskSessions of ['smart', 'split']) assert.ok(!warning(plan([task('a', 600)], { taskSessions }), 'single_split'));
  });
  it('split over days uses a second session in a day only when the deadline leaves no other', () => {
    const p = plan([task('a', 180, '2026-12-21 17:00')], { taskSessions: 'split' });
    assert.equal(days(p, 'a').size, 2);
    assert.equal(of(p, 'a').length, 3);
    assert.ok(Date.parse(of(p, 'a').at(-1).end) <= at('2026-12-21 17:00'));
  });
});

describe('Rules that run behind every way of working', () => {
  const WAYS = ['smart', 'single', 'split'].flatMap((taskSessions) => ['even', 'early'].map((balance) => ({ taskSessions, balance })));
  const each = (name, check) => it(name, () => WAYS.forEach((way) => check((tasks, over) => plan(tasks, way, over), `${way.taskSessions}/${way.balance}`)));
  const first = (p) => p.blocks[0].taskId;
  each('importance goes first', (go, way) => assert.equal(first(go([task('low', 60, null, { priority: 5 }), task('high', 60, null, { priority: 1 })])), 'high', way));
  each('a task that waited for days moves up', (go, way) => assert.equal(first(go([task('new', 60, null, { priority: 2 }), task('old', 60, null, { priority: 4, arrival_at: iso('2026-12-08 08:00') })])), 'old', way));
  each('a close deadline moves up', (go, way) => assert.equal(first(go([task('a', 60, null, { priority: 2 }), task('due', 60, '2026-12-20 17:00', { priority: 4 })])), 'due', way));
  each('between equals, the shorter task goes first', (go, way) => assert.equal(first(go([task('long', 120), task('short', 30)])), 'short', way));
  each('urgent work takes accepted time, and only from tasks that can wait', (go, way) => {
    const keepBlocks = [0, 1, 2, 3, 4, 5, 6, 7].map((h) => ({ taskId: 'calm', start: iso(`2026-12-20 ${String(9 + h).padStart(2, '0')}:00`), end: iso(`2026-12-20 ${10 + h}:00`) }));
    const p = go([task('calm', 480, null, { priority: 5 }), task('urgent', 120, '2026-12-20 17:00', { priority: 1 })], { keepBlocks });
    assert.ok(Date.parse(of(p, 'urgent').at(-1).end) <= at('2026-12-20 17:00'), way);
    assert.deepEqual(p.rearranged, ['calm'], way);
    assert.equal(of(p, 'calm').reduce((n, b) => n + b.minutes, 0), 480, way);
  });
  each('waits for the task before it and for its start date', (go, way) => {
    const p = go([task('second', 60, null, { priority: 1 }), task('firstOne', 120, null, { priority: 5 }), task('later', 60, null, { priority: 1, arrival_at: iso('2026-12-22 12:00') })], { dependencies: [{ task_id: 'second', depends_on_task_id: 'firstOne' }] });
    assert.ok(of(p, 'second')[0].start >= of(p, 'firstOne').at(-1).end, way);
    assert.ok(of(p, 'later')[0].start >= iso('2026-12-22 12:00'), way);
  });
  it('equal tasks take turns when work is split, and not when each is one sitting', () => {
    const two = [task('a', 120), task('b', 120)];
    const order = (way) => plan(two, { ...way, balance: 'early' }).blocks.map((b) => b.taskId).join('');
    assert.equal(order({ taskSessions: 'smart' }).slice(0, 2), 'ab');
    assert.equal(order({ taskSessions: 'single' }), 'ab');
    assert.ok(of(plan(two, { taskSessions: 'smart' }), 'a').length > 1);
  });
});

describe('Each account has its own choices', () => {
  it('saving for one person changes nothing for the next on the same device', () => {
    const box = new Map();
    const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
    savePlanPreferences('mona', { taskSessions: 'single', sessionMinutes: 90, balance: 'early', reservePercent: 0 }, storage);
    savePlanPreferences('omar', { taskSessions: 'split', sessionMinutes: 30 }, storage);
    assert.equal(readPlanPreferences('mona', storage).taskSessions, 'single');
    assert.equal(readPlanPreferences('omar', storage).sessionMinutes, 30);
    assert.deepEqual(readPlanPreferences('new', storage), normalizePlanPreferences(null));
    assert.deepEqual(readPlanPreferences(null, storage), normalizePlanPreferences(null));
    box.set('ms-schedule-work:mona', '{broken');
    assert.deepEqual(readPlanPreferences('mona', storage), normalizePlanPreferences(null));
  });
});
