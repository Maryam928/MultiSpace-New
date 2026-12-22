import { useState } from 'react';
import { CalendarClock, Info, MoveRight, Pin, PinOff, Target } from 'lucide-react';
import Button from '../../../components/ui/Button';
import { Input } from '../../../components/ui/FormControls';
import { MINUTE_MS, defaultTimeZone, fromZonedInput, toMs, toZonedInput } from '../../../lib/planning';
import { cn } from '../../../utils/cn';

/**
 * The schedule's part of a task's window: its planned sessions, the event it prepares for,
 * and manual placement (pin a session or move it).
 */
export default function TaskPlanPanel({ task, result, reason, event, canWrite, pinsAvailable, now, doneBefore = 0, onOpenEvent, onTogglePin, onMove, dateFmt, timeFmt, timeZone = defaultTimeZone(), dur, t }) {
  const [moveAt, setMoveAt] = useState('');
  const [moveMinutes, setMoveMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [moveError, setMoveError] = useState('');
  if (!task) return null;

  const remaining = Math.max(0, Number(task.estimated_minutes) || 0);
  const blocks = result?.blocks || [];

  const move = async (e) => {
    e.preventDefault();
    const start = fromZonedInput(moveAt, timeZone);
    const minutes = Number(moveMinutes || Math.min(remaining, 60));
    if (start === null) return setMoveError(t('schedule.task.move.errorStart'));
    if (start < now) return setMoveError(t('schedule.task.move.errorPast'));
    if (!Number.isInteger(minutes) || minutes < Math.min(5, remaining) || minutes > 720) return setMoveError(t('schedule.task.move.errorMinutes'));
    setMoveError('');
    setBusy(true);
    const res = await onMove({ taskId: String(task.id), workspaceId: task.workspace_id, start: new Date(start).toISOString(), end: new Date(start + minutes * MINUTE_MS).toISOString() });
    setBusy(false);
    if (res?.error) return setMoveError(res.error.message);
    setMoveAt('');
    setMoveMinutes('');
    return undefined;
  };

  return (
    <div className="space-y-5">
        {event && (
          <button
            type="button"
            onClick={onOpenEvent}
            className="flex w-full items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 text-start text-sm hover:bg-ink-50 dark:border-ink-800 dark:hover:bg-ink-800/60"
          >
            <Target className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-ink-500 dark:text-ink-400">{t('schedule.task.prepFor')}</span>
              <span className="block truncate font-medium text-ink-900 dark:text-white">{event.title} · {dateFmt.format(toMs(event.starts_at))}</span>
            </span>
          </button>
        )}

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-ink-900 dark:text-white">{t('schedule.task.sessions')}</h3>
          {reason && (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {reason}
            </p>
          )}
          {blocks.length ? (
            <ul className="divide-y divide-ink-100 rounded-xl border border-ink-100 dark:divide-ink-800 dark:border-ink-800">
              {blocks.map((b, i) => {
                const future = toMs(b.end) > now;
                return (
                  <li key={b.start} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <CalendarClock className="size-4 shrink-0 text-ink-400" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-ink-900 dark:text-white">
                        {dateFmt.format(toMs(b.start))} – {timeFmt.format(toMs(b.end))}
                      </span>
                      <span className="block text-xs text-ink-500 dark:text-ink-400">
                        {t('schedule.task.sessionN', { i: doneBefore + i + 1, n: doneBefore + blocks.length, time: dur(b.minutes) })}
                        {b.pinned && <> · {t('planner.pin.pinned')}</>}
                      </span>
                    </span>
                    {canWrite && pinsAvailable && future && (
                      <Button
                        size="sm"
                        variant={b.pinned ? 'secondary' : 'ghost'}
                        icon={b.pinned ? PinOff : Pin}
                        onClick={() => onTogglePin(b)}
                        aria-pressed={Boolean(b.pinned)}
                      >
                        {b.pinned ? t('schedule.task.unpin') : t('schedule.task.pin')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            !reason && <p className="text-sm text-ink-500 dark:text-ink-400">{t('schedule.task.noSessions')}</p>
          )}
          {canWrite && pinsAvailable && blocks.some((b) => b.pinned) && <p className="text-xs text-ink-500 dark:text-ink-400">{t('schedule.task.pinNote')}</p>}
        </section>

        {canWrite && pinsAvailable && remaining > 0 && !['done', 'cancelled'].includes(task.status) && (
          <form onSubmit={move} className={cn('space-y-2 rounded-xl bg-ink-50 p-3 dark:bg-ink-800/50')}>
            <p className="text-sm font-medium text-ink-800 dark:text-ink-100">{t('schedule.task.move.title')}</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_7rem_auto] sm:items-center">
              <Input aria-label={t('schedule.task.move.start')} type="datetime-local" min={toZonedInput(now, timeZone)} value={moveAt} onChange={(e) => setMoveAt(e.target.value)} />
              <Input aria-label={t('schedule.task.move.minutes')} type="number" min="5" max="720" step="5" placeholder={String(Math.min(remaining, 60))} value={moveMinutes} onChange={(e) => setMoveMinutes(e.target.value)} />
              <Button type="submit" size="sm" variant="secondary" icon={MoveRight} loading={busy}>{t('schedule.task.move.submit')}</Button>
            </div>
            {moveError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{moveError}</p>}
            <p className="text-[11px] text-ink-500 dark:text-ink-400">{t('schedule.task.move.hint')}</p>
          </form>
        )}
        {!pinsAvailable && <p className="text-xs text-ink-500 dark:text-ink-400">{t('schedule.task.pinsNeedUpdate')}</p>}
    </div>
  );
}
