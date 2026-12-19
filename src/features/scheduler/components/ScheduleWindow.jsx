import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize, Minimize, PanelLeft, X } from 'lucide-react';
import Button from '../../../components/ui/Button';
import { cn } from '../../../utils/cn';

/**
 * The schedule in a large window, or over the whole screen. Task and event
 * dialogs open on top of it, so everything works as it does on the page.
 * Escape leaves full screen first, then closes the window.
 */
export default function ScheduleWindow({ title, aside, children, onClose, t }) {
  const root = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  fullRef.current = full;
  const [panel, setPanel] = useState(true);

  useEffect(() => {
    const before = document.activeElement;
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = 'hidden';
    root.current?.focus();
    const onKey = (e) => {
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== root.current) return; // another dialog is on top
      if (e.key === 'Tab') {
        const items = [...root.current.querySelectorAll('button, a[href], input, select, textarea, [tabindex="0"]')].filter((el) => !el.disabled && el.offsetParent);
        const edge = e.shiftKey ? items[0] : items[items.length - 1];
        if (!items.length || (document.activeElement !== edge && root.current.contains(document.activeElement) && document.activeElement !== root.current)) return;
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus();
        return;
      }
      if (e.key !== 'Escape' || root.current.querySelector('.ms-dropdown')) return;
      if (fullRef.current) setFull(false);
      else closeRef.current();
    };
    // Capture: runs before an open menu or dialog reacts to the same key.
    document.addEventListener('keydown', onKey, true);
    // The browser's own way out of full screen (Escape, F11) returns to the window.
    const onFullChange = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', onFullChange);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('fullscreenchange', onFullChange);
      html.style.overflow = overflow;
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      before?.focus?.();
    };
  }, []);

  // The whole page goes full screen, so dialogs and messages stay visible. Where
  // the browser refuses, the window still fills the page.
  const toggleFull = () => {
    if (full) {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      setFull(false);
    } else {
      setFull(true);
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  return createPortal(
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={cn('fixed inset-0 z-50 grid place-items-center outline-none', !full && 'sm:p-4')}>
      <div className="absolute inset-0 animate-fade-in bg-ink-950/40 backdrop-blur-sm" onClick={onClose} />
      <div
        className={cn(
          'ms-modal-in relative flex w-full flex-col overflow-hidden bg-white dark:bg-ink-900',
          full ? 'h-[calc(100dvh*var(--zoom-fix,1))]' : 'h-[calc(100dvh*var(--zoom-fix,1))] max-w-[110rem] border border-ink-200 shadow-lift sm:h-[calc(100dvh*var(--zoom-fix,1)-2rem)] sm:rounded-2xl dark:border-ink-700',
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-ink-100 px-4 py-2.5 dark:border-ink-800">
          <h2 className="min-w-0 truncate text-base font-semibold text-ink-900 dark:text-white">{title}</h2>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" icon={PanelLeft} className="hidden rtl:[&_svg]:-scale-x-100 lg:inline-flex" aria-pressed={panel} onClick={() => setPanel((v) => !v)} aria-label={t(panel ? 'schedule.window.hidePanel' : 'schedule.window.showPanel')} title={t(panel ? 'schedule.window.hidePanel' : 'schedule.window.showPanel')} />
            <Button variant="ghost" size="sm" icon={full ? Minimize : Maximize} onClick={toggleFull} aria-label={t(full ? 'schedule.window.exitFull' : 'schedule.window.full')} title={t(full ? 'schedule.window.exitFull' : 'schedule.window.full')} />
            <Button variant="ghost" size="sm" icon={X} onClick={onClose} aria-label={t('ui.close')} title={t('ui.close')} />
          </div>
        </div>
        <div className="flex min-h-0 flex-1">
          {panel && <div className="hidden w-72 shrink-0 space-y-3 overflow-y-auto overscroll-contain border-e border-ink-100 p-3 lg:block dark:border-ink-800">{aside}</div>}
          <div className="flex min-w-0 flex-1 flex-col gap-3 p-3 sm:p-4">{children}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
