import { Clock } from 'lucide-react';
import { PriorityBadge } from '../../../components/ui/Badge';
import DueLabel from './DueLabel';
import { STATUS_ICONS } from './TaskList';
import { TASK_STATUSES, getAccent } from '../../../lib/constants';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { formatMinutes } from '../../../utils/format';
import { cn } from '../../../utils/cn';

const COLUMN_TINT = {
  todo: 'bg-lavender-50/70 dark:bg-lavender-500/5',
  in_progress: 'bg-sky-50/70 dark:bg-sky-500/5',
  done: 'bg-mint-50/70 dark:bg-mint-500/5',
  cancelled: 'bg-peach-50/60 dark:bg-peach-500/5',
};

/** Board grouped by status. */
export default function KanbanBoard({ tasks, onSelect, showSpace = false, getSpace = null }) {
  const { getSpace: ctxGetSpace } = useWorkspaces();
  const resolveSpace = getSpace || ctxGetSpace;

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <div className="grid min-w-[56rem] grid-cols-4 gap-4">
        {TASK_STATUSES.map((col) => {
          const items = tasks.filter((t) => t.status === col.value);
          const { icon: Icon, className } = STATUS_ICONS[col.value] || STATUS_ICONS.todo;
          return (
            <section key={col.value} className={cn('rounded-3xl p-3', COLUMN_TINT[col.value])} aria-label={col.label}>
              <header className="mb-3 flex items-center gap-2 px-2 pt-1">
                <Icon className={cn('size-4', className)} />
                <h3 className="text-sm font-semibold text-ink-800 dark:text-ink-100">{col.label}</h3>
                <span className="ms-auto rounded-full bg-white px-2 text-xs font-semibold text-ink-500 dark:bg-ink-800 dark:text-ink-300">{items.length}</span>
              </header>
              <div className="space-y-2.5">
                {items.map((task) => {
                  const space = resolveSpace ? resolveSpace(task.workspace_id) : null;
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onSelect(task)}
                      className="block w-full rounded-2xl border border-ink-200/70 bg-white p-3.5 text-start shadow-soft transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/40"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <PriorityBadge priority={task.priority} compact />
                        <span className="inline-flex items-center gap-1 text-xs text-ink-500 dark:text-ink-400">
                          <Clock className="size-3.5" />
                          {formatMinutes(task.estimated_minutes)}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-ink-900 dark:text-white">{task.title}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {showSpace && space && (
                          <span className="inline-flex items-center gap-1.5 text-xs text-ink-500 dark:text-ink-400">
                            <span className={cn('size-2 rounded-full', getAccent(space.color).solid)} />
                            {space.name}
                          </span>
                        )}
                        <DueLabel date={task.deadline || task.due_at} done={task.status === 'done'} />
                      </div>
                    </button>
                  );
                })}
                {items.length === 0 && <p className="px-2 py-6 text-center text-xs text-ink-400">Nothing here</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
