import { useState } from 'react';
import { CalendarClock, ExternalLink, Info, MoveRight, Pencil, Pin, PinOff, Target, Trash2, UserMinus, UserPlus } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Avatar from '../../../components/ui/Avatar';
import Button from '../../../components/ui/Button';
import { Input, Select } from '../../../components/ui/FormControls';
import { MINUTE_MS, defaultTimeZone, fromZonedInput, toMs, toZonedInput } from '../../../lib/planning';
import { cn } from '../../../utils/cn';

const STATUSES = ['todo', 'in_progress', 'done', 'cancelled'];

/**
 * Schedule details of one task: planned sessions, remaining work, the event it
 * prepares for, status, and manual placement (pin a session or move it).
 */
export default function ScheduledTaskModal({
  task,
  result,
  reason,
  event,
  canWrite,
  canChangeStatus = canWrite,
  canAssignToMe = false,
  assignedToMe = false,
  canRemoveMyAssignment = false,
  people = [],
  pinsAvailable,
  now,
  getSpace,
  onClose,
  onStatus,
  onAssignToMe,
  onRemoveMe,
  onEdit,
  onDelete,
  onOpenSpace,
  onOpenEvent,
  onFullDetails = null,
  onTogglePin,
  onMove,
  dateFmt,
  timeFmt,
  timeZone = defaultTimeZone(),
  dur,
  t,
}) {
  const [moveAt, setMoveAt] = useState('');
  const [moveMinutes, setMoveMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [assignmentBusy, setAssignmentBusy] = useState(false);
  const [moveError, setMoveError] = useState('');
  if (!task) return null;

  const space = getSpace(task.workspace_id);
  const remaining = Math.max(0, Number(task.estimated_minutes) || 0);
  const blocks = result?.blocks || [];
  const tracked = Math.round((Number(task.focus_seconds) || 0) / 60);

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

  const updateAssignment = async (remove = false) => {
    setAssignmentBusy(true);
    await (remove ? onRemoveMe?.() : onAssignToMe?.());
    setAssignmentBusy(false);
  };

  const facts = [
    [t('schedule.task.remaining'), remaining > 0 ? dur(remaining) : t('schedule.task.noEstimate')],
    tracked > 0 ? [t('schedule.task.tracked'), dur(tracked)] : null,
    [t('schedule.task.priority'), t('schedule.task.priorityValue', { n: task.priority ?? 3 })],
    [t('schedule.task.deadline'), task.deadline ? dateFmt.format(toMs(task.deadline)) : t('schedule.task.none')],
    task.arrival_at ? [t('schedule.task.availableFrom'), dateFmt.format(toMs(task.arrival_at))] : null,
  ].filter(Boolean);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={task.title}
      description={space?.name || ''}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {space && <Button size="sm" variant="ghost" icon={ExternalLink} onClick={onOpenSpace}>{t('schedule.task.openSpace')}</Button>}
          {onFullDetails && (
            <Button
              size="sm"
              variant="ghost"
              icon={Info}
              onClick={() => {
                onClose();
                onFullDetails();
              }}
            >
              {t('schedule.task.fullDetails')}
            </Button>
          )}
          {canWrite && onDelete && <Button size="sm" variant="ghost" icon={Trash2} onClick={onDelete}>{t('files.trash')}</Button>}
          {canWrite && <Button size="sm" variant="secondary" icon={Pencil} onClick={onEdit}>{t('schedule.task.edit')}</Button>}
          <Button size="sm" onClick={onClose}>{t('schedule.close')}</Button>
        </div>
      }
    >
      <div className="space-y-5">
        {people.length > 1 && (
          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink-900 dark:text-white">{t('tasks.assignees.label')}</h3>
            <ul className="flex flex-wrap gap-2">
              {people.map((person) => (
                <li key={person.id} className="flex items-center gap-2 rounded-full bg-ink-50 py-1 ps-1 pe-3 text-xs dark:bg-ink-800">
                  <Avatar name={person.name} src={person.avatar} size="sm" className="!size-6 !text-[9px]" />
                  <span dir="auto" className="font-medium text-ink-800 dark:text-ink-100">{person.name}</span>
                  <span className="text-ink-500 dark:text-ink-400">{t(`tasks.status.${person.status}`)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {canAssignToMe && (!assignedToMe || canRemoveMyAssignment) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-50/70 px-3 py-2.5 dark:bg-brand-500/10">
            <p className="text-xs text-ink-600 dark:text-ink-300">
              {assignedToMe ? t('tasks.assignees.myHint') : t('tasks.assignees.notAssignedHint')}
            </p>
            {assignedToMe ? (
              <Button size="sm" variant="secondary" icon={UserMinus} loading={assignmentBusy} onClick={() => updateAssignment(true)}>
                {t('tasks.assignees.removeMe')}
              </Button>
            ) : (
              <Button size="sm" variant="secondary" icon={UserPlus} loading={assignmentBusy} onClick={() => updateAssignment(false)}>
                {t('tasks.assignees.assignMe')}
              </Button>
            )}
          </div>
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-ink-500 dark:text-ink-400">{k}</dt>
              <dd className="font-medium text-ink-900 dark:text-white">{v}</dd>
            </div>
          ))}
          <div>
            <dt className="text-xs text-ink-500 dark:text-ink-400">{t('schedule.task.status')}</dt>
            <dd>
              {canChangeStatus ? (
                <Select
                  aria-label={t('schedule.task.status')}
                  value={task.status || 'todo'}
                  onChange={(e) => onStatus(e.target.value)}
                  options={STATUSES.map((s) => ({ value: s, label: t(`schedule.task.statusValue.${s}`) }))}
                />
              ) : (
                <span className="font-medium text-ink-900 dark:text-white">{t(`schedule.task.statusValue.${task.status || 'todo'}`)}</span>
              )}
            </dd>
          </div>
        </dl>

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
                        {t('schedule.task.sessionN', { i: i + 1, n: blocks.length, time: dur(b.minutes) })}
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
    </Modal>
  );
}
