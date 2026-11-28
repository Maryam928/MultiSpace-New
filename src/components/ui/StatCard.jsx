import { cn } from '../../utils/cn';
import Card from './Card';

const TONES = {
  brand: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300',
  mint: 'bg-mint-50 text-mint-600 dark:bg-mint-500/15 dark:text-mint-300',
  peach: 'bg-peach-50 text-peach-600 dark:bg-peach-500/15 dark:text-peach-300',
  lavender: 'bg-lavender-100 text-lavender-600 dark:bg-lavender-500/15 dark:text-lavender-300',
};

/** A single headline number with an icon, label and optional hint line. */
export default function StatCard({ icon: Icon, label, value, hint, tone = 'brand', className }) {
  return (
    <Card className={cn('group flex items-start gap-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-lift', className)}>
      <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3', TONES[tone])}>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink-500 dark:text-ink-400">{label}</p>
        <p className="mt-0.5 text-2xl font-bold tracking-tight text-ink-900 dark:text-white">{value}</p>
        {hint && <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">{hint}</p>}
      </div>
    </Card>
  );
}
