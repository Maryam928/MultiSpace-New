import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../../utils/cn';
import { useT } from '../../contexts/LanguageContext';

/**
 * Centered dialog with a blurred backdrop. Closes on Escape or backdrop click.
 * Rendered into <body> through a portal: a parent with backdrop-blur/transform (like the
 * sidebar) would otherwise trap this `fixed` overlay inside its own box.
 */
const EXIT_MS = 160;

export default function Modal({ open, onClose, title, description, children, footer, size = 'md' }) {
  const { t } = useT();
  // Keep the dialog mounted briefly after `open` turns false so it can animate out.
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);
  const lastContent = useRef({ title, description, children, footer });
  if (open) lastContent.current = { title, description, children, footer };

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return undefined;
    }
    if (!rendered) return undefined;
    setClosing(true);
    const id = setTimeout(() => { setRendered(false); setClosing(false); }, EXIT_MS);
    return () => clearTimeout(id);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open && !rendered) return null;
  const view = open ? { title, description, children, footer } : lastContent.current;
  const widths = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl' };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={view.title} aria-hidden={closing || undefined}>
      <div className={cn('absolute inset-0 bg-ink-950/40 backdrop-blur-sm', closing ? 'ms-backdrop-out' : 'animate-fade-in')} onClick={closing ? undefined : onClose} />
      <div
        className={cn(
          'relative flex max-h-[calc(100dvh*var(--zoom-fix,1)-0.5rem)] w-full flex-col overflow-hidden rounded-t-3xl border border-ink-200 bg-white shadow-lift sm:max-h-[calc(100dvh*var(--zoom-fix,1)-2rem)] sm:rounded-2xl dark:border-ink-700 dark:bg-ink-900',
          widths[size],
          closing ? 'ms-modal-out pointer-events-none' : 'ms-modal-in',
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ink-100 px-6 py-5 dark:border-ink-800">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">{view.title}</h2>
            {view.description && <p className="mt-1 text-sm text-ink-500 dark:text-ink-400">{view.description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-800 dark:hover:bg-ink-800 dark:hover:text-white"
            aria-label={t('ui.close_dialog')}
          >
            <X className="size-5" />
          </button>
        </div>
        {/* The one scrolling part: header and footer stay put, so only one scrollbar shows. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">{view.children}</div>
        {view.footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 sm:flex-nowrap border-t border-ink-100 px-6 py-4 dark:border-ink-800">{view.footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
