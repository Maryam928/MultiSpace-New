import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MINUTE_MS,
  buildFreeSlots,
  buildPlan,
  checkPlacement,
  createBaseline,
  baselineKeepBlocks,
  dayHours,
  defaultAvailability,
  diffBaseline,
  fromZonedInput,
  importantEventsToBusy,
  normalizeAvailability,
  pinsToReplace,
  prepLinkIssue,
  rangesWithBreaks,
  relocateBaseline,
  swapTimes,
  toZonedInput,
} from '../src/lib/planning/index.js';

// Sunday 2026-12-06 08:00 UTC; default week Sunday–Thursday 09:00–17:00.
const NOW = Date.parse('2026-12-06T08:00:00Z');
const AV = defaultAvailability('UTC');
const task = (over) => ({ status: 'todo', priority: 3, estimated_minutes: 60, user_id: 'me', workspace_id: 'w', ...over });
const add = (taskId, start, minutes = 60) => ({ taskId, workspaceId: 'w', start: new Date(Date.parse(start)).toISOString(), end: new Date(Date.parse(start) + minutes * MINUTE_MS).toISOString() });
const exam = { id: 'exam', title: 'Exam', starts_at: '2026-12-08T12:00:00Z', duration_minutes: 60, status: 'scheduled' };
const opts = (over = {}) => {
  const events = over.events || [];
  return { now: NOW, availability: AV, userId: 'me', busy: importantEventsToBusy(events), pinnedBlocks: [], ...over };
};
const types = (check) => check.blockers.map((w) => w.type);

describe('Breaks per day', () => {
  it('keeps several different breaks on one day and none on another', () => {
    const days = { ...AV.days, 0: rangesWithBreaks(540, 1020, [{ start: 780, end: 810 }, { start: 900, end: 915 }]) };
    const a = normalizeAvailability({ ...AV, days });
    assert.deepEqual(dayHours(a, 0), { start: 540, end: 1020, breaks: [{ start: 780, end: 810 }, { start: 900, end: 915 }] });
    assert.deepEqual(dayHours(a, 1).breaks, []);
    assert.equal(dayHours(a, 5), null);
  });
  it('never plans work inside any of the breaks', () => {
    const breaks = [{ start: 600, end: 615 }, { start: 780, end: 840 }, { start: 930, end: 960 }];
    const availability = { ...AV, days: { ...AV.days, 0: rangesWithBreaks(540, 1020, breaks) } };
    const plan = buildPlan([task({ id: 'a', estimated_minutes: 900 })], opts({ availability }));
    for (const b of plan.blocks.filter((x) => x.start.startsWith('2026-12-06'))) {
      const s = (Date.parse(b.start) - Date.parse('2026-12-06T00:00:00Z')) / MINUTE_MS;
      for (const br of breaks) assert.ok(s + b.minutes <= br.start || s >= br.end);
    }
    assert.equal(plan.tasks[0].outcome, 'scheduled');
  });
  it('reads the older every-day break as a break on each working day', () => {
    const a = normalizeAvailability({ ...AV, breaks: [{ start: '13:00', end: '13:30' }] });
    assert.deepEqual(dayHours(a, 2).breaks, [{ start: 780, end: 810 }]);
    assert.equal(dayHours(a, 6), null);
  });
  it('counts overlapping stored ranges once, and allows work until midnight', () => {
    const a = normalizeAvailability({ ...AV, days: { ...AV.days, 0: [{ start: '09:00', end: '13:00' }, { start: '12:00', end: '24:00' }] } });
    assert.deepEqual(a.days[0], [{ start: 540, end: 1440 }]);
    const free = buildFreeSlots(a, { fromMs: Date.parse('2026-12-06T00:00:00Z'), toMs: Date.parse('2026-12-07T00:00:00Z') });
    assert.equal(free.reduce((n, s) => n + s.minutes, 0), 900);
  });
});

describe('Preparing for an event', () => {
  const linked = (over = {}) => opts({ events: [exam], eventPrep: [{ event_id: 'exam', task_id: 'a' }], ...over });
  it('refuses a time after, during, or running into the event', () => {
    const tasks = [task({ id: 'a' })];
    assert.deepEqual(types(checkPlacement(tasks, linked(), [add('a', '2026-12-09T10:00:00Z')])), ['pinned_after_event']);
    assert.ok(types(checkPlacement(tasks, linked(), [add('a', '2026-12-08T12:15:00Z')])).includes('pinned_after_event'));
    assert.ok(types(checkPlacement(tasks, linked(), [add('a', '2026-12-08T11:30:00Z')])).includes('pinned_after_event'));
    assert.equal(checkPlacement(tasks, linked(), [add('a', '2026-12-08T11:00:00Z')]).ok, true);
  });
  it('respects the "ready by" lead time', () => {
    const events = [{ ...exam, prep_lead_minutes: 1440 }];
    const o = opts({ events, eventPrep: [{ event_id: 'exam', task_id: 'a' }] });
    assert.equal(checkPlacement([task({ id: 'a' })], o, [add('a', '2026-12-08T09:00:00Z')]).ok, false);
    assert.equal(checkPlacement([task({ id: 'a' })], o, [add('a', '2026-12-07T11:00:00Z')]).ok, true);
  });
  it('refuses a swap that pushes preparation past the event', () => {
    const tasks = [task({ id: 'a' }), task({ id: 'b' })];
    const adds = [add('a', '2026-12-09T10:00:00Z'), add('b', '2026-12-07T10:00:00Z')];
    assert.deepEqual(types(checkPlacement(tasks, linked(), adds)), ['pinned_after_event']);
  });
  it('a cancelled event no longer limits its tasks', () => {
    const o = opts({ events: [{ ...exam, status: 'cancelled' }], eventPrep: [{ event_id: 'exam', task_id: 'a' }] });
    assert.equal(checkPlacement([task({ id: 'a' })], o, [add('a', '2026-12-09T10:00:00Z')]).ok, true);
  });
  it('tells why a task cannot be linked', () => {
    assert.equal(prepLinkIssue(exam, { deadline: '2026-12-10T10:00:00Z' }, NOW).type, 'deadline_after');
    assert.equal(prepLinkIssue(exam, { deadline: '2026-12-08T12:00:00Z' }, NOW), null);
    assert.equal(prepLinkIssue(exam, { deadline: null }, NOW), null);
    assert.equal(prepLinkIssue(exam, { arrival_at: '2026-12-08T12:00:00Z', deadline: '2026-12-10T10:00:00Z' }, NOW).type, 'starts_after');
    assert.equal(prepLinkIssue(exam, {}, Date.parse('2026-12-08T12:30:00Z')).type, 'event_started');
    assert.equal(prepLinkIssue({ ...exam, prep_lead_minutes: 10080 }, {}, NOW).type, 'window_passed');
  });
  it('reports a linked task whose deadline is after the event', () => {
    const plan = buildPlan([task({ id: 'a', deadline: '2026-12-10T10:00:00Z' })], linked());
    assert.equal(plan.warnings.filter((w) => w.type === 'prep_deadline_after_event').length, 1);
    assert.ok(Date.parse(plan.tasks[0].finishAt) <= Date.parse(exam.starts_at));
  });
});

describe('Choosing a time', () => {
  it('refuses a fixed event, busy time, and another fixed task', () => {
    const tasks = [task({ id: 'a' }), task({ id: 'b' })];
    const event = checkPlacement(tasks, opts({ events: [exam] }), [add('a', '2026-12-08T12:30:00Z')]);
    assert.equal(event.blockers[0].with, 'event');
    assert.equal(event.blockers[0].withTitle, 'Exam');
    const pinnedBlocks = [{ id: 'p', task_id: 'b', starts_at: '2026-12-07T10:00:00Z', ends_at: '2026-12-07T11:00:00Z' }];
    for (const start of ['2026-12-07T10:30:00Z', '2026-12-07T09:30:00Z']) {
      const clash = checkPlacement(tasks, opts({ pinnedBlocks }), [add('a', start)]);
      assert.equal(clash.blockers[0].with, 'task');
    }
    assert.equal(checkPlacement(tasks, opts({ pinnedBlocks }), [add('a', '2026-12-07T11:00:00Z')]).ok, true);
  });
  it('does not reveal the title of an event from another Space', () => {
    const busy = importantEventsToBusy([exam]).map((b) => ({ ...b, inScope: false }));
    const check = checkPlacement([task({ id: 'a' })], { ...opts(), busy }, [add('a', '2026-12-08T12:00:00Z')]);
    assert.equal(check.blockers[0].withTitle, '');
  });
  it('moves over an unfixed task, which is planned somewhere else', () => {
    const tasks = [task({ id: 'a' }), task({ id: 'b' })];
    const first = buildPlan(tasks, opts()).blocks[0];
    const other = first.taskId === 'a' ? 'b' : 'a';
    assert.equal(checkPlacement(tasks, opts(), [add(other, first.start)]).ok, true);
  });
  it('refuses before "Available from", and before the task it waits for', () => {
    const late = [task({ id: 'a', arrival_at: '2026-12-08T09:00:00Z' })];
    assert.deepEqual(types(checkPlacement(late, opts(), [add('a', '2026-12-07T09:00:00Z')])), ['pinned_before_available']);
    const tasks = [task({ id: 'first', estimated_minutes: 120 }), task({ id: 'then' })];
    const dependencies = [{ task_id: 'then', depends_on_task_id: 'first' }];
    const early = checkPlacement(tasks, opts({ dependencies }), [add('then', '2026-12-06T10:00:00Z')]);
    assert.deepEqual(types(early), ['pinned_before_prerequisite']);
    assert.equal(early.blockers[0].prerequisiteId, 'first');
    assert.equal(checkPlacement(tasks, opts({ dependencies }), [add('then', '2026-12-07T10:00:00Z')]).ok, true);
  });
  it('refuses moving a task past another fixed task that waits for it', () => {
    const tasks = [task({ id: 'first' }), task({ id: 'then' })];
    const o = opts({
      dependencies: [{ task_id: 'then', depends_on_task_id: 'first' }],
      pinnedBlocks: [{ id: 'p', task_id: 'then', starts_at: '2026-12-07T10:00:00Z', ends_at: '2026-12-07T11:00:00Z' }],
    });
    assert.deepEqual(types(checkPlacement(tasks, o, [add('first', '2026-12-07T14:00:00Z')])), ['pinned_before_prerequisite']);
  });
  it('refuses when the task it waits for has no estimate', () => {
    const tasks = [task({ id: 'first', estimated_minutes: 0 }), task({ id: 'then' })];
    const o = opts({ dependencies: [{ task_id: 'then', depends_on_task_id: 'first' }] });
    const check = checkPlacement(tasks, o, [add('then', '2026-12-07T14:00:00Z')]);
    assert.deepEqual(types(check), ['pinned_before_prerequisite']);
    assert.equal(check.blockers[0].finishAt, null);
  });
  it('allows, but mentions, a time outside working hours or after the deadline', () => {
    const tasks = [task({ id: 'a', deadline: '2026-12-07T12:00:00Z' })];
    const check = checkPlacement(tasks, opts(), [add('a', '2026-12-07T20:00:00Z')]);
    assert.equal(check.ok, true);
    const said = check.cautions.map((w) => w.type);
    assert.ok(said.includes('outside_hours') && said.includes('pinned_after_deadline'));
  });
  it('an older problem elsewhere does not block an unrelated move', () => {
    const tasks = [task({ id: 'a' }), task({ id: 'b' })];
    const o = opts({ events: [exam], pinnedBlocks: [{ id: 'old', task_id: 'b', starts_at: exam.starts_at, ends_at: '2026-12-08T13:00:00Z' }] });
    assert.equal(checkPlacement(tasks, o, [add('a', '2026-12-07T10:00:00Z')]).ok, true);
  });
});

describe('Swapping and replacing', () => {
  it('swaps equal lengths exactly and never overlaps different lengths', () => {
    const s = (start, minutes) => ({ start: `2026-12-07T${start}:00Z`, minutes });
    assert.deepEqual(swapTimes(s('09:00', 60), s('11:00', 60)), { a: Date.parse('2026-12-07T11:00:00Z'), b: Date.parse('2026-12-07T09:00:00Z') });
    for (const [x, y] of [[s('09:00', 30), s('09:30', 120)], [s('09:00', 120), s('11:00', 30)], [s('11:00', 30), s('09:00', 120)]]) {
      const r = swapTimes(x, y);
      assert.ok(r.a + x.minutes * MINUTE_MS <= r.b || r.b + y.minutes * MINUTE_MS <= r.a);
    }
  });
  it('replaces only as many earlier fixed times as needed', () => {
    const pins = [10, 12].map((h) => ({ id: `p${h}`, task_id: 'a', starts_at: `2026-12-07T${h}:00:00Z`, ends_at: `2026-12-07T${h + 1}:00:00Z` }));
    assert.deepEqual(pinsToReplace(pins, 'a', 60, 180, NOW), []);
    assert.deepEqual(pinsToReplace(pins, 'a', 60, 120, NOW), ['p10']);
    assert.deepEqual(pinsToReplace(pins, 'a', 120, 120, NOW), ['p10', 'p12']);
  });
  it('moving one session of a split task leaves the other where it was', () => {
    const tasks = [task({ id: 'a', estimated_minutes: 600 })];
    const before = buildPlan(tasks, opts());
    assert.equal(before.blocks.length, 2); // 8 hours Sunday, 2 hours Monday
    const baseline = createBaseline(before, tasks, NOW);
    const [first, second] = before.blocks;
    const moved = add('a', '2026-12-08T09:00:00Z', first.minutes);
    const next = relocateBaseline(baseline, [{ ...moved, from: first.start }]);
    const after = buildPlan(tasks, opts({
      pinnedBlocks: [{ id: 'p', task_id: 'a', starts_at: moved.start, ends_at: moved.end }],
      keepBlocks: baselineKeepBlocks(next, NOW),
    }));
    assert.deepEqual(after.blocks.map((b) => b.start), [second.start, moved.start]);
    assert.equal(diffBaseline(next, after, tasks, NOW).count, 0);
  });
});

describe('Time zones and clock changes', () => {
  it('typed times round-trip in the schedule time zone', () => {
    for (const zone of ['Africa/Cairo', 'Asia/Dubai', 'America/New_York']) {
      const ms = Date.parse('2026-07-15T09:45:00Z');
      assert.equal(fromZonedInput(toZonedInput(ms, zone), zone), ms);
    }
    assert.equal(fromZonedInput('', 'UTC'), null);
    assert.equal(fromZonedInput('2026-12-01', 'UTC'), null);
  });
  it('keeps 9 AM at 9 AM on the day clocks go forward in Cairo', () => {
    const av = { ...defaultAvailability('Africa/Cairo'), days: { 5: [{ start: '09:00', end: '10:00' }], 0: [], 1: [], 2: [], 3: [], 4: [], 6: [] } };
    const [slot] = buildFreeSlots(av, { fromMs: Date.parse('2026-04-23T20:00:00Z'), toMs: Date.parse('2026-04-25T00:00:00Z') });
    assert.equal(toZonedInput(slot.start, 'Africa/Cairo'), '2026-04-24T09:00');
  });
});

describe('Hundreds of random schedules', () => {
  it('accepted times never overlap, run past their event, or exceed the estimate', () => {
    let seed = 7;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const day0 = Date.parse('2026-12-06T00:00:00Z');
    const iso = (ms) => new Date(ms).toISOString();
    let accepted = 0;
    let refused = 0;
    for (let run = 0; run < 400; run += 1) {
      const tasks = Array.from({ length: 2 + rnd(6) }, (_, i) => task({
        id: `t${i}`,
        priority: 1 + rnd(5),
        estimated_minutes: 15 * (1 + rnd(24)),
        deadline: rnd(3) ? iso(day0 + (1 + rnd(8)) * 864e5) : null,
        arrival_at: rnd(4) ? null : iso(day0 + rnd(4) * 864e5),
      }));
      const events = [{ id: 'e', title: 'E', status: 'scheduled', starts_at: iso(day0 + (1 + rnd(5)) * 864e5 + (9 + rnd(8)) * 36e5), duration_minutes: 30 + rnd(120), prep_lead_minutes: rnd(2) ? 0 : 180 }];
      const cutoff = Date.parse(events[0].starts_at) - events[0].prep_lead_minutes * MINUTE_MS;
      const av = { ...AV, days: { ...AV.days, 1: rangesWithBreaks(540, 1020, [{ start: 720, end: 750 }, { start: 900, end: 930 }]) } };
      let options = opts({ availability: av, events, eventPrep: [{ event_id: 'e', task_id: 't0' }], dependencies: rnd(2) ? [{ task_id: 't1', depends_on_task_id: 't0' }] : [] });
      for (let step = 0; step < 5; step += 1) {
        const plan = buildPlan(tasks, options);
        if (!plan.blocks.length) break;
        const b = plan.blocks[rnd(plan.blocks.length)];
        const other = plan.blocks[rnd(plan.blocks.length)];
        let adds;
        let gone = b.pinId ? [b.pinId] : [];
        if (rnd(3) === 0 && other.taskId !== b.taskId) {
          const n = swapTimes(b, other);
          adds = [add(b.taskId, iso(n.a), b.minutes), add(other.taskId, iso(n.b), other.minutes)];
          if (other.pinId) gone = [...gone, other.pinId];
        } else adds = [add(b.taskId, iso(day0 + rnd(7) * 864e5 + (36 + rnd(40)) * 15 * MINUTE_MS), b.minutes)];
        if (adds.some((x) => Date.parse(x.start) < NOW)) continue;
        if (!checkPlacement(tasks, options, adds, gone).ok) { refused += 1; continue; }
        accepted += 1;
        options = { ...options, pinnedBlocks: [...options.pinnedBlocks.filter((p) => !gone.includes(p.id)), ...adds.map((x, i) => ({ id: `${run}-${step}-${i}`, task_id: x.taskId, starts_at: x.start, ends_at: x.end }))] };
        const next = buildPlan(tasks, options);
        for (const x of adds) assert.ok(next.blocks.some((y) => y.pinned && y.taskId === x.taskId && y.start === x.start && y.end === x.end), 'the chosen time is used exactly');
        for (let i = 1; i < next.blocks.length; i += 1) assert.ok(next.blocks[i].start >= next.blocks[i - 1].end, 'no overlap');
        for (const y of next.blocks) {
          if (y.taskId === 't0') assert.ok(Date.parse(y.end) <= cutoff, 'done before the event');
          assert.ok(Date.parse(y.end) <= Date.parse(events[0].starts_at) || Date.parse(y.start) >= Date.parse(events[0].starts_at) + events[0].duration_minutes * MINUTE_MS, 'never on the event');
        }
        for (const x of tasks) assert.ok(next.blocks.filter((y) => y.taskId === x.id).reduce((n, y) => n + y.minutes, 0) <= x.estimated_minutes, 'never more than the estimate');
      }
    }
    assert.ok(accepted > 200 && refused > 100, `${accepted}/${refused}`);
  });
});
