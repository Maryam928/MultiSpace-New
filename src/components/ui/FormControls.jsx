import { cloneElement, isValidElement, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../../utils/cn';

const fieldBase =
  'h-10 w-full rounded-[10px] border border-ink-200 bg-white px-3 text-[13px] text-ink-800 placeholder:text-ink-400 transition-[border-color,box-shadow,background-color] duration-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100 ' +
  'aria-invalid:border-rose-400 aria-invalid:focus:border-rose-500 aria-invalid:focus:ring-rose-500/15 dark:aria-invalid:border-rose-500';

/**
 * Label + hint + error wrapper for any form control.
 * When `error` is set, the (single) child control is marked aria-invalid and
 * linked to the message through aria-describedby, so screen readers announce it.
 */
export function Field({ label, hint, error, htmlFor, children, className }) {
  const errorId = htmlFor ? `${htmlFor}-error` : undefined;
  const control =
    error && isValidElement(children)
      ? cloneElement(children, { 'aria-invalid': true, 'aria-describedby': errorId })
      : children;
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <label htmlFor={htmlFor} className="block text-sm font-semibold text-ink-700 dark:text-ink-200">
          {label}
        </label>
      )}
      {control}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-300">
          {error}
        </p>
      ) : (
        hint && <p className="text-xs text-ink-500 dark:text-ink-400">{hint}</p>
      )}
    </div>
  );
}

export function Input({ className, ...rest }) {
  return <input className={cn(fieldBase, className)} {...rest} />;
}

/** Password field with a show / hide button. Takes the same props as Input. */
export function PasswordInput({ className, showPasswordLabel = 'Show password', hidePasswordLabel = 'Hide password', ...rest }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input type={visible ? 'text' : 'password'} className={cn('pe-11', className)} {...rest} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? hidePasswordLabel : showPasswordLabel}
        aria-pressed={visible}
        className="absolute inset-y-0 end-0 grid w-10 place-items-center rounded-e-xl text-ink-400 transition hover:text-ink-700 dark:hover:text-ink-200"
      >
        {visible ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      </button>
    </div>
  );
}

export function Select({ className, options, ...rest }) {
  return (
    <select className={cn(fieldBase, 'pe-8', className)} {...rest}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** On/off switch. Controlled: checked + onChange(boolean). */
export function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-brand-500' : 'bg-ink-200 dark:bg-ink-700',
      )}
    >
      <span
        className={cn(
          'inline-block size-5 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-5.5 rtl:-translate-x-5.5' : 'translate-x-0.5 rtl:-translate-x-0.5',
        )}
      />
    </button>
  );
}
