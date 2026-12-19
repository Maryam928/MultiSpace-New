import { useEffect, useState } from 'react';
import { ArrowRight, Check, Clock3, ListTree, Pause, Play, TimerReset } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Input } from '../../../components/ui/FormControls';
import { useFocus } from '../../../contexts/FocusContext';
import { toMs } from '../../../lib/planning';
import { cn } from '../../../utils/cn';

const TONE = {
  scheduled: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
  in_progress: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200',
  completed: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200',
  missed: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200',
  rescheduled: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200',
};

/**
 * One session of the schedule: its own time, what was worked in it, and what is left.
 * The task behind it stays one click away. Saving is the parent's job.
 */
export default function SessionModal({ session, task, spaceName, canWork, onClose, onStart, onSave, onOpenTask, onOpenSession, dateFmt, timeFmt, dur, t }) {
  const focus = useFocus();
  const [step, setStep] = useState(null); // null | 'complete' | 'partial'
  const [minutes, setMinutes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const status = session.status;
  useEffect(() => { setStep(null); setError(''); }, [session.id, status]);

  const onTimer = session.running || session.paused;
  // The timer counts every second; the board is told once a minute.
  const worked = session.savedSeconds + (onTimer ? focus.unfinalizedSessionSeconds : 0);
  const left = Math.max(0, session.minutes * 60 - worked);
  const workedMinutes = Math.floor(worked / 60);
  const open = status === 'scheduled' || status === 'in_progress';
  const late = status === 'missed' || status === 'rescheduled';

  const range = (start, end) => `${dateFmt.format(toMs(start))} – ${timeFmt.format(toMs(end))}`;
  const clock = (seconds) => (seconds > 0 && seconds < 60 ? t('schedule.session.underMinute') : dur(Math.floor(seconds / 60)));
  const openPartial = () => { setMinutes(''); setError(''); setStep('partial'); };
  const run = async (work) => {
    setBusy(true);
    const res = await work();
    setBusy(false);
    if (res?.error) setError(res.error.message);
    else setStep(null);
  };
  const savePartial = (e) => {
    e.preventDefault();
    const total = Number(minutes);
    if (!Number.isInteger(total) || total > session.minutes || total <= workedMinutes) {
      return setError(t('schedule.session.partial.range', { from: workedMinutes + 1, to: session.minutes }));
    }
    setError('');
    return run(() => onSave(session, total));
  };

  const facts = [
    [t('schedule.session.length'), dur(session.minutes)],
    [t('schedule.session.worked'), clock(worked)],
    [t('schedule.session.left'), dur(Math.ceil(left / 60))],
  ];
  const notes = [];
  if (session.manualSeconds > 0) {
    notes.push(session.focusSeconds > 0
      ? t('schedule.session.sources', { focus: clock(worked - session.manualSeconds), manual: clock(session.manualSeconds) })
      : t('schedule.session.sourceManual'));
  }
  if (session.madeRoom) notes.push(t('schedule.session.madeRoom'));
  if (session.movedFrom) notes.push(t('schedule.session.movedFrom', { date: range(session.plannedStart, session.plannedEnd) }));
  const say = session.paused ? 'paused' : status === 'missed' && worked > 0 ? 'missedPart' : status;

  return (
    <Modal
      open
      onClose={onClose}
      title={task.title}
      description={spaceName}
      footer={(
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="ghost" icon={ListTree} onClick={onOpenTask}>{t('schedule.session.task')}</Button>
          {canWork && open && !step && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" icon={Clock3} onClick={openPartial}>{t('schedule.session.partial')}</Button>
              <Button size="sm" variant="secondary" icon={Check} onClick={() => { setError(''); setStep('complete'); }}>{t('schedule.session.complete')}</Button>
              {onTimer
                ? <Button size="sm" icon={session.running ? Pause : Play} onClick={focus.toggleRunning}>{t(session.running ? 'schedule.session.pause' : 'schedule.session.resume')}</Button>
                : <Button size="sm" icon={Play} onClick={() => onStart(session)}>{t(worked > 0 ? 'schedule.session.resume' : 'schedule.session.start')}</Button>}
            </div>
          )}
          {canWork && late && !step && <Button size="sm" variant="secondary" icon={Clock3} onClick={openPartial}>{t('schedule.session.forgot')}</Button>}
        </div>
      )}
    >
      <div className="space-y-4" data-session-status={status}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-ink-900 dark:text-white">{range(session.start, session.end)}</p>
          <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', TONE[status])}>
            {t(`schedule.session.status.${session.paused ? 'paused' : status}`)}
          </span>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-sm">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-ink-500 dark:text-ink-400">{k}</dt>
              <dd className="font-medium tabular-nums text-ink-900 dark:text-white">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-ink-600 dark:text-ink-300">{t(`schedule.session.say.${say}`)}</p>
        {late && session.nextSession && (
          <button
            type="button"
            onClick={() => onOpenSession(session.nextSession.id)}
            className="flex w-full items-center gap-2 rounded-xl border border-ink-100 px-3 py-2 text-start text-sm hover:bg-ink-50 dark:border-ink-800 dark:hover:bg-ink-800/60"
          >
            <TimerReset className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-ink-500 dark:text-ink-400">{t('schedule.session.newTime')}</span>
              <span className="block font-medium text-ink-900 dark:text-white">{range(session.nextSession.start, session.nextSession.end)}</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-ink-400 rtl:rotate-180" aria-hidden="true" />
          </button>
        )}
        {notes.map((note) => <p key={note} className="text-xs text-ink-500 dark:text-ink-400">{note}</p>)}

        {step === 'complete' && (
          <div className="space-y-3 rounded-xl bg-ink-50 p-3 dark:bg-ink-800/50">
            <p className="text-sm text-ink-800 dark:text-ink-100">{t('schedule.session.complete.ask', { time: dur(Math.ceil(left / 60)) })}</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setStep(null)}>{t('common.cancel')}</Button>
              <Button size="sm" icon={Check} loading={busy} disabled={busy} onClick={() => run(() => onSave(session))}>{t('schedule.session.complete.yes')}</Button>
            </div>
          </div>
        )}
        {step === 'partial' && (
          <form onSubmit={savePartial} noValidate className="space-y-2 rounded-xl bg-ink-50 p-3 dark:bg-ink-800/50">
            <label className="block text-sm font-medium text-ink-800 dark:text-ink-100">
              {t('schedule.session.partial.label')}
              <Input className="mt-2" type="number" inputMode="numeric" min={workedMinutes + 1} max={session.minutes} step="1" value={minutes} onChange={(e) => setMinutes(e.target.value)} autoFocus />
            </label>
            <p className="text-xs text-ink-500 dark:text-ink-400">{t(worked > 0 ? 'schedule.session.partial.hintMore' : 'schedule.session.partial.hint', { time: clock(worked) })}</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setStep(null)}>{t('common.cancel')}</Button>
              <Button size="sm" type="submit" loading={busy} disabled={busy}>{t('schedule.session.partial.save')}</Button>
            </div>
          </form>
        )}
        {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
        <p className="border-t border-ink-100 pt-3 text-[11px] text-ink-500 dark:border-ink-800 dark:text-ink-400">{t('schedule.session.device')}</p>
      </div>
    </Modal>
  );
}
