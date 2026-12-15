import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import Card from '../../../components/ui/Card';
import Button from '../../../components/ui/Button';
import { useT } from '../../../contexts/LanguageContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

const PRIORITY_PILL = {
  1: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30',
  2: 'bg-peach-50 text-peach-700 border-peach-200 dark:bg-peach-500/15 dark:text-peach-200 dark:border-peach-500/30',
  3: 'bg-brand-50 text-brand-700 border-brand-200 dark:bg-brand-500/15 dark:text-brand-200 dark:border-brand-500/30',
  4: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-200 dark:border-sky-500/30',
  5: 'bg-ink-100 text-ink-700 border-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:border-ink-700',
};

function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Monthly calendar grid displaying tasks on their deadline dates. */
export default function TaskCalendar({ tasks = [], onSelect, showSpace = false, getSpace = null }) {
  const { lang, t } = useT();
  const { getSpace: ctxGetSpace } = useWorkspaces();
  const resolveSpace = getSpace || ctxGetSpace;
  const isAr = lang === 'ar';
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const year = cursor.getFullYear();
  const month = cursor.getMonth();

  const tasksByDay = useMemo(() => {
    const map = new Map();
    tasks.forEach((tk) => {
      const raw = tk.deadline || tk.due_at;
      if (!raw) return;
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) return;
      const k = dateKey(d);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(tk);
    });
    return map;
  }, [tasks]);

  const cells = useMemo(() => {
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const out = [];
    for (let i = 0; i < firstDay; i++) out.push(null);
    for (let day = 1; day <= daysInMonth; day++) out.push(new Date(year, month, day));
    return out;
  }, [year, month]);

  const weekDays = isAr
    ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const monthLabel = new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-US', {
    month: 'long',
    year: 'numeric',
  }).format(cursor);

  const todayKey = dateKey(new Date());
  const scheduledCount = tasks.filter((tk) => tk.deadline || tk.due_at).length;

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
            <CalendarDays className="size-4" />
          </span>
          <div>
            <h3 className="text-base font-bold text-ink-900 dark:text-white">{monthLabel}</h3>
            <p className="text-xs text-ink-500">
              {isAr ? `${scheduledCount} مهام بمواعيد نهائية` : `${scheduledCount} scheduled task${scheduledCount === 1 ? '' : 's'}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            aria-label={t('ui.previous_month')}
          >
            <ChevronLeft className="size-4 rtl:rotate-180" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const n = new Date();
              setCursor(new Date(n.getFullYear(), n.getMonth(), 1));
            }}
          >
            {isAr ? 'اليوم' : 'Today'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            aria-label={t('ui.next_month')}
          >
            <ChevronRight className="size-4 rtl:rotate-180" />
          </Button>
        </div>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold tracking-wider text-ink-400 uppercase">
        {weekDays.map((w) => (
          <div key={w} className="py-1.5">{w}</div>
        ))}
      </div>

      {/* Days grid */}
      <div key={`${year}-${month}`} className="ms-page grid grid-cols-7 gap-1.5">
        {cells.map((d, idx) => {
          if (!d) {
            return <div key={`empty-${idx}`} className="min-h-24 rounded-2xl bg-ink-50/40 dark:bg-ink-950/30" />;
          }
          const k = dateKey(d);
          const dayTasks = tasksByDay.get(k) || [];
          const isToday = k === todayKey;

          return (
            <div
              key={k}
              className={cn(
                'flex min-h-24 flex-col rounded-2xl border p-2 transition',
                isToday
                  ? 'border-brand-400 bg-brand-50/40 dark:border-brand-500/50 dark:bg-brand-500/10'
                  : 'border-ink-100 bg-white dark:border-ink-800 dark:bg-ink-900/70',
              )}
            >
              <span
                className={cn(
                  'mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs font-bold',
                  isToday ? 'bg-brand-500 text-white' : 'text-ink-600 dark:text-ink-300',
                )}
              >
                {d.getDate()}
              </span>
              <div className="space-y-1 overflow-y-auto">
                {dayTasks.slice(0, 3).map((tk) => {
                  const space = showSpace && resolveSpace ? resolveSpace(tk.workspace_id) : null;
                  return (
                    <button
                      key={tk.id}
                      type="button"
                      onClick={() => onSelect?.(tk)}
                      className={cn(
                        'flex w-full items-center gap-1 rounded-lg border px-1.5 py-0.5 text-start text-[11px] font-semibold transition hover:opacity-80',
                        tk.status === 'done' ? 'line-through opacity-60' : '',
                        PRIORITY_PILL[tk.priority] || PRIORITY_PILL[3],
                      )}
                      title={space ? `${tk.title} · ${space.name}` : tk.title}
                    >
                      {space && (
                        <span className={cn('size-1.5 shrink-0 rounded-full', getAccent(space.color).solid)} />
                      )}
                      <span className="truncate">{tk.title}</span>
                    </button>
                  );
                })}
                {dayTasks.length > 3 && (
                  <span className="block px-1 text-[10px] font-semibold text-ink-400">
                    +{dayTasks.length - 3}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
