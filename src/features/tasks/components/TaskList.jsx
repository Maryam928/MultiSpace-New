import { useEffect, useRef } from 'react';
import { Circle, CircleCheck, CircleDot, CircleSlash, Clock, ChevronRight } from 'lucide-react';
import { PriorityBadge, StatusBadge } from '../../../components/ui/Badge';
import DueLabel from './DueLabel';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useT } from '../../../contexts/LanguageContext';
import { getAccent } from '../../../lib/constants';
import { formatFocusDuration } from '../../focus/focusTracking';
import { formatMinutes } from '../../../utils/format';
import { cn } from '../../../utils/cn';

export const STATUS_ICONS = {
  todo: { icon: Circle, className: 'text-ink-300 dark:text-ink-600' },
  in_progress: { icon: CircleDot, className: 'text-sky-500' },
  done: { icon: CircleCheck, className: 'text-mint-500' },
  cancelled: { icon: CircleSlash, className: 'text-rose-400' },
};

/**
 * Status icon that pops once when the status changes (e.g. ticked as done),
 * but not on first render.
 */
export function StatusGlyph({ status, className }) {
  const previous = useRef(status);
  const changed = previous.current !== status;
  useEffect(() => { previous.current = status; }, [status]);
  const { icon: Icon, className: tone } = STATUS_ICONS[status] || STATUS_ICONS.todo;
  return <Icon key={status} className={cn(tone, changed && 'ms-pop', className)} aria-label={status} />;
}

/** Table-like list of tasks. Clicking a row opens its details. */
export default function TaskList({ tasks, onSelect, showSpace = false, getSpace = null }) {
  const { getSpace: ctxGetSpace } = useWorkspaces();
  const { lang } = useT();
  const resolveSpace = getSpace || ctxGetSpace;

  return (
    <ul className="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200/70 bg-white dark:divide-ink-800 dark:border-ink-800 dark:bg-ink-900">
      {tasks.map((task) => {
        const space = resolveSpace ? resolveSpace(task.workspace_id) : null;
        const done = task.status === 'done' || task.status === 'cancelled';
        return (
          <li key={task.id} className="ms-item-in">
            <button
              type="button"
              onClick={() => onSelect(task)}
              className="group flex w-full items-center gap-4 px-4 py-3.5 text-start transition hover:bg-brand-50/40 sm:px-5 dark:hover:bg-brand-500/5"
            >
              <StatusGlyph status={task.status} className="size-5 shrink-0 transition-colors duration-300" />
              <div className="min-w-0 flex-1">
                <p className={cn('truncate text-sm font-semibold', done ? 'text-ink-400 line-through' : 'text-ink-900 dark:text-white')}>{task.title}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {showSpace && space && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-500 dark:text-ink-400">
                      <span className={cn('size-2 rounded-full', getAccent(space.color).solid)} />
                      {space.name}
                    </span>
                  )}
                  <DueLabel date={task.deadline || task.due_at} done={done} />
                  <span className="inline-flex items-center gap-1 text-xs text-ink-500 dark:text-ink-400 sm:hidden">
                    <Clock className="size-3.5" /> {formatMinutes(task.estimated_minutes)}
                  </span>
                </div>
              </div>
              <span className="hidden items-center gap-1 text-xs font-medium text-ink-500 sm:inline-flex dark:text-ink-400">
                <Clock className="size-3.5" />
                <span>{formatMinutes(task.estimated_minutes)}</span>
                {(task.focus_seconds || 0) > 0 && (
                  <span className="text-brand-600 dark:text-brand-300">
                    ({formatFocusDuration(task.focus_seconds, lang)})
                  </span>
                )}
              </span>
              <span className="hidden md:block">
                <StatusBadge status={task.status} />
              </span>
              <PriorityBadge priority={task.priority} compact />
              <ChevronRight className="size-4 shrink-0 text-ink-300 transition group-hover:text-brand-500 rtl:rotate-180" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
