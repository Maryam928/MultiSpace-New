import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { CaretDown, DotsThree } from '@phosphor-icons/react';
import { SoonPill } from '../../../components/ui/Button';
import { useT } from '../../../contexts/LanguageContext';
import { cn } from '../../../utils/cn';

const PILL = 'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-200';
const PILL_ON = 'bg-brand-600 text-on-brand shadow-sm dark:bg-brand-500';
const PILL_OFF = 'text-ink-700 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white';

/**
 * Space sections as pills with a duotone icon. The open one is filled with the theme color.
 * Tabs marked `more` live under a "More" menu; while one of them is open, the More pill is
 * filled and shows that section's name.
 */
export default function SpaceTabs({ tabs, workspaceId, label, onSoon }) {
  const { t } = useT();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const base = `/app/w/${workspaceId}`;
  const toOf = (tab) => (tab.path ? `${base}/${tab.path}` : base);
  const isTabActive = (tab) => (tab.path
    ? location.pathname === toOf(tab) || location.pathname.startsWith(`${toOf(tab)}/`)
    : location.pathname === base || location.pathname === `${base}/`);

  const mainTabs = tabs.filter((tab) => !tab.more);
  const moreTabs = tabs.filter((tab) => tab.more);
  const activeMore = moreTabs.find(isTabActive);

  // Close the menu on navigation, outside click and Escape.
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const labelOf = (tab) => t(tab.key) || tab.label;
  const iconOf = (tab, active) => {
    const Icon = tab.icon;
    return Icon ? <Icon className={cn('size-[18px] shrink-0', !active && 'ms-nav-icon')} weight="regular" aria-hidden="true" /> : null;
  };

  return (
    <div className="mt-5 flex items-center gap-1.5">
      {/* On narrow screens the tabs scroll sideways: a faded end shows there is more to swipe. */}
      <nav aria-label={label} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 pe-6 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_80%,transparent)] rtl:[mask-image:linear-gradient(to_left,black_80%,transparent)] sm:pe-0 sm:[mask-image:none] sm:rtl:[mask-image:none]">
        {mainTabs.map((tab) => (tab.soon ? (
          <button key={tab.path} type="button" onClick={() => onSoon?.(tab)} className={cn(PILL, PILL_OFF, 'opacity-70')}>
            {iconOf(tab, false)}
            {labelOf(tab)} <SoonPill />
          </button>
        ) : (
          <NavLink key={tab.path} to={toOf(tab)} end={!tab.path} className={({ isActive }) => cn(PILL, isActive ? PILL_ON : PILL_OFF)}>
            {({ isActive }) => (
              <>
                {iconOf(tab, isActive)}
                {labelOf(tab)}
              </>
            )}
          </NavLink>
        )))}
      </nav>

      {moreTabs.length > 0 && (
        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className={cn(PILL, activeMore ? PILL_ON : PILL_OFF)}
          >
            {activeMore ? iconOf(activeMore, true) : <DotsThree className="ms-nav-icon size-[18px] shrink-0" weight="bold" aria-hidden="true" />}
            {activeMore ? labelOf(activeMore) : t('nav.more')}
            <CaretDown className={cn('size-3.5 shrink-0 transition-transform', menuOpen && 'rotate-180')} weight="bold" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div role="menu" className="absolute end-0 top-full z-30 mt-2 min-w-52 rounded-2xl border border-ink-200 bg-white p-1.5 shadow-lg dark:border-ink-800 dark:bg-ink-900">
              {moreTabs.map((tab) => {
                const active = isTabActive(tab);
                return (
                  <NavLink
                    key={tab.path}
                    to={toOf(tab)}
                    role="menuitem"
                    className={cn(
                      'flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors',
                      active
                        ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                        : 'text-ink-700 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800',
                    )}
                  >
                    {iconOf(tab, false)}
                    {labelOf(tab)}
                  </NavLink>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
