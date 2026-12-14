import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlan,
  buildFreeSlots,
  defaultAvailability,
  normalizeAvailability,
  importantEventsToBusy,
  calendarViewToBusy,
  zonedTimeToUtc,
  summarizePreparation,
} from '../src/lib/planning/index.js';

// Sunday 2026-12-06 08:00 UTC (a working day by default).
const NOW = Date.parse('2026-12-06T08:00:00Z');
const UTC_WEEK = defaultAvailability('UTC');
const at = (s) => Date.parse(s);
const task = (over) => ({ status: 'todo', priority: 3, estimated_minutes: 60, user_id: 'me', workspace_id: 'ws-1', ...over });
const ids = (plan, type) => plan.warnings.filter((w) => w.type === type).map((w) => w.taskId);
const result = (plan, id) => plan.tasks.find((t) => t.taskId === id);

describe('Availability', () => {
  it('defaults to Sunday–Thursday 09:00–17:00', () => {
    const a = normalizeAvailability(defaultAvailability('UTC'));
    for (const d of [0, 1, 2, 3, 4]) assert.deepEqual(a.days[d], [{ start: 540, end: 1020 }]);
    assert.deepEqual(a.days[5], []);
    assert.deepEqual(a.days[6], []);
  });

  it('builds free slots in the user time zone, removing breaks, time off and busy time', () => {
    const availability = {
      ...defaultAvailability('Africa/Cairo'),
      breaks: [{ start: '13:00', end: '13:30' }],
      unavailable: [{ start: '2026-12-06T13:00:00Z', end: '2026-12-06T15:00:00Z' }],
    };
    const slots = buildFreeSlots(availability, {
      fromMs: at('2026-12-06T00:00:00Z'),
      toMs: at('2026-12-07T00:00:00Z'),
      busy: [{ start: '2026-12-06T08:00:00Z', end: '2026-12-06T09:00:00Z' }],
    });
    // Cairo is UTC+2 in December: 09:00–17:00 local = 07:00–15:00 UTC; lunch 11:00–11:30 UTC.
    assert.deepEqual(
      slots.map((s) => `${new Date(s.start).toISOString().slice(11, 16)}-${new Date(s.end).toISOString().slice(11, 16)}`),
      ['07:00-08:00', '09:00-11:00', '11:30-13:00'],
    );
    assert.equal(zonedTimeToUtc(2026, 12, 6, 540, 'Africa/Cairo'), at('2026-12-06T07:00:00Z'));
  });

  it('normalizing twice keeps the same hours (already-normalized input is accepted)', () => {
    const once = normalizeAvailability(defaultAvailability('UTC'));
    assert.deepEqual(normalizeAvailability(once), once);
    const plan = buildPlan([task({ id: 'x', estimated_minutes: 30 })], { now: NOW, availability: once });
    assert.equal(plan.blocks.length, 1);
  });

  it('falls back safely on malformed settings', () => {
    const a = normalizeAvailability({ timeZone: 'Not/AZone', days: { 0: [{ start: '18:00', end: '09:00' }] }, breaks: 'x' });
    assert.notEqual(a.timeZone, 'Not/AZone');
    assert.deepEqual(a.days[0], []);
    assert.deepEqual(a.breaks, []);
  });
});

describe('Planning engine', () => {
  it('produces a proposal without mutating tasks', () => {
    const tasks = [task({ id: 'a', estimated_minutes: 90, deadline: '2026-12-20T00:00:00Z' })];
    const before = JSON.stringify(tasks);
    const plan = buildPlan(tasks, { now: NOW, availability: UTC_WEEK });
    assert.equal(JSON.stringify(tasks), before);
    assert.equal(result(plan, 'a').outcome, 'scheduled');
    assert.equal(plan.blocks[0].start, '2026-12-06T09:00:00.000Z');
    assert.equal(plan.blocks[0].minutes, 90);
  });

  it('schedules tasks with and without deadlines; in_progress uses remaining estimate', () => {
    const plan = buildPlan(
      [
        task({ id: 'no-deadline', estimated_minutes: 30 }),
        task({ id: 'ip', status: 'in_progress', estimated_minutes: 20, focus_seconds: 3600 }),
        task({ id: 'done', status: 'done' }),
        task({ id: 'gone', status: 'canceled' }),
      ],
      { now: NOW, availability: UTC_WEEK },
    );
    assert.equal(result(plan, 'no-deadline').outcome, 'scheduled');
    assert.equal(result(plan, 'ip').scheduledMinutes, 20);
    assert.equal(result(plan, 'done'), undefined);
    assert.equal(result(plan, 'gone'), undefined);
    assert.equal(plan.totals.plannedMinutes, 50);
  });

  it('never starts a task before arrival_at (Available From)', () => {
    const plan = buildPlan([task({ id: 'later', arrival_at: '2026-12-07T14:10:00Z' })], { now: NOW, availability: UTC_WEEK });
    assert.equal(plan.blocks[0].start, '2026-12-07T14:10:00.000Z');
  });

  it('orders by priority, then deadline, then shortest, then arrival', () => {
    const plan = buildPlan(
      [
        task({ id: 'p3', priority: 3, estimated_minutes: 30 }),
        task({ id: 'p1-long', priority: 1, estimated_minutes: 60 }),
        task({ id: 'p1-short', priority: 1, estimated_minutes: 30 }),
        task({ id: 'p1-due', priority: 1, estimated_minutes: 90, deadline: '2026-12-15T00:00:00Z' }),
      ],
      { now: NOW, availability: UTC_WEEK, agingDays: 0 },
    );
    assert.deepEqual([...new Set(plan.blocks.map((b) => b.taskId))], ['p1-due', 'p1-short', 'p1-long', 'p3']);
  });

  it('ages long-waiting tasks and boosts tasks due soon', () => {
    const plan = buildPlan(
      [
        task({ id: 'fresh-p2', priority: 2, arrival_at: '2026-12-06T07:00:00Z' }),
        task({ id: 'old-p4', priority: 4, arrival_at: '2026-11-25T08:00:00Z' }), // waited 11 days -> P1
        task({ id: 'due-p5', priority: 5, deadline: '2026-12-07T12:00:00Z' }), // within 48h -> P1
      ],
      { now: NOW, availability: UTC_WEEK },
    );
    assert.equal(result(plan, 'old-p4').effectivePriority, 1);
    assert.equal(result(plan, 'due-p5').effectivePriority, 1);
    assert.equal(plan.blocks[0].taskId, 'due-p5');
    assert.equal(plan.blocks.at(-1).taskId, 'fresh-p2');
  });

  it('splits work across days and skips non-working days', () => {
    // Thursday 2026-12-10 16:00 UTC: 60m left today, then Fri/Sat off, resume Sunday 09:00.
    const plan = buildPlan([task({ id: 'big', estimated_minutes: 120 })], {
      now: at('2026-12-10T16:00:00Z'),
      availability: UTC_WEEK,
    });
    assert.deepEqual(
      plan.blocks.map((b) => [b.start, b.minutes]),
      [['2026-12-10T16:00:00.000Z', 60], ['2026-12-13T09:00:00.000Z', 60]],
    );
  });

  it('respects important events and calendar busy time', () => {
    const busy = [
      ...importantEventsToBusy([
        { id: 'e1', starts_at: '2026-12-06T09:00:00Z', duration_minutes: 60, status: 'planned' },
        { id: 'e2', starts_at: '2026-12-06T10:00:00Z', duration_minutes: 600, status: 'cancelled' },
      ]),
      ...calendarViewToBusy({
        kind: 'google-calendar',
        events: [
          { id: 'g1', start: '2026-12-06T10:00:00Z', end: '2026-12-06T10:30:00Z', allDay: false },
          { id: 'g2', start: '2026-12-06', end: '2026-12-07', allDay: true },
        ],
      }).busy,
    ];
    const plan = buildPlan([task({ id: 'a', estimated_minutes: 30 })], {
      now: NOW,
      availability: UTC_WEEK,
      busy,
      calendar: { status: 'connected' },
    });
    assert.equal(plan.blocks[0].start, '2026-12-06T10:30:00.000Z');
    assert.deepEqual(ids(plan, 'calendar_unavailable'), []);
  });

  it('reports infeasible deadlines, risk and overdue tasks without changing them', () => {
    const tasks = [
      task({ id: 'impossible', estimated_minutes: 600, deadline: '2026-12-06T17:00:00Z' }),
      task({ id: 'squeezed', priority: 5, estimated_minutes: 60, deadline: '2026-12-08T10:00:00Z' }),
      task({ id: 'late', deadline: '2026-12-01T00:00:00Z' }),
    ];
    const plan = buildPlan(tasks, { now: NOW, availability: UTC_WEEK, urgentWindowHours: 0, horizonDays: 3 });
    assert.deepEqual(ids(plan, 'deadline_infeasible'), ['impossible']);
    assert.ok(ids(plan, 'overdue').includes('late'));
    assert.equal(tasks[0].deadline, '2026-12-06T17:00:00Z');
    const w = plan.warnings.find((x) => x.type === 'deadline_infeasible');
    assert.equal(w.availableMinutes, 480);
    assert.equal(w.neededMinutes, 600);
  });

  it('lists tasks without estimates and defers the running focus task', () => {
    const plan = buildPlan(
      [task({ id: 'noest', estimated_minutes: 0 }), task({ id: 'focus', status: 'in_progress' }), task({ id: 'ok' })],
      { now: NOW, availability: UTC_WEEK, unfinalizedFocusTaskId: 'focus' },
    );
    assert.equal(result(plan, 'noest').outcome, 'needs_estimate');
    assert.equal(result(plan, 'focus').outcome, 'deferred_focus');
    assert.deepEqual([...new Set(plan.blocks.map((b) => b.taskId))], ['ok']);
  });

  it('reports capacity shortfall instead of inventing time', () => {
    const plan = buildPlan([task({ id: 'huge', estimated_minutes: 100000 })], { now: NOW, availability: UTC_WEEK });
    assert.equal(result(plan, 'huge').outcome, 'partial');
    assert.deepEqual(ids(plan, 'insufficient_capacity'), ['huge']);
    assert.equal(plan.totals.plannedMinutes, plan.totals.freeMinutes);
  });

  it('plans only my tasks by default, and one space when asked', () => {
    const tasks = [
      task({ id: 'mine-1', workspace_id: 'ws-1' }),
      task({ id: 'mine-2', workspace_id: 'ws-2' }),
      task({ id: 'theirs', user_id: 'someone-else' }),
    ];
    const mine = buildPlan(tasks, { now: NOW, availability: UTC_WEEK, userId: 'me' });
    assert.deepEqual(mine.tasks.map((t) => t.taskId).sort(), ['mine-1', 'mine-2']);
    const all = buildPlan(tasks, { now: NOW, availability: UTC_WEEK, userId: 'me', includeOthers: true });
    assert.equal(all.tasks.length, 2);
    assert.deepEqual(all.teammateTasks.map((t) => t.taskId), ['theirs']);
    const space = buildPlan(tasks, { now: NOW, availability: UTC_WEEK, userId: 'me', workspaceId: 'ws-2' });
    assert.deepEqual(space.tasks.map((t) => t.taskId), ['mine-2']);
  });

  it('flags a missing or partial calendar instead of assuming free time', () => {
    const off = buildPlan([], { now: NOW, availability: UTC_WEEK });
    assert.equal(off.warnings[0].type, 'calendar_unavailable');
    const err = buildPlan([], { now: NOW, availability: UTC_WEEK, calendar: { status: 'error' } });
    assert.equal(err.warnings[0].status, 'error');
    const full = calendarViewToBusy({
      kind: 'google-calendar',
      events: Array.from({ length: 30 }, (_, i) => ({
        id: `e${i}`, start: `2026-12-07T${String(9 + (i % 8)).padStart(2, '0')}:00:00Z`, end: `2026-12-07T${String(9 + (i % 8)).padStart(2, '0')}:30:00Z`,
      })),
    });
    const partial = buildPlan([], { now: NOW, availability: UTC_WEEK, calendar: full });
    assert.equal(partial.warnings[0].type, 'calendar_partial');
    assert.equal(calendarViewToBusy(null).status, 'not_connected');
  });
});

describe('Re-planning against an accepted plan', async () => {
  const { createBaseline, diffBaseline, baselineKeepBlocks } = await import('../src/lib/planning/index.js');
  const DAY2 = at('2026-12-07T08:00:00Z'); // Monday morning, a day after NOW
  const base = [
    task({ id: 'a', priority: 3, estimated_minutes: 60 }),
    task({ id: 'b', priority: 3, estimated_minutes: 60, deadline: '2026-12-20T00:00:00Z' }),
  ];

  it('keeps accepted future blocks when an urgent task is added, and places only the new work', () => {
    const accepted = buildPlan(base, { now: NOW, availability: UTC_WEEK, agingDays: 0 });
    const baseline = createBaseline(accepted, base, NOW);
    const withNew = [...base, task({ id: 'new', priority: 1, estimated_minutes: 30 })];
    const replanned = buildPlan(withNew, { now: NOW, availability: UTC_WEEK, agingDays: 0, keepBlocks: baselineKeepBlocks(baseline, NOW) });
    const firstOf = (plan, id) => plan.blocks.find((b) => b.taskId === id).start;
    assert.equal(firstOf(replanned, 'a'), firstOf(accepted, 'a'));
    assert.equal(firstOf(replanned, 'b'), firstOf(accepted, 'b'));
    assert.equal(result(replanned, 'new').outcome, 'scheduled');
    const fresh = buildPlan(withNew, { now: NOW, availability: UTC_WEEK, agingDays: 0 });
    assert.equal(fresh.blocks[0].taskId, 'new'); // without the baseline everything would shift
    assert.equal(diffBaseline(baseline, replanned, withNew, NOW).added.join(), 'new');
  });

  it('detects a missed session and plans that work again', () => {
    const accepted = buildPlan(base, { now: NOW, availability: UTC_WEEK, agingDays: 0 });
    const baseline = createBaseline(accepted, base, NOW);
    // A day later nothing was worked on: both Sunday blocks were missed.
    const replanned = buildPlan(base, { now: DAY2, availability: UTC_WEEK, agingDays: 0, keepBlocks: baselineKeepBlocks(baseline, DAY2) });
    const diff = diffBaseline(baseline, replanned, base, DAY2);
    assert.deepEqual(diff.missed.map((m) => m.taskId).sort(), ['a', 'b']);
    assert.equal(replanned.totals.plannedMinutes, 120); // work is re-planned, never dropped
    assert.ok(replanned.blocks.every((b) => at(b.start) >= DAY2));
  });

  it('does not call a session missed when focus time was recorded, and treats lower estimate + focus as progress', () => {
    const accepted = buildPlan(base, { now: NOW, availability: UTC_WEEK, agingDays: 0 });
    const baseline = createBaseline(accepted, base, NOW);
    const worked = [
      task({ id: 'a', priority: 3, estimated_minutes: 20, focus_seconds: 2400 }),
      task({ id: 'b', priority: 3, estimated_minutes: 60, deadline: '2026-12-21T00:00:00Z' }),
    ];
    const replanned = buildPlan(worked, { now: DAY2, availability: UTC_WEEK, keepBlocks: baselineKeepBlocks(baseline, DAY2) });
    const diff = diffBaseline(baseline, replanned, worked, DAY2);
    assert.deepEqual(diff.missed.map((m) => m.taskId), ['b']);
    assert.deepEqual(diff.edited, [{ taskId: 'b', fields: ['deadline'] }]);
  });

  it('reports finished tasks and drops their kept blocks', () => {
    const accepted = buildPlan(base, { now: NOW, availability: UTC_WEEK, agingDays: 0 });
    const baseline = createBaseline(accepted, base, NOW);
    const done = [task({ id: 'a', status: 'done', estimated_minutes: 60 }), base[1]];
    const replanned = buildPlan(done, { now: NOW, availability: UTC_WEEK, keepBlocks: baselineKeepBlocks(baseline, NOW) });
    const diff = diffBaseline(baseline, replanned, done, NOW);
    assert.deepEqual(diff.finished, ['a']);
    assert.equal(replanned.blocks.some((b) => b.taskId === 'a'), false);
    assert.equal(diff.missed.length, 0);
  });

  it('never keeps a block that now collides with busy time; only the affected task moves', () => {
    const accepted = buildPlan(base, { now: NOW, availability: UTC_WEEK, agingDays: 0 });
    const baseline = createBaseline(accepted, base, NOW);
    const first = accepted.blocks[0];
    const busy = [{ start: first.start, end: first.end }];
    const replanned = buildPlan(base, { now: NOW, availability: UTC_WEEK, agingDays: 0, busy, keepBlocks: baselineKeepBlocks(baseline, NOW) });
    assert.equal(replanned.blocks.some((b) => b.start === first.start), false);
    assert.equal(replanned.totals.plannedMinutes, 120);
    // b (planned first) hit the new busy time and moved; a kept its slot.
    const diff = diffBaseline(baseline, replanned, base, NOW);
    assert.equal(first.taskId, 'b');
    assert.deepEqual(diff.moved.map((m) => m.taskId), ['b']);
    assert.equal(replanned.blocks.find((b) => b.taskId === 'a').start, accepted.blocks.find((b) => b.taskId === 'a').start);
  });

  it('never keeps a block before an edited Available From', () => {
    const accepted = buildPlan(base, { now: NOW, availability: UTC_WEEK, agingDays: 0 });
    const baseline = createBaseline(accepted, base, NOW);
    const later = [base[0], { ...base[1], arrival_at: '2026-12-08T09:00:00Z' }];
    const replanned = buildPlan(later, { now: NOW, availability: UTC_WEEK, agingDays: 0, keepBlocks: baselineKeepBlocks(baseline, NOW) });
    assert.ok(replanned.blocks.filter((b) => b.taskId === 'b').every((b) => at(b.start) >= at('2026-12-08T09:00:00Z')));
    assert.deepEqual(diffBaseline(baseline, replanned, later, NOW).edited, [{ taskId: 'b', fields: ['arrival_at'] }]);
  });
});

describe('Dependencies and pinned blocks', () => {
  it('a task waiting for another starts only after it is planned to finish', () => {
    const tasks = [
      task({ id: 'report', priority: 1, estimated_minutes: 60 }),
      task({ id: 'data', priority: 4, estimated_minutes: 90 }),
    ];
    const plan = buildPlan(tasks, {
      now: NOW, availability: UTC_WEEK, agingDays: 0,
      dependencies: [{ task_id: 'report', depends_on_task_id: 'data' }],
    });
    assert.equal(result(plan, 'data').finishAt, '2026-12-06T10:30:00.000Z');
    assert.equal(result(plan, 'report').blocks[0].start, '2026-12-06T10:30:00.000Z');
    assert.deepEqual(result(plan, 'report').waitsFor, ['data']);
  });

  it('a finished prerequisite no longer blocks; an unplannable one does', () => {
    const done = buildPlan(
      [task({ id: 'b', estimated_minutes: 30 }), task({ id: 'a', status: 'done' })],
      { now: NOW, availability: UTC_WEEK, dependencies: [{ task_id: 'b', depends_on_task_id: 'a' }] },
    );
    assert.equal(result(done, 'b').outcome, 'scheduled');

    const blocked = buildPlan(
      [task({ id: 'b', estimated_minutes: 30 }), task({ id: 'a', estimated_minutes: 0 }), task({ id: 'other', user_id: 'someone', estimated_minutes: 30 })],
      {
        now: NOW, availability: UTC_WEEK, userId: 'me',
        dependencies: [{ task_id: 'b', depends_on_task_id: 'a' }, { task_id: 'b', depends_on_task_id: 'other' }],
      },
    );
    assert.equal(result(blocked, 'b').outcome, 'blocked');
    assert.deepEqual(result(blocked, 'b').blockedBy.sort(), ['a', 'other']);
    assert.deepEqual(ids(blocked, 'blocked_by_prerequisite'), ['b', 'b']);
    assert.equal(blocked.blocks.length, 0);
  });

  it('chains of dependencies run in order and loops are reported, not crashed on', () => {
    const plan = buildPlan(
      [task({ id: 'c', priority: 1, estimated_minutes: 30 }), task({ id: 'b', priority: 2, estimated_minutes: 30 }), task({ id: 'a', priority: 5, estimated_minutes: 30 })],
      { now: NOW, availability: UTC_WEEK, agingDays: 0, dependencies: [{ task_id: 'c', depends_on_task_id: 'b' }, { task_id: 'b', depends_on_task_id: 'a' }] },
    );
    assert.deepEqual(plan.blocks.map((b) => b.taskId), ['a', 'b', 'c']);
    const loop = buildPlan(
      [task({ id: 'x' }), task({ id: 'y' })],
      { now: NOW, availability: UTC_WEEK, dependencies: [{ task_id: 'x', depends_on_task_id: 'y' }, { task_id: 'y', depends_on_task_id: 'x' }] },
    );
    assert.deepEqual(ids(loop, 'dependency_cycle').sort(), ['x', 'y']);
  });

  it('pinned time is used exactly, counts toward the estimate, and nobody else gets it', () => {
    const plan = buildPlan(
      [task({ id: 'pinned', priority: 5, estimated_minutes: 90 }), task({ id: 'urgent', priority: 1, estimated_minutes: 60 })],
      {
        now: NOW, availability: UTC_WEEK, agingDays: 0,
        pinnedBlocks: [{ id: 'p1', task_id: 'pinned', starts_at: '2026-12-06T09:00:00Z', ends_at: '2026-12-06T10:00:00Z' }],
      },
    );
    const pinned = result(plan, 'pinned');
    assert.equal(pinned.blocks[0].start, '2026-12-06T09:00:00.000Z');
    assert.equal(pinned.blocks[0].pinned, true);
    assert.equal(pinned.scheduledMinutes, 90); // 60 pinned + 30 planned
    assert.equal(result(plan, 'urgent').blocks[0].start, '2026-12-06T10:00:00.000Z');
    assert.equal(plan.totals.pinnedMinutes, 60);
  });

  it('pins outside working hours are kept but conflicts and late pins are reported', () => {
    const plan = buildPlan([task({ id: 't', estimated_minutes: 60, deadline: '2026-12-06T12:00:00Z' })], {
      now: NOW, availability: UTC_WEEK,
      busy: [{ start: '2026-12-06T19:00:00Z', end: '2026-12-06T19:30:00Z' }],
      pinnedBlocks: [{ id: 'p', task_id: 't', starts_at: '2026-12-06T19:00:00Z', ends_at: '2026-12-06T20:00:00Z' }],
    });
    assert.equal(plan.blocks[0].start, '2026-12-06T19:00:00.000Z');
    assert.deepEqual(ids(plan, 'pinned_conflict'), ['t']);
    assert.deepEqual(ids(plan, 'pinned_after_deadline'), ['t']);
  });

  it('a pin placed before its prerequisite finishes is reported', () => {
    const plan = buildPlan(
      [task({ id: 'first', estimated_minutes: 120 }), task({ id: 'second', estimated_minutes: 30 })],
      {
        now: NOW, availability: UTC_WEEK,
        dependencies: [{ task_id: 'second', depends_on_task_id: 'first' }],
        pinnedBlocks: [{ id: 'p', task_id: 'second', starts_at: '2026-12-06T09:00:00Z', ends_at: '2026-12-06T09:30:00Z' }],
      },
    );
    assert.deepEqual(ids(plan, 'pinned_before_prerequisite'), ['second']);
  });
});

describe('Important Event preparation', () => {
  const exam = (over = {}) => ({ id: 'ev', title: 'Exam', status: 'scheduled', starts_at: '2026-12-07T12:00:00Z', duration_minutes: 60, ...over });
  const prepPlan = (tasks, event, extra = {}) =>
    buildPlan(tasks, {
      now: NOW, availability: UTC_WEEK, events: [event], busy: importantEventsToBusy([event]),
      eventPrep: tasks.filter((t) => t.prep !== false).map((t) => ({ task_id: t.id, event_id: event.id })), ...extra,
    });

  it('schedules preparation before the event and never after it', () => {
    const plan = prepPlan(
      [task({ id: 'p1', estimated_minutes: 120 }), task({ id: 'p2', estimated_minutes: 180 }), task({ id: 'n1', priority: 1, estimated_minutes: 300, prep: false })],
      exam(),
    );
    for (const b of plan.blocks.filter((x) => x.taskId.startsWith('p'))) assert.ok(at(b.end) <= at('2026-12-07T12:00:00Z'), b.end);
    assert.equal(result(plan, 'p1').outcome, 'scheduled');
    assert.equal(result(plan, 'p2').outcome, 'scheduled');
    assert.equal(result(plan, 'p1').prepEventId, 'ev');
    assert.ok(!plan.blocks.some((b) => at(b.start) < at('2026-12-07T13:00:00Z') && at(b.end) > at('2026-12-07T12:00:00Z')), 'nothing over the event');
  });

  it('reports preparation that cannot fit and keeps the rest unscheduled', () => {
    const plan = prepPlan([task({ id: 'p', estimated_minutes: 300 })], exam({ starts_at: '2026-12-06T12:00:00Z' }));
    assert.equal(result(plan, 'p').scheduledMinutes, 180);
    assert.equal(result(plan, 'p').outcome, 'partial');
    const w = plan.warnings.find((x) => x.type === 'prep_at_risk');
    assert.equal(w.eventId, 'ev');
    assert.equal(w.unscheduledMinutes, 120);
    assert.ok(plan.blocks.every((b) => at(b.end) <= at('2026-12-06T12:00:00Z')));
  });

  it('respects the preparation lead time and recalculates when the event moves', () => {
    const lead = prepPlan([task({ id: 'p', estimated_minutes: 240 })], exam({ prep_lead_minutes: 1440 }));
    assert.equal(result(lead, 'p').scheduledMinutes, 180); // cut-off Sun 12:00
    const moved = prepPlan([task({ id: 'p', estimated_minutes: 240 })], exam({ starts_at: '2026-12-09T12:00:00Z', prep_lead_minutes: 1440 }));
    assert.equal(result(moved, 'p').outcome, 'scheduled');
    assert.ok(!moved.warnings.some((w) => w.type === 'prep_at_risk'));
  });

  it('a cancelled event no longer limits its preparation tasks', () => {
    const plan = prepPlan([task({ id: 'p', estimated_minutes: 300 })], exam({ starts_at: '2026-12-06T12:00:00Z', status: 'cancelled' }));
    assert.equal(result(plan, 'p').outcome, 'scheduled');
    assert.equal(result(plan, 'p').prepEventId, null);
  });

  it('summarises progress from finished work and remaining estimates', () => {
    const tasks = [
      task({ id: 'a', status: 'done', original_estimated_minutes: 120, estimated_minutes: 0 }),
      task({ id: 'b', status: 'in_progress', original_estimated_minutes: 180, estimated_minutes: 60 }),
      task({ id: 'c', estimated_minutes: 0 }),
      task({ id: 'x', status: 'cancelled', estimated_minutes: 50 }),
    ];
    const plan = prepPlan(tasks, exam());
    const s = summarizePreparation(exam(), tasks, ['a', 'b', 'c', 'x'], plan, NOW);
    assert.equal(s.doneCount, 1);
    assert.equal(s.openCount, 2);
    assert.equal(s.remainingMinutes, 60);
    assert.equal(Math.round(s.progress * 100), 80);
    assert.equal(s.needsEstimate, 1);
    assert.equal(s.state, 'at_risk');
    const ready = summarizePreparation(exam(), [task({ id: 'a', status: 'done', original_estimated_minutes: 60 })], ['a'], null, NOW);
    assert.equal(ready.state, 'ready');
    assert.equal(ready.progress, 1);
  });
});

describe('Scheduling styles', () => {
  const order = (plan) => [...new Set(plan.blocks.map((b) => b.taskId))];
  it('deadline-first and priority-first give different orders', () => {
    const tasks = [task({ id: 'important', priority: 1 }), task({ id: 'due-soon', priority: 5, deadline: '2026-12-10T17:00:00Z' })];
    assert.deepEqual(order(buildPlan(tasks, { now: NOW, availability: UTC_WEEK, style: 'balanced' })), ['important', 'due-soon']);
    assert.deepEqual(order(buildPlan(tasks, { now: NOW, availability: UTC_WEEK, style: 'deadline' })), ['due-soon', 'important']);
  });

  it('priority-first ignores waiting-time boosts', () => {
    const tasks = [task({ id: 'old', priority: 4, arrival_at: '2026-11-27T08:00:00Z' }), task({ id: 'high', priority: 2 })];
    assert.deepEqual(order(buildPlan(tasks, { now: NOW, availability: UTC_WEEK, style: 'balanced' })), ['old', 'high']);
    assert.deepEqual(order(buildPlan(tasks, { now: NOW, availability: UTC_WEEK, style: 'priority' })), ['high', 'old']);
  });

  it('spread-out limits one task per day but never makes it late', () => {
    const big = [task({ id: 'big', estimated_minutes: 300 })];
    const spread = buildPlan(big, { now: NOW, availability: UTC_WEEK, style: 'spread' });
    assert.deepEqual(spread.blocks.map((b) => [b.start.slice(0, 16), b.minutes]), [['2026-12-06T09:00', 120], ['2026-12-07T09:00', 120], ['2026-12-08T09:00', 60]]);
    const balanced = buildPlan(big, { now: NOW, availability: UTC_WEEK });
    assert.deepEqual(balanced.blocks.map((b) => b.minutes), [300]);
    const due = buildPlan([task({ id: 'big', estimated_minutes: 300, deadline: '2026-12-06T17:00:00Z' })], { now: NOW, availability: UTC_WEEK, style: 'spread' });
    assert.equal(result(due, 'big').finishAt, '2026-12-06T14:00:00.000Z');
    assert.equal(due.style, 'spread');
  });
});
