// Audit 2026-12-19: BUG-10 (weighted Journey), BUG-21 (events without a duration), BUG-22 (isolated events).
import test from 'node:test';
import assert from 'node:assert/strict';
import { journeyProgress, journeyProgressDetails, taskSizeMinutes } from '../src/features/journey/journeyProgress.js';
import { eventMinutes, importantEventsToBusy } from '../src/lib/planning/index.js';
import { withoutSpaces } from '../src/lib/spacePreferences.js';

const focused = (id, status, left, original, sec) => ({ id, status, estimated_minutes: left, original_estimated_minutes: original, focus_seconds: sec });
const plain = (id, status, est) => ({ id, status, estimated_minutes: est, original_estimated_minutes: est, focus_seconds: 0 });
const weighted = (...linkedTasks) => [{ id: 'm', linkedTasks }];

test('finishing a task through Focus keeps its full weight', () => {
  assert.equal(journeyProgress(weighted(focused('a', 'done', 0, 60, 3600), plain('b', 'todo', 60)), 'weighted'), 50);
  assert.equal(journeyProgress(weighted(focused('a', 'done', 1, 60, 3600), plain('b', 'todo', 60)), 'weighted'), 50);
});

test('focusing on an unfinished task does not move the progress', () => {
  const d = journeyProgressDetails(weighted(plain('a', 'done', 60), focused('b', 'in_progress', 10, 60, 3000)), 'weighted');
  assert.equal(d.progress, 50);
  assert.equal(d.totalMinutes, 120);
  assert.equal(d.missingEstimates, 0);
});

test('an estimate changed before any focus is the size, even when the original is older', () => {
  assert.equal(taskSizeMinutes({ estimated_minutes: 20, original_estimated_minutes: 60, focus_seconds: 0 }), 20);
  assert.equal(taskSizeMinutes({ estimated_minutes: 90, original_estimated_minutes: 60, focus_seconds: 600 }), 90);
  assert.equal(taskSizeMinutes({ estimated_minutes: 0 }), 0);
});

test('an event without a duration keeps 30 minutes busy', () => {
  const [b] = importantEventsToBusy([{ id: 'e', starts_at: '2027-01-11T08:00:00Z', duration_minutes: null }]);
  assert.equal(b.end - b.start, 30 * 60_000);
  assert.equal(eventMinutes({ duration_minutes: 45 }), 45);
  assert.deepEqual(importantEventsToBusy([{ id: 'x', starts_at: 'nope' }, { id: 'y', starts_at: '2027-01-11T08:00:00Z', status: 'cancelled' }]), []);
});

test('events of excluded Spaces are dropped; personal events stay', () => {
  const ev = [{ id: 1, workspace_id: 'w1' }, { id: 2, workspace_id: 'w2' }, { id: 3, workspace_id: null }];
  assert.deepEqual(withoutSpaces(ev, new Set(['w2'])).map((e) => e.id), [1, 3]);
  assert.equal(withoutSpaces(ev, null), ev);
});
