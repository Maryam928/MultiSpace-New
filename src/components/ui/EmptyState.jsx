import { cn } from '../../utils/cn';

/**
 * Friendly placeholder for empty lists and missing pages.
 * The icon sits on a small "planet" (the dashboard's orbit language): a soft tinted
 * disc, a thin tilted ring with a moon travelling on it, and two faint stars.
 */
export default function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn('ms-empty flex flex-col items-center justify-center rounded-2xl border border-ink-200/70 px-6 py-12 text-center dark:border-ink-800', className)}>
      {Icon && (
        <span className="ms-empty__art relative mb-5 grid size-[88px] place-items-center" aria-hidden="true">
          {/* Back half of the ring: behind the planet. */}
          <svg viewBox="0 0 88 88" className="absolute inset-0 size-full overflow-visible">
            <g transform="rotate(-14 44 46)">
              <path className="ms-empty__ring" d="M3 46A41 12 0 0 1 85 46" />
            </g>
            <path className="ms-empty__star" d="M12 14l1.2 3 3 1.2-3 1.2L12 22.4l-1.2-3-3-1.2 3-1.2z" />
            <circle className="ms-empty__star" cx="76" cy="12" r="1.4" />
          </svg>
          <span className="relative grid size-14 place-items-center rounded-full bg-gradient-to-br from-brand-50 to-brand-100 text-brand-600 shadow-[inset_0_-6px_12px_rgb(255_255_255/0.6),0_10px_24px_-14px_var(--color-brand-600)] dark:from-brand-500/20 dark:to-brand-500/5 dark:text-brand-300 dark:shadow-none">
            <Icon className="size-6" />
          </span>
          {/* Front half of the ring and the moon: in front of the planet (the moon hides while it is behind). */}
          <svg viewBox="0 0 88 88" className="pointer-events-none absolute inset-0 size-full overflow-visible">
            <g transform="rotate(-14 44 46)">
              <path className="ms-empty__ring" d="M85 46A41 12 0 0 1 3 46" />
              <circle className="ms-empty__moon" r="3.5" />
            </g>
          </svg>
        </span>
      )}
      <h3 className="text-base font-semibold text-ink-900 dark:text-white">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-sm leading-6 text-ink-500 dark:text-ink-400">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
