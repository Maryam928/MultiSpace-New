import { useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Link2, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import ProgressBar from '../../../components/ui/ProgressBar';
import { Input, Select } from '../../../components/ui/FormControls';
import { MINUTE_MS, prepLinkIssue, toMs } from '../../../lib/planning';
import { cn } from '../../../utils/cn';
import { workspaceChoiceLabel } from '../../../lib/workspaceLabels';

const OPEN = (task) => !['done', 'cancelled', 'canceled'].includes(String(task?.status || 'todo'));

const STATE_STYLE = {
  ready: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  on_track: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  at_risk: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  none: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
  past: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
  inactive: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
};

/**
 * Important Event details: fixed time, preparation progress and the tasks that
 * prepare for it. Linking/creating preparation tasks never changes the event time.
 */
export default function EventDetailsModal({
  event,
  prep,
  results,
  tasks,
  userId,
  prepAvailable,
  linkedElsewhere = new Set(),
  canManageTask = () => true,
  now = Date.now(),
  canWriteSpace,
  readOnly = false,
  getSpace,
  workspaces,
  onClose,
  onEdit,
  onDelete,
  onStatus,
  onOpenTask,
  onLink,
  onUnlink,
  onCreatePrepTask,
  dateFmt,
  timeFmt,
  dur,
  t,
}) {
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('60');
  const [space, setSpace] = useState(event?.workspace_id || '');
  const [linkId, setLinkId] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState('');
  if (!event) return null;

  const isOwner = event.user_id === userId;
  // The Space Owner can remove an event whose creator left the Space.
  const canDelete = isOwner || Boolean(event.workspace_id && getSpace(event.workspace_id)?.my_role === 'owner');
  const start = toMs(event.starts_at);
  const end = event.duration_minutes ? start + event.duration_minutes * MINUTE_MS : null;
  const byId = new Map(tasks.map((task) => [String(task.id), task]));
  const prepTasks = prep.taskIds.map((id) => byId.get(id)).filter(Boolean);
  const linkedIds = new Set(prep.taskIds);
  const writableSpaces = workspaces.filter((w) => canWriteSpace(w.id));
  const spaceChoices = event.workspace_id ? writableSpaces.filter((w) => w.id === event.workspace_id) : writableSpaces;
  const linkChoices = tasks.filter(
    (task) => OPEN(task) && !linkedIds.has(String(task.id)) && !linkedElsewhere.has(String(task.id)) && canWriteSpace(task.workspace_id) && (!event.workspace_id || task.workspace_id === event.workspace_id),
  );
  const canManage = !readOnly && isOwner && prepAvailable && event.status === 'scheduled' && start > now;
  // Does the chosen task's own timing fit before the event?
  const linkChoice = linkId ? byId.get(linkId) : null;
  const linkIssue = linkChoice ? prepLinkIssue(event, linkChoice, now) : null;
  const fixesDeadline = linkIssue?.type === 'deadline_after' && canManageTask(linkChoice);
  const linkBlocked = Boolean(linkIssue) && !fixesDeadline;
  const pct = prep.progress === null ? 0 : Math.round(prep.progress * 100);

  const create = async (e) => {
    e.preventDefault();
    const m = Number(minutes);
    const target = event.workspace_id || space;
    if (!title.trim()) return setFormError(t('schedule.prep.error.title'));
    if (!Number.isInteger(m) || m < 1) return setFormError(t('schedule.prep.error.minutes'));
    if (!target) return setFormError(t('schedule.prep.error.space'));
    setFormError('');
    setBusy(true);
    const res = await onCreatePrepTask({ title: title.trim(), minutes: m, workspaceId: target });
    setBusy(false);
    if (res?.error) return setFormError(res.error.message);
    setTitle('');
    setMinutes('60');
    return undefined;
  };

  const link = async () => {
    if (!linkId || linkBlocked) return;
    setFormError('');
    setBusy(true);
    const res = await onLink(linkId);
    setBusy(false);
    if (res?.error) setFormError(res.error.message);
    else setLinkId('');
  };

  const taskLine = (task) => {
    const r = results.get(String(task.id));
    if (!OPEN(task)) return { tone: 'done', text: t('schedule.prep.task.done') };
    const remaining = Number(task.estimated_minutes) || 0;
    if (remaining <= 0) return { tone: 'warn', text: t('schedule.prep.task.needsEstimate') };
    if (!r) return { tone: 'muted', text: t('schedule.prep.task.notInPlan', { time: dur(remaining) }) };
    if (r.outcome === 'scheduled') return { tone: 'ok', text: t('schedule.prep.task.planned', { time: dur(remaining), date: dateFmt.format(toMs(r.finishAt)) }) };
    if (r.outcome === 'deferred_focus') return { tone: 'muted', text: t('schedule.prep.task.focus') };
    if (r.outcome === 'blocked') return { tone: 'warn', text: t('schedule.prep.task.blocked') };
    return { tone: 'warn', text: t('schedule.prep.task.short', { time: dur(Math.max(0, remaining - (r.scheduledMinutes || 0))) }) };
  };
  const tone = { done: 'text-emerald-600 dark:text-emerald-400', ok: 'text-ink-500 dark:text-ink-400', warn: 'text-rose-600 dark:text-rose-400', muted: 'text-ink-500 dark:text-ink-400' };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={event.title}
      description={t(`schedule.event.type.${event.event_type || 'other'}`)}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {!readOnly && canDelete ? (
            confirmDelete ? (
              <span className="flex items-center gap-2 text-sm text-rose-600 dark:text-rose-400">
                {t('schedule.event.deleteConfirm')}
                <Button size="sm" variant="danger" onClick={onDelete}>{t('schedule.event.delete')}</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>{t('schedule.cancel')}</Button>
              </span>
            ) : (
              <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirmDelete(true)}>{t('schedule.event.delete')}</Button>
            )
          ) : <span />}
          <div className="flex gap-2">
            {!readOnly && isOwner && <Button size="sm" variant="secondary" icon={Pencil} onClick={onEdit}>{t('schedule.event.edit')}</Button>}
            <Button size="sm" onClick={onClose}>{t('schedule.close')}</Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Fixed time */}
        <div className="flex flex-wrap items-start gap-x-6 gap-y-2 text-sm">
          <span className="flex items-center gap-2 text-ink-800 dark:text-ink-100">
            <CalendarClock className="size-4 text-ink-500" aria-hidden="true" />
            <span>
              {dateFmt.format(start)}
              {end && <> – {timeFmt.format(end)}</>}
            </span>
          </span>
          {event.location && (
            <span className="flex items-center gap-2 text-ink-700 dark:text-ink-200">
              <MapPin className="size-4 text-ink-500" aria-hidden="true" />
              {event.location}
            </span>
          )}
          <span className="text-ink-500 dark:text-ink-400">{getSpace(event.workspace_id)?.name || t('schedule.event.personal')}</span>
        </div>
        <p className="-mt-3 text-xs text-ink-500 dark:text-ink-400">{t('schedule.event.fixedNote')}</p>
        {event.description && <p className="text-sm text-ink-700 dark:text-ink-300">{event.description}</p>}

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-500 dark:text-ink-400">{t('schedule.event.field.status')}</span>
          {!readOnly && isOwner ? (
            <Select
              aria-label={t('schedule.event.field.status')}
              className="w-auto!"
              value={event.status}
              onChange={(e) => onStatus(e.target.value)}
              options={['scheduled', 'completed', 'cancelled'].map((x) => ({ value: x, label: t(`schedule.event.status.${x}`) }))}
            />
          ) : (
            <span className="font-medium text-ink-800 dark:text-ink-100">{t(`schedule.event.status.${event.status}`)}</span>
          )}
        </div>

        {/* Preparation */}
        <section className="space-y-3 border-t border-ink-100 pt-4 dark:border-ink-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink-900 dark:text-white">{t('schedule.prep.title')}</h3>
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', STATE_STYLE[prep.state])}>{t(`schedule.prep.state.${prep.state}`)}</span>
          </div>
          {prep.taskIds.length > 0 && (
            <>
              <ProgressBar value={pct} color={prep.state === 'at_risk' ? 'rose' : prep.state === 'ready' ? 'mint' : 'brand'} label={t('schedule.prep.progressLabel', { pct })} />
              <p className="text-xs text-ink-600 dark:text-ink-300">
                {t('schedule.prep.summary', { done: prep.doneCount, total: prep.taskIds.length, time: dur(prep.remainingMinutes) })}
                {prep.cutoff !== null && prep.openCount > 0 && <> · {t('schedule.prep.cutoff', { date: dateFmt.format(prep.cutoff) })}</>}
              </p>
            </>
          )}
          {prep.state === 'at_risk' && (
            <p className="flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {prep.unscheduledMinutes > 0
                ? t('schedule.prep.atRisk', { time: dur(prep.unscheduledMinutes) })
                : t('schedule.prep.atRiskEstimate', { n: prep.needsEstimate })}
            </p>
          )}
          {prep.state === 'ready' && (
            <p className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              {t('schedule.prep.readyNote')}
            </p>
          )}

          {prepTasks.length > 0 ? (
            <ul className="divide-y divide-ink-100 rounded-xl border border-ink-100 dark:divide-ink-800 dark:border-ink-800">
              {prepTasks.map((task) => {
                const line = taskLine(task);
                return (
                  <li key={task.id} className="flex items-center gap-2 px-3 py-2">
                    <button type="button" onClick={() => onOpenTask(task)} className="min-w-0 flex-1 text-start">
                      <span className={cn('block truncate text-sm font-medium', OPEN(task) ? 'text-ink-900 dark:text-white' : 'text-ink-400 line-through')}>{task.title}</span>
                      <span className={cn('block truncate text-xs', tone[line.tone])}>{line.text}</span>
                    </button>
                    {!readOnly && prepAvailable && (isOwner || canWriteSpace(task.workspace_id)) && (
                      <Button size="sm" variant="ghost" icon={X} aria-label={t('schedule.prep.unlink', { task: task.title })} onClick={() => onUnlink(task.id)} />
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-ink-500 dark:text-ink-400">{t('schedule.prep.empty')}</p>
          )}

          {!prepAvailable && <p className="text-xs text-amber-700 dark:text-amber-300">{t('schedule.prep.needsUpdate')}</p>}

          {canManage && (
            <div className="space-y-3 rounded-xl bg-ink-50 p-3 dark:bg-ink-800/50">
              <form onSubmit={create} className="grid gap-2 sm:grid-cols-[1fr_6rem_auto] sm:items-end">
                <Input aria-label={t('schedule.prep.newTask')} placeholder={t('schedule.prep.newTaskPh')} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
                <Input aria-label={t('schedule.prep.minutes')} type="number" min="1" max="10080" step="5" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
                <Button type="submit" size="sm" icon={Plus} loading={busy}>{t('schedule.prep.add')}</Button>
                {!event.workspace_id && (
                  <Select
                    aria-label={t('schedule.prep.space')}
                    className="sm:col-span-3"
                    value={space}
                    onChange={(e) => setSpace(e.target.value)}
                    options={[{ value: '', label: t('schedule.prep.space') }, ...spaceChoices.map((w) => ({ value: w.id, label: workspaceChoiceLabel(w, t('invites.shared')) }))]}
                  />
                )}
              </form>
              {formError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>}
              {linkChoices.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 border-t border-ink-200/60 pt-3 dark:border-ink-700/60">
                  <Select
                    aria-label={t('schedule.prep.linkExisting')}
                    className="min-w-0 flex-1"
                    value={linkId}
                    onChange={(e) => { setLinkId(e.target.value); setFormError(''); }}
                    options={[{ value: '', label: t('schedule.prep.linkExisting') }, ...linkChoices.map((task) => ({ value: String(task.id), label: task.title }))]}
                  />
                  <Button size="sm" variant="secondary" icon={Link2} disabled={!linkId || linkBlocked} loading={busy} onClick={link}>{t(fixesDeadline ? 'schedule.prep.linkMove' : 'schedule.prep.link')}</Button>
                  {linkIssue && (
                    <p role="status" className={cn('flex w-full items-start gap-2 rounded-lg px-3 py-2 text-xs', fixesDeadline ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200' : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300')}>
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      {t(fixesDeadline ? 'schedule.prep.issue.deadline_fix' : `schedule.prep.issue.${linkIssue.type}`, { event: event.title, date: dateFmt.format(linkIssue.cutoff) })}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}
