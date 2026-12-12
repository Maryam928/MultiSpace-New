import { cn } from '../../utils/cn';

/** Friendly placeholder for empty lists and missing pages. */
export default function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-ink-200 px-6 py-12 text-center dark:border-ink-800', className)}>
      {Icon && (
        <span className="ms-float mb-4 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-50 to-lavender-100 text-brand-600 dark:from-brand-500/15 dark:to-lavender-500/10 dark:text-brand-300">
          <Icon className="size-6" />
        </span>
      )}
      <h3 className="text-base font-semibold text-ink-900 dark:text-white">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-ink-500 dark:text-ink-400">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
