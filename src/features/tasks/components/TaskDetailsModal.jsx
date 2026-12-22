import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Play, Trash2, CircleCheck, UserMinus, UserPlus } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { PriorityBadge, StatusBadge } from '../../../components/ui/Badge';
import { Select } from '../../../components/ui/FormControls';
import { useFocusOnTask } from '../../focus/useFocusOnTask';
import DueLabel from './DueLabel';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useT } from '../../../contexts/LanguageContext';
import { getAccent } from '../../../lib/constants';
import { computeTaskFocusMetrics, formatFocusDuration } from '../../focus/focusTracking';
import { assignTaskToMe, getFocusSessionsForTask, removeMyTaskAssignment, taskErrorMessage, updateMyTaskAssignment } from '../../../services/tasks.service';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { getMyAssignment, hasAssignees, isTaskAssignee, personalTaskView } from '../../../lib/taskAssignees';
import AssigneeProgress from './AssigneeProgress';
import { useCanRemoveMyAssignment } from './AssigneeSelector';
import { formatShortDate } from '../../../utils/format';
import { cn } from '../../../utils/cn';

const STATUSES = ['todo', 'in_progress', 'done', 'cancelled'];

function Fact({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ink-500 dark:text-ink-400">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-ink-900 dark:text-white">{children}</dd>
    </div>
  );
}

/**
 * The one window of a task, wherever it is opened. The schedule adds its own parts to it:
 * `session` (the session that was clicked, on top) and `plan` (its planned times).
 * @param {(status: string) => void} [onStatus]  shows the status as a choice
 */
export default function TaskDetailsModal({ task, onClose, onMarkDone, onDelete, onEdit, onTaskUpdated, onStatus, session = null, plan = null }) {
  const { getSpace } = useWorkspaces();
  const { user } = useAuth();
  const { toast } = useToast();
  const { lang, t } = useT();
  const { canFocus, focusOn } = useFocusOnTask();
  const [busyMine, setBusyMine] = useState(false);
  const [busyAssignment, setBusyAssignment] = useState(false);
  // A task shared by several people: the main button acts on MY part only.
  const shared = hasAssignees(task) && task.assignees.length > 1;
  const mine = shared ? getMyAssignment(task, user?.id) : null;
  const assignedToMe = isTaskAssignee(task, user?.id);

  const toggleMyPart = async () => {
    if (!mine) return;
    setBusyMine(true);
    const next = mine.status === 'done' ? 'todo' : 'done';
    const { data, error } = await updateMyTaskAssignment(task.id, { status: next });
    setBusyMine(false);
    if (error) {
      toast({ title: t('tasks.assignees.saveError'), description: taskErrorMessage(error, t), type: 'error' });
      return;
    }
    toast({ title: next === 'done' ? t('tasks.assignees.myPartDone') : t('tasks.assignees.myPartReopened'), type: 'success' });
    if (data) onTaskUpdated?.(data);
  };
  const isAr = lang === 'ar';
  const space = task?.workspace_id ? getSpace(task.workspace_id) : null;
  const readOnly = Boolean(task?.workspace_id && (!space || !['owner', 'editor'].includes(space.my_role) || space.is_readonly));
  const canManageAssignees = Boolean(space && !space.is_readonly && ['owner', 'editor'].includes(space.my_role));
  const canRemoveMyAssignment = useCanRemoveMyAssignment(task, user?.id);
  const changeMyAssignment = async (remove = false) => {
    if (!task || !user?.id || busyAssignment) return;
    setBusyAssignment(true);
    const result = remove
      ? await removeMyTaskAssignment(task, user.id)
      : await assignTaskToMe(task, user.id);
    setBusyAssignment(false);
    if (result.error) {
      toast({ title: t('tasks.assignees.saveError'), description: result.error.message, type: 'error' });
      return;
    }
    toast({ title: t(remove ? 'tasks.assignees.removedMe' : 'tasks.assignees.assignedMe'), type: 'success' });
    if (result.data) onTaskUpdated?.(result.data);
  };
  // The numbers are always MY part (my status, my time), whichever page opened the window
  // and after any change made in it. The others' parts are listed below (AssigneeProgress).
  const myView = (task && personalTaskView(task, user?.id)) || task;
  const focusMetrics = myView ? computeTaskFocusMetrics(myView) : null;
  const [sessions, setSessions] = useState([]);

  useEffect(() => {
    let active = true;
    if (!task?.id) {
      setSessions([]);
      return undefined;
    }
    getFocusSessionsForTask(task.id).then(({ data }) => {
      if (active) setSessions(data || []);
    });
    return () => {
      active = false;
    };
  }, [task?.id, task?.focus_seconds]);

  return (
    <Modal
      open={Boolean(task)}
      onClose={onClose}
      size="lg"
      title={task?.title || ''}
      description={task?.description || t('common.noDescription')}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <Button variant="ghost" icon={Trash2} onClick={onDelete} disabled={!onDelete || readOnly} className="me-auto">
            {t('ui.delete')}
          </Button>
          <Button
            variant="secondary"
            icon={Pencil}
            onClick={() => {
              onClose();
              onEdit(task);
            }}
            disabled={!onEdit || readOnly}
          >
            {t('ui.edit')}
          </Button>
          {shared ? (
            mine && task.status !== 'cancelled' ? (
              <Button icon={CircleCheck} loading={busyMine} onClick={toggleMyPart} disabled={readOnly} variant="secondary">
                {mine.status === 'done' ? t('tasks.assignees.reopenMine') : t('tasks.assignees.markMine')}
              </Button>
            ) : null
          ) : onMarkDone ? (
            <Button
              icon={CircleCheck}
              onClick={onMarkDone}
              disabled={readOnly}
              variant="secondary"
            >
              {t(task?.status === 'done' ? 'tasks.reopen' : 'ui.mark_done')}
            </Button>
          ) : (
            <Button variant="secondary" icon={CircleCheck} disabled>
              {t('ui.mark_done')}
            </Button>
          )}
          {/* A session on top has its own Start, for its own length. */}
          {!session && canFocus(task) && (
            <Button
              icon={Play}
              onClick={() => {
                onClose();
                focusOn(task);
              }}
            >
              {t('tasks.focus')}
            </Button>
          )}
        </div>
      }
    >
      {task && (
        <div className="space-y-5">
          {session}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Fact label={t('ui.status')}>
              {onStatus ? (
                <Select
                  aria-label={t('schedule.task.status')}
                  value={myView.status || 'todo'}
                  onChange={(e) => onStatus(e.target.value)}
                  options={STATUSES.map((value) => ({ value, label: t(`schedule.task.statusValue.${value}`) }))}
                />
              ) : <StatusBadge status={myView.status} />}
            </Fact>
            <Fact label={t('ui.priority')}><PriorityBadge priority={task.priority} /></Fact>
            <Fact label={t('ui.due')}><DueLabel date={task.deadline || task.due_at} done={task.status === 'done'} /></Fact>
            <Fact label={isAr ? 'الوقت المقدّر' : 'Planned Time'}>
              {focusMetrics?.hasEstimate ? formatFocusDuration(focusMetrics.plannedSeconds, lang) : '—'}
            </Fact>
            <Fact label={isAr ? 'الوقت المستغرق' : 'Time Spent'}>{formatFocusDuration(focusMetrics?.totalSpentSeconds || 0, lang)}</Fact>
            <Fact label={isAr ? 'الوقت المتبقي' : 'Remaining Time'}>
              {focusMetrics?.hasEstimate ? formatFocusDuration(focusMetrics.remainingSeconds, lang) : '—'}
            </Fact>
            <Fact label={isAr ? 'المساحة' : 'Space'}>
              {space ? (
                <Link to={`/app/w/${space.id}`} onClick={onClose} className="inline-flex max-w-full items-center gap-1.5 text-brand-600 hover:underline dark:text-brand-300">
                  <span className={cn('size-2 shrink-0 rounded-full', getAccent(space.color).solid)} />
                  <span className="truncate">{space.name}</span>
                </Link>
              ) : t('ui.general')}
            </Fact>
            {task.arrival_at && (
              <Fact label={t('ui.ready_arrival')}>
                {formatShortDate(task.arrival_at)}{' '}
                {new Date(task.arrival_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </Fact>
            )}
          </dl>
          <AssigneeProgress task={task} currentUserId={user?.id} />
          {canManageAssignees && (!assignedToMe || canRemoveMyAssignment) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-50/70 px-3 py-2.5 dark:bg-brand-500/10">
              <p className="text-xs text-ink-600 dark:text-ink-300">{t(assignedToMe ? 'tasks.assignees.myHint' : 'tasks.assignees.notAssignedHint')}</p>
              <Button size="sm" variant="secondary" icon={assignedToMe ? UserMinus : UserPlus} loading={busyAssignment} onClick={() => changeMyAssignment(assignedToMe)}>
                {t(assignedToMe ? 'tasks.assignees.removeMe' : 'tasks.assignees.assignMe')}
              </Button>
            </div>
          )}
          {plan}
          {sessions.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold text-ink-500 dark:text-ink-400">
                {isAr ? `سجل الشغل (${sessions.length})` : `Work history (${sessions.length})`}
              </p>
              <ul className="max-h-36 space-y-1.5 overflow-y-auto pe-1 text-xs">
                {sessions.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between rounded-xl bg-ink-50 px-3 py-1.5 dark:bg-ink-850"
                  >
                    <span className="font-medium text-ink-700 dark:text-ink-200">
                      {formatFocusDuration(s.elapsed_seconds, lang)} · {s.preset === 'manual' ? (isAr ? 'تسجيل يدوي' : 'logged by hand') : s.ended_reason}
                    </span>
                    <span className="text-[11px] text-ink-400">
                      {formatShortDate(s.ended_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
