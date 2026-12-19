import { useEffect, useState } from 'react';
import { Coffee, CopyCheck, Plus, RotateCcw, X } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import { useToast } from '../../../contexts/ToastContext';
import Button from '../../../components/ui/Button';
import { Field, Input, Select, Switch } from '../../../components/ui/FormControls';
import {
  dayHours,
  defaultAvailability,
  defaultTimeZone,
  fromZonedInput,
  normalizeAvailability,
  parseClock,
  rangesWithBreaks,
} from '../../../lib/planning';
import { formatDurationLabel } from '../schedulerHelpers';

const DAY_ORDER = [0, 1, 2, 3, 4, 5, 6];
const MAX_BREAKS = 6;
const pad = (n) => String(n).padStart(2, '0');
const toClock = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
const storedClock = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
/** An end at or before the start is on the next day: 9 AM to 3 AM, or to 12:00 AM. */
const endMinutes = (value, start) => {
  const end = parseClock(value);
  return end !== null && start !== null && end < start ? end + 1440 : end;
};
/** A day's hours in minutes, counting on past midnight. An end equal to the start isn't valid. */
const hoursOf = (day) => {
  const start = parseClock(day.start);
  // Midnight to midnight is the whole day.
  return { start, end: start === 0 && day.end === '00:00' ? 1440 : endMinutes(day.end, start) };
};

/** Editable form state: each day has its hours and its own breaks; plus a list of time off. */
function toForm(raw) {
  const a = normalizeAvailability(raw);
  const days = {};
  for (const d of DAY_ORDER) {
    const h = dayHours(a, d);
    days[d] = {
      on: Boolean(h),
      start: h ? toClock(h.start) : '09:00',
      end: h ? toClock(h.end) : '17:00',
      breaks: (h?.breaks || []).map((b) => ({ start: toClock(b.start), end: toClock(b.end) })),
    };
  }
  return {
    timeZone: a.timeZone,
    days,
    unavailable: a.unavailable.map((u) => ({ start: new Date(u.start).toISOString(), end: new Date(u.end).toISOString(), label: u.label })),
  };
}

/** A break in the same minutes as its day: one at 1 AM of a late night comes after midnight. */
const breakMinutes = (b, day) => {
  const { start, end } = hoursOf(day);
  const minutes = (value) => (end > 1440 ? endMinutes(value, start) : parseClock(value));
  return { start: minutes(b.start), end: minutes(b.end) };
};

/** Translation key of what is wrong with one day, or null. */
function dayError(day) {
  if (!day.on) return null;
  const { start, end } = hoursOf(day);
  if (start === null || end === null || end <= start) return 'planner.avail.sameTime';
  const list = day.breaks.map((b) => breakMinutes(b, day)).sort((x, y) => x.start - y.start);
  for (let i = 0; i < list.length; i += 1) {
    const b = list[i];
    if (b.start === null || b.end === null || b.end <= b.start) return 'planner.avail.breakInvalid';
    if (b.start <= start || b.end >= end) return 'planner.avail.breakOutside';
    if (i > 0 && b.start < list[i - 1].end) return 'planner.avail.breakOverlap';
  }
  return null;
}

/** Working minutes of a day without its breaks, or null while its times aren't valid. */
function workMinutes(day) {
  if (!day.on || dayError(day)) return null;
  const { start, end } = hoursOf(day);
  return rangesWithBreaks(start, end, day.breaks.map((b) => breakMinutes(b, day))).reduce((sum, r) => sum + r.end - r.start, 0);
}

/** A sensible time for one more break: 1 PM when free, else the middle of the longest stretch. */
function suggestBreak(day) {
  const start = hoursOf(day).start ?? 540;
  const end = hoursOf(day).end ?? 1020;
  const free = rangesWithBreaks(start, end, day.breaks.map((b) => breakMinutes(b, day)).filter((b) => b.start !== null && b.end > b.start));
  if (free.some((r) => r.start < 780 && r.end > 810)) return { start: '13:00', end: '13:30' };
  const longest = [...free].sort((a, b) => b.end - b.start - (a.end - a.start))[0];
  if (!longest || longest.end - longest.start < 30) return null;
  const size = longest.end - longest.start >= 90 ? 30 : 15;
  const at = Math.max(longest.start + 5, Math.floor(((longest.start + longest.end) / 2 - size / 2) / 15) * 15);
  return { start: toClock(at), end: toClock(at + size) };
}

function fromForm(form) {
  const days = {};
  for (const d of DAY_ORDER) {
    const day = form.days[d];
    const { start, end } = hoursOf(day);
    days[d] = day.on
      ? rangesWithBreaks(start, end, day.breaks.map((b) => breakMinutes(b, day))).map((r) => ({ start: storedClock(r.start), end: storedClock(r.end) }))
      : [];
  }
  // Breaks now live inside each day, so the older every-day list stays empty.
  return { timeZone: form.timeZone, days, breaks: [], unavailable: form.unavailable };
}

const EMPTY_OFF = { start: '', end: '', label: '' };

export default function AvailabilityModal({ open, onClose, value, onSave, syncStatus = 'local', t, lang, locale }) {
  const [form, setForm] = useState(() => toForm(value));
  const [offDraft, setOffDraft] = useState(EMPTY_OFF);
  const [offError, setOffError] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const loading = syncStatus === 'loading';

  // Always open on what is saved: not on an earlier cancelled edit, and not on
  // the defaults shown while the account's hours were still loading.
  useEffect(() => {
    if (!open) return;
    setForm(toForm(value));
    setOffDraft(EMPTY_OFF);
    setOffError('');
    setShowErrors(false);
  }, [open, value]);

  const dayName = (d) =>
    new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, 11, 6 + d));
  const zones = Array.from(new Set([form.timeZone, defaultTimeZone(), 'Africa/Cairo', 'Asia/Riyadh', 'Asia/Dubai', 'Europe/London', 'UTC']));
  const setDay = (d, patch) => setForm((f) => ({ ...f, days: { ...f.days, [d]: { ...f.days[d], ...patch } } }));
  const setBreak = (d, i, patch) => setDay(d, { breaks: form.days[d].breaks.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const addBreak = (d) => {
    const next = suggestBreak(form.days[d]);
    if (next) setDay(d, { breaks: [...form.days[d].breaks, next].sort((a, b) => a.start.localeCompare(b.start)) });
  };
  const copyToAll = (d) => {
    const src = form.days[d];
    setForm((f) => ({
      ...f,
      days: Object.fromEntries(DAY_ORDER.map((x) => [x, f.days[x].on ? { ...f.days[x], start: src.start, end: src.end, breaks: src.breaks.map((b) => ({ ...b })) } : f.days[x]])),
    }));
    toast({ title: t('planner.avail.copied', { day: dayName(d) }), type: 'success' });
  };

  /** The typed time off, null when nothing was typed, or undefined when it isn't valid. */
  const readOff = () => {
    if (!offDraft.start && !offDraft.end && !offDraft.label.trim()) return null;
    const start = fromZonedInput(offDraft.start, form.timeZone);
    const end = fromZonedInput(offDraft.end, form.timeZone);
    if (start === null || end === null) {
      setOffError(t('planner.avail.offMissing'));
      return undefined;
    }
    if (end <= start) {
      setOffError(t('planner.avail.invalid'));
      return undefined;
    }
    setOffError('');
    return { start: new Date(start).toISOString(), end: new Date(end).toISOString(), label: offDraft.label.trim() };
  };
  const addOff = () => {
    const off = readOff();
    if (off === null) setOffError(t('planner.avail.offMissing'));
    if (!off) return;
    setForm((f) => ({ ...f, unavailable: [...f.unavailable, off].sort((a, b) => a.start.localeCompare(b.start)) }));
    setOffDraft(EMPTY_OFF);
  };

  const save = async () => {
    setShowErrors(true);
    const off = readOff(); // typed but not added yet: keep it instead of losing it
    if (off === undefined || DAY_ORDER.some((d) => dayError(form.days[d]))) return;
    setSaving(true);
    const res = await onSave(fromForm(off ? { ...form, unavailable: [...form.unavailable, off] } : form));
    setSaving(false);
    if (res?.error) toast({ title: t('planner.avail.sync.error'), description: res.error.message, type: 'error' });
    else toast({ title: t('planner.avail.saved'), type: 'success' });
    onClose();
  };

  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: form.timeZone });
  const firstBad = DAY_ORDER.find((d) => dayError(form.days[d]));
  const iconButton = 'grid size-9 shrink-0 place-items-center rounded-lg text-ink-500 transition hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-white';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('planner.avail.title')}
      description={`${t('planner.avail.desc')} ${t(`planner.avail.sync.${syncStatus}`)}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" icon={RotateCcw} onClick={() => setForm((f) => ({ ...toForm(defaultAvailability(f.timeZone)), unavailable: f.unavailable }))}>
            {t('planner.avail.reset')}
          </Button>
          <div className="flex items-center gap-2">
            {showErrors && firstBad !== undefined && (
              <span role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">{t('planner.avail.fixDay', { day: dayName(firstBad) })}</span>
            )}
            <Button variant="secondary" onClick={onClose}>{t('planner.avail.cancel')}</Button>
            <Button onClick={save} loading={saving} disabled={loading}>{t('planner.avail.save')}</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        <Field label={t('planner.avail.timeZone')}>
          <Select
            dir="ltr"
            value={form.timeZone}
            onChange={(e) => setForm((f) => ({ ...f, timeZone: e.target.value }))}
            options={zones.map((z) => ({ value: z, label: z }))}
          />
        </Field>

        <div>
          <p className="text-sm font-semibold text-ink-800 dark:text-ink-100">{t('planner.avail.days')}</p>
          <p className="mb-2 mt-0.5 text-xs text-ink-500 dark:text-ink-400">{t('planner.avail.daysHint')}</p>
          <div className="divide-y divide-ink-100 rounded-xl border border-ink-100 dark:divide-ink-800 dark:border-ink-800">
            {DAY_ORDER.map((d) => {
              const day = form.days[d];
              const error = dayError(day);
              const total = workMinutes(day);
              return (
                <div key={d} className="px-3 py-2.5" data-day={d}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <div className="flex w-36 items-center gap-3">
                      <Switch checked={day.on} onChange={(on) => setDay(d, { on })} label={dayName(d)} />
                      <span className="text-sm font-medium text-ink-800 dark:text-ink-100">{dayName(d)}</span>
                    </div>
                    {day.on ? (
                      <>
                        <div className="flex items-center gap-2 text-xs text-ink-500 dark:text-ink-400">
                          <Input type="time" dir="ltr" className="w-32!" value={day.start} onChange={(e) => setDay(d, { start: e.target.value })} aria-label={`${dayName(d)} ${t('planner.avail.from')}`} />
                          <span>{t('planner.avail.to')}</span>
                          <Input type="time" dir="ltr" className="w-32!" value={day.end} onChange={(e) => setDay(d, { end: e.target.value })} aria-label={`${dayName(d)} ${t('planner.avail.to')}`} />
                        </div>
                        <div className="ms-auto flex items-center">
                          <button
                            type="button"
                            onClick={() => addBreak(d)}
                            disabled={day.breaks.length >= MAX_BREAKS || !suggestBreak(day)}
                            aria-label={t('planner.avail.addBreakFor', { day: dayName(d) })}
                            className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:pointer-events-none disabled:opacity-40 dark:text-brand-300 dark:hover:bg-brand-500/15"
                          >
                            <Coffee className="size-4" aria-hidden="true" />
                            {t('planner.avail.addBreak')}
                          </button>
                          <button type="button" onClick={() => copyToAll(d)} disabled={Boolean(error)} title={t('planner.avail.copy')} aria-label={`${t('planner.avail.copy')} (${dayName(d)})`} className={`${iconButton} disabled:opacity-40`}>
                            <CopyCheck className="size-4" aria-hidden="true" />
                          </button>
                        </div>
                      </>
                    ) : (
                      <span className="text-xs text-ink-500 dark:text-ink-400">{t('planner.timeline.dayOff')}</span>
                    )}
                  </div>
                  {total !== null && (
                    <p className="mt-1.5 text-xs text-ink-500 sm:ps-39 dark:text-ink-400" data-total={total} aria-live="polite">
                      <span className="font-semibold text-brand-700 dark:text-brand-300">{t('planner.avail.total', { time: formatDurationLabel(total, lang) })}</span>
                      {hoursOf(day).end > 1440 && ` · ${t('planner.avail.nextDay', { day: dayName((d + 1) % 7) })}`}
                    </p>
                  )}
                  {day.on && day.breaks.length > 0 && (
                    <ul className="mt-2 space-y-1.5 sm:ps-39">
                      {day.breaks.map((b, i) => (
                        <li key={i} className="flex items-center gap-2 text-xs text-ink-500 dark:text-ink-400">
                          <Input type="time" dir="ltr" className="w-32!" value={b.start} onChange={(e) => setBreak(d, i, { start: e.target.value })} aria-label={`${dayName(d)} ${t('planner.avail.breakN', { n: i + 1 })} ${t('planner.avail.from')}`} />
                          <span>{t('planner.avail.to')}</span>
                          <Input type="time" dir="ltr" className="w-32!" value={b.end} onChange={(e) => setBreak(d, i, { end: e.target.value })} aria-label={`${dayName(d)} ${t('planner.avail.breakN', { n: i + 1 })} ${t('planner.avail.to')}`} />
                          <span className="ms-1 whitespace-nowrap">{t('planner.avail.breakN', { n: i + 1 })}</span>
                          <button type="button" onClick={() => setDay(d, { breaks: day.breaks.filter((_, j) => j !== i) })} aria-label={t('planner.avail.removeBreak', { day: dayName(d), n: i + 1 })} className={iconButton}>
                            <X className="size-4" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {error && <p role="alert" className="mt-1.5 text-xs text-rose-600 sm:ps-39 dark:text-rose-400">{t(error)}</p>}
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-ink-800 dark:text-ink-100">{t('planner.avail.timeOff')}</p>
          <p className="mb-2 mt-0.5 text-xs text-ink-500 dark:text-ink-400">{t('planner.avail.timeOffHint')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('planner.avail.from')}>
              <Input type="datetime-local" dir="ltr" value={offDraft.start} onChange={(e) => setOffDraft((o) => ({ ...o, start: e.target.value }))} />
            </Field>
            <Field label={t('planner.avail.to')}>
              <Input type="datetime-local" dir="ltr" min={offDraft.start || undefined} value={offDraft.end} onChange={(e) => setOffDraft((o) => ({ ...o, end: e.target.value }))} />
            </Field>
            <div className="flex items-end gap-2 sm:col-span-2">
              <div className="min-w-0 flex-1">
                <Field label={t('planner.avail.label')}>
                  <Input maxLength={60} value={offDraft.label} onChange={(e) => setOffDraft((o) => ({ ...o, label: e.target.value }))} />
                </Field>
              </div>
              <Button variant="secondary" icon={Plus} onClick={addOff}>{t('planner.avail.addTimeOff')}</Button>
            </div>
          </div>
          {offError && <p role="alert" className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{offError}</p>}
          <ul className="mt-3 space-y-1">
            {form.unavailable.map((u, i) => (
              <li key={`${u.start}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-ink-50 px-3 py-1.5 text-xs text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                <span>
                  {u.label ? `${u.label} · ` : ''}
                  {fmt.format(Date.parse(u.start))} – {fmt.format(Date.parse(u.end))}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={X}
                  aria-label={t('planner.remove')}
                  onClick={() => setForm((f) => ({ ...f, unavailable: f.unavailable.filter((_, j) => j !== i) }))}
                />
              </li>
            ))}
            {!form.unavailable.length && <li className="text-xs text-ink-500 dark:text-ink-400">{t('planner.avail.noTimeOff')}</li>}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
