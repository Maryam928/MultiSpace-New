import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, defaultAvailability } from '../src/lib/planning/index.js';
import {
  assigneeProgress,
  deriveCollectiveStatus,
  deriveTaskSummary,
  getMyAssignment,
  isTaskAssignee,
  personalTaskView,
  withAssignment,
} from '../src/lib/taskAssignees.js';
import { friendlyTaskError, normalizeTaskRow, taskErrorMessage } from '../src/services/tasks.helpers.js';

// Sunday 2026-12-06 08:00 UTC (a working day by default).
const NOW = Date.parse('2026-12-06T08:00:00Z');
const UTC_WEEK = defaultAvailability('UTC');
const MARYAM = 'u-maryam';
const AHMED = 'u-ahmed';
const SARA = 'u-sara';

const person = (user_id, over = {}) => ({ user_id, status: 'todo', estimated_minutes: 60, original_estimated_minutes: 60, focus_seconds: 0, completed_at: null, ...over });
const shared = (over) => ({
  id: 'pres',
  title: 'Prepare project presentation',
  status: 'todo',
  priority: 2,
  estimated_minutes: 60,
  user_id: MARYAM,
  workspace_id: 'ws-team',
  ...over,
});
const planned = (plan, id) => plan.blocks.filter((b) => b.taskId === id).reduce((s, b) => s + b.minutes, 0);
const result = (plan, id) => plan.tasks.find((t) => t.taskId === id);

describe('Collective completion rule', () => {
  const cases = [
    [['done', 'done', 'done'], 'done'],
    [['done', 'in_progress', 'done'], 'in_progress'],
    [['done', 'todo', 'done'], 'in_progress'],
    [['done', 'done', 'todo'], 'in_progress'],
    [['todo', 'todo', 'todo'], 'todo'],
  ];
  for (const [statuses, expected] of cases) {
    it(`${statuses.join(' + ')} -> ${expected}`, () => {
      const list = statuses.map((status, i) => person(`u${i}`, { status }));
      assert.equal(deriveCollectiveStatus(list, 'todo'), expected);
    });
  }

  it('a cancelled task stays cancelled whatever the assignees do', () => {
    assert.equal(deriveCollectiveStatus([person('a', { status: 'done' })], 'cancelled'), 'cancelled');
  });

  it('completing one part does not complete a shared task; the last one does', () => {
    let task = shared({ assignees: [person(MARYAM), person(AHMED), person(SARA)] });
    task = withAssignment(task, MARYAM, { status: 'done' });
    assert.equal(task.status, 'in_progress');
    assert.equal(getMyAssignment(task, AHMED).status, 'todo', 'other people are not touched');
    task = withAssignment(task, AHMED, { status: 'done' });
    assert.equal(task.status, 'in_progress');
    task = withAssignment(task, SARA, { status: 'done' });
    assert.equal(task.status, 'done');
    assert.deepEqual(assigneeProgress(task), { done: 3, total: 3 });
  });

  it('adding a new assignee reopens a finished task; removing the open one finishes it', () => {
    const done = deriveTaskSummary(shared({ assignees: [person(MARYAM, { status: 'done' }), person(AHMED, { status: 'done' })] }));
    assert.equal(done.status, 'done');
    const reopened = deriveTaskSummary({ ...done, assignees: [...done.assignees, person(SARA)] });
    assert.equal(reopened.status, 'in_progress');
    const recomputed = deriveTaskSummary({ ...reopened, assignees: reopened.assignees.filter((a) => a.user_id !== SARA) });
    assert.equal(recomputed.status, 'done');
  });

  it('summary keeps the single-assignee values unchanged', () => {
    const one = deriveTaskSummary(shared({ assignees: [person(MARYAM, { estimated_minutes: 45, original_estimated_minutes: 90, focus_seconds: 2700 })] }));
    assert.equal(one.estimated_minutes, 45);
    assert.equal(one.original_estimated_minutes, 90);
    assert.equal(one.focus_seconds, 2700);
  });
});

describe('Personal view of a task', () => {
  const task = shared({
    status: 'in_progress',
    assignees: [person(MARYAM, { estimated_minutes: 120, status: 'done' }), person(AHMED, { estimated_minutes: 180, status: 'in_progress' })],
  });

  it('uses each person’s own status and estimate', () => {
    assert.equal(personalTaskView(task, MARYAM).status, 'done');
    assert.equal(personalTaskView(task, AHMED).estimated_minutes, 180);
    assert.equal(personalTaskView(task, AHMED).shared_status, 'in_progress');
  });

  it('is null for non-assignees', () => {
    assert.equal(personalTaskView(task, SARA), null);
    assert.equal(isTaskAssignee(task, SARA), false);
  });

  it('old rows without assignee data still belong to their creator', () => {
    const legacy = { id: 'old', status: 'todo', user_id: MARYAM };
    assert.equal(isTaskAssignee(legacy, MARYAM), true);
    assert.equal(isTaskAssignee(legacy, AHMED), false);
    assert.equal(personalTaskView(legacy, MARYAM).status, 'todo');
  });
});

describe('Planning engine with multiple assignees', () => {
  const both = shared({
    estimated_minutes: 180,
    assignees: [person(MARYAM, { estimated_minutes: 120 }), person(AHMED, { estimated_minutes: 180 })],
  });

  it('plans each assignee independently with their own estimate (2 h vs 3 h, never split)', () => {
    const maryam = buildPlan([both], { now: NOW, availability: UTC_WEEK, userId: MARYAM });
    const ahmed = buildPlan([both], { now: NOW, availability: UTC_WEEK, userId: AHMED });
    assert.equal(planned(maryam, 'pres'), 120);
    assert.equal(planned(ahmed, 'pres'), 180);
  });

  it('never schedules the task for a non-assignee', () => {
    const sara = buildPlan([both], { now: NOW, availability: UTC_WEEK, userId: SARA });
    assert.equal(planned(sara, 'pres'), 0);
    assert.equal(result(sara, 'pres'), undefined);
  });

  it('skips my finished part even while the shared task is still open', () => {
    const task = shared({ status: 'in_progress', assignees: [person(MARYAM, { status: 'done' }), person(AHMED)] });
    const maryam = buildPlan([task], { now: NOW, availability: UTC_WEEK, userId: MARYAM });
    assert.equal(planned(maryam, 'pres'), 0);
    const ahmed = buildPlan([task], { now: NOW, availability: UTC_WEEK, userId: AHMED });
    assert.equal(planned(ahmed, 'pres'), 60);
  });

  it('uses each person’s own working hours and busy time', () => {
    const lateHours = { ...UTC_WEEK, days: { 0: [{ start: '14:00', end: '17:00' }] } };
    const maryam = buildPlan([both], { now: NOW, availability: UTC_WEEK, userId: MARYAM });
    const ahmed = buildPlan([both], {
      now: NOW,
      availability: lateHours,
      userId: AHMED,
      busy: [{ start: '2026-12-06T14:00:00Z', end: '2026-12-06T15:00:00Z' }],
    });
    assert.equal(maryam.blocks[0].start, '2026-12-06T09:00:00.000Z');
    assert.equal(ahmed.blocks[0].start, '2026-12-06T15:00:00.000Z');
  });

  it('respects personal pinned blocks only for their owner', () => {
    const pin = { id: 'p1', task_id: 'pres', starts_at: '2026-12-06T13:00:00Z', ends_at: '2026-12-06T14:00:00Z' };
    const ahmed = buildPlan([both], { now: NOW, availability: UTC_WEEK, userId: AHMED, pinnedBlocks: [pin] });
    assert.ok(ahmed.blocks.some((b) => b.pinned && b.start === '2026-12-06T13:00:00.000Z'));
    const maryam = buildPlan([both], { now: NOW, availability: UTC_WEEK, userId: MARYAM, pinnedBlocks: [] });
    assert.ok(!maryam.blocks.some((b) => b.pinned));
  });

  it('teammates’ tasks are read-only references, never personal workload', () => {
    const theirs = shared({ id: 'theirs', assignees: [person(AHMED)] });
    const plan = buildPlan([both, theirs], { now: NOW, availability: UTC_WEEK, userId: MARYAM, includeOthers: true });
    assert.equal(planned(plan, 'theirs'), 0);
    assert.deepEqual(plan.teammateTasks.map((x) => x.taskId), ['theirs']);
    assert.equal(planned(plan, 'pres'), 120, 'no duplicates: my task appears once');
    const off = buildPlan([both, theirs], { now: NOW, availability: UTC_WEEK, userId: MARYAM });
    assert.deepEqual(off.teammateTasks, []);
  });

  it('space schedule only includes my tasks in that space', () => {
    const elsewhere = shared({ id: 'other-space', workspace_id: 'ws-2', assignees: [person(MARYAM)] });
    const onlyAhmed = shared({ id: 'ahmed-only', assignees: [person(AHMED)] });
    const plan = buildPlan([both, elsewhere, onlyAhmed], { now: NOW, availability: UTC_WEEK, userId: MARYAM, workspaceId: 'ws-team' });
    assert.deepEqual(plan.tasks.map((r) => r.taskId).sort(), ['pres']);
  });

  it('a prerequisite stays open until EVERY assignee has finished it', () => {
    const prereq = shared({ id: 'collect', status: 'in_progress', assignees: [person(MARYAM, { status: 'done' }), person(AHMED)] });
    const next = shared({ id: 'analyse', assignees: [person(MARYAM)] });
    const plan = buildPlan([prereq, next], {
      now: NOW,
      availability: UTC_WEEK,
      userId: MARYAM,
      dependencies: [{ task_id: 'analyse', depends_on_task_id: 'collect' }],
    });
    assert.equal(result(plan, 'analyse').outcome, 'blocked');
    const allDone = shared({ id: 'collect', status: 'done', assignees: [person(MARYAM, { status: 'done' }), person(AHMED, { status: 'done' })] });
    const free = buildPlan([allDone, next], {
      now: NOW,
      availability: UTC_WEEK,
      userId: MARYAM,
      dependencies: [{ task_id: 'analyse', depends_on_task_id: 'collect' }],
    });
    assert.equal(result(free, 'analyse').outcome, 'scheduled');
  });

  it('event preparation is scheduled per assignee, before the event, and not for others', () => {
    const prep = shared({ id: 'prep', assignees: [person(MARYAM, { estimated_minutes: 60 }), person(AHMED, { estimated_minutes: 90 })] });
    const events = [{ id: 'exam', title: 'Exam', starts_at: '2026-12-07T12:00:00Z', duration_minutes: 60, prep_lead_minutes: 0, status: 'scheduled' }];
    const eventPrep = [{ event_id: 'exam', task_id: 'prep' }];
    for (const [userId, minutes] of [[MARYAM, 60], [AHMED, 90]]) {
      const plan = buildPlan([prep], { now: NOW, availability: UTC_WEEK, userId, events, eventPrep });
      assert.equal(planned(plan, 'prep'), minutes);
      assert.ok(plan.blocks.every((b) => Date.parse(b.end) <= Date.parse('2026-12-07T12:00:00Z')));
    }
    const sara = buildPlan([prep], { now: NOW, availability: UTC_WEEK, userId: SARA, events, eventPrep });
    assert.equal(planned(sara, 'prep'), 0);
  });

  it('a running focus session defers only my own part', () => {
    const plan = buildPlan([both], { now: NOW, availability: UTC_WEEK, userId: MARYAM, unfinalizedFocusTaskId: 'pres' });
    assert.equal(result(plan, 'pres').outcome, 'deferred_focus');
  });

  it('single-assignee and legacy tasks are planned exactly as before', () => {
    const legacy = { id: 'legacy', status: 'todo', priority: 3, estimated_minutes: 60, user_id: MARYAM, workspace_id: 'ws-team' };
    const single = { ...legacy, id: 'single', assignees: [person(MARYAM)] };
    const a = buildPlan([legacy], { now: NOW, availability: UTC_WEEK, userId: MARYAM });
    const b = buildPlan([single], { now: NOW, availability: UTC_WEEK, userId: MARYAM });
    assert.deepEqual(a.blocks.map((x) => [x.start, x.end]), b.blocks.map((x) => [x.start, x.end]));
    const notMine = buildPlan([legacy], { now: NOW, availability: UTC_WEEK, userId: AHMED });
    assert.equal(planned(notMine, 'legacy'), 0);
  });
});

describe('Task rows and errors', () => {
  it('embedded task_assignees become a normalised assignees list', () => {
    const row = normalizeTaskRow({
      id: 't', status: 'in_progress', estimated_minutes: 30, focus_seconds: 0, original_estimated_minutes: 30,
      task_assignees: [
        { user_id: AHMED, status: 'done', estimated_minutes: 0, created_at: '2026-12-02' },
        { user_id: MARYAM, status: 'weird', estimated_minutes: 30, created_at: '2026-12-01' },
        { user_id: MARYAM, status: 'todo', estimated_minutes: 30, created_at: '2026-12-01' },
      ],
    });
    assert.equal('task_assignees' in row, false);
    assert.deepEqual(row.assignees.map((a) => [a.user_id, a.status]), [[MARYAM, 'todo'], [AHMED, 'done']]);
  });

  it('database permission hints become clear, translatable errors', () => {
    const err = friendlyTaskError({ code: '42501', message: 'x', hint: 'task_not_assignee' });
    assert.equal(err.code, 'task_not_assignee');
    const t = (key) => (key === 'tasks.assignees.error.task_not_assignee' ? 'ترجمة' : key);
    assert.equal(taskErrorMessage({ hint: 'task_not_assignee' }, t), 'ترجمة');
    assert.equal(taskErrorMessage({ message: 'Other problem' }, t), 'Other problem');
  });
});
