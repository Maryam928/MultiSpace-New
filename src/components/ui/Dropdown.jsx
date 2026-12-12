import { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';

/**
 * Popover anchored to a trigger. Closes on outside click and Escape.
 *
 * <Dropdown trigger={({ open, toggle }) => <button onClick={toggle}/>} align="end">
 *   {({ close }) => <div>…</div>}
 * </Dropdown>
 */
export default function Dropdown({ trigger, children, align = 'end', side = 'bottom', block = false, width = 'w-72', className }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function onPointer(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  const toggle = () => setOpen((v) => !v);

  return (
    <div ref={ref} className={cn('relative', block && 'w-full')}>
      {trigger({ open, toggle })}
      {open && (
        <div
          className={cn(
            'absolute z-50 ms-dropdown overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-lift dark:border-ink-700 dark:bg-ink-850',
            side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
            align === 'end' ? 'end-0' : 'start-0',
            width,
            className,
          )}
        >
          {children({ close })}
        </div>
      )}
    </div>
  );
}

/** A row inside a dropdown menu. */
export function DropdownItem({ icon: Icon, children, onClick, danger = false, trailing }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 px-4 py-2.5 text-start text-sm font-medium transition',
        danger
          ? 'text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10'
          : 'text-ink-700 hover:bg-ink-50 dark:text-ink-200 dark:hover:bg-ink-800',
      )}
    >
      {Icon && <Icon className="size-4 shrink-0 opacity-70" />}
      <span className="flex-1">{children}</span>
      {trailing}
    </button>
  );
}
