import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Pause, Play, Timer, Plus } from 'lucide-react';
import IconButton from '../ui/IconButton';
import GlobalSearch from './GlobalSearch';
import NotificationsMenu from './NotificationsMenu';
import ThemeToggle from './ThemeToggle';
import UserMenu from './UserMenu';
import { useT } from '../../contexts/LanguageContext';
import { useFocus } from '../../contexts/FocusContext';
import { cn } from '../../utils/cn';
import { Logo } from './Logo';
import { LanguageSwitch } from '../../features/auth/components/AuthLayout';
import useActiveSpaceMark from './useActiveSpaceMark';
import { useLocation, useNavigate } from 'react-router-dom';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { MAIN_NAV, SECONDARY_NAV } from '../../lib/navigation';

function fmtMini(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function Topbar() {
  const { t, lang } = useT();
  const activeMark = useActiveSpaceMark();
  const location = useLocation();
  const navigate = useNavigate();
  const { workspaces } = useWorkspaces();
  const { running, secondsLeft, durationSec, phase, activeTask, toggleRunning } = useFocus();
  const activeTaskSpace = activeTask?.workspace_id ? workspaces.find((item) => item.id === activeTask.workspace_id) : null;
  const activeTaskReadOnly = Boolean(activeTaskSpace && (activeTaskSpace.my_role === 'viewer' || activeTaskSpace.is_readonly));
  const showMiniTimer = running || (secondsLeft > 0 && secondsLeft < durationSec);
  const path = location.pathname.split('/').filter(Boolean);
  const workspace = path[1] === 'w' ? workspaces.find((item) => item.id === path[2]) : null;
  const quickAddDisabled = Boolean(workspace && (workspace.my_role === 'viewer' || workspace.is_readonly));
  // Longest nav prefix wins, so /app/chat/:id still reads "Chat".
  const page = [...MAIN_NAV, ...SECONDARY_NAV]
    .filter((item) => location.pathname === item.to || (!item.end && location.pathname.startsWith(`${item.to}/`)))
    .sort((x, y) => y.to.length - x.to.length)[0];
  // An unknown address under /app shows the not-found page, so the title must not say Dashboard.
  const pageTitle = path[1] === 'mia' ? t('nav.mia') : page ? t(page.key) : path[1] === 'w' ? workspace?.name || t('nav.spaces') : path.length > 1 ? t('ui.page_not_found') : t('nav.dashboard');

  // The browser tab names the page ("Tasks · MultiSpace"), so open tabs are easy to tell apart.
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} · MultiSpace` : 'MultiSpace';
    return () => { document.title = 'MultiSpace'; };
  }, [pageTitle]);

  return (
    // The wrapper is the sticky part and has the page colour, so content scrolling
    // underneath never shows above or beside the floating bar.
    <div className="app-shell__toolbar-wrap sticky top-0 z-30">
    <header className="app-shell__toolbar relative border-b border-ink-200 bg-white transition-colors duration-200 dark:border-ink-800 dark:bg-ink-900">
      <div className="flex h-14 items-center gap-2 px-3 sm:gap-3 sm:px-5 lg:h-16 lg:px-5">
        <div className="mobile-brand lg:hidden"><Logo tight active={activeMark} /></div>
        <div className="hidden min-w-0 flex-1 items-center gap-2.5 text-[13px] text-ink-500 lg:flex">
          {/* Inside a Space the first crumb links back to the Spaces list (the page has no second breadcrumb). */}
          {path[1] === 'w'
            ? <Link to="/app/spaces" className="font-medium transition hover:text-brand-700 dark:hover:text-brand-300">{t('nav.spaces')}</Link>
            : <span className="font-medium">{t('nav.section.workspace') || 'Workspace'}</span>}
          <span aria-hidden="true">/</span>
          <span className="truncate font-semibold text-ink-800 dark:text-ink-100">{pageTitle}</span>
        </div>
        <div className="flex min-w-0 flex-1 justify-end lg:flex-none"><GlobalSearch compact /></div>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
          {showMiniTimer && (
            <div
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold sm:flex',
                phase === 'focus'
                  ? 'border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-brand-200'
                  : 'border-mint-200 bg-mint-50 text-mint-700 dark:border-mint-500/30 dark:bg-mint-500/15 dark:text-mint-200',
              )}
            >
              <Link to="/app/focus" className="flex items-center gap-1.5 hover:underline">
                <Timer className="size-3.5" />
                <span className="font-mono tabular-nums" dir="ltr">{fmtMini(secondsLeft)}</span>
              </Link>
              <button
                type="button"
                onClick={toggleRunning}
                disabled={!running && activeTaskReadOnly}
                aria-label={running ? 'Pause timer' : 'Resume timer'}
                title={!running && activeTaskReadOnly ? (lang === 'ar' ? 'لا يمكن تشغيل المؤقّت على مهمة للقراءة فقط' : 'Focus timer is unavailable for a read-only task') : undefined}
                className="rounded-full p-0.5 transition hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/10"
              >
                {running ? <Pause className="size-3" /> : <Play className="size-3" />}
              </button>
            </div>
          )}
          {/* Language, theme colours and light/dark stay one click away on wider
              screens; on phones the language and colours live in the account menu. */}
          <div className="me-1 hidden md:block"><LanguageSwitch /></div>
          <div className="hidden sm:block"><ThemeToggle /></div>
          <div className="sm:hidden"><ThemeToggle compact /></div>
          <NotificationsMenu />
          <button
            type="button"
            disabled={quickAddDisabled}
            onClick={() => navigate(workspace ? `/app/w/${workspace.id}/tasks` : '/app/tasks', { state: { quickAddTask: true } })}
            className="hidden h-10 items-center gap-1.5 rounded-[10px] bg-brand-600 px-4 text-[13px] font-semibold text-on-brand transition hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:bg-ink-200 disabled:text-ink-500 disabled:opacity-100 dark:disabled:bg-ink-800 dark:disabled:text-ink-500 ms-1 lg:inline-flex"
          >
            <Plus className="size-4" /> {t('topbar.quickAdd')}
          </button>
          <div className="ms-1"><UserMenu /></div>
        </div>
      </div>
    </header>
    </div>
  );
}
