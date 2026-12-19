// Focus sessions are never lost or counted twice (audit 2026-12-19: BUG-04, 05, 06, 09).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addPendingFocus, isFocusSaveSettled, isRetryableFocusError, pendingFocusKey, readPendingFocus, removePendingFocus } from '../src/features/focus/pendingFocusSaves.js';
import { applyFinalizedFocusToTask, createInitialFocusState, endedUntaskedSession, pauseFocusTimer, selectFocusTask, startFocusTimer, stopFocusTimer } from '../src/features/focus/focusTracking.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const T0 = Date.parse('2026-12-19T09:00:00Z');
const min = (n) => T0 + n * 60_000;
const TASK = { id: 't1', title: 'Private title', workspace_id: 'w1', status: 'todo', estimated_minutes: 60 };

test('pending sessions: kept per account, once per session, without the task title', () => {
  const st = memory();
  addPendingFocus('a', 'task', { clientSessionKey: 'k1', taskId: 't1', taskSnapshot: TASK }, st);
  addPendingFocus('a', 'task', { clientSessionKey: 'k1', taskId: 't1' }, st);
  addPendingFocus('a', 'untasked', { clientSessionKey: 'k2' }, st);
  assert.deepEqual(readPendingFocus('a', st).map((x) => [x.kind, x.session.clientSessionKey]), [['task', 'k1'], ['untasked', 'k2']]);
  assert.deepEqual(readPendingFocus('b', st), []);
  assert.ok(!st.getItem(pendingFocusKey('a')).includes('Private title'));
  removePendingFocus('a', 'k1', st);
  removePendingFocus('a', 'k2', st);
  assert.equal(st.m.size, 0);
});

test('pending sessions: damaged or unavailable storage is harmless', () => {
  const st = memory();
  st.setItem(pendingFocusKey('a'), '{broken');
  assert.deepEqual(readPendingFocus('a', st), []);
  assert.equal(addPendingFocus('a', 'task', { clientSessionKey: 'k' }, { getItem: () => null, setItem() { throw new Error('full'); } }), false);
});

test('only failures that can pass later are kept for another try', () => {
  for (const e of [{ message: 'TypeError: Failed to fetch', code: '' }, { code: 'PGRST301' }, { code: '57014' }, { code: '503' }]) assert.equal(isRetryableFocusError(e), true, JSON.stringify(e));
  for (const e of [null, { code: '42501' }, { code: '23514' }, { code: 'PGRST202' }]) assert.equal(isRetryableFocusError(e), false, JSON.stringify(e));
  assert.equal(isFocusSaveSettled({ skipped: 'owner_not_signed_in' }), false);
  assert.equal(isFocusSaveSettled({ deleted: true, error: null }), true);
  assert.equal(isFocusSaveSettled({ error: { code: '42501' } }), true);
});

test('choosing a task mid-session keeps one session of the real length', () => {
  const started = startFocusTimer(createInitialFocusState(), min(0)).state;
  const picked = selectFocusTask(started, TASK, min(10));
  assert.equal(endedUntaskedSession(started, picked.state, min(10)), null, 'nothing is logged at the moment of choosing');
  assert.deepEqual(picked.statusTransition, { taskId: 't1', status: 'in_progress' });
  const done = stopFocusTimer(picked.state, min(15)).finalizedFocus;
  assert.equal(done.sessionElapsedSeconds, 900);
  assert.equal(done.clientSessionKey, started.sessionKey);
  assert.equal(done.startedAt, started.sessionStartedAt);
});

test('choosing a task while paused does not start it; the next session has a new key', () => {
  const paused = pauseFocusTimer(startFocusTimer(createInitialFocusState(), min(0)).state, min(5)).state;
  const picked = selectFocusTask(paused, TASK, min(6));
  assert.equal(picked.statusTransition, null);
  assert.equal(picked.state.running, false);
  const stopped = stopFocusTimer(startFocusTimer(picked.state, min(10)).state, min(15));
  assert.equal(stopped.finalizedFocus.sessionElapsedSeconds, 600);
  assert.notEqual(startFocusTimer(stopped.state, min(20)).state.sessionKey, paused.sessionKey);
});

test('a task with no estimate is not completed by the timer', () => {
  const end = { clientSessionKey: 'z', sessionElapsedSeconds: 5, unsavedFocusSeconds: 5, checkpointSeconds: 0 };
  assert.equal(applyFinalizedFocusToTask({ ...TASK, estimated_minutes: 0 }, end).task.status, 'todo');
  assert.equal(applyFinalizedFocusToTask({ ...TASK, estimated_minutes: 10 }, { ...end, sessionElapsedSeconds: 600, unsavedFocusSeconds: 600 }).task.status, 'done');
});
