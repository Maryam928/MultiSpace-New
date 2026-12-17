import { cn } from '../../utils/cn';
import { PRIORITIES, TASK_STATUSES } from '../../lib/constants';
import { useT } from '../../contexts/LanguageContext';

// Arabic words for priority 1–5 (1 = highest).
const PRIORITY_AR = { 1: 'حرجة', 2: 'عالية', 3: 'متوسطة', 4: 'منخفضة', 5: 'بسيطة' };

const TONES = {
  neutral: 'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
  brand: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
  sky: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-200',
  mint: 'bg-mint-50 text-mint-700 dark:bg-mint-500/15 dark:text-mint-200',
  peach: 'bg-peach-50 text-peach-700 dark:bg-peach-500/15 dark:text-peach-200',
  lavender: 'bg-lavender-100 text-lavender-700 dark:bg-lavender-500/15 dark:text-lavender-200',
  rose: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200',
};

/** Small rounded label. `dot` adds a colored dot before the text. */
export default function Badge({ tone = 'neutral', dot = false, icon: Icon, className, children }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current opacity-80" />}
      {Icon && <Icon className="size-3" />}
      {children}
    </span>
  );
}

const PRIORITY_TONES = { 1: 'rose', 2: 'peach', 3: 'sky', 4: 'mint', 5: 'neutral' };

/** Colored badge for task priority 1–5 (1 = highest). */
export function PriorityBadge({ priority, compact = false }) {
  const { lang } = useT();
  const label = lang === 'ar' ? PRIORITY_AR[priority] || 'متوسطة' : PRIORITIES.find((p) => p.value === priority)?.label || 'Medium';
  return (
    <Badge tone={PRIORITY_TONES[priority]} dot>
      {compact ? `P${priority}` : `P${priority} · ${label}`}
    </Badge>
  );
}

const STATUS_TONES = { todo: 'neutral', in_progress: 'sky', done: 'mint', cancelled: 'rose' };

export function StatusBadge({ status }) {
  const { t, lang } = useT();
  const label = lang === 'ar' && TASK_STATUSES.some((s) => s.value === status) ? t(`tasks.status.${status}`) : TASK_STATUSES.find((s) => s.value === status)?.label || status;
  return <Badge tone={STATUS_TONES[status]}>{label}</Badge>;
}
