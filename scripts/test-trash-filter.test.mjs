import test from 'node:test';
import assert from 'node:assert/strict';
import { dropTrashed, trashedTaskIds, withoutTrashedLinks } from '../src/lib/trashFilter.js';

const trash = { task: new Set(['t1']), file: new Set(['f1']), space: new Set(['s1']) };
const ids = (rows) => rows.map((r) => r.id);

test('trashed items and everything inside a trashed Space are dropped', () => {
  assert.deepEqual(ids(dropTrashed('task', [{ id: 't1', workspace_id: 's2' }, { id: 't2', workspace_id: 's1' }, { id: 't3', workspace_id: 's2' }], trash)), ['t3']);
  assert.deepEqual(ids(dropTrashed('event', [{ id: 'e1', workspace_id: 's1' }, { id: 'e2', workspace_id: null }], trash)), ['e2']);
  assert.deepEqual(dropTrashed('file', null, trash), []);
});
test('a file forgets a trashed task and gets the link back after a restore', () => {
  const files = [{ id: 'f2', workspace_id: 's2', linked_task_id: 't1' }, { id: 'f3', workspace_id: 's2', linked_task_id: 't3' }];
  assert.deepEqual(dropTrashed('file', files, trash).map((f) => f.linked_task_id), [null, 't3']);
  assert.equal(dropTrashed('file', files, { ...trash, task: new Set() })[0].linked_task_id, 't1');
  assert.equal(files[0].linked_task_id, 't1', 'the loaded row is not changed');
});
test('milestones ignore trashed tasks without losing the stored link', () => {
  const journey = { id: 'j', milestones: [{ id: 'm', task_ids: ['t1', 't2', 't3'] }, { id: 'n' }] };
  const gone = trashedTaskIds([{ id: 't2', workspace_id: 's1' }, { id: 't3', workspace_id: 's2' }], trash);
  assert.deepEqual(withoutTrashedLinks(journey, gone).milestones.map((m) => m.task_ids), [['t3'], []]);
  assert.deepEqual(journey.milestones[0].task_ids, ['t1', 't2', 't3']);
  assert.equal(withoutTrashedLinks(journey, new Set()), journey);
});
