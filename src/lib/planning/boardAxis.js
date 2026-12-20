/**
 * MultiSpace · Schedule board · hours with a height that fits their content
 * -------------------------------------------------------------------------
 * A fixed height per hour leaves big empty areas and very tall long sessions.
 * Here each hour gets a height from what happens in it:
 *   - something starts or ends in it  → full height (taller for short items)
 *   - only the middle of a long item  → short
 *   - empty                           → short; a run of empty hours folds to one strip
 * A very short item (a minute, say) widens only its own minutes, so it stays
 * readable and whatever comes next starts below it instead of beside it.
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
 *   `opened`: hours (their first minute) the person unfolded. `stretch` ≥ 1 enlarges everything but the folds
 *   and the room added for very short items (`extra` in the result).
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
        const hour = (own / (it.end - it.start)) * HOUR;
        // Only a task that has to show its Space may take the tallest hour.
        // One too short even for that gets its room below, without enlarging the whole hour.
        return hour <= (own > READABLE_PX ? MAX_HOUR_PX : SHORT_HOUR_PX) ? hour : 0;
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

  // Each row is cut where an item starts or ends; inside a piece, time runs evenly.
  const timed = items
    .map((it) => ({ start: Math.max(it.start, lo), end: Math.min(it.end, hi), own: it.minPx ?? READABLE_PX }))
    .filter((it) => it.end > it.start)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start));
  const pieces = rows.flatMap((row) => {
    const cuts = [...new Set([row.from, ...timed.flatMap((it) => [it.start, it.end]).filter((m) => m > row.from && m < row.to), row.to])].sort((a, b) => a - b);
    return cuts.slice(1).map((to, i) => ({ row, from: cuts[i], to, px: ((to - cuts[i]) / (row.to - row.from)) * row.px }));
  });
  // Shortest first: room added for a short item also counts for the longer ones around it.
  let extra = 0;
  for (const it of timed) {
    const inside = pieces.filter((p) => p.from >= it.start && p.to <= it.end);
    const missing = it.own - inside.reduce((sum, p) => sum + p.px, 0);
    if (missing <= 0.01) continue;
    for (const p of inside) {
      const add = missing * ((p.to - p.from) / (it.end - it.start));
      p.px += add;
      p.row.px += add;
    }
    extra += missing;
  }

  let height = 0;
  for (const piece of pieces) {
    if (piece.from === piece.row.from) piece.row.top = height;
    piece.top = height;
    height += piece.px;
  }

  const y = (minute) => {
    const m = Math.min(Math.max(minute, lo), hi);
    const piece = pieces.find((p) => m < p.to) || pieces[pieces.length - 1];
    return piece ? piece.top + ((m - piece.from) / (piece.to - piece.from)) * piece.px : 0;
  };
  const minuteAt = (pos) => {
    const at = Math.min(Math.max(pos, 0), height);
    const piece = pieces.find((p) => at < p.top + p.px) || pieces[pieces.length - 1];
    return piece ? Math.min(piece.to, piece.from + ((at - piece.top) / piece.px) * (piece.to - piece.from)) : lo;
  };
  return { rows, pieces, folds: rows.filter((r) => r.folded), height, extra, y, minuteAt };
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
