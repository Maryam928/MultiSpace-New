import { cn } from '../../utils/cn';

const COLORS = {
  brand: 'bg-brand-600 dark:bg-brand-400',
  sky: 'bg-sky-600 dark:bg-sky-400',
  mint: 'bg-mint-600 dark:bg-mint-400',
  peach: 'bg-peach-600 dark:bg-peach-400',
  lavender: 'bg-lavender-600 dark:bg-lavender-400',
  rose: 'bg-rose-500 dark:bg-rose-400',
};

/** Horizontal bar. `value` is 0–100. */
/** `hex` (optional) paints the fill in an exact colour, e.g. a Space's own accent. */
export default function ProgressBar({ value, color = 'brand', hex, size = 'md', label, className }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn('w-full overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800', size === 'sm' ? 'h-1' : 'h-2', className)}
    >
      <div
        className={cn('ms-fill h-full rounded-full transition-[width] duration-500 ease-[var(--ease-ms-out)]', !hex && (COLORS[color] || COLORS.brand))}
        style={{ width: `${pct}%`, ...(hex ? { backgroundColor: hex } : null) }}
      />
    </div>
  );
}
