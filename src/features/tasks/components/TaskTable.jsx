import { useState } from 'react';
import {
  Clock,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  Calendar,
  Layers,
} from 'lucide-react';
import { PriorityBadge, StatusBadge } from '../../../components/ui/Badge';
import DueLabel from './DueLabel';
import { StatusGlyph } from './TaskList';
import { formatMinutes, formatShortDate } from '../../../utils/format';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';

function formatTimestamp(isoStr) {
  if (!isoStr) return '—';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '—';
    return `${formatShortDate(d)} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return '—';
  }
}

export default function TaskTable({
  tasks,
  onSelect,
  onEdit,
  onDelete,
  onToggleStatus,
  canToggleStatus = null,
  canEditTask = null,
  canDeleteTask = null,
  showSpace = false,
  getSpace = null,
}) {
  const { t } = useT();
  const { getSpace: ctxGetSpace } = useWorkspaces();
  const resolveSpace = getSpace || ctxGetSpace;
  const [sortField, setSortField] = useState('priority');
  const [sortAsc, setSortAsc] = useState(true);

  const handleSort = (field) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const sortedTasks = [...tasks].sort((a, b) => {
    let diff = 0;
    if (sortField === 'title') {
      diff = a.title.localeCompare(b.title);
    } else if (sortField === 'status') {
      diff = (a.status || '').localeCompare(b.status || '');
    } else if (sortField === 'priority') {
      diff = (Number(a.priority) || 3) - (Number(b.priority) || 3);
    } else if (sortField === 'burst') {
      diff = (Number(a.estimated_minutes) || 0) - (Number(b.estimated_minutes) || 0);
    } else if (sortField === 'arrival') {
      diff = new Date(a.arrival_at || 0) - new Date(b.arrival_at || 0);
    } else if (sortField === 'deadline') {
      const far = 8.64e15;
      diff = new Date(a.deadline || far) - new Date(b.deadline || far);
    }
    return sortAsc ? diff : -diff;
  });

  const renderSortIcon = (field) => {
    if (sortField !== field) {
      return <ArrowUpDown className="ms-1 size-3 opacity-40 group-hover:opacity-100" />;
    }
    return sortAsc ? (
      <ArrowUp className="ms-1 size-3 text-brand-500" />
    ) : (
      <ArrowDown className="ms-1 size-3 text-brand-500" />
    );
  };

  return (
    <div className="overflow-x-auto rounded-2xl border border-ink-200/80 bg-white dark:border-ink-800 dark:bg-ink-900">
      <table className="w-full text-start text-sm">
        <thead className="border-b border-ink-100 bg-ink-50/75 text-xs font-semibold text-ink-500 dark:border-ink-800 dark:bg-ink-850 dark:text-ink-400">
          <tr>
            <th scope="col" className="w-10 px-4 py-3.5 text-center">
              <span className="sr-only">{t('ui.status')}</span>
            </th>
            <th
              scope="col"
              className="px-4 py-3.5 text-start font-semibold cursor-pointer select-none group"
              onClick={() => handleSort('title')}
            >
              <div className="flex items-center">
                <span>{t('ui.task')}</span>
                {renderSortIcon('title')}
              </div>
            </th>
            {showSpace && (
              <th scope="col" className="px-4 py-3.5 text-start font-semibold">
                <div className="flex items-center gap-1">
                  <Layers className="size-3.5" />
                  <span>Space</span>
                </div>
              </th>
            )}
            <th
              scope="col"
              className="px-4 py-3.5 text-start font-semibold cursor-pointer select-none group"
              onClick={() => handleSort('status')}
            >
              <div className="flex items-center">
                <span>{t('ui.status')}</span>
                {renderSortIcon('status')}
              </div>
            </th>
            <th
              scope="col"
              className="px-4 py-3.5 text-start font-semibold cursor-pointer select-none group"
              onClick={() => handleSort('priority')}
            >
              <div className="flex items-center">
                <span>{t('ui.priority')}</span>
                {renderSortIcon('priority')}
              </div>
            </th>
            <th
              scope="col"
              className="px-4 py-3.5 text-start font-semibold cursor-pointer select-none group"
              onClick={() => handleSort('burst')}
            >
              <div className="flex items-center">
                <span>{t('ui.duration')}</span>
                {renderSortIcon('burst')}
              </div>
            </th>
            <th
              scope="col"
              className="px-4 py-3.5 text-start font-semibold cursor-pointer select-none group"
              onClick={() => handleSort('arrival')}
            >
              <div className="flex items-center">
                <span>{t('ui.arrival')}</span>
                {renderSortIcon('arrival')}
              </div>
            </th>
            <th
              scope="col"
              className="px-4 py-3.5 text-start font-semibold cursor-pointer select-none group"
              onClick={() => handleSort('deadline')}
            >
              <div className="flex items-center">
                <span>{t('ui.deadline')}</span>
                {renderSortIcon('deadline')}
              </div>
            </th>
            <th scope="col" className="px-4 py-3.5 text-end font-semibold">
              <span>{t('ui.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
          {sortedTasks.map((task) => {
            const done = task.status === 'done' || task.status === 'cancelled';
            const space = resolveSpace ? resolveSpace(task.workspace_id) : null;

            return (
              <tr
                key={task.id}
                className="group transition hover:bg-brand-50/30 dark:hover:bg-brand-500/5"
              >
                {/* Status Toggle Quick Button */}
                <td className="px-4 py-3 text-center align-middle">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStatus?.(task);
                    }}
                    title={done ? 'Mark as to do' : 'Mark as done'}
                    disabled={!onToggleStatus || (canToggleStatus && !canToggleStatus(task))}
                    className="inline-flex items-center justify-center rounded-lg p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-200 dark:disabled:hover:bg-transparent"
                  >
                    <StatusGlyph status={task.status} className="size-4.5" />
                  </button>
                </td>

                {/* Title & Description */}
                <td className="px-4 py-3 align-middle">
                  <button
                    type="button"
                    onClick={() => onSelect?.(task)}
                    className="text-start transition hover:underline group-hover:text-brand-600 dark:group-hover:text-brand-300"
                  >
                    <p
                      className={cn(
                        'font-medium text-ink-900 dark:text-white',
                        done && 'text-ink-400 line-through dark:text-ink-500',
                      )}
                    >
                      {task.title}
                    </p>
                    {task.description && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-ink-500 dark:text-ink-400">
                        {task.description}
                      </p>
                    )}
                  </button>
                </td>

                {/* Space Column */}
                {showSpace && (
                  <td className="px-4 py-3 align-middle">
                    {space ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-600 dark:text-ink-300">
                        <span
                          className={cn('size-2 rounded-full', getAccent(space.color).solid)}
                        />
                        <span className="truncate max-w-[120px]">{space.name}</span>
                      </span>
                    ) : (
                      <span className="text-xs text-ink-400">—</span>
                    )}
                  </td>
                )}

                {/* Status Badge */}
                <td className="px-4 py-3 align-middle">
                  <StatusBadge status={task.status} />
                </td>

                {/* Priority */}
                <td className="px-4 py-3 align-middle">
                  <PriorityBadge priority={task.priority} compact />
                </td>

                {/* Burst Time */}
                <td className="px-4 py-3 align-middle text-xs font-medium text-ink-600 dark:text-ink-300">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5 text-ink-400" />
                    <span>{formatMinutes(task.estimated_minutes || 0)}</span>
                  </span>
                </td>

                {/* Arrival Time */}
                <td className="px-4 py-3 align-middle text-xs text-ink-500 dark:text-ink-400 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="size-3 text-ink-400" />
                    <span>{formatTimestamp(task.arrival_at)}</span>
                  </span>
                </td>

                {/* Deadline */}
                <td className="px-4 py-3 align-middle whitespace-nowrap">
                  <DueLabel date={task.deadline || task.due_at} done={done} />
                </td>

                {/* Actions */}
                <td className="px-4 py-3 text-end align-middle whitespace-nowrap">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit?.(task);
                      }}
                      disabled={!onEdit || (canEditTask && !canEditTask(task))}
                      className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-200 dark:disabled:hover:bg-transparent"
                      title={t('ui.edit_task')}
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete?.(task);
                      }}
                      disabled={!onDelete || (canDeleteTask && !canDeleteTask(task))}
                      className="rounded-lg p-1.5 text-ink-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-400 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 dark:disabled:hover:bg-transparent"
                      title={t('ui.delete_task')}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
