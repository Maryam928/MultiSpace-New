import { cn } from '../../utils/cn';

/** Rounded surface with a soft shadow. Use `interactive` for hover lift. */
export default function Card({ as: Tag = 'div', interactive = false, padded = true, className, children, ...rest }) {
  return (
    <Tag
      className={cn(
        'rounded-3xl border border-ink-200/70 bg-white shadow-soft dark:border-ink-800 dark:bg-ink-900',
        padded && 'p-5 sm:p-6',
        interactive &&
          'transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift dark:hover:border-brand-500/40',
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Title row for a card: title, optional subtitle and actions on the end side. */
export function CardHeader({ title, subtitle, icon: Icon, action, className }) {
  return (
    <div className={cn('mb-4 flex items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 items-center gap-3">
        {Icon && (
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
            <Icon className="size-[18px]" />
          </span>
        )}
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-ink-900 dark:text-white">{title}</h3>
          {subtitle && <p className="truncate text-sm text-ink-500 dark:text-ink-400">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}
