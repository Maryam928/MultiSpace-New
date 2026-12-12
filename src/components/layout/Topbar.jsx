import { Link } from 'react-router-dom';
import { Pause, Play, Timer, Plus } from 'lucide-react';
import IconButton from '../ui/IconButton';
import GlobalSearch from './GlobalSearch';
import NotificationsMenu from './NotificationsMenu';
import UserMenu from './UserMenu';
import ThemeToggle from './ThemeToggle';
import { useT } from '../../contexts/LanguageContext';
import { useFocus } from '../../contexts/FocusContext';
import { cn } from '../../utils/cn';
import { Logo } from './Logo';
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
  const { t } = useT();
  const activeMark = useActiveSpaceMark();
  const location = useLocation();
  const navigate = useNavigate();
  const { workspaces } = useWorkspaces();
  const { running, secondsLeft, durationSec, phase, toggleRunning } = useFocus();
  const showMiniTimer = running || (secondsLeft > 0 && secondsLeft < durationSec);
  const path = location.pathname.split('/').filter(Boolean);
  const workspace = path[1] === 'w' ? workspaces.find((item) => item.id === path[2]) : null;
  // Longest nav prefix wins, so /app/chat/:id still reads "Chat".
  const page = [...MAIN_NAV, ...SECONDARY_NAV]
    .filter((item) => location.pathname === item.to || (!item.end && location.pathname.startsWith(`${item.to}/`)))
    .sort((x, y) => y.to.length - x.to.length)[0];
  const pageTitle = path[1] === 'mia' ? t('nav.mia') : page ? t(page.key) : path[1] === 'w' ? workspace?.name || t('nav.spaces') : t('nav.dashboard');

  return (
    <header className="app-shell__toolbar sticky top-0 z-30 border-b border-ink-200 bg-white transition-colors duration-200 dark:border-ink-800 dark:bg-ink-900">
      <div className="flex h-14 items-center gap-3 px-3 sm:px-5 lg:h-16 lg:px-5">
        <div className="mobile-brand lg:hidden"><Logo tight active={activeMark} /></div>
        <div className="hidden min-w-0 flex-1 items-center gap-2.5 text-[13px] text-ink-500 lg:flex">
          <span className="font-medium">{t('nav.section.workspace') || 'Workspace'}</span>
          <span aria-hidden="true">/</span>
          <span className="truncate font-semibold text-ink-800 dark:text-ink-100">{pageTitle}</span>
        </div>
        <div className="flex min-w-0 flex-1 justify-end lg:flex-none"><GlobalSearch compact /></div>
        <div className="flex items-center gap-1.5">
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
                aria-label={running ? 'Pause timer' : 'Resume timer'}
                className="rounded-full p-0.5 transition hover:bg-black/10 dark:hover:bg-white/10"
              >
                {running ? <Pause className="size-3" /> : <Play className="size-3" />}
              </button>
            </div>
          )}
          <ThemeToggle compact />
          <NotificationsMenu />
          <button
            type="button"
            onClick={() => navigate(workspace ? `/app/w/${workspace.id}/tasks` : '/app/tasks', { state: { quickAddTask: true } })}
            className="hidden h-10 items-center gap-1.5 rounded-[10px] bg-brand-600 px-4 text-[13px] font-semibold text-white transition hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ms-1 lg:inline-flex"
          >
            <Plus className="size-4" /> {t('topbar.quickAdd')}
          </button>
          <div className="ms-1"><UserMenu /></div>
        </div>
      </div>
    </header>
  );
}
