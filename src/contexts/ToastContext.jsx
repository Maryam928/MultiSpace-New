import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CircleCheck, Info, TriangleAlert, Hourglass, X } from 'lucide-react';
import { cn } from '../utils/cn';

const ToastContext = createContext(null);

const STYLES = {
  success: { icon: CircleCheck, className: 'text-mint-600 dark:text-mint-300' },
  info: { icon: Info, className: 'text-sky-600 dark:text-sky-300' },
  error: { icon: TriangleAlert, className: 'text-rose-600 dark:text-rose-300' },
  soon: { icon: Hourglass, className: 'text-brand-600 dark:text-brand-300' },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  // Mark as leaving first so the toast can slide out, then remove it.
  const dismiss = useCallback((id) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 220);
  }, []);

  /** toast({ title, description?, type?: 'success'|'info'|'error'|'soon' }) */
  const toast = useCallback(
    ({ title, description, type = 'info', duration = 3500 }) => {
      const id = ++idRef.current;
      setToasts((list) => [...list.slice(-3), { id, title, description, type }]);
      setTimeout(() => dismiss(id), duration);
    },
    [dismiss],
  );

  /** Standard message for features that are visible but not built yet. */
  const comingSoon = useCallback(
    (feature, phase) =>
      toast({
        type: 'soon',
        title: `${feature} isn't implemented yet`,
        description: phase ? `Planned for ${phase}.` : 'Planned for a later phase.',
      }),
    [toast],
  );

  const value = useMemo(() => ({ toast, comingSoon }), [toast, comingSoon]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:end-4 sm:items-end"
      >
        {toasts.map((t) => {
          const { icon: Icon, className } = STYLES[t.type] || STYLES.info;
          return (
            <div
              key={t.id}
              role="status"
              className={cn('pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-ink-200 bg-white p-4 shadow-lift dark:border-ink-700 dark:bg-ink-850', t.leaving ? 'ms-toast-out' : 'ms-toast-in')}
            >
              <Icon className={cn('mt-0.5 size-5 shrink-0', className)} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink-900 dark:text-white">{t.title}</p>
                {t.description && <p className="mt-0.5 text-sm text-ink-500 dark:text-ink-400">{t.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="rounded-lg p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-700 dark:hover:text-white"
                aria-label="Dismiss notification"
              >
                <X className="size-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
