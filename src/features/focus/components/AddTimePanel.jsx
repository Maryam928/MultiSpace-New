import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { useFocusSchedule } from '../../../contexts/FocusScheduleContext';
import { useT } from '../../../contexts/LanguageContext';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { taskErrorMessage } from '../../../services/tasks.service';
import { formatMinutes } from '../../../utils/format';

const QUICK = [5, 15];
const MAX = 600;

/**
 * Time added to the task on the timer: any number of minutes. When it runs into what comes
 * next in the schedule, both ways out are shown with what each one does.
 */
export default function AddTimePanel({ title, body, dismissLabel, onDone, onDismiss }) {
  const { t, lang } = useT();
  const { toast } = useToast();
  const { tasks } = useWorkspaces();
  const { previewAddTime, addTime } = useFocusSchedule();
  const [minutes, setMinutes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState(null); // { minutes, moves, late, clash, later }

  // The two choices are taller than the question they replace.
  const box = useRef(null);
  useEffect(() => { if (choice) box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [choice]);

  const locale = lang === 'ar' ? 'ar-EG' : undefined;
  const when = (iso) => {
    const date = new Date(iso);
    const today = date.toDateString() === new Date().toDateString();
    return new Intl.DateTimeFormat(locale, { ...(today ? {} : { weekday: 'long' }), hour: 'numeric', minute: '2-digit' }).format(date);
  };
  const titleOf = (id) => tasks.find((task) => String(task.id) === String(id))?.title || '';

  const add = async (value, mode) => {
    setBusy(true);
    const res = await addTime(value, mode);
    setBusy(false);
    if (res?.error) {
      setError(taskErrorMessage(res.error, t) || t('focus.addTime.error'));
      return;
    }
    toast({ title: t('focus.addTime.added', { minutes: formatMinutes(value) }), type: 'success' });
    onDone?.();
  };
  const ask = async (value) => {
    if (busy) return;
    if (!Number.isInteger(value) || value < 1 || value > MAX) {
      setError(t('focus.addTime.range', { max: MAX }));
      return;
    }
    setError('');
    setBusy(true);
    const effect = await previewAddTime(value);
    setBusy(false);
    if (effect) setChoice({ minutes: value, ...effect });
    else await add(value, 'now');
  };

  const next = choice?.moves[0];
  const option = 'flex w-full items-start gap-2 rounded-lg bg-white/10 px-3 py-2.5 text-start text-white transition hover:bg-white/20 disabled:opacity-60';
  return (
    <div ref={box} role="status" className="scroll-mb-24 space-y-2.5 rounded-lg border border-peach-300/40 bg-peach-500/15 p-3">
      {choice ? (
        <>
          <p className="text-sm font-semibold text-white">{t('focus.addTime.choose', { minutes: formatMinutes(choice.minutes) })}</p>
          <button type="button" disabled={busy} onClick={() => add(choice.minutes, 'now')} className={option}>
            <ArrowRight className="mt-0.5 size-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{t('focus.addTime.now')}</span>
              {next && (
                <span className="block text-xs text-white/80">
                  {t('focus.addTime.nowHint', { title: titleOf(next.taskId), time: when(next.start) })}
                  {choice.moves.length > 1 && ` ${t('focus.addTime.more', { n: choice.moves.length - 1 })}`}
                </span>
              )}
              {[
                choice.clash && t('focus.addTime.clash'),
                choice.late.length > 0 && t('focus.addTime.late', { title: choice.late.map(titleOf).join(lang === 'ar' ? '، ' : ', ') }),
              ].filter(Boolean).map((text) => (
                <span key={text} className="mt-1 flex items-start gap-1 text-xs font-medium text-peach-300">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{text}
                </span>
              ))}
            </span>
          </button>
          <button type="button" disabled={busy} onClick={() => add(choice.minutes, 'later')} className={option}>
            <ArrowRight className="mt-0.5 size-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{t('focus.addTime.later')}</span>
              <span className="block text-xs text-white/80">
                {choice.later ? t('focus.addTime.laterHint', { time: when(choice.later.start) }) : t('focus.addTime.laterNone')}
              </span>
            </span>
          </button>
          <button type="button" disabled={busy} onClick={() => setChoice(null)} className="h-8 rounded-lg px-3 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-60">
            {t('common.back')}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold text-white">
            {title}
            {body && <span className="ms-1 font-normal text-white/80">{body}</span>}
          </p>
          <form
            noValidate
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              ask(minutes.trim() === '' ? NaN : Number(minutes));
            }}
          >
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX}
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              placeholder={t('focus.addTime.minutes')}
              aria-label={t('focus.addTime.label')}
              className="h-8 w-24 rounded-lg border border-white/25 bg-white/10 px-2 text-center text-xs font-semibold text-white placeholder:text-white/60 focus:border-white/60 focus:outline-none"
            />
            <button type="submit" disabled={busy} className="h-8 rounded-lg bg-white px-3 text-xs font-semibold text-brand-700 transition hover:bg-brand-50 disabled:opacity-60">{t('focus.addTime.submit')}</button>
            {QUICK.map((m) => (
              <button key={m} type="button" disabled={busy} onClick={() => ask(m)} className="h-8 rounded-lg bg-white/15 px-3 text-xs font-semibold text-white transition hover:bg-white/25 disabled:opacity-60">
                +{formatMinutes(m)}
              </button>
            ))}
            <button type="button" disabled={busy} onClick={onDismiss} className="h-8 rounded-lg px-3 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-60">{dismissLabel}</button>
          </form>
        </>
      )}
      {error && <p role="alert" className="text-xs font-medium text-peach-300">{error}</p>}
    </div>
  );
}
