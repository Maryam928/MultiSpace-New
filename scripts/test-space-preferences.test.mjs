import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeSpacePreferences,
  isolatedSpaceIds,
  planningExcludedSpaceIds,
  withoutSpaces,
  legacySuspensionsToMigrate,
  hasSharedSuspension,
  isSpaceFrozen,
} from '../src/lib/spacePreferences.js';
import { friendlyTaskError, taskErrorMessage } from '../src/services/tasks.helpers.js';

// Suspension is shared on the Space row; isolation comes from this person's rows.
const spaces = [
  { id: 'a', user_id: 'me', is_suspended: false },
  { id: 'b', user_id: 'me', is_suspended: false },
  { id: 'c', user_id: 'other', is_suspended: true },
  { id: 'd', user_id: 'me', is_suspended: true },
];
const tasks = [
  { id: 't1', workspace_id: 'a', status: 'todo' },
  { id: 't2', workspace_id: 'b', status: 'in_progress' },
  { id: 't3', workspace_id: 'c', status: 'done' },
  { id: 't4', workspace_id: 'd', status: 'todo' },
  { id: 't5', workspace_id: null, status: 'todo' },
];
// a: active, b: isolated, c: suspended, d: suspended + isolated
const rows = [
  { workspace_id: 'b', is_isolated: true },
  { workspace_id: 'd', is_isolated: true },
];

test('the four combinations are kept apart', () => {
  const merged = mergeSpacePreferences(spaces, rows, []);
  const by = Object.fromEntries(merged.map((s) => [s.id, [s.is_isolated, s.is_suspended]]));
  assert.deepEqual(by, { a: [false, false], b: [true, false], c: [false, true], d: [true, true] });
});

test('global lists leave out isolated Spaces only; suspended stay listed', () => {
  const merged = mergeSpacePreferences(spaces, rows, []);
  const ids = withoutSpaces(tasks, isolatedSpaceIds(merged)).map((t) => t.id);
  assert.deepEqual(ids, ['t1', 't3', 't5']);
});

test('global planning leaves out isolated and suspended Spaces', () => {
  const merged = mergeSpacePreferences(spaces, rows, []);
  const ids = withoutSpaces(tasks, planningExcludedSpaceIds(merged)).map((t) => t.id);
  assert.deepEqual(ids, ['t1', 't5']);
});

test('filtering never changes task data', () => {
  const copy = structuredClone(tasks);
  const merged = mergeSpacePreferences(spaces, rows, []);
  withoutSpaces(tasks, planningExcludedSpaceIds(merged));
  assert.deepEqual(tasks, copy);
  assert.equal(withoutSpaces(tasks, new Set()), tasks);
});

test('isolation is personal; suspension is the same for every member', () => {
  // Member B has no isolation rows: nothing is isolated for B, but suspended Spaces stay suspended.
  const merged = mergeSpacePreferences(spaces, [], []);
  assert.equal(isolatedSpaceIds(merged).size, 0);
  assert.deepEqual([...planningExcludedSpaceIds(merged)].sort(), ['c', 'd']);
});

test('suspended Spaces are frozen; others are not', () => {
  const merged = mergeSpacePreferences(spaces, rows, []);
  assert.deepEqual(merged.filter(isSpaceFrozen).map((s) => s.id), ['c', 'd']);
});

test('before the freeze migration, the old browser-only suspension still works', () => {
  const legacySpaces = spaces.map(({ is_suspended, ...rest }) => rest);
  assert.equal(hasSharedSuspension(legacySpaces), false);
  const merged = mergeSpacePreferences(legacySpaces, null, ['b']);
  assert.equal(merged.find((s) => s.id === 'b').is_suspended, true);
  assert.equal(merged.some((s) => s.is_isolated), false);
});

test('after the freeze migration, the Space row wins over the old browser list', () => {
  const merged = mergeSpacePreferences(spaces, rows, ['b']);
  assert.equal(merged.find((s) => s.id === 'b').is_suspended, false);
});

test('old browser suspensions move to the Space row only for owned Spaces not suspended yet', () => {
  assert.deepEqual(legacySuspensionsToMigrate(spaces, ['a', 'b', 'c', 'd'], 'me'), ['a', 'b']);
  assert.deepEqual(legacySuspensionsToMigrate(spaces, ['a'], null), []);
  const legacySpaces = spaces.map(({ is_suspended, ...rest }) => rest);
  assert.deepEqual(legacySuspensionsToMigrate(legacySpaces, ['a'], 'me'), []);
});

test('a write refused by a frozen Space gets a clear message', () => {
  const err = { message: 'space_suspended', hint: 'This Space is suspended. Resume it to make changes.', code: '42501' };
  assert.equal(friendlyTaskError(err).code, 'space_suspended');
  assert.equal(taskErrorMessage(err, (k) => (k === 'spacePrefs.frozenError' ? 'frozen!' : k)), 'frozen!');
});
