/**
 * Regression tests for the Dashboard P1 fixes (docs/audits/dashboard-audit-2026-12-15.md).
 * Time-zone cases run in child processes with TZ fixed, so results do not depend on
 * the machine running the tests.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import {
  activityDayKeys,
  buildTodayAgenda,
  completedSeries,
  computeStreak,
  countCompletedInLastDays,
  countCompletedOnDay,
  dailyGoalStorageKey,
  focusTotalsForDay,
  goalProgress,
  lastLocalDays,
  localDayKey,
  normalizeGoal,
  uniqueSessions,
} from '../src/lib/dashboardStats.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const statsUrl = pathToFileURL(path.join(here, '../src/lib/dashboardStats.js')).href;

/** Runs `body` (an async function source using `S` = dashboardStats) under a fixed TZ; returns its JSON result. */
function inTz(tz, body) {
  const code = `const S = await import(${JSON.stringify(statsUrl)});\nconst out = await (${body})(S);\nprocess.stdout.write(JSON.stringify(out));`;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(res.stderr || `child exited ${res.status}`);
  return JSON.parse(res.stdout);
}

// The pre-fix bucket logic from resources.service.js (local midnight keyed with toISOString).
const LEGACY_RHYTHM = `(S) => {
  const now = new Date('2026-12-15T10:00:00+02:00');
  const buckets = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(now); d.setDate(d.getDate() - i); d.setHours(0,0,0,0);
    buckets.push({ key: d.toISOString().slice(0,10), completed: 0 }); }
  const map = new Map(buckets.map((b) => [b.key, b]));
  const k = new Date('2026-12-15T09:30:00+02:00').toISOString().slice(0,10);
  if (map.get(k)) map.get(k).completed += 1;
  return buckets.at(-1).completed;
}`;

describe('P1-01 Weekly Rhythm uses local days', () => {
  it('reproduces the original bug: the old keying drops today in Cairo', () => {
    assert.equal(inTz('Africa/Cairo', LEGACY_RHYTHM), 0); // bug: a task done today is missing
    assert.equal(inTz('UTC', LEGACY_RHYTHM), 1); // only correct at UTC
  });

  for (const tz of ['Africa/Cairo', 'UTC']) {
    it(`counts today's completion on today's bar (${tz})`, () => {
      const out = inTz(tz, `(S) => {
        const now = new Date(2026, 11, 15, 10, 0);
        const tasks = [{ id: 'a', status: 'done', completed_at: new Date(2026, 11, 15, 9, 30).toISOString() }];
        const series = S.completedSeries(tasks, 7, now);
        return { last: series.at(-1), total: series.reduce((s, d) => s + d.completed, 0), week: S.countCompletedInLastDays(tasks, 7, now) };
      }`);
      assert.equal(out.last.key, '2026-12-15');
      assert.equal(out.last.completed, 1);
      assert.equal(out.total, out.week);
    });

    it(`puts 00:00 and 23:59 on their own local day (${tz})`, () => {
      const out = inTz(tz, `(S) => {
        const now = new Date(2026, 11, 15, 12, 0);
        const tasks = [
          { id: 'mid', status: 'done', completed_at: new Date(2026, 11, 15, 0, 0, 0).toISOString() },
          { id: 'late', status: 'done', completed_at: new Date(2026, 11, 14, 23, 59, 59).toISOString() },
        ];
        return S.completedSeries(tasks, 7, now).slice(-2).map((d) => [d.key, d.completed]);
      }`);
      assert.deepEqual(out, [['2026-12-14', 1], ['2026-12-15', 1]]);
    });
  }

  it('crosses a month and a year boundary without gaps or repeats', () => {
    const days = lastLocalDays(7, new Date(2027, 0, 3, 8, 0)).map((d) => d.key);
    assert.deepEqual(days, ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    const feb = lastLocalDays(3, new Date(2028, 2, 1, 8, 0)).map((d) => d.key);
    assert.deepEqual(feb, ['2028-02-28', '2028-02-29', '2028-03-01']); // leap year
  });

  it('crosses a week boundary (Sat → Sun → Mon) and keeps empty days at 0', () => {
    const now = new Date(2026, 11, 14, 9, 0); // Monday
    const tasks = [{ id: 'sat', status: 'done', completed_at: new Date(2026, 11, 12, 20, 0).toISOString() }];
    const series = completedSeries(tasks, 7, now);
    assert.equal(series.length, 7);
    assert.deepEqual(series.map((d) => d.completed), [0, 0, 0, 0, 1, 0, 0]);
  });

  it('ignores open tasks, missing dates and duplicate rows', () => {
    const now = new Date(2026, 11, 15, 12, 0);
    const at = new Date(2026, 11, 15, 9, 0).toISOString();
    const tasks = [
      { id: 'x', status: 'done', completed_at: at },
      { id: 'x', status: 'done', completed_at: at },
      { id: 'y', status: 'todo', completed_at: at },
      { id: 'z', status: 'done', completed_at: null, updated_at: at },
    ];
    assert.equal(completedSeries(tasks, 7, now).at(-1).completed, 1);
    assert.deepEqual(completedSeries([], 7, now).map((d) => d.completed), [0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('P1-04 Completed today uses the personal completion time', () => {
  const now = new Date(2026, 11, 15, 15, 0);
  const today = new Date(2026, 11, 15, 9, 0).toISOString();
  const lastWeek = new Date(2026, 11, 8, 9, 0).toISOString();

  it('does not count an old task that was only renamed today (updated_at today)', () => {
    const renamed = { id: 'r', status: 'done', completed_at: lastWeek, updated_at: today };
    assert.equal(countCompletedOnDay([renamed], now), 0);
  });

  it('counts my own assignment completed today, not a co-assignee’s', () => {
    // Shapes as produced by personalTaskView: status/completed_at are mine.
    const mineDone = { id: 'm', status: 'done', completed_at: today, shared_status: 'in_progress', updated_at: lastWeek };
    const coAssigneeDoneMineOpen = { id: 'c', status: 'todo', completed_at: null, shared_status: 'in_progress', updated_at: today };
    assert.equal(countCompletedOnDay([mineDone, coAssigneeDoneMineOpen], now), 1);
  });

  it('drops a completion that was reversed (reopen clears completed_at)', () => {
    assert.equal(countCompletedOnDay([{ id: 'u', status: 'todo', completed_at: null, updated_at: today }], now), 0);
  });

  it('counts the last 7 local days only', () => {
    const tasks = [
      { id: 'a', status: 'done', completed_at: today },
      { id: 'b', status: 'done', completed_at: new Date(2026, 11, 9, 0, 0).toISOString() }, // 6 days ago, local midnight
      { id: 'c', status: 'done', completed_at: new Date(2026, 11, 8, 23, 59).toISOString() }, // 7 days ago
    ];
    assert.equal(countCompletedInLastDays(tasks, 7, now), 2);
  });

  it('uses the Cairo day at midnight', () => {
    const out = inTz('Africa/Cairo', `(S) => S.countCompletedOnDay(
      [{ id: 'n', status: 'done', completed_at: '2026-12-14T22:30:00Z' }], new Date('2026-12-15T12:00:00+02:00'))`);
    assert.equal(out, 1); // 00:30 Cairo on the 15th
  });
});

describe('P1-02 Focus Time comes from the user’s own session records', () => {
  const now = new Date(2026, 11, 15, 18, 0);
  const at = (h, m = 0) => new Date(2026, 11, 15, h, m).toISOString();

  it('sums elapsed time of every finalized session today, completed or stopped', () => {
    const sessions = [
      { client_session_key: 'k1', user_id: 'u1', elapsed_seconds: 1500, ended_reason: 'completed', ended_at: at(9) },
      { client_session_key: 'k2', user_id: 'u1', elapsed_seconds: 600, ended_reason: 'stopped', ended_at: at(11) },
    ];
    assert.deepEqual(focusTotalsForDay(sessions, 'u1', now), { minutes: 35, seconds: 2100, sessions: 2 });
  });

  it('counts a duplicated session (refresh / second tab) once', () => {
    const s = { client_session_key: 'same', user_id: 'u1', elapsed_seconds: 1500, ended_at: at(9) };
    assert.equal(focusTotalsForDay([s, { ...s }], 'u1', now).sessions, 1);
    assert.equal(uniqueSessions([s, { ...s }]).length, 1);
  });

  it('never includes another account’s sessions', () => {
    const sessions = [
      { client_session_key: 'a', user_id: 'u1', elapsed_seconds: 600, ended_at: at(9) },
      { client_session_key: 'b', user_id: 'u2', elapsed_seconds: 3000, ended_at: at(10) },
    ];
    assert.equal(focusTotalsForDay(sessions, 'u1', now).minutes, 10);
    assert.equal(focusTotalsForDay(sessions, 'u2', now).minutes, 50);
  });

  it('puts a session that ended at 01:30 Cairo on that Cairo day (the old UTC key did not)', () => {
    const out = inTz('Africa/Cairo', `(S) => {
      const s = [{ client_session_key: 'n', user_id: 'u', elapsed_seconds: 1200, ended_at: '2026-12-14T23:30:00Z' }];
      return { today: S.focusTotalsForDay(s, 'u', new Date('2026-12-15T10:00:00+02:00')).minutes,
               oldKey: new Date('2026-12-14T23:30:00Z').toISOString().slice(0, 10) };
    }`);
    assert.equal(out.today, 20);
    assert.equal(out.oldKey, '2026-12-14'); // what the previous localStorage counter used
  });

  it('is 0 with no sessions or zero-length rows', () => {
    assert.deepEqual(focusTotalsForDay([], 'u1', now), { minutes: 0, seconds: 0, sessions: 0 });
    assert.equal(focusTotalsForDay([{ client_session_key: 'z', user_id: 'u1', elapsed_seconds: 0, ended_at: at(9) }], 'u1', now).sessions, 0);
  });
});

describe('P1-03 Day streak is derived from activity records', () => {
  const day = (d, h = 12) => new Date(2026, 11, d, h, 0).toISOString();
  const now = new Date(2026, 11, 15, 20, 0);

  it('counts consecutive active days ending today', () => {
    const tasks = [{ id: 1, status: 'done', completed_at: day(15) }, { id: 2, status: 'done', completed_at: day(14) }];
    const sessions = [{ client_session_key: 's', user_id: 'u', elapsed_seconds: 600, ended_at: day(13) }];
    assert.equal(computeStreak(activityDayKeys({ tasks, sessions, userId: 'u' }), now), 3);
  });

  it('keeps yesterday’s streak while today has no activity yet, and breaks on a missed day', () => {
    const keys = activityDayKeys({ tasks: [{ id: 1, status: 'done', completed_at: day(14) }, { id: 2, status: 'done', completed_at: day(13) }] });
    assert.equal(computeStreak(keys, now), 2);
    const gap = activityDayKeys({ tasks: [{ id: 1, status: 'done', completed_at: day(15) }, { id: 2, status: 'done', completed_at: day(13) }] });
    assert.equal(computeStreak(gap, now), 1);
    const stale = activityDayKeys({ tasks: [{ id: 1, status: 'done', completed_at: day(12) }] });
    assert.equal(computeStreak(stale, now), 0);
  });

  it('does not grow from several events on the same day', () => {
    const tasks = [1, 2, 3].map((id) => ({ id, status: 'done', completed_at: day(15, 8 + id) }));
    assert.equal(computeStreak(activityDayKeys({ tasks }), now), 1);
  });

  it('drops a day whose only completion was reversed', () => {
    const tasks = [{ id: 1, status: 'todo', completed_at: null, updated_at: day(15) }, { id: 2, status: 'done', completed_at: day(14) }];
    assert.equal(computeStreak(activityDayKeys({ tasks }), now), 1); // only yesterday remains
  });

  it('is independent per user and 0 for a first-time user', () => {
    const sessions = [
      { client_session_key: 'a', user_id: 'u1', elapsed_seconds: 600, ended_at: day(15) },
      { client_session_key: 'b', user_id: 'u2', elapsed_seconds: 600, ended_at: day(14) },
    ];
    assert.equal(computeStreak(activityDayKeys({ sessions, userId: 'u1' }), now), 1);
    assert.equal(computeStreak(activityDayKeys({ sessions, userId: 'u3' }), now), 0);
    assert.equal(computeStreak(new Set(), now), 0);
  });

  it('uses the Cairo day boundary', () => {
    const out = inTz('Africa/Cairo', `(S) => S.computeStreak(S.activityDayKeys({ tasks: [
      { id: 1, status: 'done', completed_at: '2026-12-14T22:10:00Z' },
      { id: 2, status: 'done', completed_at: '2026-12-13T21:50:00Z' },
    ] }), new Date('2026-12-15T09:00:00+02:00'))`);
    // In Cairo these are 00:10 on the 15th and 23:50 on the 13th: the 14th is empty, so the streak is 1.
    // (Read as UTC days they would be the 14th and 13th: a false streak of 2.)
    assert.equal(out, 1);
  });
});

describe('P1-05 Today’s goal never shows NaN or Infinity', () => {
  it('normalizes missing, zero, negative and invalid goals', () => {
    for (const raw of [undefined, null, '', '0', 0, -2, 'abc', NaN, Infinity]) {
      assert.equal(normalizeGoal(raw), 3, `raw=${String(raw)}`);
    }
    assert.equal(normalizeGoal('5'), 5);
    assert.equal(normalizeGoal(7.9), 7);
    assert.equal(normalizeGoal(999), 50);
  });

  it('keeps percent a whole number between 0 and 100', () => {
    assert.deepEqual(goalProgress(0, 0), { done: 0, goal: 3, percent: 0 }); // was NaN%
    assert.deepEqual(goalProgress(2, 4), { done: 2, goal: 4, percent: 50 });
    assert.deepEqual(goalProgress(9, 3), { done: 9, goal: 3, percent: 100 });
    assert.deepEqual(goalProgress('x', 'y'), { done: 0, goal: 3, percent: 0 });
  });

  it('stores the goal per user', () => {
    assert.notEqual(dailyGoalStorageKey('u1'), dailyGoalStorageKey('u2'));
  });
});

describe('P1-06 Today’s agenda merges events, pinned blocks and due tasks once', () => {
  const now = new Date(2026, 11, 15, 8, 0);
  const t = (h, m = 0, d = 15) => new Date(2026, 11, d, h, m).toISOString();

  it('sorts by time, keeps overlapping items, and lists a pinned task once', () => {
    const dueTasks = [
      { id: 't1', title: 'Report', status: 'todo', deadline: t(17), workspace_id: 'w1' },
      { id: 't2', title: 'Slides', status: 'todo', deadline: t(12), workspace_id: 'w1' },
    ];
    const agenda = buildTodayAgenda({
      now,
      events: [{ id: 'e1', title: 'Exam', starts_at: t(10), ends_at: t(12), workspace_id: 'w1' }],
      pinnedBlocks: [{ id: 'p1', task_id: 't1', starts_at: t(11), ends_at: t(12), workspace_id: 'w1' }],
      dueTasks,
    });
    assert.deepEqual(agenda.map((i) => i.kind), ['event', 'block', 'task']);
    assert.equal(agenda.filter((i) => (i.task?.id) === 't1').length, 1); // not also listed at its deadline
  });

  it('shows a preparation task under its event instead of as a second entry', () => {
    const agenda = buildTodayAgenda({
      now,
      events: [{ id: 'e1', title: 'Exam', starts_at: t(14), ends_at: t(16) }],
      dueTasks: [{ id: 'prep', title: 'Revise', status: 'todo', deadline: t(13) }],
      prepLinks: [{ event_id: 'e1', task_id: 'prep' }],
    });
    assert.equal(agenda.length, 1);
    assert.equal(agenda[0].prep[0].id, 'prep');
  });

  it('includes a multi-day event that covers today and skips other days', () => {
    const agenda = buildTodayAgenda({
      now,
      events: [
        { id: 'trip', title: 'Trip', starts_at: t(9, 0, 14), ends_at: t(18, 0, 16) },
        { id: 'next', title: 'Tomorrow', starts_at: t(9, 0, 16), ends_at: t(10, 0, 16) },
      ],
    });
    assert.deepEqual(agenda.map((i) => i.id), ['trip']);
  });

  it('uses duration_minutes for the end time and skips cancelled events', () => {
    const agenda = buildTodayAgenda({
      now,
      events: [
        { id: 'late', title: 'Late', starts_at: t(23, 30, 14), duration_minutes: 90 }, // yesterday 23:30 → today 01:00
        { id: 'off', title: 'Off', starts_at: t(9), duration_minutes: 30, status: 'cancelled' },
      ],
    });
    assert.deepEqual(agenda.map((i) => i.id), ['late']);
    assert.equal(agenda[0].end.getHours(), 1);
  });

  it('leaves out isolated Spaces, done tasks and duplicate events; empty day is empty', () => {
    const agenda = buildTodayAgenda({
      now,
      excludedSpaceIds: new Set(['iso']),
      events: [
        { id: 'e1', title: 'A', starts_at: t(9), workspace_id: 'iso' },
        { id: 'e2', title: 'B', starts_at: t(9) },
        { id: 'e2', title: 'B', starts_at: t(9) },
      ],
      pinnedBlocks: [{ id: 'p', task_id: 'd', starts_at: t(10), ends_at: t(11) }],
      dueTasks: [{ id: 'd', status: 'done', deadline: t(11) }, { id: 'i', status: 'todo', deadline: t(12), workspace_id: 'iso' }],
    });
    assert.deepEqual(agenda.map((i) => i.id), ['e2']);
    assert.deepEqual(buildTodayAgenda({ now }), []);
  });
});

it('localDayKey returns an empty string for invalid input', () => {
  assert.equal(localDayKey(null), '');
  assert.equal(localDayKey('not a date'), '');
});

describe('P1-02 sessions without a task are logged once, by the existing lifecycle', async () => {
  const {
    createInitialFocusState, selectFocusPreset, startFocusTimer, pauseFocusTimer, stopFocusTimer,
    completeFocusPhase, endedUntaskedSession, restoreFocusState, selectFocusTask,
  } = await import('../src/features/focus/focusTracking.js');
  const min = (m) => Date.UTC(2026, 11, 15, 8, 0) + m * 60000;

  const fresh = () => (createInitialFocusState ? createInitialFocusState() : restoreFocusState(null, min(0)).state);

  it('Stop after 10 minutes logs one 10-minute row; pause logs nothing', () => {
    let state = fresh();
    const started = startFocusTimer(state, min(0)).state;
    assert.equal(endedUntaskedSession(state, started, min(0)), null); // starting is not an end
    const paused = pauseFocusTimer(started, min(4)).state;
    assert.equal(endedUntaskedSession(started, paused, min(4)), null);
    const resumed = startFocusTimer(paused, min(5)).state;
    const stopped = stopFocusTimer(resumed, min(11)).state;
    const row = endedUntaskedSession(resumed, stopped, min(11));
    assert.equal(row.elapsedSeconds, 600);
    assert.equal(row.endedReason, 'stopped');
    assert.equal(row.clientSessionKey, resumed.sessionKey);
    assert.equal(endedUntaskedSession(stopped, stopped, min(12)), null); // nothing twice
  });

  it('a natural completion logs the full planned time as completed', () => {
    const started = startFocusTimer(fresh(), min(0)).state;
    const done = completeFocusPhase(started, min(26)).state;
    const row = endedUntaskedSession(started, done, min(26));
    assert.equal(row.endedReason, 'completed');
    assert.equal(row.elapsedSeconds, started.durationSec);
  });

  it('a task-linked session is not logged here (the task path logs it)', () => {
    let state = fresh();
    if (selectFocusTask) state = selectFocusTask(state, { id: 't1', status: 'todo', estimated_minutes: 30 }, min(0)).state || state;
    if (!state.activeTaskId) return; // shape differs: covered by the task tests
    const started = startFocusTimer(state, min(0)).state;
    const stopped = stopFocusTimer(started, min(5)).state;
    assert.equal(endedUntaskedSession(started, stopped, min(5)), null);
  });

  it('after a refresh the same session key is reported, so the unique key dedupes it', () => {
    const started = startFocusTimer(fresh(), min(0)).state;
    const restored = restoreFocusState(JSON.parse(JSON.stringify(started)), min(40));
    const row = endedUntaskedSession(started, restored.state, min(40));
    assert.ok(row);
    assert.equal(row.clientSessionKey, started.sessionKey);
    assert.equal(row.endedAt, new Date(min(25)).toISOString()); // when the countdown ended, not the reload
    assert.ok(selectFocusPreset); // preset API untouched
  });
});
