// Safe saving, full lists and account preferences (audit 2026-12-19: BUG-12, 15, 16, 31).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTaskChange, changedFields, newRequestId, taskBase } from '../src/lib/taskSave.js';
import { fetchAllPages } from '../src/lib/fetchAllPages.js';
import { accountAppearance, claimDevicePrefs, notificationPrefs, notifKey } from '../src/lib/accountPrefs.js';
import { friendlyTaskError } from '../src/services/tasks.helpers.js';

const store = (init = {}) => {
  const map = new Map(Object.entries(init));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

test('only changed fields are sent; the same moment written differently is not a change', () => {
  const base = taskBase({ id: 1, title: 'A', description: null, priority: 2, deadline: '2026-12-20T10:00:00+00:00' });
  assert.deepEqual(changedFields({ title: 'A', description: '', priority: 2, deadline: '2026-12-20T12:00:00+02:00' }, base), {});
  assert.deepEqual(changedFields({ title: 'B', status: 'done', deadline: '2026-12-21T10:00:00Z' }, base), { title: 'B', status: 'done', deadline: '2026-12-21T10:00:00Z' });
  assert.deepEqual(changedFields({ description: null }, taskBase({ description: 'old' })), { description: null });
  assert.deepEqual(changedFields({ title: 'A' }, null), { title: 'A' });
});

test('a live change updates, adds or removes one task and keeps the rest', () => {
  const list = [{ id: 'a', title: '1', local: true }, { id: 'b', title: '2' }];
  assert.deepEqual(applyTaskChange(list, { id: 'a', task: { id: 'a', title: 'x' } })[0], { id: 'a', title: 'x', local: true });
  assert.equal(applyTaskChange(list, { id: 'c', task: { id: 'c' } }).length, 3);
  assert.deepEqual(applyTaskChange(list, { id: 'a', deleted: true }).map((x) => x.id), ['b']);
  assert.equal(applyTaskChange(list, { id: 'z', deleted: true }), list);
  assert.equal(applyTaskChange(list, { id: 'c', task: { id: 'c', workspace_id: 2 } }, (x) => x.workspace_id === 1), list);
  assert.equal(applyTaskChange(list, { id: 'a', task: { id: 'a', workspace_id: 2 } }, (x) => x.workspace_id === 1).length, 1);
});

test('request ids are valid and different', () => {
  const a = newRequestId();
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(a, newRequestId());
});

test('every page is read, once; an error on a later page fails the read', async () => {
  const all = Array.from({ length: 25 }, (_, id) => ({ id }));
  const ok = await fetchAllPages(async (a, b) => ({ data: all.slice(a, b + 1), error: null }), 10);
  assert.equal(ok.data.length, 25);
  const exact = await fetchAllPages(async (a, b) => ({ data: all.slice(0, 20).slice(a, b + 1), error: null }), 10);
  assert.equal(exact.data.length, 20);
  const shifted = await fetchAllPages(async (a) => ({ data: a ? all.slice(9, 12) : all.slice(0, 10), error: null }), 10);
  assert.equal(shifted.data.length, 12);
  const bad = await fetchAllPages(async (a, b) => (a ? { data: null, error: { message: 'x' } } : { data: all.slice(a, b + 1), error: null }), 10);
  assert.equal(bad.error.message, 'x');
  assert.equal(bad.data, null);
});

test('appearance follows the account, and never the previous account on this browser', () => {
  const never = { id: 'B', preferred_theme: 'system', ui_preferences: {} };
  assert.deepEqual(accountAppearance(never, 'A'), { theme: 'system', preset: 'lavender-haze' });
  assert.deepEqual(accountAppearance(never, null), { theme: undefined, preset: undefined });
  assert.deepEqual(accountAppearance(never, 'B'), { theme: undefined, preset: undefined });
  assert.equal(accountAppearance({ id: 'A', preferred_theme: 'dark' }, null).theme, 'dark');
  assert.deepEqual(accountAppearance({ id: 'A', preferred_theme: 'dark', ui_preferences: { theme: 'system', preset: 'plum' } }, 'A'), { theme: 'system', preset: 'plum' });
});

test('notification choices: account, then this account\'s browser copy; the old shared copy goes to its owner only', () => {
  const s = store({ 'ms-notifications': '{"deadlines":false}' });
  claimDevicePrefs('A', s);
  assert.equal(notificationPrefs({ ui_preferences: {} }, 'A', s).deadlines, false);
  assert.equal(notificationPrefs({ ui_preferences: {} }, 'B', s).deadlines, true);
  assert.equal(notificationPrefs({ ui_preferences: { notifications: { deadlines: true } } }, 'A', s).deadlines, true);
  const t = store({ 'ms-notifications': '{"deadlines":false}', 'ms-prefs-owner': 'A' });
  claimDevicePrefs('B', t);
  assert.equal(t.getItem(notifKey('B')), null);
});

test('the app\'s own error codes survive being translated twice', () => {
  const first = friendlyTaskError({ code: 'P0001', hint: 'task_conflict', message: 'x' });
  assert.equal(first.code, 'task_conflict');
  assert.equal(friendlyTaskError(first), first);
  assert.equal(friendlyTaskError({ code: '23514', hint: 'task_dates_order', message: 'deadline' }).code, 'task_dates_order');
});
