// A running focus timer moves weighted Journey progress before anything is saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { journeyProgressDetails, taskFocusCredit } from '../src/features/journey/journeyProgress.js';

const task = (over = {}) => ({ id: 'a', status: 'todo', estimated_minutes: 10, original_estimated_minutes: 10, focus_seconds: 0, ...over });
const details = (t, live, mode = 'weighted') => journeyProgressDetails([{ id: 'm1', linkedTasks: [t] }, { id: 'm2' }], mode, (x) => taskFocusCredit(x, live));

test('live seconds count, and a save does not make the progress jump', () => {
  assert.equal(details(task(), 0).progress, 0);
  assert.equal(details(task(), 150).progress, 12.5); // 25% of one of two milestones
  assert.equal(details(task(), 150).completedMinutes, 2.5);
  assert.equal(details(task({ focus_seconds: 150 }), 0).progress, 12.5);
  assert.equal(details(task({ focus_seconds: 150, estimated_minutes: 8 }), 0).progress, 12.5);
});

test('an unfinished task never reaches its full share; a finished one has it', () => {
  assert.ok(details(task(), 5000).progress < 50);
  assert.equal(details(task({ status: 'done' }), 0).progress, 50);
  assert.equal(details(task(), 5000).completedTasks, 0);
});

test('equal mode still counts finished tasks only', () => {
  assert.equal(details(task(), 300, 'equal').progress, 0);
});
