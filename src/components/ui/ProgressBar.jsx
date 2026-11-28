import { cn } from '../../utils/cn';

const COLORS = {
  brand: 'from-brand-400 to-brand-600',
  sky: 'from-sky-300 to-sky-500',
  mint: 'from-mint-300 to-mint-500',
  peach: 'from-peach-300 to-peach-500',
  lavender: 'from-lavender-300 to-lavender-500',
  rose: 'from-rose-300 to-rose-500',
};

/** Horizontal bar. `value` is 0–100. */
export default function ProgressBar({ value, color = 'brand', size = 'md', label, className }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn('w-full overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800', size === 'sm' ? 'h-1.5' : 'h-2.5', className)}
    >
      <div
        className={cn('h-full rounded-full bg-gradient-to-r transition-[width] duration-500', COLORS[color] || COLORS.brand)}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
