import { Link } from 'react-router-dom';
import { Menu, Pause, Play, Timer } from 'lucide-react';
import IconButton from '../ui/IconButton';
import GlobalSearch from './GlobalSearch';
import NotificationsMenu from './NotificationsMenu';
import UserMenu from './UserMenu';
import ThemeToggle from './ThemeToggle';
import { useT } from '../../contexts/LanguageContext';
import { useFocus } from '../../contexts/FocusContext';
import { cn } from '../../utils/cn';

function fmtMini(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function Topbar({ onOpenMenu }) {
  const { t } = useT();
  const { running, secondsLeft, durationSec, phase, toggleRunning } = useFocus();
  const showMiniTimer = running || (secondsLeft > 0 && secondsLeft < durationSec);

  return (
    <header className="sticky top-0 z-30 border-b border-ink-200/70 bg-ink-50/80 backdrop-blur-xl dark:border-ink-800 dark:bg-ink-950/80">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <IconButton icon={Menu} label={t('topbar.openMenu')} onClick={onOpenMenu} className="lg:hidden" />
        <div className="min-w-0 flex-1">
          <GlobalSearch />
        </div>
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
          <ThemeToggle />
          <NotificationsMenu />
          <div className="mx-1 hidden h-6 w-px bg-ink-200 sm:block dark:bg-ink-800" />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
