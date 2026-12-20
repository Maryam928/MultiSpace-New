import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildBoardAxis, foldHours, othersOnTask } from '../src/lib/planning/boardAxis.js';

const h = (n) => n * 60;
const opts = (over) => ({ lo: h(9), hi: h(17), hourPx: 76, ...over });

describe('schedule board axis', () => {
  it('folds a run of empty hours into one strip', () => {
    const a = buildBoardAxis([{ start: h(9), end: h(10) }], opts());
    assert.equal(a.rows.length, 2);
    assert.deepEqual([a.folds[0].from, a.folds[0].to], [h(10), h(17)]);
    assert.ok(a.height < 76 * 8 / 3);
  });
  it('keeps a single empty hour, and hours the person opened', () => {
    const items = [{ start: h(9), end: h(10) }, { start: h(11), end: h(17) }];
    assert.equal(buildBoardAxis(items, opts()).folds.length, 0);
    const first = buildBoardAxis([{ start: h(9), end: h(10) }], opts());
    const open = buildBoardAxis([{ start: h(9), end: h(10) }], opts({ opened: new Set(foldHours(first.folds[0])) }));
    assert.equal(open.folds.length, 0);
    assert.equal(open.rows.length, 8);
  });
  it('a long session is shorter than its hours, and a short one stays readable', () => {
    const long = buildBoardAxis([{ start: h(9), end: h(14) }], opts());
    assert.ok(long.y(h(14)) - long.y(h(9)) < 76 * 5 * 0.65);
    const short = buildBoardAxis([{ start: h(9), end: h(9) + 15 }], opts());
    assert.ok(short.y(h(9) + 15) - short.y(h(9)) >= 30);
  });
  it('a short task gets the height it asks for', () => {
    const a = buildBoardAxis([{ start: h(9), end: h(9) + 15, minPx: 50 }], opts());
    assert.ok(a.y(h(9) + 15) - a.y(h(9)) >= 50);
  });
  it('a one-minute task gets its room without pushing the next one aside or enlarging the whole hour', () => {
    const items = [{ start: h(9), end: h(9) + 1, minPx: 50 }, { start: h(9) + 1, end: h(10), minPx: 50 }];
    for (const stretch of [1, 2]) {
      const a = buildBoardAxis(items, opts({ stretch }));
      assert.ok(a.y(h(9) + 1) - a.y(h(9)) >= 49.9);
      assert.ok(a.y(h(10)) <= 76 * stretch + 50);
      assert.ok(Math.abs(a.minuteAt(a.y(h(9) + 1)) - h(9) - 1) < 0.01);
      assert.ok(Math.abs(a.minuteAt(a.y(h(9) + 40)) - h(9) - 40) < 0.01);
      assert.equal(a.y(h(17)), a.height);
    }
  });
  it('position and time convert both ways, in order', () => {
    const a = buildBoardAxis([{ start: h(9) + 30, end: h(12) }, { start: h(15), end: h(15) }], opts({ stretch: 1.3 }));
    let last = -1;
    for (let m = h(9); m <= h(17); m += 15) {
      assert.ok(a.y(m) > last);
      last = a.y(m);
      assert.ok(Math.abs(a.minuteAt(a.y(m)) - m) < 0.01, `${m}`);
    }
    assert.equal(a.y(h(17)), a.height);
    assert.equal(a.y(0), 0);
    assert.equal(a.minuteAt(1e6), h(17));
  });
  it('a deadline keeps its hour visible', () => {
    const a = buildBoardAxis([{ start: h(13), end: h(13) }], opts());
    assert.ok(a.rows.some((r) => !r.folded && r.from === h(13)));
  });
  it('a short break stays readable inside a long session, and still folds when nothing else is there', () => {
    const breaks = [{ start: h(11), end: h(11) + 20 }];
    const a = buildBoardAxis([{ start: h(9), end: h(14) }], opts({ breaks }));
    assert.ok(a.y(h(11) + 20) - a.y(h(11)) >= 16);
    assert.equal(buildBoardAxis([{ start: h(9), end: h(10) }], opts({ breaks })).folds[0].from, h(10));
  });
  it('an empty day folds whole', () => {
    const a = buildBoardAxis([], opts({ foldPx: 200 }));
    assert.equal(a.rows.length, 1);
    assert.equal(a.height, 200);
  });
});

describe('people on a task', () => {
  it('lists the others once, never the person', () => {
    assert.deepEqual(othersOnTask({ assignees: [{ user_id: 'me' }, { user_id: 'a' }, { user_id: 'a' }] }, 'me'), ['a']);
    assert.deepEqual(othersOnTask({ assignees: [{ user_id: 'me' }] }, 'me'), []);
    assert.deepEqual(othersOnTask({ user_id: 'someone' }, 'me'), []);
    assert.deepEqual(othersOnTask(undefined, 'me'), []);
  });
});
