// Focus timer ownership: a session started by one account is never resumed, finalized
// or saved for another account on the same browser.
//
// The "database" below mirrors the real rules that matter here:
//  - focus_sessions insert RLS: `with check (auth.uid() = user_id)`;
//  - `client_session_key` is unique, inserts use `on conflict do nothing`;
//  - the task RPC (`record_task_focus_session`) records the row as `auth.uid()`.
// Every assertion checks the stored `user_id`, not just whether a save was called.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  adoptStoredFocusState,
  bindFocusOwner,
  canOverwriteStoredState,
  canPersistForOwner,
  focusStateForAuth,
  focusStateOwner,
  persistAsOwner,
  restoreForUser,
} from '../src/features/focus/focusOwnership.js';
import {
  createInitialFocusState,
  endedUntaskedSession,
  pauseFocusTimer,
  selectFocusTask,
  startFocusTimer,
  stopFocusTimer,
} from '../src/features/focus/focusTracking.js';

const A = 'user-a';
const B = 'user-b';
const at = (m) => Date.UTC(2026, 11, 15, 8, 0) + m * 60000;

/** Browser auth (the Supabase client's session) + a database with the real rules. */
function world() {
  const auth = { uid: null };
  const rows = [];
  const db = {
    // recordUntaskedFocusSession: insert with an explicit user_id, checked by RLS.
    insertUntasked(session, userId) {
      if (!auth.uid || userId !== auth.uid) return { error: { code: '42501', message: 'RLS' } };
      if (rows.some((r) => r.client_session_key === session.clientSessionKey)) return { error: null, recorded: false };
      rows.push({ user_id: userId, task_id: null, client_session_key: session.clientSessionKey, elapsed_seconds: session.elapsedSeconds });
      return { error: null, recorded: true };
    },
    // record_task_focus_session RPC: the row belongs to whoever is signed in (auth.uid()).
    rpcTaskSession(finalized) {
      if (!auth.uid) return { error: { message: 'not signed in' } };
      if (rows.some((r) => r.client_session_key === finalized.clientSessionKey)) return { error: null, duplicate: true };
      rows.push({ user_id: auth.uid, task_id: finalized.taskId, client_session_key: finalized.clientSessionKey, elapsed_seconds: finalized.sessionElapsedSec });
      return { error: null, recorded: true };
    },
  };
  const signedIn = async () => auth.uid;
  return { auth, rows, db, signedIn };
}

/** A minimal tab: same ownership rules and storage handling as FocusContext. */
function tab(storage, w) {
  const t = { state: createInitialFocusState() };
  t.onAuth = (userId) => {
    const next = focusStateForAuth({ current: t.state, stored: storage.value, userId, nowMs: at(0) });
    if (!next.changed) return next;
    t.state = next.state;
    t.pending = next.pending;
    if (next.clearStorage) storage.value = null;
    else storage.value = JSON.parse(JSON.stringify(next.state));
    return next;
  };
  t.apply = (nextState, nowMs) => {
    const owner = focusStateOwner(t.state);
    const bound = bindFocusOwner(nextState, owner);
    const untasked = endedUntaskedSession(t.state, bound, nowMs);
    t.state = bound;
    if (owner && canOverwriteStoredState(storage.value, bound)) storage.value = JSON.parse(JSON.stringify(bound));
    return { owner, untasked };
  };
  t.saveUntasked = (row, owner) => persistAsOwner(owner, w.signedIn, (uid) => w.db.insertUntasked(row, uid));
  t.saveTask = (finalized, owner) => persistAsOwner(owner, w.signedIn, () => w.db.rpcTaskSession(finalized));
  return t;
}

describe('focus ownership rules', () => {
  it('stored state is adopted only by its owner; legacy unowned state is not adopted', () => {
    const owned = bindFocusOwner(createInitialFocusState(), A);
    assert.equal(adoptStoredFocusState(owned, A), owned);
    assert.equal(adoptStoredFocusState(owned, B), null);
    assert.equal(adoptStoredFocusState(createInitialFocusState(), A), null);
    assert.equal(adoptStoredFocusState(owned, null), null);
  });

  it('saving requires the owner to be the signed-in account', () => {
    assert.equal(canPersistForOwner(A, A), true);
    assert.equal(canPersistForOwner(A, B), false);
    assert.equal(canPersistForOwner(A, null), false);
    assert.equal(canPersistForOwner(null, null), false);
  });

  it('a stale tab cannot overwrite another account’s stored timer', () => {
    const storedB = bindFocusOwner(createInitialFocusState(), B);
    assert.equal(canOverwriteStoredState(storedB, bindFocusOwner(createInitialFocusState(), A)), false);
    assert.equal(canOverwriteStoredState(storedB, bindFocusOwner(createInitialFocusState(), B)), true);
    assert.equal(canOverwriteStoredState(null, bindFocusOwner(createInitialFocusState(), A)), true);
    assert.equal(canOverwriteStoredState(null, createInitialFocusState()), false); // never write an unowned timer
  });
});

describe('1. A starts, signs out, B signs in: nothing is saved under B', () => {
  it('B gets a fresh timer and no recovered effects from A’s session', async () => {
    const w = world();
    const storage = { value: null };
    const tabA = tab(storage, w);
    w.auth.uid = A;
    tabA.onAuth(A);
    tabA.apply(startFocusTimer(tabA.state, at(0)).state, at(0));
    assert.equal(focusStateOwner(storage.value), A);

    // Sign-out from elsewhere (token expiry / other tab), then B signs in on this browser.
    w.auth.uid = null;
    tabA.onAuth(null);
    w.auth.uid = B;
    const switched = tabA.onAuth(B);
    assert.equal(switched.state.sessionKey, null);
    assert.equal(focusStateOwner(switched.state), B);
    assert.equal(switched.pending.finalizedFocus, null);
    assert.equal(switched.pending.untaskedSession, null);
    assert.deepEqual(w.rows, []);
  });

  it('even with A’s stored timer still present (direct A → B switch), B never inherits it', () => {
    const storedA = bindFocusOwner(startFocusTimer(createInitialFocusState(), at(0)).state, A);
    // Long enough that A's phase would have "completed" on restore.
    const restored = restoreForUser(storedA, B, at(60));
    assert.equal(restored.state.sessionKey, null);
    assert.equal(restored.state.running, false);
    assert.equal(focusStateOwner(restored.state), B);
    assert.equal(restored.finalizedFocus, null);
    assert.equal(restored.completedSession, null);
    assert.equal(restored.untaskedSession, null);
  });

  it('A’s own sign-out flow saves the session with user_id = A while A is signed in', async () => {
    const w = world();
    const t = tab({ value: null }, w);
    w.auth.uid = A;
    t.onAuth(A);
    const running = startFocusTimer(t.state, at(0)).state;
    t.apply(running, at(0));
    // prepareSignOut: stop + save for the owner, before auth is cleared.
    const owner = focusStateOwner(t.state);
    const stopped = stopFocusTimer(t.state, at(12)).state;
    const row = endedUntaskedSession(t.state, stopped, at(12));
    await t.saveUntasked(row, owner);
    w.auth.uid = null;
    w.auth.uid = B;
    assert.deepEqual(w.rows.map((r) => [r.user_id, r.elapsed_seconds]), [[A, 720]]);
  });
});

describe('2. A pending save is never retried or replayed under B', () => {
  it('a save that starts after the switch is dropped, for untasked and task sessions', async () => {
    const w = world();
    w.auth.uid = A;
    const t = tab({ value: null }, w);
    t.onAuth(A);
    const started = t.state = bindFocusOwner(startFocusTimer(t.state, at(0)).state, A);
    const stopped = stopFocusTimer(started, at(5)).state;
    const untasked = endedUntaskedSession(started, stopped, at(5));

    w.auth.uid = B; // account switched before the queued save ran
    const r1 = await t.saveUntasked(untasked, A);
    const r2 = await t.saveTask({ taskId: 't-a', clientSessionKey: 'fs_task', sessionElapsedSec: 300 }, A);
    assert.equal(r1.skipped, 'owner_not_signed_in');
    assert.equal(r2.skipped, 'owner_not_signed_in');
    assert.deepEqual(w.rows, []); // in particular, no row with user_id = B
  });

  it('even if a save slipped past the check, the untasked row carries A and the database rejects it', () => {
    const w = world();
    w.auth.uid = B;
    const res = w.db.insertUntasked({ clientSessionKey: 'fs_x', elapsedSeconds: 60 }, A);
    assert.equal(res.error.code, '42501');
    assert.deepEqual(w.rows, []);
  });

  it('the check reads the live client session, not a stale value', async () => {
    const w = world();
    w.auth.uid = A;
    const calls = [];
    const save = async (uid) => { calls.push(uid); return w.db.insertUntasked({ clientSessionKey: 'k', elapsedSeconds: 1 }, uid); };
    const pending = persistAsOwner(A, w.signedIn, save);
    await pending;
    w.auth.uid = B;
    await persistAsOwner(A, w.signedIn, save); // the "retry" under B
    assert.deepEqual(calls, [A]);
    assert.deepEqual(w.rows.map((r) => r.user_id), [A]);
  });

  it('a failing session lookup is treated as signed out', async () => {
    const res = await persistAsOwner(A, async () => { throw new Error('offline'); }, () => assert.fail('must not save'));
    assert.equal(res.skipped, 'owner_not_signed_in');
  });
});

describe('3. Sign-out clears the user’s timer state', () => {
  it('clears memory and storage, including a selected task and session goal', () => {
    const w = world();
    const storage = { value: null };
    const t = tab(storage, w);
    t.onAuth(A);
    let s = selectFocusTask(t.state, { id: 'task-a', title: 'A private task', status: 'todo', estimated_minutes: 30 }, at(0)).state;
    s = { ...startFocusTimer(s, at(0)).state, sessionGoal: 'A’s goal' };
    t.apply(s, at(0));
    assert.equal(storage.value.activeTaskId, 'task-a');

    const out = t.onAuth(null);
    assert.equal(out.clearStorage, true);
    assert.equal(storage.value, null);
    assert.equal(t.state.activeTaskId, null);
    assert.equal(t.state.sessionGoal, '');
    assert.equal(t.state.sessionKey, null);
    assert.equal(focusStateOwner(t.state), null);
  });
});

describe('4. B’s new session belongs to B', () => {
  it('saved with user_id = B', async () => {
    const w = world();
    const t = tab({ value: null }, w);
    w.auth.uid = A; t.onAuth(A);
    w.auth.uid = null; t.onAuth(null);
    w.auth.uid = B; t.onAuth(B);
    const { owner } = t.apply(startFocusTimer(t.state, at(0)).state, at(0));
    assert.equal(owner, B);
    const { untasked } = t.apply(stopFocusTimer(t.state, at(20)).state, at(20));
    await t.saveUntasked(untasked, focusStateOwner(t.state));
    assert.deepEqual(w.rows.map((r) => [r.user_id, r.elapsed_seconds]), [[B, 1200]]);
  });
});

describe('5. Refresh does not duplicate a session', () => {
  it('the owner resumes the same session key, and saving it twice keeps one row', async () => {
    const w = world();
    w.auth.uid = A;
    const storage = { value: null };
    const t1 = tab(storage, w);
    t1.onAuth(A);
    t1.apply(startFocusTimer(t1.state, at(0)).state, at(0));
    const key = t1.state.sessionKey;

    const t2 = tab(storage, w); // the page after refresh
    t2.onAuth(A);
    assert.equal(t2.state.sessionKey, key);
    assert.equal(focusStateOwner(t2.state), A);
    assert.equal(t2.state.running, true);

    const { untasked } = t2.apply(stopFocusTimer(t2.state, at(10)).state, at(10));
    await t2.saveUntasked(untasked, A);
    await t2.saveUntasked(untasked, A); // e.g. a repeated flush
    assert.equal(w.rows.length, 1);
    assert.deepEqual([w.rows[0].user_id, w.rows[0].elapsed_seconds], [A, 600]);
  });

  it('a session that ended while the page was closed is recovered for its owner only', () => {
    const storedA = bindFocusOwner(startFocusTimer(createInitialFocusState(), at(0)).state, A);
    const mine = restoreForUser(storedA, A, at(60));
    assert.equal(mine.owner, A);
    assert.ok(mine.untaskedSession);
    assert.equal(mine.untaskedSession.clientSessionKey, storedA.sessionKey);
  });
});

describe('6. Multiple tabs', () => {
  it('two tabs of the same account finishing the same session store one row', async () => {
    const w = world();
    w.auth.uid = A;
    const storage = { value: null };
    const t1 = tab(storage, w);
    t1.onAuth(A);
    t1.apply(startFocusTimer(t1.state, at(0)).state, at(0));
    const t2 = tab(storage, w);
    t2.onAuth(A);
    const r1 = t1.apply(stopFocusTimer(t1.state, at(8)).state, at(8)).untasked;
    const r2 = t2.apply(stopFocusTimer(t2.state, at(9)).state, at(9)).untasked;
    assert.equal(r1.clientSessionKey, r2.clientSessionKey);
    await t1.saveUntasked(r1, A);
    await t2.saveUntasked(r2, A);
    assert.equal(w.rows.length, 1);
    assert.equal(w.rows[0].user_id, A);
    assert.equal(w.rows[0].elapsed_seconds, 480); // counted once
  });

  it('task sessions from two tabs are recorded once (the RPC reports the duplicate)', async () => {
    const w = world();
    w.auth.uid = A;
    const t = tab({ value: null }, w);
    const fin = { taskId: 'task-a', clientSessionKey: 'fs_same', sessionElapsedSec: 300 };
    await t.saveTask(fin, A);
    const second = await t.saveTask(fin, A);
    assert.equal(second.duplicate, true);
    assert.deepEqual(w.rows.map((r) => r.user_id), [A]);
  });

  it('account changed in another tab: the stale tab can neither save nor overwrite B’s timer', async () => {
    const w = world();
    const storage = { value: null };
    w.auth.uid = A;
    const stale = tab(storage, w);
    stale.onAuth(A);
    stale.apply(startFocusTimer(stale.state, at(0)).state, at(0));

    // Tab 2 signs A out and B in; the stale tab has not received the event yet.
    w.auth.uid = B;
    const fresh = tab(storage, w);
    fresh.onAuth(B);
    fresh.apply(startFocusTimer(fresh.state, at(1)).state, at(1));
    const bKey = fresh.state.sessionKey;

    // Stale tab A stops its timer before its auth event arrives.
    const { untasked } = stale.apply(stopFocusTimer(stale.state, at(5)).state, at(5));
    const res = await stale.saveUntasked(untasked, focusStateOwner(stale.state));
    assert.equal(res.skipped, 'owner_not_signed_in');
    assert.deepEqual(w.rows, []);
    assert.equal(focusStateOwner(storage.value), B);
    assert.equal(storage.value.sessionKey, bKey);

    // Then the stale tab learns about B: it drops A's state and picks up B's own timer.
    stale.onAuth(B);
    assert.equal(stale.state.sessionKey, bKey);
    assert.equal(focusStateOwner(stale.state), B);
  });
});

describe('7. Existing timer behaviour is unchanged, and ownership survives it', () => {
  it('pause, resume, stop keep the owner and log one stopped row for A', async () => {
    const w = world();
    w.auth.uid = A;
    const t = tab({ value: null }, w);
    t.onAuth(A);
    t.apply(startFocusTimer(t.state, at(0)).state, at(0));
    assert.equal(t.apply(pauseFocusTimer(t.state, at(3)).state, at(3)).untasked, null);
    assert.equal(focusStateOwner(t.state), A);
    t.apply(startFocusTimer(t.state, at(4)).state, at(4));
    const { untasked } = t.apply(stopFocusTimer(t.state, at(9)).state, at(9));
    assert.equal(focusStateOwner(t.state), A);
    await t.saveUntasked(untasked, A);
    assert.deepEqual(w.rows.map((r) => [r.user_id, r.elapsed_seconds]), [[A, 480]]);
  });

  it('a task-linked session is finalized by the task path (not the untasked path), owned by A', async () => {
    const w = world();
    w.auth.uid = A;
    const t = tab({ value: null }, w);
    t.onAuth(A);
    t.apply(selectFocusTask(t.state, { id: 'task-a', status: 'todo', estimated_minutes: 30 }, at(0)).state, at(0));
    t.apply(startFocusTimer(t.state, at(0)).state, at(0));
    const result = stopFocusTimer(t.state, at(10));
    const { untasked } = t.apply(result.state, at(10));
    assert.equal(untasked, null);
    assert.ok(result.finalizedFocus);
    await t.saveTask(result.finalizedFocus, A);
    assert.equal(w.rows.length, 1);
    assert.deepEqual([w.rows[0].user_id, w.rows[0].task_id], [A, 'task-a']);
  });
});

describe('Reproduction: the old flow attributed A’s session to B', () => {
  it('old: restore whatever is stored, save as the current user → row with user_id = B', async () => {
    const { restoreFocusState } = await import('../src/features/focus/focusTracking.js');
    const w = world();
    // A starts a task-less session; the old stored state had no owner.
    const storedByA = startFocusTimer(createInitialFocusState(), at(0)).state;
    w.auth.uid = B; // A signed out, B signed in on the same browser
    const restored = restoreFocusState(storedByA, at(3)).state; // old: B continues A's timer
    assert.equal(restored.sessionKey, storedByA.sessionKey);
    const row = endedUntaskedSession(restored, stopFocusTimer(restored, at(7)).state, at(7));
    w.db.insertUntasked(row, w.auth.uid); // old: saved for userIdRef.current
    assert.deepEqual(w.rows.map((r) => r.user_id), [B]); // the bug

    // New flow, same situation: nothing is inherited and nothing is saved.
    const w2 = world();
    w2.auth.uid = B;
    const next = restoreForUser(bindFocusOwner(storedByA, A), B, at(3));
    assert.equal(next.state.sessionKey, null);
    assert.equal(next.untaskedSession, null);
    assert.deepEqual(w2.rows, []);
  });
});
