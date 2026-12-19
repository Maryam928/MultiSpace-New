import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, MapPin, Star } from 'lucide-react';
import ProgressBar from '../../../components/ui/ProgressBar';
import { MINUTE_MS, toMs } from '../../../lib/planning';
import { cn } from '../../../utils/cn';
import { countdownKey, isImportantEvent } from '../eventsBoard';

// One steady colour per kind of event, so a kind is recognised before it is read.
const TYPE_STYLE = {
  interview: { side: 'bg-violet-50 dark:bg-violet-500/10', text: 'text-violet-700 dark:text-violet-300', chip: 'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200' },
  presentation: { side: 'bg-orange-50 dark:bg-orange-500/10', text: 'text-orange-700 dark:text-orange-300', chip: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200' },
  appointment: { side: 'bg-sky-50 dark:bg-sky-500/10', text: 'text-sky-700 dark:text-sky-300', chip: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200' },
  competition: { side: 'bg-rose-50 dark:bg-rose-500/10', text: 'text-rose-700 dark:text-rose-300', chip: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200' },
  project_deadline: { side: 'bg-emerald-50 dark:bg-emerald-500/10', text: 'text-emerald-700 dark:text-emerald-300', chip: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200' },
  other: { side: 'bg-ink-100 dark:bg-ink-800', text: 'text-ink-700 dark:text-ink-200', chip: 'bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-200' },
};

/** Date texts shared by every event card, in the schedule's time zone. */
export function eventFormatters(locale, tz) {
  const make = (options) => {
    const f = new Intl.DateTimeFormat(locale, { ...options, timeZone: tz });
    return (ms) => f.format(ms);
  };
  const year = make({ year: 'numeric' });
  const month = make({ month: 'short' });
  const monthYear = make({ month: 'short', year: 'numeric' });
  return {
    // The year shows only when it isn't this one.
    month: (ms) => (year(ms) === year(Date.now()) ? month(ms) : monthYear(ms)),
    dayNumber: make({ day: 'numeric' }),
    weekday: make({ weekday: 'long' }),
    time: make({ hour: 'numeric', minute: '2-digit' }),
  };
}

/** One event: date on the side, then what, where, how long left and preparation. Opens with `onOpen`, or links `to` a page. */
export default function EventCard({ event, prep = null, ended = false, now, fmt, tz, spaceName, onOpen, to = null, className, t }) {
  const type = TYPE_STYLE[event.event_type] ? event.event_type : 'other';
  const style = TYPE_STYLE[type];
  const start = toMs(event.starts_at);
  const end = event.duration_minutes ? start + event.duration_minutes * MINUTE_MS : null;
  const left = countdownKey(event, now, tz);
  const cancelled = event.status === 'cancelled';
  const pct = Math.round((prep?.progress || 0) * 100);
  const Tag = to ? Link : 'button';
  return (
    <Tag
      {...(to ? { to } : { type: 'button', onClick: onOpen })}
      className={cn(
        'flex h-full w-full overflow-hidden rounded-2xl border border-ink-200 bg-white text-start transition hover:border-brand-300 hover:shadow-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/50',
        ended && 'opacity-75',
        className,
      )}
    >
      <span className={cn('flex w-28 shrink-0 flex-col items-center justify-center px-2 py-4 text-center', style.side)}>
        <span className={cn('text-xs font-semibold', style.text)}>{fmt.month(start)}</span>
        <span className={cn('text-[32px] leading-tight font-bold tabular-nums', style.text)}>{fmt.dayNumber(start)}</span>
        <span className={cn('my-1.5 h-0.5 w-8 rounded-full bg-current opacity-60', style.text)} aria-hidden="true" />
        <span className="text-xs font-medium text-ink-800 dark:text-ink-100">{fmt.weekday(start)}</span>
        <span className="mt-0.5 text-[11px] text-ink-600 dark:text-ink-300">{fmt.time(start)}{end && <> – {fmt.time(end)}</>}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2 p-4">
        <span className="flex items-start gap-2">
          <span className={cn('line-clamp-2 min-w-0 flex-1 text-[15px] leading-snug font-semibold text-ink-900 dark:text-white', cancelled && 'line-through')}>{event.title}</span>
          {isImportantEvent(event) && (
            <span title={t('schedule.board.important')}>
              <Star className="size-4 shrink-0 fill-amber-400 text-amber-500" aria-hidden="true" />
              <span className="sr-only">{t('schedule.board.important')}</span>
            </span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className={cn('rounded-md px-2 py-0.5 font-medium', style.chip)}>{t(`schedule.event.type.${type}`)}</span>
          <span className="font-medium text-ink-600 dark:text-ink-300">
            {ended
              ? t(`schedule.event.status.${cancelled ? 'cancelled' : 'completed'}`)
              : t(`schedule.board.left.${left.key}`, { n: left.n })}
          </span>
        </span>
        <span className="mt-auto space-y-1 text-xs text-ink-500 dark:text-ink-400">
          {event.location && (
            <span className="flex items-center gap-1.5"><MapPin className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{event.location}</span></span>
          )}
          <span className="block truncate">{spaceName}</span>
        </span>
        {!ended && prep?.taskIds.length > 0 && (
          <span className="block space-y-1.5 border-t border-ink-100 pt-2 dark:border-ink-800">
            <span className={cn(
              'flex items-center gap-1.5 text-xs font-medium',
              prep.state === 'at_risk' ? 'text-rose-700 dark:text-rose-300' : prep.state === 'ready' ? 'text-emerald-700 dark:text-emerald-300' : 'text-ink-600 dark:text-ink-300',
            )}>
              {prep.state === 'at_risk' && <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />}
              {prep.state === 'ready' && <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />}
              <span>
                {t('schedule.board.prep', { done: prep.doneCount, total: prep.taskIds.length })}
                {prep.state === 'at_risk' && <> · {t('schedule.prep.state.at_risk')}</>}
              </span>
            </span>
            <ProgressBar value={pct} color={prep.state === 'at_risk' ? 'rose' : prep.state === 'ready' ? 'mint' : 'brand'} label={t('schedule.prep.progressLabel', { pct })} />
          </span>
        )}
      </span>
    </Tag>
  );
}
