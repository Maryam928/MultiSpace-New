// A task can't be started or finished before the ones it waits for, and its plan follows them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { openPrerequisites } from '../src/lib/taskPrerequisites.js';
import { friendlyTaskError, taskErrorMessage } from '../src/services/tasks.helpers.js';
import { baselineKeepBlocks, buildPlan, createBaseline } from '../src/lib/planning/index.js';

const LINKS = [{ task_id: 'c', depends_on_task_id: 'a' }, { task_id: 'c', depends_on_task_id: 'b' }];
const open = (a, b) => openPrerequisites('c', LINKS, [{ id: 'a', status: a }, { id: 'b', status: b }, { id: 'c', status: 'todo' }]).map((t) => t.id);

describe('What a task still waits for', () => {
  it('is every open prerequisite, until all are finished or cancelled', () => {
    assert.deepEqual(open('todo', 'todo'), ['a', 'b']);
    assert.deepEqual(open('done', 'in_progress'), ['b']);
    assert.deepEqual(open('done', 'cancelled'), []);
  });
  it('is nothing for a task without links, no task, or a prerequisite that is gone', () => {
    assert.deepEqual(openPrerequisites('a', LINKS, [{ id: 'b', status: 'todo' }]), []);
    assert.deepEqual(openPrerequisites(null, LINKS, []), []);
    assert.deepEqual(openPrerequisites('c', LINKS, [{ id: 'c', status: 'todo' }]), []);
  });
});

describe("The database's refusal", () => {
  const refusal = { code: 'P0001', message: 'x', hint: 'task_prerequisites_open', details: '["Collect \\"data\\"","Ask"]' };
  const t = (key, vars) => (key === 'tasks.prerequisites.join' ? ', ' : `${key}|${vars?.tasks}`);
  it('names the earlier tasks', () => {
    assert.deepEqual(friendlyTaskError(refusal).titles, ['Collect "data"', 'Ask']);
    assert.equal(taskErrorMessage(refusal, t), 'tasks.prerequisites.open|“Collect "data"”, “Ask”');
  });
  it('is still a clear refusal when the names are unreadable', () => {
    assert.equal(friendlyTaskError({ ...refusal, details: 'oops' }).code, 'task_prerequisites_open');
  });
});

describe('When the earlier task moves', () => {
  const at = (s) => Date.parse(`${s.replace(' ', 'T')}:00Z`);
  const NOW = at('2026-12-21 09:00'); // Monday
  const availability = { timeZone: 'UTC', breaks: [], unavailable: [], days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ start: '09:00', end: '17:00' }]])) };
  const task = (id, minutes, over = {}) => ({ id, title: id, status: 'todo', priority: 3, estimated_minutes: minutes, arrival_at: new Date(NOW).toISOString(), deadline: null, ...over });
  const dependencies = [{ task_id: 'second', depends_on_task_id: 'first' }, { task_id: 'third', depends_on_task_id: 'second' }];
  const base = { now: NOW, availability, dependencies };
  const start = [task('first', 60), task('second', 60), task('third', 60)];
  const inOrder = (plan) => {
    const of = (id) => plan.blocks.filter((b) => b.taskId === id).map((b) => [Date.parse(b.start), Date.parse(b.end)]);
    for (const { task_id: after, depends_on_task_id: before } of dependencies) {
      assert.ok(of(after).length && of(before).length, `${before} and ${after} are planned`);
      assert.ok(Math.min(...of(after).map(([s]) => s)) >= Math.max(...of(before).map(([, e]) => e)), `${after} starts before ${before} ends`);
    }
  };
  const replan = (tasks, over = {}) => {
    const accepted = createBaseline(buildPlan(start, base));
    return buildPlan(tasks, { ...base, ...over, keepBlocks: baselineKeepBlocks(accepted) });
  };

  it('to a later time, the whole chain follows it', () => {
    const pin = { id: 'p', task_id: 'first', starts_at: '2026-12-23T10:00:00Z', ends_at: '2026-12-23T11:00:00Z' };
    const plan = replan(start, { pinnedBlocks: [pin] });
    inOrder(plan);
    assert.ok(Date.parse(plan.blocks.find((b) => b.taskId === 'second').start) >= at('2026-12-23 11:00'));
  });
  it('because it needs more time, the whole chain follows it', () => {
    const plan = replan([task('first', 600), start[1], start[2]]);
    inOrder(plan);
  });
  it('because it was not done in time, the whole chain follows it', () => {
    const plan = replan(start, { now: at('2026-12-21 13:00') });
    inOrder(plan);
  });
});
