// The plan covers a fixed range, so work that doesn't fit stays visible instead of sliding away.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS, baselineKeepBlocks, buildPlan, createBaseline, planRangeEnd } from '../src/lib/planning/index.js';

const NOW = Date.parse('2026-12-21T09:00:00Z');
const week = (start, end, timeZone = 'UTC') => ({ timeZone, breaks: [], unavailable: [], days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ start, end }]])) });
const TWO_HOURS = week('09:00', '11:00'); // 28 hours in 14 days
const task = (id, hours, dueDay = null) => ({
  id, title: id, status: 'todo', priority: 3, estimated_minutes: hours * 60, arrival_at: new Date(NOW).toISOString(),
  deadline: dueDay === null ? null : new Date(NOW + dueDay * DAY_MS).toISOString(),
});
const plan = (tasks, over = {}) => buildPlan(tasks, { now: NOW, availability: TWO_HOURS, rangeEnd: planRangeEnd(over.now ?? NOW, TWO_HOURS), ...over });
const types = (p) => p.warnings.map((w) => w.type);

describe('The range of the plan', () => {
  it('is 14 whole days, today included, and the same all day long', () => {
    const end = Date.parse('2027-01-04T00:00:00Z');
    for (const h of [0, 9, 23.9]) assert.equal(planRangeEnd(Date.parse('2026-12-21T00:00:00Z') + h * 36e5, TWO_HOURS), end);
  });
  it('follows the calendar of the time zone, through a clock change', () => {
    // Already Tuesday in Cairo (UTC+2).
    assert.equal(planRangeEnd(Date.parse('2026-12-21T22:30:00Z'), week('09:00', '11:00', 'Africa/Cairo')), Date.parse('2027-01-04T22:00:00Z'));
    // New York leaves daylight saving on 1 November 2026: midnight is UTC-5 by then.
    assert.equal(planRangeEnd(Date.parse('2026-10-25T16:00:00Z'), week('09:00', '11:00', 'America/New_York')), Date.parse('2026-11-08T05:00:00Z'));
  });
  it('keeps the shortage where it is, however often the plan is accepted', () => {
    const huge = [task('huge', 50)];
    let p = plan(huge);
    assert.equal(p.tasks[0].unscheduledMinutes, (50 - 28) * 60);
    for (let i = 0; i < 5; i += 1) {
      p = plan(huge, { keepBlocks: baselineKeepBlocks(createBaseline(p)) });
      assert.equal(p.tasks[0].unscheduledMinutes, (50 - 28) * 60);
      assert.ok(p.blocks.every((b) => Date.parse(b.end) <= planRangeEnd(NOW, TWO_HOURS)));
    }
  });
  it('gains a day only when a day passes', () => {
    const tomorrow = NOW + DAY_MS;
    assert.equal(plan([task('huge', 50)], { now: tomorrow }).tasks[0].unscheduledMinutes, (50 - 28) * 60);
  });
});

describe('A deadline after the range', () => {
  it('is not called impossible or late while the days up to it have room', () => {
    const p = plan([task('thesis', 50, 30)]);
    assert.equal(p.tasks[0].unscheduledMinutes, (50 - 28) * 60);
    assert.equal(types(p).filter((t) => /deadline/.test(t)).length, 0);
  });
  it('is called impossible when even those days are not enough', () => {
    const p = plan([task('thesis', 80, 30)]);
    assert.ok(types(p).includes('deadline_infeasible'));
  });
  it('inside the range is judged as before', () => {
    assert.ok(types(plan([task('thesis', 20, 5)])).includes('deadline_infeasible'));
    assert.equal(types(plan([task('thesis', 8, 5)])).length, 0);
  });
});
