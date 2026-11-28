import { useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { Logo } from './Logo';
import { Plus, HardDrive } from 'lucide-react';
import { MAIN_NAV, SECONDARY_NAV } from '../../lib/navigation';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { getAccent, STORAGE_QUOTA_BYTES } from '../../lib/constants';
import { formatBytes } from '../../utils/format';
import { useT } from '../../contexts/LanguageContext';
import ProgressBar from '../ui/ProgressBar';
import SpaceModal from '../../features/workspaces/components/SpaceModal';
import { cn } from '../../utils/cn';

function navClass({ isActive }) {
  return cn(
    'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150',
    isActive
      ? 'bg-gradient-to-r from-brand-500 to-brand-600 text-white shadow-glow'
      : 'text-ink-600 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white',
  );
}

/** Sidebar content. Used by the fixed desktop sidebar and the mobile drawer. */
export default function Sidebar({ onNavigate }) {
  const { workspaces, getUsageFor, createSpace } = useWorkspaces();
  const { t } = useT();
  const [createOpen, setCreateOpen] = useState(false);

  const usedBytes = (workspaces || []).reduce((sum, w) => {
    const u = getUsageFor ? getUsageFor(w.id) : { files_bytes: 0, vault_bytes: 0 };
    return sum + (u.files_bytes || 0) + (u.vault_bytes || 0);
  }, 0);
  const pct = (usedBytes / STORAGE_QUOTA_BYTES) * 100;

  const handleCreateSpace = async (data) => createSpace(data);

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto px-4 py-5">
      <Logo />

      <nav aria-label={t('nav.dashboard')} className="space-y-1">
        {MAIN_NAV.map(({ to, key, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={navClass} onClick={onNavigate}>
            <Icon className="size-[18px] shrink-0" />
            {t(key) || label}
          </NavLink>
        ))}
      </nav>

      <div>
        <div className="mb-2 flex items-center justify-between px-3">
          <p className="text-xs font-bold tracking-wider text-ink-400 uppercase">
            {t('nav.section.spaces')}
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="rounded-md p-1 text-ink-400 transition hover:bg-ink-100 hover:text-brand-600 dark:hover:bg-ink-800"
            aria-label={t('nav.spaces.create')}
            title={t('nav.spaces.create')}
          >
            <Plus className="size-4" />
          </button>
        </div>
        <nav aria-label={t('nav.section.spaces')} className="space-y-0.5">
          {workspaces.length === 0 ? (
            <p className="px-3 py-2 text-xs text-ink-400">{t('nav.spaces.empty')}</p>
          ) : (
            workspaces.map((w) => {
              const u = getUsageFor ? getUsageFor(w.id) : { todo: 0, in_progress: 0 };
              const accent = getAccent(w.color);
              const isSuspended = Boolean(w.is_suspended);
              return (
                <NavLink
                  key={w.id}
                  to={`/app/w/${w.id}`}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-200',
                      isSuspended && 'opacity-60 italic',
                      isActive
                        ? 'border-s-2 border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                        : 'text-ink-600 hover:translate-x-0.5 hover:bg-ink-100 hover:text-ink-900 rtl:hover:-translate-x-0.5 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white',
                    )
                  }
                >
                  <span className={cn('size-2.5 rounded-full ring-4', isSuspended ? 'bg-amber-400 ring-amber-200' : accent.solid, isSuspended ? '' : accent.ring)} />
                  <span className="flex-1 truncate">{w.name}</span>
                  {isSuspended ? (
                    <span className="rounded bg-amber-500/10 px-1 py-0.2 text-[9px] font-mono font-bold text-amber-600 dark:text-amber-400 not-italic">
                      SUSP
                    </span>
                  ) : (
                    <span className="text-xs text-ink-400">{u.todo + u.in_progress}</span>
                  )}
                </NavLink>
              );
            })
          )}
        </nav>
      </div>

      <div className="mt-auto space-y-3">
        <nav aria-label="Secondary" className="space-y-1">
          {SECONDARY_NAV.map(({ to, key, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={navClass} onClick={onNavigate}>
              <Icon className="size-[18px] shrink-0" />
              {t(key) || label}
            </NavLink>
          ))}
        </nav>
        <Link
          to="/app/resources"
          onClick={onNavigate}
          className="block rounded-2xl bg-gradient-to-br from-brand-50 via-lavender-50 to-sky-50 p-4 ring-1 ring-brand-100 transition hover:ring-brand-200 dark:from-brand-500/10 dark:via-lavender-500/5 dark:to-sky-500/10 dark:ring-brand-500/20"
        >
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
            <HardDrive className="size-4 text-brand-600 dark:text-brand-300" />
            {t('nav.storage')}
          </div>
          <ProgressBar value={pct} size="sm" label={t('nav.storage')} />
          <p className="mt-2 text-xs text-ink-500 dark:text-ink-400" dir="ltr">
            {formatBytes(usedBytes)} of {formatBytes(STORAGE_QUOTA_BYTES)} used
          </p>
        </Link>
      </div>

      {createOpen && (
        <SpaceModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onSave={handleCreateSpace}
        />
      )}
    </div>
  );
}
