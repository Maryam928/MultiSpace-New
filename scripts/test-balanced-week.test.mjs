// The balanced week: sessions, time kept free, urgent work, and what must never move.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BALANCES, TASK_SESSIONS, baselineKeepBlocks, buildFreeSlots, buildPlan, createBaseline, diffBaseline, importantEventsToBusy } from '../src/lib/planning/index.js';
import { readPlanPreferences, readPlanSessions, savePlanPreferences } from '../src/features/scheduler/planPreferences.js';

const at = (s) => Date.parse(`${s.replace(' ', 'T')}:00+02:00`); // Cairo, December
const iso = (s) => new Date(at(s)).toISOString();
const NOW = at('2026-12-20 09:00'); // Sunday
const hours = (start, end, off = [5]) => ({
  timeZone: 'Africa/Cairo', breaks: [], unavailable: [],
  days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, off.includes(d) ? [] : [{ start, end }]])),
});
const WEEK = hours('09:00', '17:00');
const task = (id, minutes, priority = 3, due = null, over = {}) => ({
  id, title: id, status: 'todo', priority, estimated_minutes: minutes, arrival_at: iso('2026-12-20 08:00'), deadline: due ? iso(due) : null, ...over,
});
const plan = (tasks, over = {}) => {
  const out = buildPlan(tasks, { now: NOW, availability: WEEK, sessionMinutes: 60, reservePercent: 20, ...over });
  sound(out, tasks, over);
  return out;
};
const dayOf = (x) => new Date(Date.parse(x) + 2 * 36e5).toISOString().slice(0, 10);
const perDay = (p, id = null) => p.blocks.filter((b) => !id || b.taskId === id).reduce((out, b) => ({ ...out, [dayOf(b.start)]: (out[dayOf(b.start)] || 0) + b.minutes }), {});
const of = (p, id) => p.blocks.filter((b) => b.taskId === id);
const onTime = (p, t) => assert.ok(Date.parse(p.tasks.find((r) => r.taskId === t.id).finishAt) <= Date.parse(t.deadline), `${t.id} is late`);
/** True of every plan: nothing overlaps, and no task gets more or less than it needs. */
function sound(p, tasks, over) {
  const blocks = [...p.blocks].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  for (let i = 1; i < blocks.length; i += 1) assert.ok(Date.parse(blocks[i].start) >= Date.parse(blocks[i - 1].end), 'two sessions overlap');
  for (const b of blocks) for (const e of over.busy || []) assert.ok(b.pinned || Date.parse(b.end) <= e.start || Date.parse(b.start) >= e.end, 'on an event');
  for (const r of p.tasks) {
    if (r.outcome !== 'scheduled') continue;
    const placed = r.blocks.reduce((sum, b) => sum + b.minutes, 0);
    const need = tasks.find((t) => t.id === r.taskId).estimated_minutes;
    assert.ok(placed <= need && need - placed < 15, `${r.taskId}: ${placed} of ${need}`);
  }
}

/** Every combination of the two choices. */
const WAYS = TASK_SESSIONS.flatMap((taskSessions) => BALANCES.map((balance) => ({ taskSessions, balance })));
const TEN = [
  task('report', 300, 1, '2026-12-24 17:00'), task('slides', 120, 2, '2026-12-22 12:00'), task('form', 45, 3, '2026-12-21 12:00'),
  task('reading', 240, 3), task('notes', 180, 4), task('review', 90, 2), task('email', 30, 5),
  task('project', 360, 3, '2026-12-26 17:00'), task('call', 60, 1), task('lab', 150, 4, '2026-12-23 17:00'),
];

describe('Ten tasks over a week', () => {
  it('spreads them evenly, on time, and never fills a day', () => {
    const p = plan(TEN);
    const days = Object.values(perDay(p));
    assert.equal(p.totals.tasksPlanned, 10);
    assert.equal(days.length, 6, 'every working day is used');
    assert.ok(Math.max(...days) <= 384, 'a fifth of each day stays free');
    const [first, ...rest] = days;
    assert.ok(first <= Math.max(...rest), 'the first day is not the fullest');
    TEN.filter((t) => t.deadline).forEach((t) => onTime(p, t));
    assert.ok(!p.warnings.length, JSON.stringify(p.warnings));
  });
  it('a task with time to spare leaves the early days to the ones due sooner', () => {
    const minutes = [300, 120, 45, 240, 180, 90, 30, 360, 60, 150];
    const p = plan(minutes.map((m, i) => task(`t${i}`, m, 3, i % 2 ? '2026-12-24 17:00' : '2026-12-26 17:00')), { availability: hours('09:00', '17:00', []) });
    const days = Object.values(perDay(p));
    assert.equal(days.length, 7);
    assert.ok(Math.max(...days) - Math.min(...days) <= 120, days.join(' ')); // two sessions
  });
  it('puts important work early and keeps sessions short', () => {
    const p = plan(TEN);
    assert.equal(dayOf(of(p, 'call')[0].start), '2026-12-20');
    assert.ok(of(p, 'email')[0].start > of(p, 'report')[0].start);
    assert.ok(p.blocks.every((b) => b.minutes < 60 + 15));
  });
  it('every way of working plans all ten on time', () => {
    for (const way of WAYS) {
      const p = plan(TEN, way);
      assert.equal(p.totals.tasksPlanned, 10, JSON.stringify(way));
      TEN.filter((t) => t.deadline).forEach((t) => onTime(p, t));
    }
  });
  it('gives the same plan for the same input', () => {
    assert.deepEqual(plan(TEN).blocks, plan([...TEN].reverse()).blocks);
  });
});

describe('Sessions', () => {
  it('a 5-hour task becomes an hour a day, even when today has room', () => {
    assert.deepEqual(Object.values(perDay(plan([task('a', 300)]))), [60, 60, 60, 60, 60]);
  });
  it('uses the length the person chose, and no tiny last session', () => {
    assert.deepEqual(plan([task('a', 270)], { sessionMinutes: 90 }).blocks.map((b) => b.minutes), [90, 90, 90]);
    assert.deepEqual(plan([task('a', 70)]).blocks.map((b) => b.minutes), [70]);
  });
  it('equally important tasks take turns', () => {
    const first = plan([task('a', 180), task('b', 180)]).blocks.slice(0, 2).map((b) => b.taskId);
    assert.deepEqual(first, ['a', 'b']);
  });
  it('a session that started minutes ago does not leave a one-minute session', () => {
    const tasks = [task('a', 60), task('b', 60)];
    const keepBlocks = [{ taskId: 'a', start: iso('2026-12-20 09:00'), end: iso('2026-12-20 10:00') }, { taskId: 'b', start: iso('2026-12-20 10:00'), end: iso('2026-12-20 11:00') }];
    const p = plan(tasks, { keepBlocks, now: NOW + 6e4 });
    assert.deepEqual(p.blocks.map((b) => [b.taskId, b.minutes]), [['a', 59], ['b', 60]]);
    // Once a real part was missed, it is planned again.
    assert.equal(of(plan(tasks, { keepBlocks, now: NOW + 20 * 6e4 }), 'a').length, 2);
  });
});

describe('One session a day before a second one', () => {
  const FIVE = task('a', 300, 3, '2026-12-24 17:00'); // five sessions, Sunday to Thursday
  const day = (start, end) => [{ start, end }];
  const week = (days) => ({ ...WEEK, days: { ...WEEK.days, ...days } });
  const each = (over, t = FIVE) => {
    const p = plan([t], over);
    if (t.deadline) onTime(p, t);
    return Object.entries(perDay(p, 'a')).map(([d, m]) => `${d.slice(8)}:${m}`).join(' ');
  };
  it('a long day gets no more than the others', () => {
    assert.equal(each({ availability: week({ 0: day('00:00', '24:00') }) }), '20:60 21:60 22:60 23:60 24:60');
  });
  it('a short day gets its session too, unless it cannot hold one', () => {
    assert.equal(each({ availability: week({ 0: day('00:00', '24:00'), 2: day('09:00', '10:30') }) }), '20:60 21:60 22:60 23:60 24:60');
    assert.equal(each({ availability: week({ 2: day('09:00', '09:45') }) }), '20:120 21:60 23:60 24:60');
  });
  it('the evening that is left of today counts as a day', () => {
    const availability = week({ 6: day('00:00', '24:00'), 0: day('00:00', '23:59'), 5: day('09:00', '17:00') });
    const p = plan([task('a', 300, 1, '2026-12-25 02:30', { arrival_at: iso('2026-12-10 08:00') })], { availability, now: at('2026-12-19 21:02') });
    assert.deepEqual(Object.values(perDay(p)), [60, 60, 60, 60, 60]);
    assert.equal(dayOf(p.blocks[0].start), '2026-12-19');
  });
  it('days off and full days are skipped, and their work shared by the others', () => {
    assert.equal(each({ availability: week({ 2: [] }) }), '20:120 21:60 23:60 24:60');
    assert.equal(each({ busy: [{ start: at('2026-12-22 09:00'), end: at('2026-12-22 17:00'), id: 'g', source: 'other_space' }] }), '20:120 21:60 23:60 24:60');
  });
  it('a close deadline takes several sessions a day', () => {
    assert.equal(each({}, { ...FIVE, deadline: iso('2026-12-21 17:00') }), '20:180 21:120');
    assert.equal(each({}, { ...FIVE, deadline: iso('2026-12-20 17:00') }), '20:300');
  });
  it('a day with a fixed or accepted session of the task has its one', () => {
    const pin = { id: 'p', task_id: 'a', starts_at: iso('2026-12-21 14:00'), ends_at: iso('2026-12-21 15:00') };
    assert.equal(each({ pinnedBlocks: [pin] }), '20:60 21:60 22:60 23:60 24:60');
    const keepBlocks = [{ taskId: 'a', start: iso('2026-12-22 10:00'), end: iso('2026-12-22 11:00') }];
    assert.equal(each({ keepBlocks }), '20:60 21:60 22:60 23:60 24:60');
  });
  it('days stay even when many tasks share the week', () => {
    const days = Object.values(perDay(plan(TEN)));
    assert.ok(Math.max(...days) - Math.min(...days) <= 120, days.join(' ')); // two sessions
  });
});

describe('Time kept free', () => {
  it('only work that would be late uses it', () => {
    const p = plan([task('urgent', 450, 1, '2026-12-20 17:00'), task('other', 60)]);
    assert.equal(perDay(p, 'urgent')['2026-12-20'], 450);
    assert.notEqual(dayOf(of(p, 'other')[0].start), '2026-12-20');
  });
  it('can be turned off', () => {
    const many = Array.from({ length: 50 }, (_, i) => task(`t${i}`, 60));
    assert.equal(Math.max(...Object.values(perDay(plan(many)))), 360);
    assert.equal(Math.max(...Object.values(perDay(plan(many, { reservePercent: 0 })))), 480);
  });
});

describe('Deadlines', () => {
  it('a big important task never makes a feasible one late', () => {
    const due = task('due', 300, 3, '2026-12-24 17:00');
    onTime(plan([task('big', 600, 1), due], { availability: hours('09:00', '10:30') }), due);
  });
  it('an overdue task does not make the next one late', () => {
    const soon = task('soon', 30, 3, '2026-12-20 16:00');
    onTime(plan([task('over', 480, 1, '2026-12-19 12:00'), soon]), soon);
  });
  it('a task that cannot make it does not drag another down', () => {
    const small = task('small', 30, 5, '2026-12-21 16:00');
    const p = plan([task('huge', 1500, 1, '2026-12-21 17:00'), small]);
    onTime(p, small);
    assert.ok(p.warnings.some((w) => w.type === 'deadline_infeasible' && w.taskId === 'huge'));
  });
  it('when only one of two fits, the more important one does', () => {
    const p = plan([task('a', 300, 4, '2026-12-20 16:00'), task('b', 300, 1, '2026-12-20 17:00')]);
    onTime(p, { id: 'b', deadline: iso('2026-12-20 17:00') });
  });
  it('a task others wait for is done in time for them', () => {
    const urgent = task('urgent', 120, 1, '2026-12-21 17:00');
    const p = plan([task('before', 180, 5), urgent, task('other', 900, 2)], { dependencies: [{ task_id: 'urgent', depends_on_task_id: 'before' }] });
    onTime(p, urgent);
    assert.ok(of(p, 'urgent')[0].start >= of(p, 'before').at(-1).end);
  });
  it('event preparation fits before the event', () => {
    const event = { id: 'exam', title: 'Exam', starts_at: iso('2026-12-23 09:30'), duration_minutes: 60, status: 'scheduled' };
    const p = plan([task('prep', 60, 5), task('big', 1500, 1)], { events: [event], eventPrep: [{ event_id: 'exam', task_id: 'prep' }], busy: importantEventsToBusy([event]) });
    assert.ok(of(p, 'prep')[0].end <= event.starts_at);
  });
});

describe('Urgent work and the accepted plan', () => {
  const low = [task('low', 1920, 5)];
  const accepted = createBaseline(plan(low, { sessionMinutes: 480, reservePercent: 0, balance: 'early' }), low, NOW);
  const keepBlocks = baselineKeepBlocks(accepted, NOW);
  it('takes only the time it needs, and says from whom', () => {
    const urgent = task('urgent', 60, 1, '2026-12-20 17:00');
    for (const way of WAYS) {
      const p = plan([...low, urgent], { keepBlocks, ...way });
      onTime(p, urgent);
      assert.deepEqual(p.rearranged, ['low']);
      assert.equal(p.blocks.filter((b) => b.kept).length, keepBlocks.length - 1, 'the other days stay as accepted');
    }
  });
  it('never moves a fixed time', () => {
    const pin = { id: 'p', task_id: 'low', starts_at: iso('2026-12-20 12:00'), ends_at: iso('2026-12-20 14:00') };
    const urgent = task('urgent', 180, 1, '2026-12-20 17:00');
    const p = plan([...low, urgent], { keepBlocks, pinnedBlocks: [pin] });
    onTime(p, urgent);
    assert.deepEqual(p.blocks.filter((b) => b.pinned).map((b) => [b.start, b.end]), [[pin.starts_at, pin.ends_at]]);
  });
  it('leaves the accepted plan alone when nothing is urgent', () => {
    const p = plan([...low, task('new', 60, 1)], { keepBlocks });
    assert.deepEqual(p.rearranged, []);
    assert.equal(p.blocks.filter((b) => b.kept).length, keepBlocks.length);
  });
  it('a late session that was given up does not come back when the deadline passes', () => {
    const t = [task('a', 120, 3, '2026-12-20 12:00')];
    const base = { version: 1, acceptedAt: iso('2026-12-20 08:00'), blocks: [{ taskId: 'a', start: iso('2026-12-20 15:00'), end: iso('2026-12-20 17:00'), minutes: 120 }], tasks: { a: { status: 'todo', estimated_minutes: 120, focus_seconds: 0, deadline: iso('2026-12-20 12:00'), arrival_at: null } } };
    const now = at('2026-12-20 12:01');
    assert.deepEqual(baselineKeepBlocks(base, now), []);
    assert.equal(plan(t, { now, keepBlocks: baselineKeepBlocks(base, now) }).blocks[0].start, new Date(now).toISOString());
  });
  it('the task in a running focus session keeps its time', () => {
    const tasks = [task('a', 120, 1), task('b', 60)];
    const base = createBaseline(plan(tasks), tasks, NOW);
    const p = plan(tasks, { unfinalizedFocusTaskId: 'a', keepBlocks: baselineKeepBlocks(base, NOW) });
    const own = base.blocks.filter((b) => b.taskId === 'a');
    for (const b of p.blocks) assert.ok(own.every((x) => b.end <= x.start || b.start >= x.end));
    assert.equal(diffBaseline(base, p, tasks, NOW, 'a').count, 0);
  });
});

describe('Audit: what used to go wrong', () => {
  const work = (focus) => [task('a', 180, 3, null, { focus_seconds: focus * 60 })];
  const base = createBaseline(plan(work(0), { sessionMinutes: 60 }), work(0), NOW); // Sun, Mon, Tue at 9
  const missed = (focus, when, ...rest) => {
    const now = at(when);
    return diffBaseline(base, plan(work(focus), { now }), work(focus), now, ...rest).missed.map((m) => dayOf(m.start));
  };
  it('working on one session does not hide the others that were skipped', () => {
    assert.deepEqual(missed(0, '2026-12-22 11:00'), ['2026-12-20', '2026-12-21', '2026-12-22']);
    assert.deepEqual(missed(60, '2026-12-22 11:00'), ['2026-12-21', '2026-12-22']);
    assert.deepEqual(missed(180, '2026-12-22 11:00'), []);
  });
  it('a running session is not missed; a paused one counts what it saved', () => {
    assert.deepEqual(missed(0, '2026-12-20 10:10', 'a', true), []);
    assert.deepEqual(missed(20, '2026-12-20 10:10', 'a', false), []);
    assert.deepEqual(missed(0, '2026-12-20 10:10', 'a', false), ['2026-12-20']);
  });
  it('only a running focus session takes the time from now', () => {
    const tasks = [task('a', 60), task('b', 60)];
    assert.ok(of(plan(tasks, { unfinalizedFocusTaskId: 'a' }), 'b')[0].start >= iso('2026-12-20 10:00'));
    assert.equal(of(plan(tasks, { unfinalizedFocusTaskId: 'a', focusRunning: false }), 'b')[0].start, iso('2026-12-20 09:00'));
  });

  it('accepting a plan changes nothing, with tasks that wait for others too', () => {
    const dependencies = [{ task_id: 'email', depends_on_task_id: 'reading' }, { task_id: 'notes', depends_on_task_id: 'email' }, { task_id: 'project', depends_on_task_id: 'slides' }];
    const p = plan(TEN, { dependencies });
    const again = plan(TEN, { dependencies, keepBlocks: baselineKeepBlocks(createBaseline(p, TEN, NOW), NOW) });
    assert.deepEqual(again.blocks.map((b) => [b.taskId, b.start, b.end]), p.blocks.map((b) => [b.taskId, b.start, b.end]));
  });
  it('a waiting task leaves its accepted time when the one before it moves past it', () => {
    const tasks = [task('first', 60), task('second', 60)];
    const dependencies = [{ task_id: 'second', depends_on_task_id: 'first' }];
    const keepBlocks = [{ taskId: 'first', start: iso('2026-12-20 09:00'), end: iso('2026-12-20 10:00') }, { taskId: 'second', start: iso('2026-12-20 10:00'), end: iso('2026-12-20 11:00') }];
    const busy = [{ start: at('2026-12-20 09:00'), end: at('2026-12-20 10:00') }];
    const p = plan(tasks, { dependencies, keepBlocks, busy });
    assert.ok(of(p, 'second')[0].start >= of(p, 'first')[0].end);
  });

  it('updating an old plan applies the new sessions and keeps every fixed time and event', () => {
    const pins = [{ id: 1, task_id: 'report', starts_at: iso('2026-12-22 14:00'), ends_at: iso('2026-12-22 16:00') }, { id: 2, task_id: 'call', starts_at: iso('2026-12-21 18:00'), ends_at: iso('2026-12-21 19:00') }];
    const busy = importantEventsToBusy([{ id: 'g', title: 'Class', starts_at: iso('2026-12-21 09:00'), duration_minutes: 180 }]);
    const p = plan(TEN, { pinnedBlocks: pins, busy });
    assert.deepEqual(p.blocks.filter((b) => b.pinned).map((b) => [b.start, b.end]).sort(), pins.map((x) => [x.starts_at, x.ends_at]).sort());
    assert.ok(p.blocks.filter((b) => !b.pinned).every((b) => b.minutes < 75));
    TEN.filter((t) => t.deadline).forEach((t) => onTime(p, t));
  });
});

describe('Settings', () => {
  it('are kept per account and ignore unknown values', () => {
    const box = new Map();
    const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
    const usual = { taskSessions: 'smart', sessionMinutes: 60, balance: 'even', reservePercent: 20 };
    assert.deepEqual(readPlanPreferences('u', storage), usual);
    // What was chosen before these settings existed carries over; algorithm-like styles don't.
    box.set('ms-schedule-style:u', 'spread').set('ms-schedule-session:u', '90').set('ms-schedule-reserve:u', '0');
    assert.deepEqual(readPlanPreferences('u', storage), { ...usual, taskSessions: 'split', sessionMinutes: 90, reservePercent: 0 });
    box.set('ms-schedule-style:u', 'priority');
    assert.equal(readPlanPreferences('u', storage).taskSessions, 'smart');
    savePlanPreferences('u', { taskSessions: 'single', sessionMinutes: 7, balance: 'early', reservePercent: 30, style: 'priority' }, storage);
    assert.deepEqual(readPlanPreferences('u', storage), { taskSessions: 'single', sessionMinutes: 60, balance: 'early', reservePercent: 30 });
    assert.equal(readPlanPreferences('other', storage).sessionMinutes, 60);
    box.set('ms-planning-baseline:u:all', 'broken');
    assert.deepEqual(readPlanSessions('u', 'all', storage), []);
  });
});

/**
 * The best anyone could do, worked out without the planner: every quarter of an hour goes to
 * the available task that is due first. `share` of each day is off limits.
 */
function bestPossible(tasks, o, share = 0) {
  const range = { fromMs: NOW, toMs: NOW + 14 * 864e5 };
  const STEP = 15 * 6e4;
  const room = {};
  const slots = buildFreeSlots(o.availability, { ...range, busy: o.busy });
  for (const s of slots) room[s.day] = (room[s.day] || 0) + s.minutes;
  for (const s of buildFreeSlots(o.availability, range)) if (s.day in room) room[s.day] -= share * s.minutes;
  const all = tasks.map((t) => ({ id: t.id, left: t.estimated_minutes, from: Date.parse(t.arrival_at), due: t.deadline ? Date.parse(t.deadline) : Infinity }));
  const get = (id) => all.find((x) => x.id === id);
  const hard = new Map(all.map((x) => [x.id, x.due]));
  all.forEach(() => o.dependencies.forEach((d) => {
    const next = get(d.task_id);
    get(d.depends_on_task_id).due = Math.min(get(d.depends_on_task_id).due, next.due - next.left * 6e4);
  }));
  let ok = true;
  for (const s of slots) {
    for (let t = s.start; t + STEP <= s.end && room[s.day] >= 15; t += STEP) {
      const [x] = all.filter((c) => c.left > 0 && c.from <= t && o.dependencies.every((d) => d.task_id !== c.id || get(d.depends_on_task_id).left <= 0)).sort((a, b) => a.due - b.due);
      if (!x) continue;
      x.left -= 15;
      room[s.day] -= 15;
      if (x.left <= 0 && t + STEP > hard.get(x.id)) ok = false;
    }
  }
  return ok && all.every((x) => x.left <= 0);
}

it('hard random weeks: what can be on time is on time, before and after urgent work appears', () => {
  let seed = 977;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  let possible = 0;
  let rescued = 0;
  for (let i = 0; i < 180; i += 1) {
    const few = i % 3 === 0; // a few short days; otherwise many events
    const availability = few ? hours('09:00', ['10:30', '11:00', '12:00'][rnd(3)], [1, 3, 5]) : WEEK;
    const busy = few ? [] : Array.from({ length: 12 }, (_, k) => { const s = NOW + rnd(700) * 9e5; return { start: s, end: s + (2 + rnd(8)) * 9e5, id: k, source: 'important_event' }; });
    const tasks = Array.from({ length: 5 + rnd(6) }, (_, k) => task(`t${k}`, 15 * (1 + rnd(few ? 8 : i % 5 ? 14 : 40)), 1 + rnd(5), null, { deadline: rnd(3) ? new Date(NOW + (10 + rnd(i % 2 ? 250 : 600)) * 9e5).toISOString() : null }));
    const dependencies = tasks.slice(1).filter(() => !rnd(4)).map((t) => ({ task_id: t.id, depends_on_task_id: `t${rnd(Number(t.id.slice(1)))}` }));
    const o = { availability, busy, dependencies, ...WAYS[rnd(WAYS.length)], sessionMinutes: [30, 60, 120][rnd(3)] };
    const lateIn = (p) => p.tasks.filter((r) => r.deadline && !(Date.parse(r.finishAt) <= Date.parse(r.deadline))).map((r) => r.taskId);
    if (!bestPossible(tasks, o)) continue;
    possible += 1;
    const p = plan(tasks, o);
    assert.deepEqual(lateIn(p), [], `week ${i}`);
    const urgent = [...tasks, task('urgent', 15 * (2 + rnd(10)), 1, null, { deadline: new Date(NOW + (16 + rnd(80)) * 9e5).toISOString() })];
    if (!bestPossible(urgent, o)) continue;
    rescued += 1;
    const keepBlocks = baselineKeepBlocks(createBaseline(p, tasks, NOW), NOW);
    assert.deepEqual(lateIn(plan(urgent, { ...o, keepBlocks })), [], `week ${i}, urgent task added`);
  }
  assert.ok(possible > 60 && rescued > 40, `${possible} ${rescued}`);
});

it('the time kept free stays free when the week fits without it', () => {
  for (const way of WAYS) assert.equal(plan(TEN, way).totals.reserveMinutes, 0, JSON.stringify(way));
  // Here the plain order needs it, and starting with the task due first does not.
  let seed = 11;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  let weeks = 0;
  let used = 0;
  for (let i = 0; i < 120; i += 1) {
    const tasks = Array.from({ length: 9 }, (_, k) => task(`t${k}`, 15 * (1 + rnd(20)), 1 + rnd(5), null, { deadline: rnd(3) ? new Date(NOW + (30 + rnd(500)) * 9e5).toISOString() : null }));
    const o = { availability: WEEK, busy: [], dependencies: [] };
    if (!bestPossible(tasks, o, 0.2)) continue;
    weeks += 1;
    if (plan(tasks, o).totals.reserveMinutes > 0) used += 1;
  }
  assert.ok(weeks > 60 && used <= weeks * 0.03, `${used} of ${weeks}`);
});

it('random weeks: sound plans, and a lone feasible task is never late', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let i = 0; i < 150; i += 1) {
    const tasks = Array.from({ length: 10 }, (_, k) => task(`t${k}`, 15 + rnd(300), 1 + rnd(5), rnd(2) ? `2026-12-${21 + rnd(6)} ${10 + rnd(7)}:00` : null));
    const way = WAYS[i % WAYS.length];
    const p = plan(tasks, { ...way, sessionMinutes: [30, 60, 90][i % 3] });
    const late = p.warnings.filter((w) => w.type === 'deadline_at_risk' || w.type === 'deadline_infeasible');
    // Worked out without the planner: the tasks due first, each taking the first free time.
    if (bestPossible(tasks, { availability: WEEK, busy: [], dependencies: [] })) assert.equal(late.length, 0, `week ${i} (${JSON.stringify(way)})`);
  }
});

describe('Breaks', () => {
  it('each day keeps its own, in every way of working', () => {
    // Sunday two breaks, Monday one, Tuesday a whole morning, the rest none.
    const days = { ...WEEK.days, 0: [{ start: '09:00', end: '11:00' }, { start: '11:30', end: '14:00' }, { start: '14:30', end: '17:00' }], 1: [{ start: '09:00', end: '15:00' }, { start: '15:20', end: '17:00' }], 2: [{ start: '13:00', end: '17:00' }] };
    const breaks = [['2026-12-20 11:00', '2026-12-20 11:30'], ['2026-12-20 14:00', '2026-12-20 14:30'], ['2026-12-21 15:00', '2026-12-21 15:20'], ['2026-12-22 09:00', '2026-12-22 13:00']];
    for (const way of WAYS) {
      const p = plan([task('long', 300), task('more', 900), task('small', 240)], { ...way, reservePercent: 0, availability: { ...WEEK, days } });
      for (const b of p.blocks) for (const [s, e] of breaks) assert.ok(Date.parse(b.end) <= at(s) || Date.parse(b.start) >= at(e), `${JSON.stringify(way)}: work in the break at ${s}`);
    }
    // The same clock times on a day without those breaks are working time.
    const free = buildFreeSlots({ ...WEEK, days }, { fromMs: at('2026-12-23 00:00'), toMs: at('2026-12-24 00:00') });
    assert.deepEqual(free.map((f) => [f.start, f.end]), [[at('2026-12-23 09:00'), at('2026-12-23 17:00')]]);
  });
});
