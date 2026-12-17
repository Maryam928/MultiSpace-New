import { CalendarClock } from 'lucide-react';
import { dueUrgency, formatRelative } from '../../../utils/format';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';

const TONES = {
  overdue: 'text-rose-600 dark:text-rose-300',
  today: 'text-peach-600 dark:text-peach-300',
  soon: 'text-sky-600 dark:text-sky-300',
  later: 'text-ink-500 dark:text-ink-400',
};

/** Due date with urgency color (overdue / today / this week / later). */
export default function DueLabel({ date, done = false }) {
  const { t } = useT();
  if (!date) return <span className="text-xs text-ink-400">{t('ui.no_due_date')}</span>;
  const urgency = done ? 'later' : dueUrgency(date);
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap', TONES[urgency])}>
      <CalendarClock className="size-3.5" />
      {urgency === 'overdue' ? `${t('tasks.overdue')} · ${formatRelative(date)}` : formatRelative(date)}
    </span>
  );
}
