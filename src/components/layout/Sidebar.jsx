import { useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { Logo } from './Logo';
import { Plus, HardDrive } from 'lucide-react';
import { MAIN_NAV, SECONDARY_NAV } from '../../lib/navigation';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { useChatNotifications } from '../../contexts/ChatNotificationsContext';
import { getAccent, STORAGE_QUOTA_BYTES } from '../../lib/constants';
import { formatBytes } from '../../utils/format';
import { useT } from '../../contexts/LanguageContext';
import ProgressBar from '../ui/ProgressBar';
import SpaceModal from '../../features/workspaces/components/SpaceModal';
import { cn } from '../../utils/cn';

/*
 * Smooth collapse: nothing moves sideways. Every icon sits in the same column in both states
 * (12px container padding + 15px item padding puts an 18px icon in the middle of the 72px rail),
 * and text only fades out while the rail narrows and clips it.
 */
const ITEM = 'flex items-center gap-3 overflow-hidden rounded-xl px-[15px] py-2 text-sm font-medium';

function navClass({ isActive }) {
  return cn(
    'group transition-colors duration-150',
    ITEM,
    isActive
      ? 'bg-gradient-to-r from-brand-500 to-brand-600 text-white shadow-glow'
      : 'text-ink-600 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white',
  );
}

/**
 * Sidebar content. Used by the fixed desktop sidebar and the mobile drawer.
 * `collapsed` (desktop only) leaves the icons; names appear as tooltips.
 */
export default function Sidebar({ onNavigate, collapsed = false }) {
  const { workspaces, getUsageFor, createSpace } = useWorkspaces();
  const { unreadCount, contactNotificationCount } = useChatNotifications();
  const { t } = useT();
  const [createOpen, setCreateOpen] = useState(false);

  const usedBytes = (workspaces || []).reduce((sum, w) => {
    const u = getUsageFor ? getUsageFor(w.id) : { files_bytes: 0, vault_bytes: 0 };
    return sum + (u.files_bytes || 0) + (u.vault_bytes || 0);
  }, 0);
  const pct = (usedBytes / STORAGE_QUOTA_BYTES) * 100;

  const handleCreateSpace = async (data) => createSpace(data);

  // Text that fades with the rail (a short delay on the way back so it appears once there is room).
  const fade = cn(
    'whitespace-nowrap transition-opacity duration-200',
    collapsed ? 'pointer-events-none opacity-0' : 'opacity-100 delay-100',
  );
  const tip = (text) => (collapsed ? { title: text, 'aria-label': text } : {});

  return (
    // The scrollbar is hidden (wheel/touch/keyboard still scroll): a visible bar would eat into
    // the 72px rail and push the icon column off-center.
    <div className="flex h-full flex-col gap-6 overflow-y-auto overflow-x-hidden px-3 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <Logo compact={collapsed} tight />

      <nav aria-label={t('nav.dashboard')} className="space-y-1">
        {MAIN_NAV.map(({ to, key, label, icon: Icon, end }) => {
          const isChat = key === 'nav.chat';
          const isContacts = key === 'nav.contacts';
          const notificationCount = isChat ? unreadCount : isContacts ? contactNotificationCount : 0;
          return (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={navClass}
              onClick={onNavigate}
              {...tip(t(key) || label)}
              aria-label={notificationCount > 0
                ? t(isChat ? 'nav.chat.unreadCount' : 'nav.contacts.unreadCount', { count: notificationCount })
                : undefined}
            >
              <span className="relative grid size-[18px] shrink-0 place-items-center">
                <Icon className="size-[18px]" />
                {notificationCount > 0 && (
                  <span className="absolute -end-2 -top-1 z-10 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] leading-none font-bold text-white shadow-sm" aria-hidden="true">
                    {notificationCount > 99 ? '99+' : notificationCount}
                  </span>
                )}
              </span>
              <span className={fade}>{t(key) || label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div>
        {/* Header: "SPACES  +" fades out; a lone "+" in the icon column fades in. */}
        <div className="relative mb-2 h-7">
          <div className={cn('absolute inset-0 flex items-center justify-between ps-[15px] pe-1', fade)}>
            <p className="text-xs font-bold tracking-wider text-ink-400 uppercase">{t('nav.section.spaces')}</p>
            <button
              type="button"
              tabIndex={collapsed ? -1 : 0}
              onClick={() => setCreateOpen(true)}
              className="rounded-md p-1 text-ink-400 transition hover:bg-ink-100 hover:text-brand-600 dark:hover:bg-ink-800"
              aria-label={t('nav.spaces.create')}
              title={t('nav.spaces.create')}
            >
              <Plus className="size-4" />
            </button>
          </div>
          <button
            type="button"
            tabIndex={collapsed ? 0 : -1}
            onClick={() => setCreateOpen(true)}
            className={cn(
              'absolute start-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-400 transition hover:bg-ink-100 hover:text-brand-600 dark:hover:bg-ink-800',
              'transition-opacity duration-200',
              collapsed ? 'opacity-100 delay-100' : 'pointer-events-none opacity-0',
            )}
            aria-label={t('nav.spaces.create')}
            title={t('nav.spaces.create')}
          >
            <Plus className="size-4" />
          </button>
        </div>

        <nav aria-label={t('nav.section.spaces')} className="space-y-0.5">
          {workspaces.length === 0 ? (
            <p className={cn('px-[15px] py-2 text-xs text-ink-400', fade)}>{t('nav.spaces.empty')}</p>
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
                  {...tip(w.name)}
                  className={({ isActive }) =>
                    cn(
                      ITEM,
                      'transition-colors duration-150',
                      isSuspended && 'opacity-60 italic',
                      isActive
                        ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-200 ring-inset dark:bg-brand-500/15 dark:text-brand-200 dark:ring-brand-500/30'
                        : 'text-ink-600 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white',
                    )
                  }
                >
                  {/* Same 18px box as the nav icons keeps the dot in the icon column. */}
                  <span className="grid size-[18px] shrink-0 place-items-center">
                    <span
                      className={cn(
                        'size-2.5 rounded-full ring-4',
                        isSuspended ? 'bg-amber-400 ring-amber-200' : cn(accent.solid, accent.ring),
                      )}
                    />
                  </span>
                  <span className={cn('min-w-0 flex-1 truncate', fade)}>{w.name}</span>
                  {isSuspended ? (
                    <span className={cn('rounded bg-amber-500/10 px-1 text-[9px] font-mono font-bold text-amber-600 not-italic dark:text-amber-400', fade)}>
                      SUSP
                    </span>
                  ) : (
                    <span className={cn('text-xs text-ink-400', fade)}>{u.todo + u.in_progress}</span>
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
            <NavLink key={to} to={to} className={navClass} onClick={onNavigate} {...tip(t(key) || label)}>
              <Icon className="size-[18px] shrink-0" />
              <span className={fade}>{t(key) || label}</span>
            </NavLink>
          ))}
        </nav>
        <Link
          to="/app/resources"
          onClick={onNavigate}
          {...tip(`${t('nav.storage')}: ${formatBytes(usedBytes)} / ${formatBytes(STORAGE_QUOTA_BYTES)}`)}
          className="block overflow-hidden rounded-2xl bg-gradient-to-br from-brand-50 via-lavender-50 to-sky-50 p-4 ring-1 ring-brand-100 transition hover:ring-brand-200 dark:from-brand-500/10 dark:via-lavender-500/5 dark:to-sky-500/10 dark:ring-brand-500/20"
        >
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
            <HardDrive className="size-4 shrink-0 text-brand-600 dark:text-brand-300" />
            <span className={fade}>{t('nav.storage')}</span>
          </div>
          <div className={fade}>
            <ProgressBar value={pct} size="sm" label={t('nav.storage')} />
            <p className="mt-2 text-xs text-ink-500 dark:text-ink-400" dir="ltr">
              {formatBytes(usedBytes)} of {formatBytes(STORAGE_QUOTA_BYTES)} used
            </p>
          </div>
        </Link>
      </div>

      {createOpen && (
        <SpaceModal open={createOpen} onClose={() => setCreateOpen(false)} onSave={handleCreateSpace} />
      )}
    </div>
  );
}
