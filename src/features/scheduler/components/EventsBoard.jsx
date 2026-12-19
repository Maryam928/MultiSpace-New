import { useMemo, useState } from 'react';
import { CalendarClock, ChevronDown, Plus } from 'lucide-react';
import Alert from '../../../components/ui/Alert';
import Button from '../../../components/ui/Button';
import EmptyState from '../../../components/ui/EmptyState';
import SearchInput from '../../../components/ui/SearchInput';
import Skeleton from '../../../components/ui/Skeleton';
import { Select, Switch } from '../../../components/ui/FormControls';
import { cn } from '../../../utils/cn';
import { EMPTY_EVENT_FILTERS, filterEvents, splitEvents } from '../eventsBoard';
import EventCard, { eventFormatters } from './EventCard';
import { EVENT_TYPES } from './EventFormModal';

/** Every event of the schedule as cards: what's coming first, finished ones folded underneath. */
export default function EventsBoard({ events, prepSummaries, loading, error, onRetry, now, tz, locale, scoped, readOnly, getSpace, onOpen, onAdd, t }) {
  const [filters, setFilters] = useState(EMPTY_EVENT_FILTERS);
  const [endedOpen, setEndedOpen] = useState(false);
  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));
  const prepOf = (event) => prepSummaries.get(String(event.id));

  const fmt = useMemo(() => eventFormatters(locale, tz), [locale, tz]);

  const spaceName = (id) => (id ? getSpace?.(id)?.name || '' : t('schedule.event.personal'));
  const spaceOptions = [...new Set(events.map((e) => String(e.workspace_id || 'personal')))]
    .map((id) => ({ value: id, label: spaceName(id === 'personal' ? null : id) }))
    .filter((option) => option.label);
  const { coming, ended } = splitEvents(filterEvents(events, filters, prepOf), now);
  const filtered = Object.keys(EMPTY_EVENT_FILTERS).some((key) => filters[key] !== EMPTY_EVENT_FILTERS[key]);

  const cards = (list, isEnded) => (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {list.map((event) => (
        <li key={event.id} className="min-w-0">
          <EventCard
            event={event}
            prep={prepOf(event)}
            ended={isEnded}
            now={now}
            fmt={fmt}
            tz={tz}
            spaceName={spaceName(event.workspace_id)}
            onOpen={() => onOpen(event.id)}
            t={t}
          />
        </li>
      ))}
    </ul>
  );
  const addButton = readOnly ? null : <Button icon={Plus} onClick={onAdd}>{t('schedule.addEvent')}</Button>;

  if (error) {
    return <Alert tone="error" title={t('schedule.events.loadError')} action={<Button size="sm" variant="secondary" onClick={onRetry}>{t('common.retry')}</Button>} />;
  }
  if (loading) return <Skeleton variant="cards" />;
  if (!events.length) {
    return (
      <EmptyState
        icon={CalendarClock}
        title={t('schedule.board.empty')}
        description={readOnly ? undefined : t('schedule.board.emptyHint')}
        action={addButton}
      />
    );
  }

  return (
    <section className="space-y-4" aria-label={t('schedule.section.events')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-ink-200 bg-white p-3 dark:border-ink-800 dark:bg-ink-900">
        <SearchInput className="w-full min-w-52 sm:w-auto sm:flex-1" value={filters.query} onChange={set('query')} placeholder={t('schedule.board.search')} aria-label={t('schedule.board.search')} />
        <Select
          aria-label={t('schedule.event.field.type')}
          className="w-auto! min-w-0 max-sm:flex-1"
          value={filters.type}
          onChange={(e) => set('type')(e.target.value)}
          options={[{ value: 'all', label: t('schedule.board.allTypes') }, ...EVENT_TYPES.map((x) => ({ value: x, label: t(`schedule.event.type.${x}`) }))]}
        />
        {!scoped && spaceOptions.length > 1 && (
          <Select
            aria-label={t('schedule.event.field.space')}
            className="w-auto! min-w-0 max-sm:flex-1 sm:max-w-52"
            value={filters.space}
            onChange={(e) => set('space')(e.target.value)}
            options={[{ value: 'all', label: t('tasks.filter.allSpaces') }, ...spaceOptions]}
          />
        )}
        {[['importantOnly', 'schedule.board.importantOnly'], ['prepOnly', 'schedule.board.prepOnly']].map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-[13px] text-ink-700 dark:text-ink-200">
            <Switch checked={filters[key]} onChange={set(key)} label={t(label)} />
            {t(label)}
          </label>
        ))}
      </div>

      {coming.length > 0 ? cards(coming, false) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-ink-200 px-4 py-10 text-center text-sm text-ink-500 dark:border-ink-700 dark:text-ink-400">
          {t(filtered ? 'schedule.board.noMatch' : 'schedule.board.noneComing')}
          {filtered && <Button variant="secondary" size="sm" onClick={() => setFilters(EMPTY_EVENT_FILTERS)}>{t('tasks.resetFilters')}</Button>}
        </div>
      )}

      {ended.length > 0 && (
        <div className="space-y-3 border-t border-ink-200 pt-3 dark:border-ink-800">
          <button
            type="button"
            onClick={() => setEndedOpen((v) => !v)}
            aria-expanded={endedOpen}
            className="flex items-center gap-2 rounded-lg px-1 py-1 text-sm font-semibold text-ink-700 transition hover:text-brand-700 dark:text-ink-200 dark:hover:text-brand-300"
          >
            {t('schedule.board.ended', { n: ended.length })}
            <ChevronDown className={cn('size-4 transition', endedOpen && 'rotate-180')} aria-hidden="true" />
          </button>
          {endedOpen && cards(ended, true)}
        </div>
      )}
    </section>
  );
}
