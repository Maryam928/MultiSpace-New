import { List, Table, LayoutGrid, Calendar } from 'lucide-react';
import { cn } from '../../../utils/cn';
import SearchInput from '../../../components/ui/SearchInput';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import { Select } from '../../../components/ui/FormControls';
import { PRIORITIES } from '../../../lib/constants';
import { useT } from '../../../contexts/LanguageContext';

export const SORT_OPTIONS = [
  { value: 'priority', label: 'Sort: Priority', key: 'tasks.sort.priority' },
  { value: 'due', label: 'Sort: Due date', key: 'tasks.sort.due' },
  { value: 'duration', label: 'Sort: Duration', key: 'tasks.sort.duration' },
  { value: 'title', label: 'Sort: Title', key: 'tasks.sort.title' },
];

/** Search, status, priority, sort and view controls for the task list. */
export default function TaskFilters({ filters, onChange, counts, view, onViewChange, spaceOptions }) {
  const { t } = useT();
  const set = (patch) => onChange({ ...filters, ...patch });
  const views = [
    { value: 'board', label: t('tasks.view.board'), icon: LayoutGrid },
    { value: 'list', label: t('tasks.view.list'), icon: List },
    { value: 'table', label: t('tasks.view.table'), icon: Table },
    { value: 'calendar', label: t('tasks.view.calendar'), icon: Calendar },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('tasks.filter.view')}>
          {views.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => onViewChange(value)}
              className={cn(
                'inline-flex h-10 items-center gap-2 rounded-[10px] px-3.5 text-[13px] font-semibold transition',
                view === value
                  ? 'bg-brand-600 text-on-brand'
                  : 'border border-ink-200 bg-white text-ink-800 hover:border-brand-200 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-200',
              )}
            >
              <Icon className="size-4" strokeWidth={1.75} />
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={filters.query} onChange={(query) => set({ query })} placeholder={t('tasks.search')} className="w-full sm:w-56" aria-label={t('tasks.search')} />
          {spaceOptions && (
            <Select aria-label={t('tasks.filter.bySpace')} value={filters.space} onChange={(e) => set({ space: e.target.value })} options={spaceOptions} className="w-auto! min-w-36" />
          )}
          <Select
            aria-label={t('tasks.filter.byPriority')}
            value={filters.priority}
            onChange={(e) => set({ priority: e.target.value })}
            options={[{ value: 'all', label: t('tasks.filter.allPriority') }, ...PRIORITIES.map((p) => ({ value: String(p.value), label: `P${p.value} · ${t(`tasks.priorityLevel.${p.value}`)}` }))]}
            className="w-auto! min-w-36"
          />
          <Select aria-label={t('tasks.sort.label')} value={filters.sort} onChange={(e) => set({ sort: e.target.value })} options={SORT_OPTIONS.map((o) => ({ value: o.value, label: t(o.key) }))} className="w-auto! min-w-36" />
        </div>
      </div>
      {(view === 'list' || view === 'table') && (
        <div className="overflow-x-auto">
          <SegmentedControl
            label={t('tasks.filter.status')}
            size="sm"
            value={filters.status}
            onChange={(status) => set({ status })}
            options={[
              { value: 'all', label: t('tasks.filter.all'), count: counts.all },
              { value: 'todo', label: t('tasks.status.todo'), count: counts.todo },
              { value: 'in_progress', label: t('tasks.status.in_progress'), count: counts.in_progress },
              { value: 'done', label: t('tasks.status.done'), count: counts.done },
              { value: 'cancelled', label: t('tasks.status.cancelled'), count: counts.cancelled },
            ]}
          />
        </div>
      )}
    </div>
  );
}
