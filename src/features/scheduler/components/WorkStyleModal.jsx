import { useEffect, useState } from 'react';
import { CalendarRange, Check, ChevronLeft } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Select } from '../../../components/ui/FormControls';
import { BALANCES, RESERVE_PERCENTS, SESSION_LENGTHS, TASK_SESSIONS } from '../../../lib/planning';
import { cn } from '../../../utils/cn';

// What each answer looks like: filled parts of five days in a row.
const WEEKS = {
  smart: [2, 0, 1, 1, 0],
  single: [3, 0, 0, 0, 0],
  split: [1, 1, 1, 1, 0],
  even: [2, 2, 2, 2, 2],
  early: [3, 3, 3, 1, 0],
};

function MiniWeek({ days, on }) {
  return (
    <span className="flex shrink-0 gap-1" aria-hidden="true">
      {days.map((filled, day) => (
        <span key={day} className="flex w-3.5 flex-col-reverse gap-0.5">
          {[0, 1, 2].map((part) => (
            <span
              key={part}
              className={cn(
                'h-2.5 rounded-[3px] transition-colors',
                part >= filled ? 'bg-ink-100 dark:bg-ink-800' : on ? 'bg-brand-500' : 'bg-ink-300 dark:bg-ink-600',
              )}
            />
          ))}
        </span>
      ))}
    </span>
  );
}

function Choice({ name, label, values, value, onChange, t }) {
  const wide = values.length < 3;
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-ink-900 dark:text-white">{label}</legend>
      <div className={cn('grid gap-2', wide ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
        {values.map((v) => {
          const on = v === value;
          return (
            <label
              key={v}
              className={cn(
                'relative flex cursor-pointer items-center gap-3.5 rounded-xl border p-3 transition focus-within:outline-2 focus-within:outline-brand-500',
                !wide && 'sm:flex-col sm:items-start sm:gap-2.5',
                on ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/10' : 'border-ink-200 hover:border-ink-300 dark:border-ink-700 dark:hover:border-ink-600',
              )}
            >
              <input type="radio" name={name} value={v} checked={on} onChange={() => onChange(v)} className="sr-only" />
              <MiniWeek days={WEEKS[v]} on={on} />
              <span className="min-w-0 flex-1 pe-5 sm:pe-0">
                <span className="block text-sm font-semibold text-ink-900 dark:text-white">{t(`schedule.work.${name}.${v}`)}</span>
                <span className="block text-xs text-ink-500 dark:text-ink-400">{t(`schedule.work.${name}.${v}.short`)}</span>
              </span>
              {on && <Check className="absolute end-2.5 top-2.5 size-4 text-brand-600 dark:text-brand-300" aria-hidden="true" />}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function Setting({ label, ...select }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-ink-900 dark:text-white">{label}</span>
      <Select aria-label={label} {...select} />
    </label>
  );
}

/**
 * How this person likes to work. Saved to their account, so every device and nobody
 * else's plan follows it. How tasks compete for time is worked out in the background.
 */
export default function WorkStyleModal({ open, onClose, value, onSave, onOpenHours, willReplan, dur, t }) {
  const [form, setForm] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setForm(value);
    setError('');
  // Only when it opens: a refresh in the background must not undo what is being chosen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (patch) => setForm((old) => ({ ...old, ...patch }));
  const save = async () => {
    setBusy(true);
    const res = await onSave(form);
    setBusy(false);
    if (res?.error) setError(t('schedule.work.saveError'));
    else onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('schedule.work.title')}
      size="lg"
      footer={(
        <div className="flex w-full items-center justify-end gap-2">
          {willReplan && <p className="me-auto min-w-0 text-xs text-ink-500 dark:text-ink-400">{t('schedule.work.replan')}</p>}
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={save} loading={busy} disabled={busy}>{t('common.save')}</Button>
        </div>
      )}
    >
      <div className="space-y-5">
        <Choice name="taskSessions" label={t('schedule.work.taskSessions')} values={TASK_SESSIONS} value={form.taskSessions} onChange={(taskSessions) => set({ taskSessions })} t={t} />
        <Choice name="balance" label={t('schedule.work.balance')} values={BALANCES} value={form.balance} onChange={(balance) => set({ balance })} t={t} />
        <div className="grid grid-cols-2 items-end gap-3">
          {form.taskSessions !== 'single' && (
            <Setting label={t('schedule.session')} value={String(form.sessionMinutes)} onChange={(e) => set({ sessionMinutes: Number(e.target.value) })} options={SESSION_LENGTHS.map((n) => ({ value: String(n), label: dur(n) }))} />
          )}
          <Setting label={t('schedule.reserve')} value={String(form.reservePercent)} onChange={(e) => set({ reservePercent: Number(e.target.value) })} options={RESERVE_PERCENTS.map((n) => ({ value: String(n), label: n ? t('schedule.reserve.ofDay', { n }) : t('schedule.reserve.none') }))} />
        </div>
        <button type="button" onClick={onOpenHours} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300 dark:hover:text-brand-200">
          <CalendarRange className="size-4 shrink-0" aria-hidden="true" />
          {t('planner.availability')}
          <ChevronLeft className="size-4 shrink-0 ltr:rotate-180" aria-hidden="true" />
        </button>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      </div>
    </Modal>
  );
}
