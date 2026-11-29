import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { ChevronLeft, X } from 'lucide-react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { cn } from '../../utils/cn';
import { useT } from '../../contexts/LanguageContext';

/**
 * App frame: fixed sidebar on large screens, slide-in drawer on small screens,
 * sticky top bar, and the current page in <Outlet />.
 */
const COLLAPSE_KEY = 'ms-sidebar-collapsed';

export default function AppShell() {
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

  // Close the drawer and scroll to top on every navigation.
  useEffect(() => {
    setDrawerOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 start-0 z-40 hidden border-e border-ink-200/70 bg-white/85 backdrop-blur-xl transition-[width] duration-300 ease-in-out lg:block dark:border-ink-800 dark:bg-ink-900/85',
          collapsed ? 'w-[4.5rem]' : 'w-64',
        )}
      >
        <Sidebar collapsed={collapsed} />
        {/* Toggle sits on the sidebar's edge, so it never moves inside the sidebar. */}
        <button
          type="button"
          onClick={toggleCollapsed}
          className="absolute -end-3 top-8 z-10 grid size-6 place-items-center rounded-full border border-ink-200 bg-white text-ink-500 shadow-soft transition hover:border-brand-300 hover:text-brand-600 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-300 dark:hover:text-brand-300"
          aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
          aria-expanded={!collapsed}
          title={collapsed ? t('nav.expand') : t('nav.collapse')}
        >
          <ChevronLeft
            className={cn('size-3.5 transition-transform duration-300', collapsed ? 'rotate-180 rtl:rotate-0' : 'rtl:rotate-180')}
          />
        </button>
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 animate-fade-in bg-ink-950/40 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 max-w-[85vw] animate-slide-in bg-white shadow-lift dark:bg-ink-900">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute end-3 top-5 z-10 rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 dark:hover:bg-ink-800"
              aria-label="Close navigation"
            >
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className={cn('transition-[padding] duration-300 ease-in-out', collapsed ? 'lg:ps-[4.5rem]' : 'lg:ps-64')}>
        <Topbar onOpenMenu={() => setDrawerOpen(true)} />
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
