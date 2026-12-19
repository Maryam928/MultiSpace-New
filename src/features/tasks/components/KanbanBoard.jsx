import { CalendarDays, MoreHorizontal, Plus } from 'lucide-react';
import { TASK_STATUSES, PRIORITIES, getAccent } from '../../../lib/constants';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { formatMinutes } from '../../../utils/format';
import { cn } from '../../../utils/cn';
import { AssigneeCountBadge } from './AssigneeProgress';
import { useT } from '../../../contexts/LanguageContext';

const COLUMN_META = {
  todo: { dot: 'bg-ink-500', hint: 'tasks.board.todoHint' },
  in_progress: { dot: 'bg-brand-600', hint: 'tasks.board.inProgressHint' },
  done: { dot: 'bg-[#247761]', hint: 'tasks.board.doneHint' },
  cancelled: { dot: 'bg-rose-500', hint: 'tasks.board.cancelledHint' },
};

const PRIORITY_CHIP = {
  1: 'bg-peach-50 text-peach-700 dark:bg-peach-500/15 dark:text-peach-300',
  2: 'bg-peach-50 text-peach-700 dark:bg-peach-500/15 dark:text-peach-300',
  3: 'bg-ink-100 text-ink-700 dark:bg-ink-800 dark:text-ink-300',
  4: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-400',
  5: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-400',
};

function dueText(date, t, lang) {
  if (!date) return t('tasks.board.noDate');
  const d = new Date(date);
  if (d.toDateString() === new Date().toDateString()) return t('tasks.board.today');
  return d.toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : undefined, { month: 'short', day: 'numeric' });
}

/** Board grouped by status (Figma: tinted columns, white cards with space chip, due date and priority). */
export default function KanbanBoard({ tasks, onSelect, onAdd, showSpace = false, getSpace = null }) {
  const { getSpace: ctxGetSpace } = useWorkspaces();
  const { t, lang } = useT();
  const resolveSpace = getSpace || ctxGetSpace;

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <div className="grid min-w-[56rem] grid-cols-4 gap-3">
        {TASK_STATUSES.map((col) => {
          const items = tasks.filter((task) => task.status === col.value);
          const colLabel = t(`tasks.status.${col.value}`);
          const meta = COLUMN_META[col.value] || COLUMN_META.todo;
          return (
            <section key={col.value} className="flex min-h-[420px] flex-col rounded-xl border border-ink-200 bg-ink-100/60 p-3 dark:border-ink-800 dark:bg-ink-900/60" aria-label={colLabel}>
              <header className="mb-3 px-1">
                <div className="flex items-center gap-2">
                  <span className={cn('size-2 rounded-full', meta.dot)} />
                  <h3 className="text-base font-semibold text-ink-900 dark:text-white">{colLabel}</h3>
                  <span className="grid h-5 min-w-5 place-items-center rounded-md bg-brand-50 px-1.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200">{items.length}</span>
                  <MoreHorizontal className="ms-auto size-4 text-ink-400" aria-hidden="true" />
                </div>
                <p className="mt-1 text-xs text-ink-600 dark:text-ink-400">{t(meta.hint)}</p>
              </header>
              <div className="space-y-2">
                {items.map((task) => {
                  const space = resolveSpace ? resolveSpace(task.workspace_id) : null;
                  const accent = getAccent(space?.color);
                  const priority = PRIORITIES.some((p) => p.value === task.priority) ? t(`tasks.priorityLevel.${task.priority}`) : t('tasks.priorityLevel.3');
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onSelect(task)}
                      className="ms-item-in ms-lift block w-full rounded-lg border border-ink-200 bg-white px-3 pt-2.5 pb-2.5 text-start hover:border-brand-200 dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/40"
                      // A faint wash of the Space color on a white card, with a thin border in the same color.
                      style={space ? { backgroundImage: `linear-gradient(${accent.hex}0f, ${accent.hex}0f)`, borderColor: `${accent.hex}40` } : undefined}
                    >
                      <div className="flex items-center justify-between gap-2">
                        {showSpace && space ? (
                          <span className={cn('truncate rounded px-2 py-0.5 text-[10px] font-medium', accent.soft, accent.text)}>{space.name}</span>
                        ) : <span className="text-[10px] text-ink-500">{formatMinutes(task.estimated_minutes)}</span>}
                        <MoreHorizontal className="size-3.5 shrink-0 text-ink-400" aria-hidden="true" />
                      </div>
                      <p className={cn('mt-2 text-[13.5px] font-semibold text-ink-900 dark:text-white', task.status === 'done' && 'text-ink-600 dark:text-ink-300')}>{task.title}</p>
                      {task.description && <p className="mt-1 line-clamp-2 text-xs text-ink-600 dark:text-ink-400">{task.description}</p>}
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-ink-100 pt-2.5 dark:border-ink-800">
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-600 dark:text-ink-400">
                          <CalendarDays className="size-3.5" />
                          {dueText(task.deadline || task.due_at, t, lang)}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <AssigneeCountBadge task={task} />
                          <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors duration-300', PRIORITY_CHIP[task.priority] || PRIORITY_CHIP[3])}>{priority}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
                {items.length === 0 && <p className="px-2 py-6 text-center text-xs text-ink-400">{t('tasks.board.empty')}</p>}
              </div>
              {onAdd && col.value !== 'done' && col.value !== 'cancelled' && (
                <button type="button" onClick={onAdd} className="mt-2 inline-flex items-center gap-2 rounded-md px-2 py-2 text-xs font-medium text-ink-700 transition hover:bg-white hover:text-brand-700 dark:text-ink-300 dark:hover:bg-ink-800">
                  <Plus className="size-3.5" /> {t('tasks.add')}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
