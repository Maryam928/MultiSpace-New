import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, CalendarDays, CheckCircle2, ChevronsDownUp, ChevronsUpDown, CircleDashed, CircleSlash2, Flag, MapPin, Pause, Pin, Play, Redo2, Target, Users } from 'lucide-react';
import Avatar from '../../../components/ui/Avatar';
import { PriorityBadge, StatusBadge } from '../../../components/ui/Badge';
import { MINUTE_MS, buildBoardAxis, calendarDayHours, foldHours, othersOnTask, subtractIntervals, toMs, zonedParts, zonedTimeToUtc } from '../../../lib/planning';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

/**
 * What is being dragged right now: a planned session, or a task from the
 * "not scheduled" list. Native drag events can't read their payload while
 * dragging, so it lives here and both sides read it.
 */
export const scheduleDrag = { current: null };

const SNAP = 15;
const MIN_SPAN = 8 * 60;
const GUTTER = '3.75rem';
const VIEW = {
  week: { hourPx: 88, minCol: 92 },
  day: { hourPx: 100, minCol: 200 },
};
/** In the week, even a short task keeps room for its name and its Space. */
const WEEK_TASK_PX = 50;
const EMPTY_DAY_PX = 260;
/** How long a dragged task waits over folded hours before they open. */
const SPRING_MS = 300;
const ORDER = { event: 0, busy: 1, block: 2 };
/** Height of one row of details on a card (deadline, session number, badges), and the gap between rows. */
const DETAIL_ROW = { day: 20, week: 16 };
const DETAIL_GAP = 2;
/** How a session looks once it is more than a plan. */
const SESSION_LOOK = {
  in_progress: { icon: Play, text: 'text-sky-700 dark:text-sky-300', box: 'ring-1 ring-sky-400/60' },
  paused: { icon: Pause, text: 'text-ink-600 dark:text-ink-300', box: 'ring-1 ring-ink-300/70 dark:ring-ink-600' },
  started: { icon: CircleDashed, text: 'text-ink-600 dark:text-ink-300', box: '' },
  completed: { icon: CheckCircle2, text: 'text-emerald-700 dark:text-emerald-300', box: 'opacity-75' },
  missed: { icon: CircleSlash2, text: 'text-rose-600 dark:text-rose-300', box: 'border-dashed opacity-75' },
  rescheduled: { icon: Redo2, text: 'text-amber-700 dark:text-amber-300', box: 'border-dashed opacity-75' },
};

/** The instant of a wall-clock minute of a day (right on clock-change days too). */
const instantOf = (day, minute, tz) => zonedTimeToUtc(day.year, day.month, day.day, minute, tz);

const minuteOfDay = (ms, tz) => {
  const p = zonedParts(ms, tz);
  return p.hour * 60 + p.minute;
};

function compactTimeRange(timeFmt, start, end) {
  const startParts = timeFmt.formatToParts(start);
  const endParts = timeFmt.formatToParts(end);
  const startPeriod = startParts.find((part) => part.type === 'dayPeriod')?.value;
  const endPeriod = endParts.find((part) => part.type === 'dayPeriod')?.value;
  if (!startPeriod || startPeriod !== endPeriod) return `${timeFmt.format(start)} – ${timeFmt.format(end)}`;
  const clock = (parts) => parts.filter((part) => part.type !== 'dayPeriod').map((part) => part.value).join('').trim();
  // The two clocks stay in order inside right-to-left text; AM/PM follows the language.
  return `\u2066${clock(startParts)}–${clock(endParts)}\u2069 ${startPeriod}`;
}

function useLaneItems({ blocks, fixedEvents, busy, deadlines }) {
  return (lane, from, to) => {
    const inRange = (s, e) => e > from && s < to;
    if (lane.kind === 'events') {
      return [
        ...fixedEvents.filter((ev) => inRange(toMs(ev.start), toMs(ev.end))).map((ev) => ({ type: 'event', key: `ev-${ev.id}`, start: toMs(ev.start), end: toMs(ev.end), ev })),
        ...busy.filter((b) => inRange(toMs(b.start), toMs(b.end))).map((b, i) => ({ type: 'busy', key: `busy-${i}-${b.start}`, start: toMs(b.start), end: toMs(b.end), b })),
      ];
    }
    const same = (ws) => String(ws) === String(lane.id);
    return [
      ...blocks.filter((b) => same(b.workspaceId) && inRange(toMs(b.start), toMs(b.end))).map((b) => ({ type: 'block', key: `bl-${b.id}`, start: toMs(b.start), end: toMs(b.end), b })),
      ...deadlines.filter((d) => same(d.workspaceId) && toMs(d.at) >= from && toMs(d.at) < to).map((d) => ({ type: 'deadline', key: `dl-${d.taskId}`, start: toMs(d.at), end: toMs(d.at), d })),
    ];
  };
}

const FILTER_OF = { event: 'events', busy: 'busy', deadline: 'deadlines', block: 'tasks' };

/**
 * The schedule as a calendar: hours run down the side and every item sits at
 * its real time. Hours are as tall as their content needs and empty stretches
 * fold (see lib/planning/boardAxis.js). Week: one column per day. Day: one
 * column per Space that has something that day. Sessions can be dragged to another time or day, or dropped on
 * another session to swap the two; saving is the parent's job.
 */
export default function ScheduleTimeline(props) {
  const { days, availability, lanes, t, filters } = props;
  const dayView = days.length === 1;
  const laneItems = useLaneItems(props);
  const shown = (it) => !filters || filters[FILTER_OF[it.type]] !== false;

  const columns = useMemo(() => {
    if (dayView) {
      const day = days[0];
      const used = lanes
        .map((lane) => ({ key: `lane-${lane.id}`, day, lane, items: laneItems(lane, day.startMs, day.endMs).filter(shown) }))
        .filter((col) => col.items.length > 0);
      // An empty day keeps one plain column, so a task can still be dropped on it.
      return used.length ? used : [{ key: 'lane-none', day, lane: null, items: [] }];
    }
    return days.map((day) => {
      const items = lanes.flatMap((lane) => laneItems(lane, day.startMs, day.endMs).map((it) => ({ ...it, lane }))).filter(shown);
      const working = calendarDayHours(availability, day.weekday).work.length > 0;
      return { key: `day-${day.startMs}`, day, items, dayOff: !working && items.length === 0 };
    });
    // laneItems is rebuilt from these props on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayView, days, lanes, availability, filters, props.blocks, props.fixedEvents, props.busy, props.deadlines, props.tasksById]);

  const teamTasks = props.teamTasks || [];
  const emptyDay = dayView && columns[0].lane === null;

  return (
    <div className={props.fill ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-3'}>
      <CalendarGrid {...props} columns={columns} dayView={dayView} emptyDay={emptyDay} />
      {!emptyDay && props.emptyNote}
      {!props.fill && teamTasks.length > 0 && (
        <section className="rounded-2xl border border-ink-200 p-3 dark:border-ink-800">
          <h3 className="mb-2 text-xs font-semibold text-ink-700 dark:text-ink-200">{t('schedule.timeline.spaceTasksTitle')}</h3>
          <ul className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
            {teamTasks.map((item) => (
              <TeamTaskCard key={item.taskId} item={item} {...props} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/* ───────────────────────── grid ───────────────────────── */

function CalendarGrid(props) {
  const { columns, dayView, emptyDay, fill, days, availability, now, t, timeFmt, onOpenDay } = props;
  const tz = availability.timeZone;
  const cfg = dayView ? VIEW.day : VIEW.week;
  const scroller = useRef(null);
  const [ghost, setGhost] = useState(null);
  const [swapKey, setSwapKey] = useState(null);
  const [dragKey, setDragKey] = useState(null);
  const { locale } = timeFmt.resolvedOptions();
  const weekdayFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: tz }), [locale, tz]);
  const dayNumFmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone: tz }), [locale, tz]);
  const hourFmt = useMemo(() => new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' }), [locale]);

  const minuteIn = (ms, day) => (ms <= day.startMs ? 0 : ms >= day.endMs ? 1440 : minuteOfDay(ms, tz));

  // Visible hours: working hours of the days shown, plus anything placed in them.
  const [lo, hi] = useMemo(() => {
    let a = Infinity;
    let b = -Infinity;
    for (const day of days) {
      for (const r of calendarDayHours(availability, day.weekday).work) {
        a = Math.min(a, r.start);
        b = Math.max(b, r.end);
      }
    }
    for (const col of columns) {
      for (const it of col.items) {
        const s = minuteIn(it.start, col.day);
        a = Math.min(a, it.type === 'deadline' ? s - 30 : s);
        b = Math.max(b, it.type === 'deadline' ? s + 30 : minuteIn(it.end, col.day) || 1440);
      }
    }
    if (!Number.isFinite(a)) [a, b] = [9 * 60, 17 * 60];
    a = Math.max(0, Math.floor(a / 60) * 60);
    b = Math.min(1440, Math.ceil(b / 60) * 60);
    if (b - a < MIN_SPAN) b = Math.min(1440, a + MIN_SPAN);
    if (b - a < MIN_SPAN) a = Math.max(0, b - MIN_SPAN);
    return [a, b];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, days, availability, tz]);

  // Hours the person unfolded, forgotten when the board shows another period.
  const period = `${days[0].startMs}-${days.length}`;
  const [unfolded, setUnfolded] = useState({ period, hours: new Set() });
  const opened = useMemo(() => (unfolded.period === period ? unfolded.hours : new Set()), [unfolded, period]);
  const openFold = (fold) => setUnfolded({ period, hours: new Set([...opened, ...foldHours(fold)]) });

  // Sizes the layout depends on: the sticky header, and the room in the large window.
  const headRef = useRef(null);
  const [size, setSize] = useState({ head: 72, room: 0 });
  const measure = useCallback(() => {
    const next = { head: headRef.current?.offsetHeight || 72, room: scroller.current?.clientHeight || 0 };
    setSize((old) => (old.head === next.head && old.room === next.room ? old : next));
  }, []);
  useLayoutEffect(() => {
    measure();
    const watch = new ResizeObserver(measure);
    if (scroller.current) watch.observe(scroller.current);
    if (headRef.current) watch.observe(headRef.current);
    return () => watch.disconnect();
  }, [measure, emptyDay, period]);

  const axis = useMemo(() => {
    const items = columns.flatMap((col) => col.items.map((it) => {
      const start = minuteIn(it.start, col.day);
      return { start, end: it.type === 'deadline' ? start : Math.max(minuteIn(it.end, col.day) || 1440, start + 1), minPx: !dayView && it.type === 'block' ? WEEK_TASK_PX : undefined };
    }));
    const breaks = days.flatMap((day) => calendarDayHours(availability, day.weekday).breaks);
    const base = { lo, hi, hourPx: cfg.hourPx, opened, breaks, foldPx: emptyDay ? EMPTY_DAY_PX : undefined };
    const natural = buildBoardAxis(items, base);
    const folds = natural.folds.reduce((sum, f) => sum + f.px, 0);
    const room = size.room - size.head - 24 - folds;
    if (!fill || room <= natural.height - folds || natural.height === folds) return natural;
    return buildBoardAxis(items, { ...base, stretch: Math.min((room - natural.extra) / (natural.height - folds - natural.extra), 2.2) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, days, availability, lo, hi, cfg.hourPx, opened, dayView, emptyDay, fill, size, tz]);

  const px = axis.y;
  const bodyH = axis.height;
  const ticks = [...axis.rows.map((row) => row.from), hi];
  const hasOpened = opened.size > 0;
  const spring = useRef(null);
  const stopSpring = () => {
    clearTimeout(spring.current?.id);
    spring.current = null;
  };
  useEffect(() => stopSpring, []);
  /** A task held over folded hours opens them, so it can be dropped at an exact time. */
  const onFoldDragOver = (fold) => {
    if (!scheduleDrag.current || spring.current?.from === fold.from) return;
    stopSpring();
    spring.current = { from: fold.from, id: setTimeout(() => { spring.current = null; openFold(fold); }, SPRING_MS) };
  };

  const todayIndex = days.findIndex((d) => now >= d.startMs && now < d.endMs);
  const nowM = todayIndex >= 0 ? minuteIn(now, days[todayIndex]) : null;
  const nowVisible = nowM !== null && nowM >= lo && nowM <= hi;

  // Open at the first planned work (or now), not at the top of the window.
  const firstWork = props.blocks.map((b) => toMs(b.start)).filter((ms) => ms >= days[0].startMs && ms < days[days.length - 1].endMs).sort((x, y) => x - y)[0];
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const day = firstWork !== undefined ? days.find((d) => firstWork >= d.startMs && firstWork < d.endMs) || days[0] : null;
    const target = day ? minuteIn(firstWork, day) : nowVisible ? nowM : lo;
    el.scrollTop = Math.max(0, px(target) - cfg.hourPx * 0.75);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0].startMs, dayView, firstWork === undefined]);

  // A drag that ends anywhere clears the preview.
  useEffect(() => {
    const clear = () => {
      setGhost(null);
      setSwapKey(null);
      setDragKey(null);
    };
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, []);

  const canDropOn = (col) => {
    const d = scheduleDrag.current;
    if (!d) return false;
    if (!dayView) return true;
    if (columns.some((c) => String(c.lane?.id) === String(d.workspaceId))) return String(col.lane?.id) === String(d.workspaceId);
    return true; // its Space has no column that day yet: any column will do
  };
  const dropMinute = (e, el) => {
    const d = scheduleDrag.current;
    const r = el.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    let m = axis.minuteAt(frac * bodyH) - (d.grabMin || 0);
    m = Math.round(m / SNAP) * SNAP;
    return Math.min(Math.max(m, lo), Math.max(lo, hi - d.minutes));
  };
  const onColDragOver = (e, col) => {
    if (!canDropOn(col)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const m = dropMinute(e, e.currentTarget);
    const d = scheduleDrag.current;
    setSwapKey(null);
    if (ghost && ghost.colKey === col.key && ghost.start === m) return;
    setGhost({ colKey: col.key, start: m, minutes: d.minutes, refused: props.checkDrop?.(d, instantOf(col.day, m, tz)) || '' });
  };
  const onColDrop = (e, col) => {
    if (!canDropOn(col)) return;
    e.preventDefault();
    const d = scheduleDrag.current;
    const m = dropMinute(e, e.currentTarget);
    scheduleDrag.current = null;
    setGhost(null);
    const startMs = instantOf(col.day, m, tz);
    if (d.kind === 'block') props.onMoveBlock?.(d.b, startMs);
    else props.onPlaceTask?.(d.r, startMs);
  };
  const onColLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setGhost(null);
  };
  const startBlockDrag = (e, it) => {
    const r = e.currentTarget.getBoundingClientRect();
    const minutes = it.b.minutes || Math.round((it.end - it.start) / MINUTE_MS);
    const frac = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    // Hours differ in height, so the grabbed minute comes from the axis, not from the card's share.
    const top = px(minuteOfDay(it.start, tz));
    const grabMin = Math.min(minutes, axis.minuteAt(top + frac * (px(minuteOfDay(it.start, tz) + minutes) - top)) - minuteOfDay(it.start, tz));
    scheduleDrag.current = { kind: 'block', key: it.key, b: it.b, minutes, workspaceId: it.b.workspaceId, grabMin };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(it.b.taskId));
    setDragKey(it.key);
  };
  const swapTarget = (it, draggable) => {
    const d = scheduleDrag.current;
    return Boolean(d && d.kind === 'block' && draggable && d.key !== it.key);
  };
  const onBarDragOver = (e, it, draggable) => {
    if (!swapTarget(it, draggable)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    setGhost(null);
    setSwapKey(it.key);
  };
  const onBarDrop = (e, it, draggable) => {
    if (!swapTarget(it, draggable)) return;
    e.preventDefault();
    e.stopPropagation();
    const d = scheduleDrag.current;
    scheduleDrag.current = null;
    setSwapKey(null);
    props.onSwapBlocks?.(d.b, it.b);
  };

  const template = `${GUTTER} repeat(${columns.length}, minmax(${cfg.minCol}px, 1fr))`;

  return (
    <div
      ref={scroller}
      className={cn('isolate overflow-auto rounded-2xl border border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900', fill ? 'min-h-0 flex-1' : 'max-h-[44rem]')}
      role="region"
      aria-label={t('schedule.timeline.label')}
      tabIndex={0}
    >
      <div className="grid min-w-fit" style={{ gridTemplateColumns: template }}>
        {/* Column headers: above everything that scrolls under them (lines, flags, the drag preview) */}
        <div ref={headRef} className="sticky start-0 top-0 z-[60] grid place-items-center bg-white dark:bg-ink-900">
          {!emptyDay && (axis.folds.length > 0 || hasOpened) && (
            <button
              type="button"
              onClick={() => setUnfolded({ period, hours: new Set(axis.folds.length ? [...opened, ...axis.folds.flatMap(foldHours)] : []) })}
              className="grid size-8 place-items-center rounded-lg text-ink-500 transition hover:bg-ink-100 hover:text-ink-900 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-white"
              aria-label={t(axis.folds.length ? 'schedule.fold.showAll' : 'schedule.fold.hide')}
              title={t(axis.folds.length ? 'schedule.fold.showAll' : 'schedule.fold.hide')}
            >
              {axis.folds.length ? <ChevronsUpDown className="size-4" aria-hidden="true" /> : <ChevronsDownUp className="size-4" aria-hidden="true" />}
            </button>
          )}
        </div>
        {emptyDay && <div className="sticky top-0 z-50 h-3 bg-white dark:bg-ink-900" />}
        {!emptyDay && columns.map((col, i) => (
          <div key={`${col.key}-head`} className="sticky top-0 z-50 bg-white px-1 pt-2 pb-2 dark:bg-ink-900">
            <ColumnHeader col={col} dayView={dayView} today={!dayView && i === todayIndex} weekdayFmt={weekdayFmt} dayNumFmt={dayNumFmt} onOpenDay={onOpenDay} t={t} />
          </div>
        ))}

        {/* Hours */}
        <div className="sticky start-0 z-20 bg-white dark:bg-ink-900" style={{ gridRow: 2, gridColumn: 1, height: bodyH + 16 }}>
          <div className="relative mt-2" style={{ height: bodyH }}>
            {ticks.filter((m) => !nowVisible || Math.abs(px(m) - px(nowM)) >= 16).map((m) => (
              <span
                key={m}
                className="absolute end-2 -translate-y-1/2 whitespace-nowrap text-[11px] font-medium tabular-nums text-ink-400 dark:text-ink-500"
                style={{ top: px(m) }}
              >
                {hourFmt.format(m * MINUTE_MS)}
              </span>
            ))}
            {nowVisible && (
              <span
                className="absolute end-1 z-10 -translate-y-1/2 whitespace-nowrap rounded-md bg-brand-500 px-1 py-0.5 text-[10px] font-semibold tabular-nums text-on-brand"
                style={{ top: px(nowM) }}
              >
                {timeFmt.format(now)}
              </span>
            )}
          </div>
        </div>

        {columns.map((col, colIndex) => (
          <DayColumn
            key={`${col.key}-body`}
            gridColumn={colIndex + 2}
            headH={size.head}
            axis={axis}
            col={col}
            ctx={props}
            dayView={dayView}
            today={dayView ? todayIndex === 0 : colIndex === todayIndex}
            lo={lo}
            hi={hi}
            px={px}
            bodyH={bodyH}
            ticks={ticks}
            minuteIn={minuteIn}
            nowM={nowVisible ? nowM : null}
            ghost={ghost?.colKey === col.key ? ghost : null}
            swapKey={swapKey}
            dragKey={dragKey}
            onDragOver={(e) => onColDragOver(e, col)}
            onDrop={(e) => onColDrop(e, col)}
            onDragLeave={onColLeave}
            startBlockDrag={startBlockDrag}
            onBarDragOver={onBarDragOver}
            onBarDrop={onBarDrop}
          />
        ))}

        {/* Folded hours, across every column */}
        {axis.folds.length > 0 && (
          <div className="pointer-events-none relative z-[25]" style={{ gridRow: 2, gridColumn: '2 / -1', height: bodyH + 16 }}>
            {axis.folds.map((fold) => {
              const range = compactTimeRange(hourFmt, fold.from * MINUTE_MS, fold.to * MINUTE_MS);
              const drag = { onDragOver: () => onFoldDragOver(fold), onDragLeave: stopSpring };
              const style = { top: fold.top + 8, height: fold.px };
              if (emptyDay) {
                return (
                  <div key={fold.from} {...drag} style={style} className="pointer-events-auto absolute inset-x-0 flex flex-col items-center justify-center gap-2 bg-white px-4 text-center dark:bg-ink-900">
                    <CalendarDays className="size-7 text-ink-300 dark:text-ink-600" aria-hidden="true" />
                    {props.emptyNote || <p className="text-sm text-ink-500 dark:text-ink-400">{t('schedule.fold.none')}</p>}
                    <button type="button" data-fold onClick={() => openFold(fold)} className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-300">{t('schedule.fold.showAll')}</button>
                  </div>
                );
              }
              return (
                <button
                  key={fold.from}
                  type="button"
                  data-fold
                  {...drag}
                  onClick={() => openFold(fold)}
                  style={style}
                  title={t('schedule.fold.open')}
                  className="pointer-events-auto absolute inset-x-0 flex items-center border-y border-dashed border-ink-200 bg-ink-50 px-3 text-xs text-ink-500 transition hover:bg-ink-100 hover:text-ink-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500 dark:border-ink-700 dark:bg-ink-850 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
                >
                  {/* Sideways scroll on a phone keeps the label in sight. */}
                  <span className="sticky start-[4.5rem] flex items-center gap-2 whitespace-nowrap md:mx-auto">
                    <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden="true" />
                    <span><span className="tabular-nums">{range}</span> · {t('schedule.fold.none')}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ColumnHeader({ col, dayView, today, weekdayFmt, dayNumFmt, onOpenDay, t }) {
  if (dayView) {
    const lane = col.lane;
    const accent = lane.kind === 'space' ? getAccent(lane.color) : null;
    return (
      <div className="flex h-full min-h-10 items-center justify-center gap-2 rounded-xl bg-ink-50 px-2 text-center text-xs font-semibold text-ink-700 dark:bg-ink-800/60 dark:text-ink-200">
        {lane.kind === 'events' ? (
          <CalendarClock className="size-4 shrink-0 text-ink-500 dark:text-ink-400" aria-hidden="true" />
        ) : (
          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: accent.hex }} aria-hidden="true" />
        )}
        <span className="line-clamp-2">{lane.label}</span>
      </div>
    );
  }
  const mid = col.day.startMs + 12 * 60 * MINUTE_MS;
  return (
    <button
      type="button"
      onClick={() => onOpenDay?.(col.day)}
      title={t('schedule.timeline.openDay')}
      aria-current={today ? 'date' : undefined}
      className={cn(
        'flex w-full flex-col items-center rounded-xl py-1.5 transition',
        today
          ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-100 dark:bg-brand-500/15 dark:text-brand-200 dark:ring-brand-500/25'
          : 'bg-ink-50 hover:bg-ink-100 dark:bg-ink-800/60 dark:hover:bg-ink-800',
      )}
    >
      <span className={cn('text-[11px] font-medium', today ? '' : 'text-ink-500 dark:text-ink-400')}>{weekdayFmt.format(mid)}</span>
      <span className={cn('text-2xl font-semibold leading-8 tabular-nums', today ? '' : col.dayOff ? 'text-ink-400 dark:text-ink-500' : 'text-ink-900 dark:text-white')}>
        {dayNumFmt.format(mid)}
      </span>
    </button>
  );
}

/** Places overlapping items side by side; each gets its slot and the group's width. */
function packColumn(items, minuteIn, day, px, minPx) {
  const list = items
    .filter((it) => it.type !== 'deadline')
    .map((it) => {
      const s = minuteIn(it.start, day);
      const e = Math.max(minuteIn(it.end, day) || 1440, s + 1);
      return { it, s, e, top: px(s), bottom: Math.max(px(e), px(s) + minPx) };
    })
    .sort((a, b) => a.s - b.s || ORDER[a.it.type] - ORDER[b.it.type]);
  const placed = [];
  let group = [];
  let groupEnd = -1;
  const flush = () => {
    const slots = [];
    for (const p of group) {
      let slot = slots.findIndex((end) => end <= p.top);
      if (slot === -1) slot = slots.length;
      slots[slot] = p.bottom;
      p.slot = slot;
    }
    for (const p of group) p.slots = slots.length;
    placed.push(...group);
    group = [];
  };
  for (const p of list) {
    if (group.length && p.top >= groupEnd) flush();
    group.push(p);
    groupEnd = Math.max(groupEnd, p.bottom);
  }
  if (group.length) flush();
  return placed;
}

function DayColumn({ col, ctx, dayView, today, lo, hi, px, bodyH, ticks, minuteIn, nowM, ghost, swapKey, dragKey, gridColumn, headH, axis, onDragOver, onDrop, onDragLeave, startBlockDrag, onBarDragOver, onBarDrop }) {
  const { availability, timeFmt, t } = ctx;
  const { day } = col;
  // Back-to-back sessions stay in one lane; only real overlaps sit side by side.
  const placed = packColumn(col.items, minuteIn, day, px, 12);
  const deadlines = col.items.filter((it) => it.type === 'deadline');
  const hours = calendarDayHours(availability, day.weekday);
  const breaks = hours.breaks.filter((b) => b.end > lo && b.start < hi);
  // Everything that is neither work nor a break (a late night leaves a gap in the morning).
  const off = hours.work.length
    ? subtractIntervals([{ start: lo, end: hi }], [...hours.work, ...hours.breaks]).map((r) => [r.start, r.end])
    : [];
  // One-off time off, shaded like a break and named when it has a note.
  const timeOff = availability.unavailable
    .filter((u) => u.end > day.startMs && u.start < day.endMs)
    .map((u) => ({ start: minuteIn(u.start, day), end: minuteIn(u.end, day), label: u.label }))
    .filter((u) => u.end > lo && u.start < hi);

  return (
    <div className="border-s border-ink-100 pb-2 dark:border-ink-800" style={{ gridRow: 2, gridColumn, height: bodyH + 16 }}>
      <div
        className={cn('relative mt-2', col.dayOff && 'bg-ink-50/80 dark:bg-ink-800/30', today && !dayView && 'bg-brand-50/30 dark:bg-brand-500/[0.04]')}
        style={{ height: bodyH }}
        data-date={day.key}
        data-lane={col.lane?.id}
        data-from-minute={lo}
        data-to-minute={hi}
        data-axis={[...axis.pieces.map((piece) => `${piece.from}:${Math.round(piece.top)}`), `${hi}:${Math.round(bodyH)}`].join(' ')}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragLeave={onDragLeave}
      >
        {ticks.map((m) => (
          <div key={m} className="absolute inset-x-0 border-t border-ink-100 dark:border-ink-800/80" style={{ top: px(m) }} aria-hidden="true" />
        ))}
        {off.map(([a, b]) => (
          <div key={`off-${a}`} className="absolute inset-x-0 bg-ink-50/80 dark:bg-ink-800/25" style={{ top: px(a), height: px(b) - px(a) }} aria-hidden="true" />
        ))}
        {breaks.map((b) => (
          <div key={`br-${b.start}`} className="absolute inset-x-0 flex items-center justify-center overflow-hidden bg-ink-100/60 text-[10.5px] font-medium text-ink-500 dark:bg-ink-800/60 dark:text-ink-400" style={{ top: px(b.start), height: px(b.end) - px(b.start) }}>
            {px(b.end) - px(b.start) >= 16 && t('schedule.timeline.break')}
          </div>
        ))}
        {timeOff.map((u) => (
          <div key={`to-${u.start}`} className="absolute inset-x-0 flex justify-center overflow-hidden bg-ink-100/60 px-1 pt-2 text-[10.5px] font-medium text-ink-500 dark:bg-ink-800/60 dark:text-ink-400" style={{ top: px(u.start), height: px(u.end) - px(u.start) }}>
            <span className="truncate" dir="auto">{u.label || t('planner.avail.timeOff')}</span>
          </div>
        ))}
        {col.dayOff && (
          <span className="absolute inset-x-0 top-3 text-center text-xs font-medium text-ink-400 dark:text-ink-500">{t('schedule.timeline.dayOff')}</span>
        )}

        {placed.map(({ it, s, e, slot, slots }) => {
          const lane = col.lane || it.lane;
          const draggable = it.type === 'block' && Boolean(ctx.canDragBlock?.(it.b));
          const height = Math.max(px(e) - px(s) - 3, 24);
          const style = {
            position: 'absolute',
            top: px(s) + 1,
            height,
            insetInlineStart: `calc(${(slot / slots) * 100}% + 4px)`,
            width: `calc(${100 / slots}% - 8px)`,
          };
          if (it.type === 'block') {
            return (
              <div
                key={it.key}
                style={style}
                className={cn(
                  'z-20 rounded-xl transition-opacity',
                  draggable && 'cursor-grab active:cursor-grabbing',
                  dragKey === it.key && 'opacity-40',
                  swapKey === it.key && 'outline-2 outline-offset-2 outline-dashed outline-brand-500',
                )}
                draggable={draggable}
                onDragStart={draggable ? (ev) => startBlockDrag(ev, it) : undefined}
                onDragEnd={() => { scheduleDrag.current = null; }}
                onDragOver={(ev) => onBarDragOver(ev, it, draggable)}
                onDrop={(ev) => onBarDrop(ev, it, draggable)}
                title={swapKey === it.key ? t('schedule.drag.swapHint') : undefined}
              >
                <TaskCard it={it} lane={lane} ctx={ctx} height={height} dayView={dayView} headH={headH} />
              </div>
            );
          }
          if (it.type === 'event') return <div key={it.key} style={style} className="z-20"><EventCard it={it} ctx={ctx} height={height} /></div>;
          return (
            <div key={it.key} style={style} className="z-10 overflow-hidden rounded-xl border border-dashed border-ink-300 bg-white/80 px-2 py-1 text-[11px] text-ink-500 dark:border-ink-600 dark:bg-ink-900/70 dark:text-ink-400">
              <span className="block truncate font-medium">{it.b.inScope && it.b.title ? it.b.title : t('schedule.timeline.busy')}</span>
              {height > 36 && <span className="block truncate tabular-nums">{compactTimeRange(timeFmt, it.start, it.end)}</span>}
            </div>
          );
        })}

        {deadlines.map((it) => {
          const m = minuteIn(it.start, day);
          const label = t('schedule.timeline.deadline', { task: it.d.title, time: timeFmt.format(it.start) });
          return (
            <div key={it.key} className="pointer-events-none absolute inset-x-0 z-30 border-t-2 border-rose-500" style={{ top: px(m) }}>
              <span className="absolute -top-[5px] -start-[5px] size-2 rounded-full bg-rose-500" aria-hidden="true" />
              <button
                type="button"
                onClick={() => ctx.onSelectTask(String(it.d.taskId))}
                title={label}
                aria-label={label}
                className={cn('pointer-events-auto absolute start-1 flex max-w-[calc(100%-0.5rem)] items-center gap-1 whitespace-nowrap rounded-md bg-rose-50 px-1.5 py-px text-[10.5px] font-semibold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:ring-rose-500/30', px(m) < 20 ? 'top-0.5' : 'bottom-0.5')}
              >
                <Flag className="size-3 shrink-0" aria-hidden="true" />
                <span dir="auto" className="truncate">{it.d.title}</span>
              </button>
            </div>
          );
        })}

        {ghost && (
          <div
            className={cn(
              'pointer-events-none absolute inset-x-1 z-40 grid place-items-center overflow-hidden rounded-xl border-2 border-dashed text-center text-[11px] font-semibold tabular-nums',
              ghost.refused
                ? 'border-rose-500 bg-rose-50/90 text-rose-700 dark:bg-rose-950/80 dark:text-rose-200'
                : 'border-brand-500 bg-brand-50/80 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
            )}
            style={{ top: px(ghost.start), height: Math.max(px(ghost.start + ghost.minutes) - px(ghost.start), 24) }}
            aria-hidden="true"
          >
            <span className="line-clamp-2 max-w-full px-1 leading-tight">
              {compactTimeRange(timeFmt, instantOf(day, ghost.start, availability.timeZone), instantOf(day, ghost.start, availability.timeZone) + ghost.minutes * MINUTE_MS)}
            </span>
          </div>
        )}

        {today && nowM !== null && (
          <div className="pointer-events-none absolute inset-x-0 z-30 border-t-2 border-brand-500" style={{ top: px(nowM) }} aria-hidden="true">
            <span className="absolute -top-[5px] -start-[5px] size-2 rounded-full bg-brand-500" />
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────── cards ───────────────────────── */

function TaskCard({ it, lane, ctx, height, dayView, headH }) {
  const { tasksById, riskByTask, prepTaskIds, sessionLabel, onSelectSession, timeFmt, dayFmt, dur, t } = ctx;
  const b = it.b;
  const task = tasksById.get(String(b.taskId));
  // Only other people are shown: a card with faces is a shared task.
  const others = othersOnTask(task, ctx.currentUserId);
  const people = others
    .map((userId) => ({ id: userId, name: ctx.assigneeNames?.get(userId), avatar: ctx.assigneeAvatars?.get(userId) || '' }))
    .filter((person) => person.name);
  const unnamed = others.length - people.length;
  const shared = others.length > 0;
  const names = people.slice(0, 2).map((p) => p.name).join(t('schedule.listSeparator'));
  const moreNames = Math.max(0, people.length - 2) + unnamed;
  const sharedText = !shared ? '' : people.length
    ? `${t('schedule.timeline.sharedWith', { name: names })}${moreNames ? ` +${moreNames}` : ''}`
    : t('schedule.legend.shared');
  const everyone = people.length ? t('schedule.timeline.sharedWith', { name: people.map((p) => p.name).join(t('schedule.listSeparator')) }) : sharedText;
  const mine = (task?.assignees || []).find((a) => String(a.user_id) === String(ctx.currentUserId));
  const status = mine?.status || task?.status;
  const accent = getAccent(lane?.color);
  const risk = riskByTask.get(String(b.taskId));
  const range = compactTimeRange(timeFmt, it.start, it.end);
  const label = sessionLabel(b);
  const deadlineMs = ctx.deadlineByTask?.get(String(b.taskId)) ?? null;
  const look = SESSION_LOOK[b.shown] || null;
  const StatusIcon = look?.icon;
  const statusText = look ? t(`schedule.session.status.${b.shown}`) : '';
  const late = !look && deadlineMs !== null && it.end > deadlineMs;
  const medium = height >= 44;
  const roomy = height >= 72;
  const large = height >= 108;
  // The week mixes Spaces in one column, so each card names its own (the day view has a column per Space).
  const spaceName = dayView ? '' : lane?.label || '';
  // Too short for three lines: the Space takes the place of the time, which the hour lines already show.
  const spaceOnly = Boolean(spaceName) && medium && height < 62;
  // Only whole rows of details are shown: what doesn't fit is left out, never cut in half.
  const twoLineTitle = height >= (dayView ? 116 : 84);
  const rowPx = dayView ? DETAIL_ROW.day : DETAIL_ROW.week;
  const usedPx = 18 // padding, border and the gap above the details
    + (dayView ? 19.25 : 17.2) * (twoLineTitle ? 2 : 1)
    + (shared && dayView ? 22 : 16)
    + (dayView ? 0 : 18 + (shared ? 26 : 0));
  const detailRows = Math.max(0, Math.floor((height - usedPx + DETAIL_GAP + 3) / (rowPx + DETAIL_GAP)));

  // Not a <button>: Firefox doesn't start a drag from inside one.
  return (
    <div
      role="button"
      tabIndex={0}
      data-session={b.shown}
      onClick={() => onSelectSession(b.id)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onSelectSession(b.id);
      }}
      className={cn(
        'flex h-full w-full flex-col overflow-clip rounded-xl border bg-white text-start dark:bg-ink-900 transition hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
        medium ? cn('justify-start py-1.5', dayView ? 'px-3' : 'px-2.5') : 'justify-center px-2',
        late && '!border-rose-500 ring-1 ring-rose-500/40',
        look?.box,
      )}
      style={{ backgroundImage: `linear-gradient(${accent.hex}24, ${accent.hex}24)`, borderColor: `${accent.hex}4d` }}
      aria-label={[t('schedule.timeline.block', { task: task?.title || '', time: range }), statusText, everyone].filter(Boolean).join(' · ')}
      title={[task?.title || '', statusText, `${range} · ${dur(b.minutes)}`, lane?.label || '', everyone, label, deadlineMs !== null ? t('schedule.card.due', { date: `${dayFmt.format(deadlineMs)} ${timeFmt.format(deadlineMs)}` }) : '', b.pinned ? t('planner.pin.pinned') : '', late ? t('schedule.timeline.lateBadge') : '', ctx.canDragBlock?.(b) ? t('schedule.drag.barHint') : '']
        .filter(Boolean)
        .join('\n')}
    >
      {/* The details follow the scroll as one block on long sessions, under the column header. */}
      <div className="sticky min-w-0" style={medium ? { top: headH + 6 } : undefined}>
        <span className="flex min-w-0 items-start gap-1">
          <span dir="auto" className={cn('min-w-0 flex-1 font-semibold leading-snug text-ink-900 rtl:text-right dark:text-ink-50', dayView && roomy ? 'text-sm' : 'text-[12.5px]', twoLineTitle ? 'line-clamp-2' : 'truncate')}>{task?.title}</span>
          <span className="mt-0.5 flex shrink-0 items-center gap-1 text-ink-500 dark:text-ink-300">
            {shared && !medium && <Users className="size-3.5" aria-hidden="true" />}
            {StatusIcon && <StatusIcon className={cn('size-3.5', look.text)} aria-hidden="true" />}
            {!look && status === 'in_progress' && !(dayView && roomy) && <span className="size-1.5 rounded-full bg-sky-500" aria-hidden="true" />}
            {!look && risk && <span className="size-2 rounded-full bg-rose-500" title={t('schedule.attention.title')} aria-label={t('schedule.attention.title')} />}
            {spaceOnly && late && <Flag className="size-3 text-rose-600 dark:text-rose-300" aria-label={t('schedule.timeline.lateBadge')} />}
            {b.pinned && <Pin className="size-3" aria-hidden="true" />}
            {prepTaskIds.has(String(b.taskId)) && <Target className="size-3 text-brand-600 dark:text-brand-300" aria-hidden="true" />}
          </span>
        </span>
        {medium && !spaceOnly && (
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
            {look && (dayView || roomy) && <span className={cn('shrink-0 text-[11px] font-semibold leading-tight', look.text)}>{statusText}</span>}
            <span className={cn('min-w-0 truncate text-[11px] leading-tight', late && !roomy ? 'font-semibold text-rose-600 dark:text-rose-300' : 'tabular-nums text-ink-600 dark:text-ink-300')}>
              {late && !roomy ? t('schedule.timeline.lateBadge') : dayView ? `${range} · ${dur(b.minutes)}` : range}
            </span>
            {shared && dayView && <AvatarStack people={people} extra={unnamed} max={3} />}
            {shared && dayView && <span dir="auto" className="min-w-0 truncate text-[11px] font-medium text-ink-700 dark:text-ink-200">{sharedText}</span>}
          </span>
        )}
        {large && shared && !dayView && (
          <span className="mt-1.5 flex min-w-0 items-center gap-1.5">
            <AvatarStack people={people} extra={unnamed} max={2} />
            <span dir="auto" className="min-w-0 truncate text-[11px] font-medium text-ink-700 dark:text-ink-200">{sharedText}</span>
          </span>
        )}
        {medium && !dayView && (spaceName || (shared && !large)) && (
          <span className="mt-0.5 flex min-w-0 items-center gap-1" data-task-space>
            {spaceName && <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent.hex }} aria-hidden="true" />}
            <span dir="auto" className="min-w-0 flex-1 truncate text-[11px] font-medium leading-4 text-ink-700 rtl:text-right dark:text-ink-200">{spaceName}</span>
            {shared && !large && <AvatarStack people={people} extra={unnamed} max={1} />}
          </span>
        )}
        {(dayView ? roomy : large) && detailRows > 0 && (dayView || deadlineMs !== null || label) && (
          <span
            className="mt-1 flex min-w-0 flex-wrap content-start gap-x-3 overflow-hidden text-[11px] text-ink-600 dark:text-ink-300"
            style={{ rowGap: DETAIL_GAP, maxHeight: detailRows * (rowPx + DETAIL_GAP) - DETAIL_GAP }}
            data-details
          >
            {deadlineMs !== null && (
              <span style={{ height: rowPx }} className={cn('flex min-w-0 max-w-full items-center gap-1', late && 'font-semibold text-rose-600 dark:text-rose-300')}>
                <Flag className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{late ? t('schedule.timeline.lateBadge') : t('schedule.card.due', { date: dayView ? `${dayFmt.format(deadlineMs)} · ${timeFmt.format(deadlineMs)}` : dayFmt.format(deadlineMs) })}</span>
              </span>
            )}
            {!look && label && <span style={{ height: rowPx, lineHeight: `${rowPx}px` }} className="max-w-full truncate">{label}</span>}
            {dayView && task && (
              <span style={{ height: rowPx }} className="flex items-center gap-1.5 whitespace-nowrap">
                <PriorityBadge priority={task.priority || 3} />
                {/* The session already says whether it is being worked on. */}
                {!(look && status === 'in_progress') && <StatusBadge status={status || 'todo'} />}
              </span>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

/** Overlapping avatars (photo when set, initials otherwise), like the Space cards. */
function AvatarStack({ people, max = 3, extra: more = 0 }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length + more;
  return (
    <span className="flex shrink-0 items-center -space-x-1.5 rtl:space-x-reverse">
      {shown.map((person) => (
        <span key={person.id} title={person.name} className="relative rounded-full">
          <Avatar name={person.name} src={person.avatar} size="sm" className="!size-5 !text-[8px]" />
          <span className="sr-only">{person.name}</span>
        </span>
      ))}
      {extra > 0 && (
        <span className="grid size-5 place-items-center rounded-full bg-ink-100 text-[8px] font-bold text-ink-700 ring-2 ring-white dark:bg-ink-700 dark:text-ink-100 dark:ring-ink-900">
          +{extra}
        </span>
      )}
    </span>
  );
}

function EventCard({ it, ctx, height }) {
  const { onSelectEvent, timeFmt, t } = ctx;
  const ev = it.ev;
  const range = compactTimeRange(timeFmt, it.start, it.end);
  return (
    <button
      type="button"
      onClick={() => onSelectEvent(ev.id)}
      className={cn(
        'flex h-full w-full flex-col overflow-hidden rounded-xl bg-brand-900 px-2.5 text-start text-white transition hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 dark:bg-brand-900 dark:text-ink-50 dark:ring-1 dark:ring-brand-400/40',
        height >= 44 ? 'justify-start py-1.5' : 'justify-center',
        ev.prepState === 'at_risk' && 'ring-2 ring-rose-500',
      )}
      aria-label={t('schedule.timeline.event', { title: ev.title, time: range })}
      title={`${ev.title}\n${range}${ev.location ? `\n${ev.location}` : ''}`}
    >
      <span className="flex min-w-0 items-center gap-1">
        <CalendarClock className="size-3 shrink-0 text-brand-200" aria-hidden="true" />
        <span dir="auto" className="min-w-0 flex-1 truncate text-[12.5px] font-semibold leading-snug rtl:text-right">{ev.title}</span>
      </span>
      {height >= 44 && (
        <span className="mt-0.5 block truncate text-[11px] leading-tight tabular-nums text-brand-100/90">{range}</span>
      )}
      {height >= 72 && ev.location && (
        <span dir="auto" className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] leading-tight text-brand-100/90">
          <MapPin className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{ev.location}</span>
        </span>
      )}
    </button>
  );
}

function TeamTaskCard({ item, tasksById, assigneeNames, onSelectTask, dayFmt, timeFmt, t }) {
  const task = tasksById.get(String(item.taskId));
  const assigned = (task?.assignees || [])
    .map((assignee) => assigneeNames?.get(String(assignee.user_id)))
    .filter(Boolean);
  const creator = task?.user_id ? assigneeNames?.get(String(task.user_id)) : null;
  const names = assigned.length ? assigned : creator ? [creator] : [];
  const assignmentLabel = names.length ? names.join(', ')
    : item.assignees > 0 ? t('tasks.assignees.teammates.people', { n: item.assignees })
      : t('tasks.assignees.unassigned');
  const deadline = toMs(item.deadline);
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelectTask(String(item.taskId))}
        className="block w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-start transition hover:border-ink-300 hover:shadow-soft dark:border-ink-700 dark:bg-ink-800 dark:hover:border-ink-600"
      >
        <span className="block truncate text-xs font-semibold text-ink-800 dark:text-ink-100">{item.title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-ink-600 dark:text-ink-300">
          {t(`tasks.status.${item.taskStatus}`)} · {assignmentLabel}
        </span>
        {deadline !== null && (
          <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-300">
            <Flag className="size-3" aria-hidden="true" />
            {dayFmt.format(deadline)} · {timeFmt.format(deadline)}
          </span>
        )}
      </button>
    </li>
  );
}
