import { CheckCircle2, Circle, CircleDot, Users } from 'lucide-react';
import Avatar from '../../../components/ui/Avatar';
import { useT } from '../../../contexts/LanguageContext';
import { assigneeProgress, hasAssignees } from '../../../lib/taskAssignees';
import { formatMinutes } from '../../../utils/format';
import { cn } from '../../../utils/cn';
import { useSpacePeople } from './AssigneeSelector';

const STATUS_ICON = { todo: Circle, in_progress: CircleDot, done: CheckCircle2 };
const STATUS_TONE = {
  todo: 'text-ink-400',
  in_progress: 'text-amber-600 dark:text-amber-300',
  done: 'text-emerald-600 dark:text-emerald-300',
};

/** Small "2/3" counter for task cards; nothing for single-person tasks. */
export function AssigneeCountBadge({ task, className }) {
  const { t } = useT();
  if (!hasAssignees(task) || task.assignees.length < 2) return null;
  const { done, total } = assigneeProgress(task);
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-600 dark:bg-ink-800 dark:text-ink-300', className)}
      title={t('tasks.assignees.count', { done, total })}
    >
      <Users className="size-3" aria-hidden="true" />
      {done}/{total}
    </span>
  );
}

/**
 * Who works on a shared task and how far each person is. Each line is that
 * person's own status and estimate; the task is done only when all are done.
 */
export default function AssigneeProgress({ task, currentUserId }) {
  const { t } = useT();
  const { people } = useSpacePeople(hasAssignees(task) ? task.workspace_id : null);
  if (!hasAssignees(task)) return null;
  const onlyMe = task.assignees.length === 1 && String(task.assignees[0].user_id) === String(currentUserId);
  if (onlyMe) return null;

  const names = new Map();
  const avatars = new Map();
  if (people?.owner?.user_id) {
    names.set(String(people.owner.user_id), people.owner.display_name);
    avatars.set(String(people.owner.user_id), people.owner.avatar_url || '');
  }
  for (const m of people?.members || []) {
    names.set(String(m.user_id), m.display_name);
    avatars.set(String(m.user_id), m.avatar_url || '');
  }

  const { done, total } = assigneeProgress(task);
  const statusLabel = t(`tasks.status.${task.status === 'canceled' ? 'cancelled' : task.status}`);

  return (
    <section className="space-y-2 pt-3" aria-label={t('tasks.assignees.progressTitle')}>
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500 dark:text-ink-400">
        {t('tasks.assignees.progressTitle')}
      </p>
      <p className="text-xs text-ink-600 dark:text-ink-300">
        {t('tasks.assignees.overall', { status: statusLabel, done, total })}
      </p>
      <ul className="space-y-1.5">
        {task.assignees.map((a) => {
          const Icon = STATUS_ICON[a.status] || Circle;
          const isMe = currentUserId && String(a.user_id) === String(currentUserId);
          const name = names.get(String(a.user_id)) || t('tasks.assignees.unknownMember');
          return (
            <li key={a.user_id} className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-1.5 text-xs dark:bg-ink-850">
              <Avatar name={name} src={avatars.get(String(a.user_id)) || ''} size="sm" className="size-6 text-[10px] ring-0" />
              <span className="min-w-0 flex-1 truncate font-medium text-ink-800 dark:text-ink-100">
                {name}
                {isMe ? ` (${t('tasks.assignees.you')})` : ''}
              </span>
              <span className="shrink-0 text-ink-400">
                {t('tasks.assignees.estimate', { minutes: formatMinutes(a.estimated_minutes), total: formatMinutes(a.original_estimated_minutes) })}
              </span>
              <span className={cn('inline-flex shrink-0 items-center gap-1', STATUS_TONE[a.status])}>
                <Icon className="size-3.5" aria-hidden="true" />
                {t(`tasks.status.${a.status}`)}
              </span>
            </li>
          );
        })}
      </ul>
      {task.status !== 'done' && done > 0 && (
        <p className="text-[11px] text-ink-400">{t('tasks.assignees.notAllDone')}</p>
      )}
    </section>
  );
}
