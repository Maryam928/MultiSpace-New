/**
 * MultiSpace · Schedule board · hours with a height that fits their content
 * -------------------------------------------------------------------------
 * A fixed height per hour leaves big empty areas and very tall long sessions.
 * Here each hour gets a height from what happens in it:
 *   - something starts or ends in it  → full height (taller for short items)
 *   - only the middle of a long item  → short
 *   - empty                           → short; a run of empty hours folds to one strip
 * Every column shares the axis, so the same time is on the same line everywhere.
 * Pure: minutes of the day in, pixels out, and back.
 */
export const FOLD_MIN_HOURS = 2;
const HOUR = 60;
const EMPTY_PX = 48;
const INSIDE_PX = 34;
const FOLD_PX = 40;
const SHORT_HOUR_PX = 132;
const MAX_HOUR_PX = 200;
/** A short item should be at least this tall, so its name is readable. */
const READABLE_PX = 30;
/** Room for the word "Break" inside a short break. */
const BREAK_PX = 17;

/**
 * @param {Array<{ start: number, end: number, minPx?: number }>} items  minutes; a deadline has start === end.
 *   `minPx`: the height this item needs to be readable (default READABLE_PX).
 * @param {{ lo: number, hi: number, hourPx: number, opened?: Set<number>, breaks?: Array<{ start: number, end: number }>, foldPx?: number, stretch?: number }} options
 *   `breaks` make their hour tall enough to read, but don't keep an empty one from folding.
 *   `opened`: hours (their first minute) the person unfolded. `stretch` ≥ 1 enlarges everything but the folds.
 */
export function buildBoardAxis(items, { lo, hi, hourPx, opened = new Set(), breaks = [], foldPx = FOLD_PX, stretch = 1 }) {
  const hours = [];
  for (let from = lo; from < hi; from += HOUR) {
    const to = from + HOUR;
    const touching = items.filter((it) => (it.end > it.start ? it.end > from && it.start < to : it.start >= from && it.start < to));
    const edges = touching.filter((it) => (it.start >= from && it.start < to) || (it.end > from && it.end < to));
    let px = EMPTY_PX;
    if (edges.length) {
      const needed = edges.filter((it) => it.end > it.start).map((it) => {
        const own = it.minPx ?? READABLE_PX;
        // Only a task that has to show its Space may take the tallest hour.
        return Math.min((own / Math.max(it.end - it.start, 1)) * HOUR, own > READABLE_PX ? MAX_HOUR_PX : SHORT_HOUR_PX);
      });
      px = Math.max(hourPx, ...needed);
    } else if (touching.length) px = INSIDE_PX;
    for (const b of breaks) {
      const inside = Math.min(b.end, to) - Math.max(b.start, from);
      if (inside > 0) px = Math.max(px, Math.min((BREAK_PX / inside) * HOUR, hourPx));
    }
    hours.push({ from, to, px, empty: touching.length === 0 });
  }

  const rows = [];
  for (let i = 0; i < hours.length; ) {
    let j = i;
    while (j < hours.length && hours[j].empty && !opened.has(hours[j].from)) j += 1;
    if (j - i >= FOLD_MIN_HOURS) {
      rows.push({ from: hours[i].from, to: hours[j - 1].to, px: foldPx, folded: true });
      i = j;
    } else {
      rows.push({ from: hours[i].from, to: hours[i].to, px: hours[i].px * stretch, folded: false });
      i += 1;
    }
  }
  let top = 0;
  for (const row of rows) {
    row.top = top;
    top += row.px;
  }
  const height = top;

  const y = (minute) => {
    const m = Math.min(Math.max(minute, lo), hi);
    const row = rows.find((r) => m < r.to) || rows[rows.length - 1];
    return row ? row.top + ((m - row.from) / (row.to - row.from)) * row.px : 0;
  };
  const minuteAt = (pos) => {
    const p = Math.min(Math.max(pos, 0), height);
    const row = rows.find((r) => p < r.top + r.px) || rows[rows.length - 1];
    return row ? Math.min(row.to, row.from + ((p - row.top) / row.px) * (row.to - row.from)) : lo;
  };
  return { rows, folds: rows.filter((r) => r.folded), height, y, minuteAt };
}

/** The hours a fold covers, to add to `opened`. */
export function foldHours(fold) {
  const out = [];
  for (let m = fold.from; m < fold.to; m += HOUR) out.push(m);
  return out;
}

/** Ids of the people on a task other than `userId` (empty: it's theirs alone). */
export function othersOnTask(task, userId) {
  return [...new Set((task?.assignees || []).map((a) => a?.user_id && String(a.user_id)).filter((id) => id && id !== String(userId)))];
}
