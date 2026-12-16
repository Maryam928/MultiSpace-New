// SEC-03 (full audit 2026-12-15): a slow load must not write another account's
// (or an older) result into state. Simulates WorkspaceContext.loadData.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoadGuard } from '../src/lib/loadGuard.js';

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

/** A tiny model of the provider: live user + the rows shown on screen. */
function makeProvider() {
  const guard = createLoadGuard();
  const state = { liveUser: null, rows: [] };
  async function load(userId, fetchRows) {
    const token = guard.begin(userId);
    if (!userId) { state.rows = []; return; }
    const rows = await fetchRows();
    if (!guard.isCurrent(token, state.liveUser)) return; // the fix
    state.rows = rows;
  }
  return { guard, state, load };
}

test("A's slow load finishing after B signed in is dropped (old bug reproduction)", async () => {
  const p = makeProvider();
  const slowA = deferred();
  p.state.liveUser = 'A';
  const loadA = p.load('A', () => slowA.promise);

  // A signs out, B signs in, B's load finishes first.
  p.state.liveUser = null;
  await p.load(null);
  p.state.liveUser = 'B';
  await p.load('B', async () => ['B-task']);
  assert.deepEqual(p.state.rows, ['B-task']);

  slowA.resolve(['A-private-task']);
  await loadA;
  assert.deepEqual(p.state.rows, ['B-task'], "A's rows must never replace B's");
});

test('an older load of the same account cannot overwrite a newer one', async () => {
  const p = makeProvider();
  p.state.liveUser = 'A';
  const first = deferred();
  const second = deferred();
  const l1 = p.load('A', () => first.promise);
  const l2 = p.load('A', () => second.promise);
  second.resolve(['new']);
  await l2;
  first.resolve(['old']);
  await l1;
  assert.deepEqual(p.state.rows, ['new']);
});

test('a load finishing after sign-out writes nothing', async () => {
  const p = makeProvider();
  p.state.liveUser = 'A';
  const slow = deferred();
  const l = p.load('A', () => slow.promise);
  p.state.liveUser = null; // signed out, no new load yet
  slow.resolve(['A-task']);
  await l;
  assert.deepEqual(p.state.rows, []);
});

test('guard basics', () => {
  const g = createLoadGuard();
  const t1 = g.begin('A');
  assert.equal(g.isCurrent(t1, 'A'), true);
  assert.equal(g.isCurrent(t1, 'B'), false);
  assert.equal(g.isCurrent(t1, null), false);
  g.invalidate();
  assert.equal(g.isCurrent(t1, 'A'), false);
  const t2 = g.begin(null);
  assert.equal(g.isCurrent(t2, null), false, 'a signed-out load never counts as current data');
  assert.equal(g.isCurrent(undefined, 'A'), false);
});
