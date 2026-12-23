import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_EVENT_FILTERS, countdownKey, daysUntil, filterEvents, findEventClash, splitEvents } from '../src/features/scheduler/eventsBoard.js';

const TZ = 'Africa/Cairo';
const now = Date.parse('2026-12-19T20:00:00Z'); // 10 PM in Cairo
const ev = (id, startsAt, extra = {}) => ({ id, title: id, starts_at: startsAt, duration_minutes: 60, status: 'scheduled', event_type: 'other', impact: 'medium', ...extra });
const ids = (list) => list.map((e) => e.id);

test('coming events are soonest first; finished, cancelled and past ones are newest first', () => {
  const { coming, ended } = splitEvents([
    ev('later', '2027-01-05T10:00:00Z'),
    ev('running', '2026-12-19T19:30:00Z'),
    ev('past', '2026-12-10T10:00:00Z'),
    ev('cancelled', '2026-12-25T10:00:00Z', { status: 'cancelled' }),
    ev('done', '2026-12-01T10:00:00Z', { status: 'completed' }),
    ev('broken', null),
  ], now);
  assert.deepEqual(ids(coming), ['running', 'later']);
  assert.deepEqual(ids(ended), ['cancelled', 'past', 'done']);
});

test('filters combine: text, type, space, importance, open preparation', () => {
  const list = [
    ev('Exam', '2026-12-25T10:00:00Z', { location: 'Hall B', event_type: 'competition', impact: 'critical', workspace_id: 'w1' }),
    ev('Call', '2026-12-26T10:00:00Z', { event_type: 'appointment' }),
  ];
  const run = (patch, prep) => ids(filterEvents(list, { ...EMPTY_EVENT_FILTERS, ...patch }, prep));
  assert.deepEqual(run({}), ['Exam', 'Call']);
  assert.deepEqual(run({ query: ' hall b' }), ['Exam']);
  assert.deepEqual(run({ type: 'appointment' }), ['Call']);
  assert.deepEqual(run({ space: 'personal' }), ['Call']);
  assert.deepEqual(run({ space: 'w1' }), ['Exam']);
  assert.deepEqual(run({ importantOnly: true }), ['Exam']);
  assert.deepEqual(run({ prepOnly: true }, (e) => ({ openCount: e.id === 'Call' ? 2 : 0 })), ['Call']);
  assert.deepEqual(run({ prepOnly: true, importantOnly: true }, (e) => ({ openCount: e.id === 'Call' ? 2 : 0 })), []);
});

test('days left are calendar days in the schedule time zone', () => {
  assert.equal(daysUntil(Date.parse('2026-12-19T23:00:00Z'), now, TZ), 1); // 1 AM tomorrow in Cairo
  const key = (startsAt) => countdownKey(ev('x', startsAt), now, TZ).key;
  assert.equal(key('2026-12-19T19:30:00Z'), 'now');
  assert.equal(key('2026-12-19T21:00:00Z'), 'today');
  assert.equal(key('2026-12-20T10:00:00Z'), 'tomorrow');
  assert.equal(key('2026-12-21T10:00:00Z'), 'two');
  assert.equal(key('2026-12-24T10:00:00Z'), 'few');
  assert.equal(key('2027-01-08T10:00:00Z'), 'many');
  assert.equal(key('2027-03-29T10:00:00Z'), 'many'); // 100 days
});

test('two events cannot share time; touching, closed and other people\'s events are fine', () => {
  const mine = { user_id: 'me' };
  const dentist = ev('dentist', '2026-12-24T15:00:00Z', mine);
  const draft = (startsAt, extra = {}) => ({ title: 'session', starts_at: startsAt, duration_minutes: 120, status: 'scheduled', ...extra });
  const clash = (d, list = [dentist], id = null) => findEventClash(d, list, { userId: 'me', id })?.id ?? null;
  assert.equal(clash(draft('2026-12-24T15:00:00Z')), 'dentist');
  assert.equal(clash(draft('2026-12-24T13:30:00Z')), 'dentist');
  assert.equal(clash(draft('2026-12-24T13:00:00Z')), null); // ends as it starts
  assert.equal(clash(draft('2026-12-24T16:00:00Z')), null); // starts as it ends
  assert.equal(clash(draft('2026-12-24T15:00:00Z'), [{ ...dentist, status: 'cancelled' }]), null);
  assert.equal(clash(draft('2026-12-24T15:00:00Z', { status: 'completed' })), null);
  const theirs = { ...dentist, user_id: 'other', workspace_id: 'w1' };
  assert.equal(clash(draft('2026-12-24T15:00:00Z'), [theirs]), null);
  assert.equal(clash(draft('2026-12-24T15:00:00Z', { workspace_id: 'w1' }), [theirs]), 'dentist');
});

test('editing: an event never clashes with itself, and an old clash can be renamed but not moved onto another', () => {
  const a = ev('a', '2026-12-24T15:00:00Z', { user_id: 'me' });
  const b = ev('b', '2026-12-24T15:30:00Z', { user_id: 'me' });
  const run = (d, list = [a, b]) => findEventClash(d, list, { userId: 'me', id: 'a' })?.id ?? null;
  assert.equal(run({ ...a, title: 'new name' }), null);
  assert.equal(run({ ...a, starts_at: '2026-12-24T15:10:00Z' }), 'b');
  assert.equal(run({ ...a, starts_at: '2026-12-24T15:10:00Z' }, [a]), null);
  assert.equal(run(a, [{ ...a, status: 'cancelled' }, b]), 'b'); // reopening it
});
