// Two tabs of the same account on the same focus session.
//
// Source of truth for elapsed time: each tab's in-memory timer (startedAtMs +
// accumulatedPhaseSec), mirrored to localStorage; the database progress
// (task_assignees.focus_seconds) only receives what a tab says is unsaved
// (checkpoint delta = elapsed - checkpointFlushedSec, finalize unsaved = elapsed - checkpointFlushedSec).
// A tab acting on an old copy therefore re-sends time another tab already saved.
//
// These tests SIMULATE the tabs (shared storage object) and the database (two fake
// write paths: the current one, and the owner-guarded idempotent one from migration
// 20261231180000). The real SQL is covered by supabase/tests/focus_session_owner_guard.test.sql.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { adoptExternalFocusState, bindFocusOwner, canOverwriteStoredState, focusStateOwner } from '../src/features/focus/focusOwnership.js';
import {
  createInitialFocusState,
  pauseFocusTimer,
  selectFocusTask,
  startFocusTimer,
  stopFocusTimer,
} from '../src/features/focus/focusTracking.js';

const A = 'user-a';
const min = (m) => Date.UTC(2026, 11, 15, 8, 0) + m * 60000;
const TASK = { id: 'task-1', status: 'todo', estimated_minutes: 60 };
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

/** Current write path: checkpoint adds the delta; finalize adds `unsaved`, once per key. */
function currentDb() {
  const db = { focusSeconds: 0, sessions: new Set() };
  db.checkpoint = (cp) => { db.focusSeconds += cp.deltaSeconds; };
  db.finalize = (f) => {
    if (db.sessions.has(f.clientSessionKey)) return { duplicate: true };
    db.sessions.add(f.clientSessionKey);
    db.focusSeconds += f.unsavedFocusSeconds;
    return { recorded: true };
  };
  return db;
}

/** Owner-guarded path (same logic as the migration): idempotent per session key. */
function guardedDb() {
  const db = { focusSeconds: 0, sessions: new Set(), flushed: new Map() };
  db.checkpoint = (cp) => {
    const prev = db.flushed.get(cp.sessionKey) || 0;
    const delta = Math.max(0, cp.flushedTotalSec - prev);
    db.flushed.set(cp.sessionKey, prev + delta);
    db.focusSeconds += delta;
  };
  db.finalize = (f) => {
    if (db.sessions.has(f.clientSessionKey)) return { duplicate: true };
    db.sessions.add(f.clientSessionKey);
    const flushed = Math.max(db.flushed.get(f.clientSessionKey) || 0, f.checkpointSeconds);
    db.focusSeconds += Math.max(0, f.sessionElapsedSeconds - flushed);
    return { recorded: true };
  };
  return db;
}

/** A tab. `sync: true` = the fix (take the stored copy before acting, follow writes). */
function makeTab(storage, db, { sync }) {
  const tab = { state: null };
  tab.load = () => { tab.state = bindFocusOwner(createInitialFocusState(clone(storage.value) || {}), A); };
  const current = () => {
    if (sync) {
      const adopted = adoptExternalFocusState(tab.state, clone(storage.value));
      if (adopted) tab.state = adopted;
    }
    return tab.state;
  };
  const run = (result) => {
    const next = bindFocusOwner(result.state, focusStateOwner(tab.state));
    tab.state = next;
    if (canOverwriteStoredState(storage.value, next)) storage.value = clone(next);
    if (result.pauseCheckpoint) db.checkpoint(result.pauseCheckpoint);
    if (result.finalizedFocus) db.finalize(result.finalizedFocus);
    return result;
  };
  tab.select = (task, t) => run(selectFocusTask(current(), task, min(t)));
  tab.start = (t) => run(startFocusTimer(current(), min(t)));
  tab.pause = (t) => { const s = current(); return s.running ? run(pauseFocusTimer(s, min(t))) : null; };
  tab.stop = (t) => run(stopFocusTimer(current(), min(t)));
  tab.state = bindFocusOwner(createInitialFocusState(), A);
  return tab;
}

function twoTabs(db, sync) {
  const storage = { value: null };
  const t1 = makeTab(storage, db, { sync });
  t1.select(TASK, 0);
  t1.start(0);
  const t2 = makeTab(storage, db, { sync });
  t2.load(); // opened while the session runs
  return { storage, t1, t2 };
}

describe('Reproduction (before the fix): a stale tab counts the same interval twice', () => {
  it('tab 1 pauses at 10 min, tab 2 (old copy) stops at 12 min → 22 min saved for 12', () => {
    const db = currentDb();
    const { t1, t2 } = twoTabs(db, false);
    t1.pause(10); // saves 600
    t2.stop(12); // old copy: unsaved = 720, checkpoint 0
    assert.equal(db.focusSeconds, 1320);
  });

  it('both tabs pause the same running session → the shared interval is saved twice', () => {
    const db = currentDb();
    const { t1, t2 } = twoTabs(db, false);
    t1.pause(10);
    t2.pause(10);
    assert.equal(db.focusSeconds, 1200);
  });
});

describe('After the fix: tabs act on the latest shared copy', () => {
  it('tab 2 sees the pause, so stopping adds nothing more', () => {
    const db = currentDb();
    const { t1, t2 } = twoTabs(db, true);
    t1.pause(10);
    t2.stop(12);
    assert.equal(db.focusSeconds, 600);
  });

  it('pause in tab 1, resume + stop in tab 2: each second counted once', () => {
    const db = currentDb();
    const { t1, t2 } = twoTabs(db, true);
    t1.pause(10);
    t2.start(11);
    t2.stop(13);
    assert.equal(db.focusSeconds, 720); // 10 + 2 minutes
    assert.equal(db.sessions.size, 1);
  });

  it('second pause in another tab is a no-op (already paused)', () => {
    const db = currentDb();
    const { t1, t2 } = twoTabs(db, true);
    t1.pause(10);
    assert.equal(t2.pause(10), null);
    assert.equal(db.focusSeconds, 600);
  });

  it('both tabs stop: one session row, one count', () => {
    const db = currentDb();
    const { t1, t2 } = twoTabs(db, true);
    t1.stop(10);
    t2.stop(10);
    assert.equal(db.sessions.size, 1);
    assert.equal(db.focusSeconds, 600);
  });

  it('pause / resume state stays consistent across tabs', () => {
    const db = currentDb();
    const { storage, t1, t2 } = twoTabs(db, true);
    t1.pause(5);
    t2.start(6);
    assert.equal(storage.value.running, true);
    t1.pause(8);
    assert.equal(storage.value.running, false);
    assert.equal(storage.value.checkpointFlushedSec, 7 * 60);
    assert.equal(db.focusSeconds, 7 * 60);
  });
});

describe('Simultaneous actions (no time to sync): the database must count once', () => {
  // Two tabs acting at the same instant from the same old copy cannot be serialized in
  // the browser. Only the server can make it safe: migration 20261231180000.
  function staleTabs(db) {
    const storage = { value: null };
    const t1 = makeTab(storage, db, { sync: false });
    t1.select(TASK, 0);
    t1.start(0);
    const t2 = makeTab(storage, db, { sync: false });
    t2.load();
    return { t1, t2 };
  }

  it('current path: double count (residual until the migration is applied)', () => {
    const db = currentDb();
    const { t1, t2 } = staleTabs(db);
    t1.pause(10);
    t2.pause(10);
    assert.equal(db.focusSeconds, 1200);
  });

  it('guarded path: the same interval from two tabs counts once', () => {
    const db = guardedDb();
    const { t1, t2 } = staleTabs(db);
    t1.pause(10);
    t2.pause(10);
    assert.equal(db.focusSeconds, 600);
  });

  it('guarded path: a stale tab finalizing uses the server total, not its own', () => {
    const db = guardedDb();
    const { t1, t2 } = staleTabs(db);
    t1.pause(10);
    t2.stop(12); // its copy says checkpoint 0, unsaved 720
    assert.equal(db.focusSeconds, 720);
  });

  it('the checkpoint payload carries the session total the server needs', () => {
    const s = startFocusTimer(selectFocusTask(createInitialFocusState(), TASK, min(0)).state, min(0)).state;
    const r = pauseFocusTimer(s, min(4));
    assert.equal(r.pauseCheckpoint.flushedTotalSec, 240);
    assert.equal(r.pauseCheckpoint.sessionKey, s.sessionKey);
  });
});

describe('Cross-tab adoption never crosses accounts', () => {
  it('a tab does not adopt another account’s stored timer', () => {
    const mine = bindFocusOwner(createInitialFocusState(), A);
    const other = bindFocusOwner(startFocusTimer(createInitialFocusState(), min(0)).state, 'user-b');
    assert.equal(adoptExternalFocusState(mine, other), null);
    assert.equal(adoptExternalFocusState(createInitialFocusState(), other), null); // signed-out tab
    assert.equal(adoptExternalFocusState(mine, null), null);
  });

  it('adopted state keeps the owner', () => {
    const mine = bindFocusOwner(createInitialFocusState(), A);
    const stored = bindFocusOwner(startFocusTimer(createInitialFocusState(), min(0)).state, A);
    const adopted = adoptExternalFocusState(mine, clone(stored));
    assert.equal(focusStateOwner(adopted), A);
    assert.equal(adopted.sessionKey, stored.sessionKey);
    assert.equal(adopted.running, true);
  });
});
