import { cn } from '../../utils/cn';

/**
 * A pill-shaped group of options (used for view toggles and filters).
 * options: [{ value, label, icon? }]
 */
export default function SegmentedControl({ options, value, onChange, size = 'md', className, label }) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('inline-flex items-center gap-1 rounded-xl bg-ink-100 p-1 dark:bg-ink-800', className)}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const Icon = opt.icon;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-[background-color,color,box-shadow] duration-200',
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
              active
                ? 'bg-white text-ink-900 shadow-soft dark:bg-ink-700 dark:text-white'
                : 'text-ink-500 hover:text-ink-800 dark:text-ink-400 dark:hover:text-white',
            )}
          >
            {Icon && <Icon className="size-4" />}
            {opt.label}
            {opt.count !== undefined && (
              <span className={cn('rounded-full px-1.5 text-[11px]', active ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200' : 'bg-ink-200/70 dark:bg-ink-700')}>
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
