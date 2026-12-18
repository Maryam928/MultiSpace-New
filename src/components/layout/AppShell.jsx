import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Skeleton from '../ui/Skeleton';
import { preloadAppPages } from '../../app/preload';
import { X, Ellipsis } from 'lucide-react';
import { HouseLine, Planet, CheckSquareOffset, HourglassMedium } from '@phosphor-icons/react';
import { NavLink } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import KeyboardShortcuts from './KeyboardShortcuts';
import { cn } from '../../utils/cn';
import { useT } from '../../contexts/LanguageContext';

/**
 * App frame: fixed sidebar on large screens, slide-in drawer on small screens,
 * sticky top bar, and the current page in <Outlet />.
 */
const COLLAPSE_KEY = 'ms-sidebar-collapsed';

export default function AppShell() {
  // After the first screen shows, fetch the other pages quietly so later clicks open instantly.
  useEffect(() => { preloadAppPages(); }, []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { t } = useT();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, v ? '0' : '1');
      } catch {
        /* storage unavailable */
      }
      return !v;
    });
  };
  const location = useLocation();
  const mobileItems = [
    { to: '/app', key: 'nav.home', icon: HouseLine, end: true },
    { to: '/app/spaces', key: 'nav.spaces', icon: Planet },
    { to: '/app/tasks', key: 'nav.tasks', icon: CheckSquareOffset },
    { to: '/app/focus', key: 'nav.focusShort', icon: HourglassMedium },
  ];
  const isWorkspaceRoute = location.pathname.startsWith('/app/w/');
  const segments = location.pathname.split('/').filter(Boolean);
  const pageKey = segments[1] === 'w' ? `w/${segments[2]}` : segments[1] || 'dashboard';
  const activeMobileItem = isWorkspaceRoute || mobileItems.some((item) => location.pathname === item.to || (!item.end && location.pathname.startsWith(`${item.to}/`)));
  // Close the drawer and scroll to top on every navigation.
  useEffect(() => {
    setDrawerOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="min-h-[calc(100svh*var(--zoom-fix,1))] app-shell--product">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'app-shell__sidebar ms-night fixed inset-y-0 start-0 z-40 hidden border-e border-ink-200/70 bg-white transition-[width] duration-300 ease-in-out lg:block dark:border-ink-800 dark:bg-ink-900',
          collapsed ? 'w-[4.5rem]' : 'w-56 2xl:w-60',
        )}
      >
        <Sidebar
          collapsed={collapsed}
          onToggleCollapse={toggleCollapsed}
          toggleLabel={collapsed ? t('nav.expand') : t('nav.collapse')}
        />
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label={t('ui.navigation')}>
          <div className="absolute inset-0 animate-fade-in bg-ink-950/40 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <aside className="ms-night absolute inset-y-0 start-0 w-72 max-w-[85vw] animate-slide-in bg-white shadow-lift dark:bg-ink-900">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute end-3 top-5 z-10 rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-800"
              aria-label={t('ui.close_navigation')}
            >
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className={cn('min-h-[calc(100svh*var(--zoom-fix,1))] transition-[padding] duration-300 ease-in-out', collapsed ? 'lg:ps-[96px]' : 'lg:ps-[248px] 2xl:ps-[264px]')}>
        <Topbar onOpenMenu={() => setDrawerOpen(true)} />
        <KeyboardShortcuts />
        <main className="mx-auto w-full max-w-[1600px] px-4 py-4 pb-24 sm:px-6 sm:py-5 sm:pb-24 lg:px-7 lg:py-6 lg:pb-10">
          {/* Keyed by section (not full path) so changing a conversation or a space tab
              doesn't remount the page; only real page changes replay the entrance. */}
          <div key={pageKey} className="ms-page">
            <Suspense fallback={<Skeleton variant="page" />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>

      <nav className="app-shell__mobile-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-ink-200/80 bg-white/95 px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-1.5 backdrop-blur-lg dark:border-ink-800 dark:bg-ink-900/95 lg:hidden" aria-label={t('nav.dashboard')}>
        {mobileItems.map(({ to, key, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => cn('mx-auto flex min-w-[56px] flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[10px] font-medium transition-colors', isActive || (to === '/app/spaces' && isWorkspaceRoute) ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'text-ink-500 hover:text-ink-900 dark:text-ink-400')}>
            <Icon className="ms-nav-icon size-5" weight="regular" aria-hidden="true" />
            <span>{t(key)}</span>
          </NavLink>
        ))}
        <button type="button" onClick={() => setDrawerOpen(true)} aria-expanded={drawerOpen} className={cn('mx-auto flex min-w-[56px] flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[10px] font-medium transition-colors', !activeMobileItem ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'text-ink-500 dark:text-ink-400')}>
          <Ellipsis className="size-[18px]" />
          <span>{t('nav.more')}</span>
        </button>
      </nav>
    </div>
  );
}
