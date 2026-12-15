import { forwardRef } from 'react';
import { cn } from '../../utils/cn';
import { useToast } from '../../contexts/ToastContext';
import Spinner from './Spinner';
import { useT } from '../../contexts/LanguageContext';

const VARIANTS = {
  primary:
    'bg-brand-600 text-white hover:bg-brand-700 hover:shadow-[0_6px_16px_-8px_color-mix(in_srgb,var(--color-brand-600)_70%,transparent)] active:bg-brand-800 active:shadow-none',
  secondary:
    'bg-white text-ink-700 ring-1 ring-inset ring-ink-200 hover:bg-ink-50 hover:text-ink-900 dark:bg-ink-850 dark:text-ink-100 dark:ring-ink-700 dark:hover:bg-ink-800',
  soft: 'bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-500/15 dark:text-brand-200 dark:hover:bg-brand-500/25',
  ghost: 'text-ink-600 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white',
  danger: 'bg-rose-600 text-white hover:bg-rose-700',
};

const SIZES = {
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
  md: 'h-9 px-3.5 text-[13px] gap-2 rounded-lg',
  lg: 'h-11 px-5 text-sm gap-2 rounded-xl',
};

/**
 * The main button.
 *
 * Props:
 * - variant: 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger'
 * - size: 'sm' | 'md' | 'lg'
 * - icon / iconEnd: a Lucide icon component
 * - loading: shows a spinner and disables the button (e.g. while a request is running)
 * - comingSoon: { feature, phase } — marks the button as not implemented yet.
 *   It shows a "Soon" pill and clicking it explains when it will arrive.
 */
const Button = forwardRef(function Button(
  { variant = 'primary', size = 'md', icon: Icon, iconEnd: IconEnd, comingSoon, loading = false, className, children, onClick, type = 'button', ...rest },
  ref,
) {
  const { comingSoon: notify } = useToast();
  const iconSize = size === 'sm' ? 'size-3.5' : size === 'lg' ? 'size-5' : 'size-4';

  function handleClick(e) {
    if (comingSoon) {
      notify(comingSoon.feature, comingSoon.phase);
      return;
    }
    onClick?.(e);
  }

  return (
    <button
      ref={ref}
      type={type}
      onClick={handleClick}
      title={comingSoon ? `Not implemented yet — ${comingSoon.phase || 'later phase'}` : rest.title}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap select-none',
        'transition-[background-color,color,box-shadow,transform,opacity] duration-200 ease-[var(--ease-ms-out)]',
        'hover:-translate-y-px active:translate-y-0 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
      disabled={loading || rest.disabled}
      aria-busy={loading || undefined}
    >
      {loading ? <Spinner className={iconSize} /> : Icon && <Icon className={iconSize} aria-hidden="true" />}
      {children}
      {IconEnd && <IconEnd className={iconSize} aria-hidden="true" />}
      {comingSoon && <SoonPill onDark={variant === 'primary' || variant === 'danger'} />}
    </button>
  );
});

export default Button;

/** Small "Soon" label used on not-yet-implemented controls. */
export function SoonPill({ onDark = false, className }) {
  const { t } = useT();
  return (
    <span
      className={cn(
        'rounded-full px-1.5 py-px text-[10px] font-bold tracking-wide uppercase',
        onDark ? 'bg-white/20 text-white' : 'bg-brand-100 text-brand-700 dark:bg-brand-500/20 dark:text-brand-200',
        className,
      )}
    >
      {t('ui.soon')}
    </span>
  );
}
