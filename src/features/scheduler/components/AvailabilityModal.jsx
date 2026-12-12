import { useState } from 'react';
import { Plus, RotateCcw, X } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import { useToast } from '../../../contexts/ToastContext';
import Button from '../../../components/ui/Button';
import { Field, Input, Select, Switch } from '../../../components/ui/FormControls';
import { defaultAvailability, defaultTimeZone, normalizeAvailability } from '../../../lib/planning';

const DAY_ORDER = [0, 1, 2, 3, 4, 5, 6];
const pad = (n) => String(n).padStart(2, '0');
const toClock = (minutes) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

/** Editable form state: one working range per day, one optional daily break, a list of time off. */
function toForm(raw) {
  const a = normalizeAvailability(raw);
  const fallback = normalizeAvailability(defaultAvailability(a.timeZone));
  const days = {};
  for (const d of DAY_ORDER) {
    const r = a.days[d][0] || fallback.days[0][0];
    days[d] = { on: a.days[d].length > 0, start: toClock(r.start), end: toClock(r.end === 1440 ? 1439 : r.end) };
  }
  const br = a.breaks[0];
  return {
    timeZone: a.timeZone,
    days,
    breakOn: Boolean(br),
    breakStart: br ? toClock(br.start) : '13:00',
    breakEnd: br ? toClock(br.end) : '13:30',
    unavailable: a.unavailable.map((u) => ({ start: new Date(u.start).toISOString(), end: new Date(u.end).toISOString(), label: u.label })),
  };
}

function fromForm(form) {
  const days = {};
  for (const d of DAY_ORDER) days[d] = form.days[d].on ? [{ start: form.days[d].start, end: form.days[d].end }] : [];
  return {
    timeZone: form.timeZone,
    days,
    breaks: form.breakOn ? [{ start: form.breakStart, end: form.breakEnd }] : [],
    unavailable: form.unavailable,
  };
}

export default function AvailabilityModal({ open, onClose, value, onSave, syncStatus = 'local', t, locale }) {
  const [form, setForm] = useState(() => toForm(value));
  const [offDraft, setOffDraft] = useState({ start: '', end: '', label: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const dayName = (d) =>
    new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, 11, 6 + d));
  const zones = Array.from(new Set([form.timeZone, defaultTimeZone(), 'Africa/Cairo', 'Asia/Riyadh', 'Asia/Dubai', 'Europe/London', 'UTC']));
  const setDay = (d, patch) => setForm((f) => ({ ...f, days: { ...f.days, [d]: { ...f.days[d], ...patch } } }));

  const save = async () => {
    const bad = DAY_ORDER.some((d) => form.days[d].on && form.days[d].end <= form.days[d].start) ||
      (form.breakOn && form.breakEnd <= form.breakStart);
    if (bad) {
      setError(t('planner.avail.invalid'));
      return;
    }
    setSaving(true);
    const res = await onSave(fromForm(form));
    setSaving(false);
    if (res?.error) toast({ title: t('planner.avail.sync.error'), description: res.error.message, type: 'error' });
    onClose();
  };

  const addOff = () => {
    const start = Date.parse(offDraft.start);
    const end = Date.parse(offDraft.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      setError(t('planner.avail.invalid'));
      return;
    }
    setError('');
    setForm((f) => ({
      ...f,
      unavailable: [...f.unavailable, { start: new Date(start).toISOString(), end: new Date(end).toISOString(), label: offDraft.label.trim() }],
    }));
    setOffDraft({ start: '', end: '', label: '' });
  };

  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('planner.avail.title')}
      description={`${t('planner.avail.desc')} ${t(`planner.avail.sync.${syncStatus}`)}`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" icon={RotateCcw} onClick={() => setForm(toForm(defaultAvailability(form.timeZone)))}>
            {t('planner.avail.reset')}
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>{t('planner.avail.cancel')}</Button>
            <Button onClick={save} loading={saving}>{t('planner.avail.save')}</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <Field label={t('planner.avail.timeZone')}>
          <Select
            dir="ltr"
            value={form.timeZone}
            onChange={(e) => setForm((f) => ({ ...f, timeZone: e.target.value }))}
            options={zones.map((z) => ({ value: z, label: z }))}
          />
        </Field>

        <div>
          <p className="mb-2 text-sm font-semibold text-ink-800 dark:text-ink-100">{t('planner.avail.days')}</p>
          <div className="divide-y divide-ink-100 rounded-xl border border-ink-100 dark:divide-ink-800 dark:border-ink-800">
            {DAY_ORDER.map((d) => (
              <div key={d} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <Switch checked={form.days[d].on} onChange={(on) => setDay(d, { on })} label={dayName(d)} />
                <span className="w-24 text-sm text-ink-700 dark:text-ink-200">{dayName(d)}</span>
                {form.days[d].on ? (
                  <div className="flex items-center gap-2 text-xs text-ink-500">
                    <span>{t('planner.avail.from')}</span>
                    <Input type="time" dir="ltr" className="w-36!" value={form.days[d].start} onChange={(e) => setDay(d, { start: e.target.value })} aria-label={`${dayName(d)} ${t('planner.avail.from')}`} />
                    <span>{t('planner.avail.to')}</span>
                    <Input type="time" dir="ltr" className="w-36!" value={form.days[d].end} onChange={(e) => setDay(d, { end: e.target.value })} aria-label={`${dayName(d)} ${t('planner.avail.to')}`} />
                  </div>
                ) : (
                  <span className="text-xs text-ink-400">{t('planner.timeline.dayOff')}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Switch checked={form.breakOn} onChange={(breakOn) => setForm((f) => ({ ...f, breakOn }))} label={t('planner.avail.break')} />
          <span className="text-sm font-semibold text-ink-800 dark:text-ink-100">{t('planner.avail.break')}</span>
          {form.breakOn && (
            <div className="flex items-center gap-2 text-xs text-ink-500">
              <Input type="time" dir="ltr" className="w-36!" value={form.breakStart} onChange={(e) => setForm((f) => ({ ...f, breakStart: e.target.value }))} aria-label={t('planner.avail.from')} />
              <span>{t('planner.avail.to')}</span>
              <Input type="time" dir="ltr" className="w-36!" value={form.breakEnd} onChange={(e) => setForm((f) => ({ ...f, breakEnd: e.target.value }))} aria-label={t('planner.avail.to')} />
            </div>
          )}
        </div>

        <div>
          <p className="mb-2 text-sm font-semibold text-ink-800 dark:text-ink-100">{t('planner.avail.timeOff')}</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <Field label={t('planner.avail.from')}>
              <Input type="datetime-local" dir="ltr" value={offDraft.start} onChange={(e) => setOffDraft((o) => ({ ...o, start: e.target.value }))} />
            </Field>
            <Field label={t('planner.avail.to')}>
              <Input type="datetime-local" dir="ltr" value={offDraft.end} onChange={(e) => setOffDraft((o) => ({ ...o, end: e.target.value }))} />
            </Field>
            <Field label={t('planner.avail.label')}>
              <Input maxLength={60} value={offDraft.label} onChange={(e) => setOffDraft((o) => ({ ...o, label: e.target.value }))} />
            </Field>
            <Button variant="secondary" icon={Plus} onClick={addOff}>{t('planner.avail.addTimeOff')}</Button>
          </div>
          <ul className="mt-2 space-y-1">
            {form.unavailable.map((u, i) => (
              <li key={`${u.start}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-ink-50 px-3 py-1.5 text-xs text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                <span>
                  {u.label ? `${u.label} · ` : ''}
                  <span dir="ltr">{fmt.format(Date.parse(u.start))} → {fmt.format(Date.parse(u.end))}</span>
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
            {!form.unavailable.length && <li className="text-xs text-ink-400">{t('planner.avail.noTimeOff')}</li>}
          </ul>
        </div>

        {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      </div>
    </Modal>
  );
}

