import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2, CircleCheck, UserMinus, UserPlus } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { PriorityBadge, StatusBadge } from '../../../components/ui/Badge';
import DueLabel from './DueLabel';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useT } from '../../../contexts/LanguageContext';
import { getAccent } from '../../../lib/constants';
import { computeTaskFocusMetrics, formatFocusDuration } from '../../focus/focusTracking';
import { assignTaskToMe, getFocusSessionsForTask, removeMyTaskAssignment, taskErrorMessage, updateMyTaskAssignment } from '../../../services/tasks.service';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { getMyAssignment, hasAssignees, isTaskAssignee } from '../../../lib/taskAssignees';
import AssigneeProgress from './AssigneeProgress';
import { formatMinutes, formatShortDate } from '../../../utils/format';
import { cn } from '../../../utils/cn';

function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-sm text-ink-500 dark:text-ink-400">{label}</dt>
      <dd className="text-sm font-medium text-ink-800 dark:text-ink-100">{children}</dd>
    </div>
  );
}

export default function TaskDetailsModal({ task, onClose, onMarkDone, onDelete, onEdit, onTaskUpdated }) {
  const { getSpace } = useWorkspaces();
  const { user } = useAuth();
  const { toast } = useToast();
  const { lang, t } = useT();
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
  const canRemoveMyAssignment = hasAssignees(task) && task.assignees.length > 0 && assignedToMe &&
    (task.assignees.length > 1 || (task.user_id && String(task.user_id) !== String(user?.id)));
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
  const focusMetrics = task ? computeTaskFocusMetrics(task) : null;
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
      description={task?.description || 'No description provided.'}
      footer={
        <>
          {canManageAssignees && !assignedToMe && (
            <Button variant="secondary" icon={UserPlus} loading={busyAssignment} onClick={() => changeMyAssignment(false)}>
              {t('tasks.assignees.assignMe')}
            </Button>
          )}
          {canManageAssignees && canRemoveMyAssignment && (
            <Button variant="ghost" icon={UserMinus} loading={busyAssignment} onClick={() => changeMyAssignment(true)}>
              {t('tasks.assignees.removeMe')}
            </Button>
          )}
          {onDelete ? (
            <Button variant="ghost" icon={Trash2} onClick={onDelete} disabled={readOnly}>
              {t('ui.delete')}
            </Button>
          ) : (
            <Button variant="ghost" icon={Trash2} disabled>
              {t('ui.delete')}
            </Button>
          )}

          {onEdit ? (
            <Button
              variant="secondary"
              icon={Pencil}
              onClick={() => {
                onClose();
                onEdit(task);
              }}
              disabled={readOnly}
            >
              {t('ui.edit')}
            </Button>
          ) : (
            <Button variant="secondary" icon={Pencil} disabled>
              {t('ui.edit')}
            </Button>
          )}

          {shared ? (
            mine && task.status !== 'cancelled' ? (
              <Button icon={CircleCheck} loading={busyMine} onClick={toggleMyPart} disabled={readOnly} variant={mine.status === 'done' ? 'secondary' : 'primary'}>
                {mine.status === 'done' ? t('tasks.assignees.reopenMine') : t('tasks.assignees.markMine')}
              </Button>
            ) : null
          ) : onMarkDone ? (
            <Button
              icon={CircleCheck}
              onClick={onMarkDone}
              disabled={readOnly}
              variant={task?.status === 'done' ? 'secondary' : 'primary'}
            >
              {task?.status === 'done' ? 'Reopen task' : 'Mark done'}
            </Button>
          ) : (
            <Button icon={CircleCheck} disabled>
              {t('ui.mark_done')}
            </Button>
          )}
        </>
      }
    >
      {task && (
        <dl className="divide-y divide-ink-100 dark:divide-ink-800">
          <Row label="Space">
            {space ? (
              <Link to={`/app/w/${space.id}`} onClick={onClose} className="inline-flex items-center gap-1.5 text-brand-600 hover:underline dark:text-brand-300">
                <span className={cn('size-2 rounded-full', getAccent(space.color).solid)} />
                {space.name}
              </Link>
            ) : (
              <span>{t('ui.general')}</span>
            )}
          </Row>
          <Row label={t('ui.status')}>
            <StatusBadge status={task.status} />
          </Row>
          <Row label={t('ui.priority')}>
            <PriorityBadge priority={task.priority} />
          </Row>
          <Row label={isAr ? 'التقدير الأصلي' : 'Original Estimate'}>
            {formatMinutes(focusMetrics?.originalEstimatedMinutes || 0)}
          </Row>
          <Row label={isAr ? 'الوقت المتبقي' : 'Remaining Time'}>
            {focusMetrics?.exceeded ? (
              <span className="inline-flex items-center gap-1.5 text-peach-700 dark:text-peach-300">
                <span>{formatMinutes(task.estimated_minutes || 0)}</span>
                <span className="rounded-full bg-peach-50 px-2 py-0.5 text-[11px] font-semibold dark:bg-peach-500/15">
                  {isAr
                    ? `تجاوز التقدير بـ +${formatFocusDuration(focusMetrics.exceededSeconds, 'ar')}`
                    : `Over by +${formatFocusDuration(focusMetrics.exceededSeconds, 'en')}`}
                </span>
              </span>
            ) : (
              formatMinutes(task.estimated_minutes || 0)
            )}
          </Row>
          <Row label={isAr ? 'الوقت المستغرق' : 'Time Spent'}>
            {formatFocusDuration(focusMetrics?.totalSpentSeconds || 0, lang)}
          </Row>
          {task.arrival_at && (
            <Row label={t('ui.ready_arrival')}>
              <span>
                {formatShortDate(task.arrival_at)}{' '}
                {new Date(task.arrival_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </Row>
          )}
          <Row label={t('ui.due')}>
            <DueLabel date={task.deadline || task.due_at} done={task.status === 'done'} />
          </Row>
          <AssigneeProgress task={task} currentUserId={user?.id} />
          {sessions.length > 0 && (
            <div className="pt-3">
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
        </dl>
      )}
    </Modal>
  );
}
