import { List, Table, Kanban, Calendar } from 'lucide-react';
import SearchInput from '../../../components/ui/SearchInput';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import { Select } from '../../../components/ui/FormControls';
import { PRIORITIES } from '../../../lib/constants';

export const SORT_OPTIONS = [
  { value: 'priority', label: 'Sort: Priority' },
  { value: 'due', label: 'Sort: Due date' },
  { value: 'duration', label: 'Sort: Duration' },
  { value: 'title', label: 'Sort: Title' },
];

/** Search, status, priority, sort and view controls for the task list. */
export default function TaskFilters({ filters, onChange, counts, view, onViewChange, spaceOptions }) {
  const set = (patch) => onChange({ ...filters, ...patch });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchInput value={filters.query} onChange={(query) => set({ query })} placeholder="Search tasks…" className="lg:w-72" aria-label="Search tasks" />
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {spaceOptions && (
            <Select aria-label="Filter by space" value={filters.space} onChange={(e) => set({ space: e.target.value })} options={spaceOptions} className="w-auto" />
          )}
          <Select
            aria-label="Filter by priority"
            value={filters.priority}
            onChange={(e) => set({ priority: e.target.value })}
            options={[{ value: 'all', label: 'All priorities' }, ...PRIORITIES.map((p) => ({ value: String(p.value), label: `P${p.value} · ${p.label}` }))]}
            className="w-auto"
          />
          <Select aria-label="Sort tasks" value={filters.sort} onChange={(e) => set({ sort: e.target.value })} options={SORT_OPTIONS} className="w-auto" />
        </div>
        <SegmentedControl
          label="View"
          value={view}
          onChange={onViewChange}
          options={[
            { value: 'list', label: 'List', icon: List },
            { value: 'table', label: 'Table', icon: Table },
            { value: 'board', label: 'Board', icon: Kanban },
            { value: 'calendar', label: 'Calendar', icon: Calendar },
          ]}
        />
      </div>
      {(view === 'list' || view === 'table') && (
        <div className="overflow-x-auto">
          <SegmentedControl
            label="Status"
            size="sm"
            value={filters.status}
            onChange={(status) => set({ status })}
            options={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'todo', label: 'To do', count: counts.todo },
              { value: 'in_progress', label: 'In progress', count: counts.in_progress },
              { value: 'done', label: 'Done', count: counts.done },
              { value: 'cancelled', label: 'Cancelled', count: counts.cancelled },
            ]}
          />
        </div>
      )}
    </div>
  );
}
