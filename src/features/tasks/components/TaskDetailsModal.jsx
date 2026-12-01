import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2, CircleCheck } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { PriorityBadge, StatusBadge } from '../../../components/ui/Badge';
import DueLabel from './DueLabel';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useT } from '../../../contexts/LanguageContext';
import { getAccent, PHASES } from '../../../lib/constants';
import { computeTaskFocusMetrics, formatFocusDuration } from '../../focus/focusTracking';
import { getFocusSessionsForTask } from '../../../services/tasks.service';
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

export default function TaskDetailsModal({ task, onClose, onMarkDone, onDelete, onEdit }) {
  const { getSpace } = useWorkspaces();
  const { lang } = useT();
  const isAr = lang === 'ar';
  const space = task?.workspace_id ? getSpace(task.workspace_id) : null;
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
      title={task?.title || ''}
      description={task?.description || 'No description provided.'}
      footer={
        <>
          {onDelete ? (
            <Button variant="ghost" icon={Trash2} onClick={onDelete}>
              Delete
            </Button>
          ) : (
            <Button variant="ghost" icon={Trash2} comingSoon={{ feature: 'Deleting tasks', phase: PHASES.tasks }}>
              Delete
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
            >
              Edit
            </Button>
          ) : (
            <Button variant="secondary" icon={Pencil} comingSoon={{ feature: 'Editing tasks', phase: PHASES.tasks }}>
              Edit
            </Button>
          )}

          {onMarkDone ? (
            <Button
              icon={CircleCheck}
              onClick={onMarkDone}
              variant={task?.status === 'done' ? 'secondary' : 'primary'}
            >
              {task?.status === 'done' ? 'Reopen task' : 'Mark done'}
            </Button>
          ) : (
            <Button icon={CircleCheck} comingSoon={{ feature: 'Completing tasks', phase: PHASES.tasks }}>
              Mark done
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
              <span>General</span>
            )}
          </Row>
          <Row label="Status">
            <StatusBadge status={task.status} />
          </Row>
          <Row label="Priority">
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
            <Row label="Ready / Arrival">
              <span>
                {formatShortDate(task.arrival_at)}{' '}
                {new Date(task.arrival_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </Row>
          )}
          <Row label="Due">
            <DueLabel date={task.deadline || task.due_at} done={task.status === 'done'} />
          </Row>
          {sessions.length > 0 && (
            <div className="pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-400">
                {isAr ? `جلسات التركيز (${sessions.length})` : `Focus Session History (${sessions.length})`}
              </p>
              <ul className="max-h-36 space-y-1.5 overflow-y-auto pe-1 text-xs">
                {sessions.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between rounded-xl bg-ink-50 px-3 py-1.5 dark:bg-ink-850"
                  >
                    <span className="font-medium text-ink-700 dark:text-ink-200">
                      {formatFocusDuration(s.elapsed_seconds, lang)} · {s.ended_reason}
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
