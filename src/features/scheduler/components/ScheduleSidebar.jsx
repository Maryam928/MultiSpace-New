import { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, GripVertical, Users } from 'lucide-react';
import { DAY_MS, toMs, zonedParts, zonedTimeToUtc } from '../../../lib/planning';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';
import { scheduleDrag } from './ScheduleTimeline';

const dateKey = (y, m, d) => `${y}-${m}-${d}`;
const panel = 'rounded-2xl border border-ink-200 bg-white p-3.5 dark:border-ink-800 dark:bg-ink-900';

/** Month calendar for jumping to a date. Days with planned work get a dot. */
export function MiniMonth({ now, tz, locale, lang, days, blocks, onPickDate, t }) {
  const today = zonedParts(now, tz);
  const [cursor, setCursor] = useState({ y: today.year, m: today.month });
  const monthFmt = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }), [locale]);
  const weekdayFmt = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }), [locale]);
  const numFmt = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const weekStart = lang === 'ar' ? 6 : 0; // Saturday in Arabic, Sunday in English

  const busyDays = useMemo(() => {
    const set = new Set();
    for (const b of blocks) {
      const p = zonedParts(toMs(b.start), tz);
      set.add(dateKey(p.year, p.month, p.day));
    }
    return set;
  }, [blocks, tz]);
  const shown = useMemo(() => new Set(days.map((d) => dateKey(d.year, d.month, d.day))), [days]);

  const first = new Date(Date.UTC(cursor.y, cursor.m - 1, 1));
  const lead = (first.getUTCDay() - weekStart + 7) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => new Date(first.getTime() + (i - lead) * DAY_MS));
  const rows = cells[35].getUTCMonth() === cursor.m - 1 ? 6 : 5;
  const heads = Array.from({ length: 7 }, (_, i) => weekdayFmt.format(new Date(Date.UTC(2024, 0, 7 + ((weekStart + i) % 7)))));
  const step = (delta) => setCursor(({ y, m }) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
  });

  return (
    <section className={panel} aria-label={monthFmt.format(first)}>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink-900 dark:text-white">{monthFmt.format(first)}</h3>
        <div className="flex items-center">
          <button type="button" onClick={() => step(-1)} aria-label={t('planner.prev')} className="grid size-7 place-items-center rounded-lg text-ink-500 transition hover:bg-ink-100 hover:text-ink-900 dark:hover:bg-ink-800 dark:hover:text-white">
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => step(1)} aria-label={t('planner.next')} className="grid size-7 place-items-center rounded-lg text-ink-500 transition hover:bg-ink-100 hover:text-ink-900 dark:hover:bg-ink-800 dark:hover:text-white">
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10.5px] font-medium text-ink-400 dark:text-ink-500" aria-hidden="true">
        {heads.map((h, i) => <span key={i} className="py-1">{h}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {cells.slice(0, rows * 7).map((d) => {
          const y = d.getUTCFullYear();
          const m = d.getUTCMonth() + 1;
          const day = d.getUTCDate();
          const key = dateKey(y, m, day);
          const isToday = y === today.year && m === today.month && day === today.day;
          const inMonth = m === cursor.m;
          const inView = shown.has(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPickDate(zonedTimeToUtc(y, m, day, 0, tz))}
              aria-current={isToday ? 'date' : undefined}
              className={cn(
                'relative mx-auto grid size-8 place-items-center rounded-full text-xs tabular-nums transition',
                isToday
                  ? 'bg-brand-500 font-semibold text-on-brand'
                  : inView
                    ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                    : inMonth
                      ? 'text-ink-700 hover:bg-ink-100 dark:text-ink-200 dark:hover:bg-ink-800'
                      : 'text-ink-300 hover:bg-ink-50 dark:text-ink-600 dark:hover:bg-ink-800/60',
              )}
            >
              {numFmt.format(day)}
              {busyDays.has(key) && !isToday && <span className="absolute bottom-0.5 size-1 rounded-full bg-brand-500" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The session or event that comes next (or is happening now). A session whose time is now is going on only while its timer runs. */
export function NextUpCard({ next, today, onOpen, t }) {
  return (
    <section className="rounded-2xl bg-brand-600 p-3.5 text-on-brand dark:bg-brand-700">
      <p className="text-[11px] font-medium opacity-80">{today}</p>
      {next ? (
        <button type="button" onClick={onOpen} className="mt-2 block w-full rounded-xl bg-white/12 p-2.5 text-start transition hover:bg-white/20">
          <span className="flex items-center gap-1.5 text-[11px] font-medium opacity-85">
            {next.kind === 'event' && <CalendarClock className="size-3.5" aria-hidden="true" />}
            {t(!next.live ? 'schedule.nextUp.title' : next.kind === 'event' || next.running ? 'schedule.nextUp.now' : 'schedule.nextUp.planned')}
            {next.space && <span className="truncate opacity-90">· {next.space}</span>}
          </span>
          <span dir="auto" className="mt-0.5 block line-clamp-2 text-[15px] font-semibold leading-snug rtl:text-right">{next.title}</span>
          <span className="mt-1 block text-xs tabular-nums opacity-85">{next.when}</span>
        </button>
      ) : (
        <p className="mt-1 text-sm font-semibold">{t('schedule.nextUp.none')}</p>
      )}
    </section>
  );
}

/** What the board shows. */
export function FiltersCard({ filters, onChange, t }) {
  const items = [
    { key: 'tasks', swatch: <span className="size-3 rounded border border-brand-300 bg-brand-100 dark:border-brand-500/40 dark:bg-brand-500/25" /> },
    { key: 'events', swatch: <span className="size-3 rounded bg-brand-900 dark:ring-1 dark:ring-brand-400/40" /> },
    { key: 'deadlines', swatch: <span className="h-0.5 w-3 rounded-full bg-rose-500" /> },
    { key: 'busy', swatch: <span className="size-3 rounded border border-dashed border-ink-400" /> },
    // Narrows the tasks instead of adding something, so it starts unticked.
    { key: 'shared', narrows: true, swatch: <Users className="size-3.5 text-ink-500 dark:text-ink-400" /> },
  ];
  return (
    <section className={panel}>
      <h3 className="mb-2 text-sm font-semibold text-ink-900 dark:text-white">{t('schedule.filters.title')}</h3>
      <ul className="space-y-0.5">
        {items.map(({ key, swatch, narrows }) => (
          <li key={key} className={narrows ? 'mt-1.5 border-t border-ink-100 pt-1.5 dark:border-ink-800' : undefined}>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-[13px] text-ink-700 transition hover:bg-ink-50 dark:text-ink-200 dark:hover:bg-ink-800/60">
              <input
                type="checkbox"
                checked={narrows ? filters[key] === true : filters[key] !== false}
                onChange={(e) => onChange({ ...filters, [key]: e.target.checked })}
                className="size-4 rounded border-ink-300 text-brand-600 accent-[var(--color-brand-500)] focus:ring-brand-500 dark:border-ink-600"
              />
              <span className="grid w-3 place-items-center" aria-hidden="true">{swatch}</span>
              <span className="min-w-0 flex-1 truncate">{t(`schedule.filters.${key}`)}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Tasks with no time in the plan. Each can be dragged onto the board. */
export function UnscheduledCard({ items, rangeText, reasonOf, canPlace, placeMinutes, getSpace, dur, openTask, readOnly, linksAvailable, onFixHours, onFixEstimate, canFixEstimate, t }) {
  return (
    <section className={panel} aria-labelledby="schedule-unscheduled-h">
      <h3 id="schedule-unscheduled-h" className="text-sm font-semibold text-ink-900 dark:text-white">{t('schedule.unscheduled.title', { n: items.length })}</h3>
      <p className="mt-0.5 text-[11px] text-ink-500 dark:text-ink-400">{rangeText}</p>
      {items.length > 0 && !readOnly && linksAvailable && (
        <p className="mt-0.5 text-[11px] text-ink-500 dark:text-ink-400">{t('schedule.drag.asideHint')}</p>
      )}
      {items.length ? (
        <ul className="mt-2.5 space-y-2">
          {items.map((r) => {
            const reason = reasonOf(r);
            const draggable = canPlace(r);
            const space = r.workspaceId ? getSpace?.(r.workspaceId) : null;
            const accent = space ? getAccent(space.color) : null;
            const minutes = placeMinutes(r);
            return (
              <li
                key={r.taskId}
                draggable={draggable}
                onDragStart={draggable ? (e) => {
                  scheduleDrag.current = { kind: 'task', r, minutes, workspaceId: r.workspaceId, grabMin: 0 };
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', String(r.taskId));
                } : undefined}
                onDragEnd={() => { scheduleDrag.current = null; }}
                className={cn('rounded-xl border px-2.5 py-2 transition', draggable && 'cursor-grab hover:shadow-soft active:cursor-grabbing')}
                style={accent ? { backgroundColor: `${accent.hex}14`, borderColor: `${accent.hex}40` } : undefined}
              >
                <div className="flex items-start gap-1.5">
                  {draggable && <GripVertical className="mt-0.5 size-3.5 shrink-0 text-ink-400" aria-hidden="true" />}
                  <button type="button" onClick={() => openTask(r.taskId)} className="block min-w-0 flex-1 text-start">
                    <span dir="auto" className="block truncate text-[13px] font-semibold text-ink-900 rtl:text-right dark:text-white">{r.title}</span>
                    {space && (
                      <span className="block truncate text-[11px] font-medium" style={{ color: accent.hex }}>
                        {space.name}{minutes > 0 ? ` · ${dur(minutes)}` : ''}
                      </span>
                    )}
                    {reason?.text && <span className="mt-0.5 block text-[11px] leading-snug text-ink-500 dark:text-ink-400">{reason.text}</span>}
                  </button>
                </div>
                {reason?.action === 'hours' && !readOnly && (
                  <button type="button" className="mt-1 text-[11px] font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={onFixHours}>
                    {t('schedule.unscheduled.fixHours')}
                  </button>
                )}
                {reason?.action === 'estimate' && canFixEstimate(r) && (
                  <button type="button" className="mt-1 text-[11px] font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => onFixEstimate(r)}>
                    {t('schedule.unscheduled.fixEstimate')}
                  </button>
                )}
                {reason?.action === 'prereq' && (
                  <button type="button" className="mt-1 text-[11px] font-medium text-brand-600 hover:underline dark:text-brand-300" onClick={() => openTask(r.blockedBy[0])}>
                    {t('schedule.unscheduled.fixPrereq')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 flex items-center gap-2 text-sm text-ink-500 dark:text-ink-400">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
          {t('schedule.unscheduled.none')}
        </p>
      )}
    </section>
  );
}
