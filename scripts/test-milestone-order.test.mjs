import test from 'node:test';
import assert from 'node:assert/strict';
import { earlierMilestonesDone } from '../src/features/journey/milestoneOrder.js';

const row = (id, position, status) => ({ id, position, status });

test('the first milestone can always start', () => {
  assert.equal(earlierMilestonesDone([row('a', 0, 'not_started')], 'a'), true);
});
test('a milestone waits for every earlier one, whatever the array order', () => {
  const list = [row('c', 2, 'not_started'), row('b', 1, 'completed'), row('a', 0, 'in_progress')];
  assert.equal(earlierMilestonesDone(list, 'c'), false);
  list[2].status = 'completed';
  assert.equal(earlierMilestonesDone(list, 'c'), true);
});
test('an unknown milestone cannot start', () => {
  assert.equal(earlierMilestonesDone([], 'x'), false);
});
