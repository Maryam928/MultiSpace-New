import { useEffect, useState } from 'react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import { defaultTimeZone, fromZonedInput, toMs, toZonedInput } from '../../../lib/planning';
import { workspaceChoiceLabel } from '../../../lib/workspaceLabels';

export const EVENT_TYPES = ['interview', 'presentation', 'appointment', 'competition', 'project_deadline', 'other'];
export const EVENT_STATUSES = ['scheduled', 'completed', 'cancelled'];
const LEAD_OPTIONS = ['', '60', '180', '1440', '2880', '10080'];

function initialForm(event, scoped, workspaceId, defaultStart, timeZone) {
  const toLocalInput = (value) => toZonedInput(toMs(value), timeZone);
  if (event) {
    return {
      title: event.title || '',
      event_type: event.event_type || 'other',
      starts_at: toLocalInput(event.starts_at),
      duration_minutes: event.duration_minutes ? String(event.duration_minutes) : '60',
      location: event.location || '',
      prep_lead_minutes: event.prep_lead_minutes == null ? '' : String(event.prep_lead_minutes),
      workspace_id: event.workspace_id || '',
      impact: event.impact || 'medium',
      status: event.status || 'scheduled',
      description: event.description || '',
    };
  }
  return {
    title: '',
    event_type: 'other',
    starts_at: defaultStart ? toLocalInput(defaultStart) : '',
    duration_minutes: '60',
    location: '',
    prep_lead_minutes: '',
    workspace_id: scoped ? workspaceId : '',
    impact: 'medium',
    status: 'scheduled',
    description: '',
  };
}

/** Create or edit an Important Event: a fixed commitment the planner never moves. */
export default function EventFormModal({ open, onClose, event = null, scoped, workspaceId, workspaces, onSave, t, defaultStart = null, timeZone = defaultTimeZone() }) {
  const [form, setForm] = useState(() => initialForm(event, scoped, workspaceId, defaultStart, timeZone));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(initialForm(event, scoped, workspaceId, defaultStart, timeZone));
      setError('');
    }
  }, [open, event, scoped, workspaceId, defaultStart, timeZone]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return setError(t('schedule.event.error.title'));
    // Typed and shown in the schedule's time zone, like the rest of the page.
    const start = new Date(fromZonedInput(form.starts_at, timeZone) ?? NaN);
    if (Number.isNaN(start.getTime())) return setError(t('schedule.event.error.start'));
    if (!event && start.getTime() < Date.now()) return setError(t('schedule.event.error.past'));
    const minutes = Number(form.duration_minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080) return setError(t('schedule.event.error.duration'));
    setSaving(true);
    const res = await onSave({ ...form, starts_at: start.toISOString(), duration_minutes: minutes, workspace_id: scoped ? workspaceId : form.workspace_id || null }, event?.id || null);
    setSaving(false);
    if (res?.error) return setError(res.error.message || t('schedule.event.error.save'));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={event ? t('schedule.event.editTitle') : t('schedule.event.newTitle')}
      description={t('schedule.event.formHint')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('schedule.cancel')}</Button>
          <Button type="submit" form="schedule-event-form" loading={saving}>{event ? t('schedule.save') : t('schedule.event.create')}</Button>
        </>
      }
    >
      <form id="schedule-event-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2" noValidate>
        <Field label={t('schedule.event.field.title')} className="sm:col-span-2">
          <Input required maxLength={160} value={form.title} onChange={set('title')} placeholder={t('schedule.event.field.titlePh')} />
        </Field>
        <Field label={t('schedule.event.field.start')}>
          <Input required type="datetime-local" value={form.starts_at} onChange={set('starts_at')} />
        </Field>
        <Field label={t('schedule.event.field.duration')}>
          <Input required type="number" min="1" max="10080" step="5" value={form.duration_minutes} onChange={set('duration_minutes')} />
        </Field>
        <Field label={t('schedule.event.field.type')}>
          <Select value={form.event_type} onChange={set('event_type')} options={EVENT_TYPES.map((x) => ({ value: x, label: t(`schedule.event.type.${x}`) }))} />
        </Field>
        <Field label={t('schedule.event.field.location')}>
          <Input maxLength={200} value={form.location} onChange={set('location')} placeholder={t('schedule.event.field.locationPh')} />
        </Field>
        <Field label={t('schedule.event.field.lead')} hint={t('schedule.event.field.leadHint')}>
          <Select value={form.prep_lead_minutes} onChange={set('prep_lead_minutes')} options={LEAD_OPTIONS.map((x) => ({ value: x, label: t(`schedule.event.lead.${x || 'none'}`) }))} />
        </Field>
        {scoped ? null : (
          <Field label={t('schedule.event.field.space')}>
            <Select
              value={form.workspace_id}
              onChange={set('workspace_id')}
              options={[{ value: '', label: t('schedule.event.personal') }, ...workspaces.map((w) => ({ value: w.id, label: workspaceChoiceLabel(w, t('invites.shared')) }))]}
            />
          </Field>
        )}
        <Field label={t('schedule.event.field.impact')}>
          <Select value={form.impact} onChange={set('impact')} options={['low', 'medium', 'high', 'critical'].map((x) => ({ value: x, label: t(`schedule.event.impact.${x}`) }))} />
        </Field>
        {event && (
          <Field label={t('schedule.event.field.status')}>
            <Select value={form.status} onChange={set('status')} options={EVENT_STATUSES.map((x) => ({ value: x, label: t(`schedule.event.status.${x}`) }))} />
          </Field>
        )}
        <Field label={t('schedule.event.field.description')} className="sm:col-span-2">
          <Input maxLength={2000} value={form.description} onChange={set('description')} />
        </Field>
        {error && <p role="alert" className="text-sm text-rose-600 sm:col-span-2 dark:text-rose-400">{error}</p>}
      </form>
    </Modal>
  );
}
