import { useEffect, useState } from 'react';
import { CalendarRange, ChevronLeft, Layers, ListChecks, Rabbit, Scale, Sparkles } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Select } from '../../../components/ui/FormControls';
import { BALANCES, RESERVE_PERCENTS, SESSION_LENGTHS, TASK_SESSIONS } from '../../../lib/planning';
import { cn } from '../../../utils/cn';

const ICONS = { smart: Sparkles, single: ListChecks, split: Layers, even: Scale, early: Rabbit };

function Choice({ name, label, values, value, onChange, t }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-ink-800 dark:text-ink-100">{label}</legend>
      <div className="grid gap-2">
        {values.map((v) => {
          const Icon = ICONS[v];
          const on = v === value;
          return (
            <label
              key={v}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition focus-within:outline-2 focus-within:outline-brand-500',
                on ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/10' : 'border-ink-200 hover:border-ink-300 dark:border-ink-700 dark:hover:border-ink-600',
              )}
            >
              <input type="radio" name={name} value={v} checked={on} onChange={() => onChange(v)} className="sr-only" />
              <Icon className={cn('mt-0.5 size-4 shrink-0', on ? 'text-brand-600 dark:text-brand-300' : 'text-ink-400')} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-ink-900 dark:text-white">{t(`schedule.work.${name}.${v}`)}</span>
                <span className="block text-xs text-ink-500 dark:text-ink-400">{t(`schedule.work.${name}.${v}.hint`)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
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
      description={t('schedule.work.desc')}
      footer={(
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {willReplan && <p className="me-auto max-w-xs text-xs text-ink-500 dark:text-ink-400">{t('schedule.work.replan')}</p>}
          <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={save} loading={busy} disabled={busy}>{t('common.save')}</Button>
        </div>
      )}
    >
      <div className="space-y-6">
        <Choice name="taskSessions" label={t('schedule.work.taskSessions')} values={TASK_SESSIONS} value={form.taskSessions} onChange={(taskSessions) => set({ taskSessions })} t={t} />
        {form.taskSessions !== 'single' && (
          <label className="flex items-center justify-between gap-4 text-sm font-semibold text-ink-800 dark:text-ink-100">
            <span>
              {t('schedule.session')}
              <span className="block text-xs font-normal text-ink-500 dark:text-ink-400">{t('schedule.session.hint')}</span>
            </span>
            <span className="w-32 shrink-0">
              <Select aria-label={t('schedule.session')} value={String(form.sessionMinutes)} onChange={(e) => set({ sessionMinutes: Number(e.target.value) })} options={SESSION_LENGTHS.map((n) => ({ value: String(n), label: dur(n) }))} />
            </span>
          </label>
        )}
        <Choice name="balance" label={t('schedule.work.balance')} values={BALANCES} value={form.balance} onChange={(balance) => set({ balance })} t={t} />
        <label className="flex items-center justify-between gap-4 text-sm font-semibold text-ink-800 dark:text-ink-100">
          <span>
            {t('schedule.reserve')}
            <span className="block text-xs font-normal text-ink-500 dark:text-ink-400">{t('schedule.reserve.hint')}</span>
          </span>
          <span className="w-32 shrink-0">
            <Select aria-label={t('schedule.reserve')} value={String(form.reservePercent)} onChange={(e) => set({ reservePercent: Number(e.target.value) })} options={RESERVE_PERCENTS.map((n) => ({ value: String(n), label: n ? `${n}%` : t('schedule.reserve.none') }))} />
          </span>
        </label>
        <button
          type="button"
          onClick={onOpenHours}
          className="flex w-full items-center gap-3 rounded-xl border border-ink-200 px-3 py-2.5 text-start transition hover:border-ink-300 hover:bg-ink-50 dark:border-ink-700 dark:hover:bg-ink-800/60"
        >
          <CalendarRange className="size-4 shrink-0 text-brand-500" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-ink-900 dark:text-white">{t('planner.availability')}</span>
            <span className="block text-xs text-ink-500 dark:text-ink-400">{t('schedule.work.hours.hint')}</span>
          </span>
          <ChevronLeft className="size-4 shrink-0 text-ink-400 ltr:rotate-180" aria-hidden="true" />
        </button>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      </div>
    </Modal>
  );
}
