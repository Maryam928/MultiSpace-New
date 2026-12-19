// Working hours that go past midnight, and work split between tonight and the next day.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFreeSlots, buildPlan, calendarDayHours, normalizeAvailability } from '../src/lib/planning/index.js';

const TZ = 'Africa/Cairo'; // UTC+2 in December
const at = (s) => Date.parse(`${s}:00+02:00`);
const NOW = at('2026-12-19T19:45'); // Saturday evening
const DAY = [{ start: '09:00', end: '17:00' }];
const LATE = [{ start: '09:00', end: '27:00' }]; // until 3 AM the next morning
const hours = (days) => ({ timeZone: TZ, days: { 0: DAY, 1: DAY, 2: DAY, 3: DAY, 4: DAY, 5: [], 6: LATE, ...days }, breaks: [], unavailable: [] });
const task = (over) => ({ id: 'os', title: 'OS questions', status: 'todo', priority: 1, estimated_minutes: 300, workspace_id: 'w', ...over });
const blocks = (plan) => plan.blocks.map((b) => [Date.parse(b.start), Date.parse(b.end)]);

describe('Hours past midnight', () => {
  it('uses the rest of tonight, before a deadline at 2:30 AM', () => {
    const plan = buildPlan([task({ deadline: new Date(at('2026-12-20T02:30')).toISOString() })], { now: NOW, availability: hours() });
    assert.deepEqual(blocks(plan), [[NOW, at('2026-12-20T00:45')]]);
    assert.ok(!plan.warnings.some((w) => w.type.startsWith('deadline')));
  });

  it('splits a long task: tonight until 3 AM, the rest in the next day\'s hours', () => {
    const plan = buildPlan([task({ estimated_minutes: 600 })], { now: NOW, availability: hours() });
    assert.deepEqual(blocks(plan), [[NOW, at('2026-12-20T03:00')], [at('2026-12-20T09:00'), at('2026-12-20T11:45')]]);
  });

  it('never counts the same time twice when the next day starts before the night ends', () => {
    const slots = buildFreeSlots(hours({ 0: [{ start: '02:00', end: '17:00' }] }), { fromMs: NOW, toMs: at('2026-12-20T20:00') });
    assert.deepEqual(slots.map((s) => [s.start, s.end]), [[NOW, at('2026-12-20T03:00')], [at('2026-12-20T03:00'), at('2026-12-20T17:00')]]);
    assert.deepEqual(slots.map((s) => s.day), ['2026-12-19', '2026-12-20']);
  });

  it('is still there after midnight, on the day the work started', () => {
    const now = at('2026-12-20T01:00');
    const [first] = buildFreeSlots(hours(), { fromMs: now, toMs: now + 864e5 });
    assert.deepEqual([first.start, first.end], [now, at('2026-12-20T03:00')]);
  });

  it('keeps a break after midnight', () => {
    const av = hours({ 6: [{ start: '20:00', end: '25:00' }, { start: '25:30', end: '27:00' }] });
    const slots = buildFreeSlots(av, { fromMs: NOW, toMs: at('2026-12-20T05:00') });
    assert.deepEqual(slots.map((s) => s.end), [at('2026-12-20T01:00'), at('2026-12-20T03:00')]);
    assert.deepEqual(calendarDayHours(normalizeAvailability(av), 0), { work: [{ start: 0, end: 60 }, { start: 90, end: 180 }, { start: 540, end: 1020 }], breaks: [{ start: 60, end: 90 }] });
  });

  it('shows the board the early hours on a day that is off', () => {
    const av = normalizeAvailability(hours({ 0: [] }));
    assert.deepEqual(calendarDayHours(av, 0).work, [{ start: 0, end: 180 }]);
    assert.deepEqual(calendarDayHours(av, 6).work, [{ start: 540, end: 1440 }]);
    assert.deepEqual(calendarDayHours(av, 5).work, []);
  });

  it('moves an accepted time that would be late once there is room before the deadline', () => {
    const keepBlocks = [{ taskId: 'os', start: new Date(at('2026-12-20T09:00')).toISOString(), end: new Date(at('2026-12-20T14:00')).toISOString() }];
    const late = buildPlan([task({ deadline: new Date(at('2026-12-20T02:30')).toISOString() })], { now: NOW, availability: hours(), keepBlocks });
    assert.deepEqual(blocks(late), [[NOW, at('2026-12-20T00:45')]]);
    const free = buildPlan([task()], { now: NOW, availability: hours(), keepBlocks });
    assert.deepEqual(blocks(free), [[at('2026-12-20T09:00'), at('2026-12-20T14:00')]]);
  });

  it('ignores hours that are not valid', () => {
    const a = normalizeAvailability(hours({ 1: [{ start: '22:00', end: '03:00' }], 2: [{ start: '09:00', end: '49:00' }] }));
    assert.deepEqual([a.days[1], a.days[2]], [[], []]);
  });
});
