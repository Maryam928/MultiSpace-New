import { forwardRef } from 'react';
import { cn } from '../../utils/cn';
import { useToast } from '../../contexts/ToastContext';

/**
 * Square icon-only button. `label` is required for screen readers.
 * Supports `comingSoon` like <Button>; a small dot marks it as not built yet.
 */
const IconButton = forwardRef(function IconButton(
  { icon: Icon, label, size = 'md', variant = 'ghost', comingSoon, badge, className, onClick, ...rest },
  ref,
) {
  const { comingSoon: notify } = useToast();
  const sizes = { sm: 'size-8 rounded-lg', md: 'size-10 rounded-xl' };
  const variants = {
    ghost: 'text-ink-500 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-white',
    secondary:
      'bg-white text-ink-600 ring-1 ring-inset ring-ink-200 hover:bg-ink-50 dark:bg-ink-850 dark:text-ink-200 dark:ring-ink-700 dark:hover:bg-ink-800',
  };

  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={comingSoon ? `${label} — not implemented yet` : label}
      onClick={(e) => (comingSoon ? notify(comingSoon.feature, comingSoon.phase) : onClick?.(e))}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center transition-all duration-150 active:scale-95',
        sizes[size],
        variants[variant],
        className,
      )}
      {...rest}
    >
      <Icon className={size === 'sm' ? 'size-4' : 'size-[18px]'} aria-hidden="true" />
      {badge > 0 && (
        <span className="absolute -end-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-peach-500 px-1 text-[10px] leading-4 font-bold text-white ring-2 ring-white dark:ring-ink-900">
          {badge}
        </span>
      )}
      {comingSoon && <span className="absolute end-1 top-1 size-1.5 rounded-full bg-brand-400" aria-hidden="true" />}
    </button>
  );
});

export default IconButton;
