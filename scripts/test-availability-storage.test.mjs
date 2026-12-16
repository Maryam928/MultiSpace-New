// SEC-02 (full audit 2026-12-15): planning availability on a shared browser.
// Each account has its own device copy; the old device-wide copy is never read.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVAILABILITY_STORAGE_KEY,
  availabilityStorageKey,
  defaultAvailability,
  discardLegacyAvailability,
  hasStoredAvailability,
  loadAvailability,
  saveAvailability,
} from '../src/lib/planning/availability.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    keys: () => [...data.keys()],
  };
}

const A = 'user-a';
const B = 'user-b';
const hoursOfA = {
  timeZone: 'Africa/Cairo',
  days: { 0: [{ start: '07:00', end: '11:00' }] },
  breaks: [],
  unavailable: [{ start: '2026-12-20T08:00:00.000Z', end: '2026-12-20T12:00:00.000Z', label: 'Doctor appointment' }],
};

test('each account gets its own key; no key without a user', () => {
  assert.equal(availabilityStorageKey(A), `${AVAILABILITY_STORAGE_KEY}:${A}`);
  assert.notEqual(availabilityStorageKey(A), availabilityStorageKey(B));
  assert.equal(availabilityStorageKey(null), null);
  assert.equal(availabilityStorageKey(''), null);
});

test("account B never sees account A's hours or labels on the same browser", () => {
  const storage = memoryStorage();
  assert.equal(saveAvailability(A, hoursOfA, storage), true);
  assert.deepEqual(loadAvailability(A, storage), hoursOfA);

  const forB = loadAvailability(B, storage);
  assert.deepEqual(forB.unavailable, []);
  assert.ok(!JSON.stringify(forB).includes('Doctor appointment'));
  assert.equal(hasStoredAvailability(B, storage), false, 'B has nothing to upload to its account');
  assert.equal(hasStoredAvailability(A, storage), true);
});

test('the old device-wide copy is ignored, then removed', () => {
  const storage = memoryStorage({ [AVAILABILITY_STORAGE_KEY]: JSON.stringify(hoursOfA) });
  // Reproduces the old bug's input: a device-wide copy left by someone else.
  assert.deepEqual(loadAvailability(B, storage).unavailable, []);
  assert.equal(hasStoredAvailability(B, storage), false);
  discardLegacyAvailability(storage);
  assert.equal(storage.getItem(AVAILABILITY_STORAGE_KEY), null);
});

test('signed out: defaults only, nothing written', () => {
  const storage = memoryStorage();
  saveAvailability(A, hoursOfA, storage);
  assert.deepEqual(loadAvailability(null, storage).unavailable, defaultAvailability().unavailable);
  assert.equal(saveAvailability(null, hoursOfA, storage), false);
  assert.equal(hasStoredAvailability(null, storage), false);
  assert.deepEqual(storage.keys(), [availabilityStorageKey(A)]);
});

test('broken storage never throws', () => {
  const broken = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
    removeItem: () => { throw new Error('denied'); },
  };
  assert.ok(loadAvailability(A, broken).days);
  assert.equal(saveAvailability(A, hoursOfA, broken), false);
  assert.equal(hasStoredAvailability(A, broken), false);
  assert.doesNotThrow(() => discardLegacyAvailability(broken));
  const corrupt = memoryStorage({ [availabilityStorageKey(A)]: '{not json' });
  assert.ok(loadAvailability(A, corrupt).days);
});
