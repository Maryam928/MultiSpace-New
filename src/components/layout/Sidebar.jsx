import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Logo } from './Logo';
import useActiveSpaceMark from './useActiveSpaceMark';
import { ChevronDown, ChevronsLeft, EyeOff, Plus } from 'lucide-react';
import { Brain, DotsThree, CaretDown } from '@phosphor-icons/react';
import { MAIN_NAV, SECONDARY_NAV } from '../../lib/navigation';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { useChatNotifications } from '../../contexts/ChatNotificationsContext';
import { useT } from '../../contexts/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import { getAccent } from '../../lib/constants';
import { personalTaskView } from '../../lib/taskAssignees';
import SpaceModal from '../../features/workspaces/components/SpaceModal';
import { cn } from '../../utils/cn';

/*
 * Sidebar: logo · WORKSPACE links (Spaces has its own "+" and the list of spaces under it)
 * · TOOLS & PREFERENCES links (with a MIA shortcut). The account lives in the top bar.
 * Collapse keeps every icon in the same column; text only fades.
 */
const ITEM = 'nav-item relative flex h-9 items-center gap-3 rounded-lg px-[11px] text-[13.5px] font-medium';
const SECTION_LABEL = 'px-[11px] text-[11px] font-semibold text-ink-500 dark:text-ink-400';
const ACTIVE = 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200';
const IDLE = 'text-ink-800 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white';

function navClass({ isActive }) {
  return cn('group transition-colors duration-150', ITEM, isActive ? ACTIVE : IDLE);
}

/**
 * Sidebar content. Used by the fixed desktop sidebar and the mobile drawer.
 * `collapsed` (desktop only) leaves the icons; names appear as tooltips.
 */
export default function Sidebar({ onNavigate, collapsed = false, onToggleCollapse, toggleLabel }) {
  const { workspaces, tasks, createSpace } = useWorkspaces();
  const { user } = useAuth();
  const { unreadCount, contactNotificationCount } = useChatNotifications();
  const { t, lang } = useT();
  const location = useLocation();
  const [createOpen, setCreateOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(() => { try { return localStorage.getItem('ms-nav-more') === '1'; } catch { return false; } });
  const activeMark = useActiveSpaceMark();
  // The list of spaces under "Spaces" starts hidden; the chevron shows/hides it (remembered).
  const [spacesOpen, setSpacesOpen] = useState(() => {
    try { return localStorage.getItem('ms-sidebar-spaces-open') === '1'; } catch { return false; }
  });
  const toggleSpaces = () => setSpacesOpen((v) => {
    try { localStorage.setItem('ms-sidebar-spaces-open', v ? '0' : '1'); } catch { /* storage unavailable */ }
    return !v;
  });

  const fade = cn(
    'whitespace-nowrap transition-opacity duration-200',
    collapsed ? 'pointer-events-none opacity-0' : 'opacity-100 delay-100',
  );
  const tip = (text) => (collapsed ? { title: text, 'aria-label': text } : {});

  // The MIA shortcut opens /app/mia, where the person picks the space MIA works in.
  const miaActive = location.pathname === '/app/mia' || /^\/app\/w\/[^/]+\/mia/.test(location.pathname);

  const renderNavItem = ({ to, key, label, icon: Icon, end }) => {
    const isChat = key === 'nav.chat';
    const isContacts = key === 'nav.contacts';
    // Contacts now live inside the Chat page, so Chat shows both counts.
    const notificationCount = isChat ? unreadCount + contactNotificationCount : isContacts ? contactNotificationCount : 0;
    const countLabel = notificationCount > 99 ? '99+' : notificationCount;
    return (
      <NavLink
        key={to}
        to={to}
        end={end}
        className={({ isActive }) => navClass({ isActive: isActive || (isChat && location.pathname.startsWith('/app/contacts')) })}
        onClick={onNavigate}
        {...tip(t(key) || label)}
        aria-label={notificationCount > 0
          ? t(isChat ? 'nav.chat.notificationCount' : 'nav.contacts.unreadCount', { count: notificationCount })
          : undefined}
      >
        <span className="relative grid size-5 shrink-0 place-items-center">
          <Icon className="ms-nav-icon size-5" weight="regular" aria-hidden="true" />
          {notificationCount > 0 && collapsed && (
            <span className="ms-badge absolute -end-2 -top-1 z-10 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-600 px-1 text-[9px] leading-none font-bold text-on-brand" aria-hidden="true">
              {countLabel}
            </span>
          )}
        </span>
        <span className={cn('min-w-0 flex-1 truncate', fade)}>{t(key) || label}</span>
        {notificationCount > 0 && !collapsed && (
          <span className="ms-badge grid h-5 min-w-5 place-items-center rounded-md bg-brand-50 px-1.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200" aria-hidden="true">
            {countLabel}
          </span>
        )}
      </NavLink>
    );
  };

  const renderSpaceLink = (w) => {
    const assignedOpenCount = tasks
      .filter((task) => String(task.workspace_id) === String(w.id))
      .map((task) => personalTaskView(task, user?.id))
      .filter((task) => task && (task.status === 'todo' || task.status === 'in_progress')).length;
    const accent = getAccent(w.color);
    return (
      <li key={w.id}>
        <NavLink
          to={`/app/w/${w.id}`}
          onClick={onNavigate}
          className={({ isActive }) => cn(
            'flex h-8 items-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors',
            w.is_suspended && 'italic opacity-60',
            isActive ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200' : 'text-ink-700 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800',
          )}
        >
          <span className={cn('size-2 shrink-0 rounded-full', w.is_suspended ? 'bg-amber-400' : accent.solid)} />
          <span className="min-w-0 flex-1 truncate">{w.name}</span>
          {w.is_isolated && <EyeOff className="size-3 shrink-0 text-ink-400" aria-label={t('spacePrefs.isolatedBadge')} />}
          <span className="text-[11px] text-ink-400">{assignedOpenCount}</span>
        </NavLink>
      </li>
    );
  };

  // Grouped by role (a suspended Space is read-only for a while but keeps its group).
  const ownedSpaces = workspaces.filter((w) => w.my_role !== 'editor' && w.my_role !== 'viewer');
  const editorSpaces = workspaces.filter((w) => w.my_role === 'editor');
  const viewerSpaces = workspaces.filter((w) => w.my_role === 'viewer');

  const renderSpacesItem = (item) => (
    <div key={item.to}>
      <div className="relative">
        {renderNavItem(item)}
        <div className={cn('absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5', fade)}>
          <button
            type="button"
            tabIndex={collapsed ? -1 : 0}
            onClick={() => setCreateOpen(true)}
            className="grid size-6 place-items-center rounded-md text-ink-500 transition hover:bg-white hover:text-brand-600 dark:hover:bg-ink-800"
            aria-label={t('nav.spaces.create')}
            title={t('nav.spaces.create')}
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            tabIndex={collapsed ? -1 : 0}
            onClick={toggleSpaces}
            aria-expanded={spacesOpen}
            aria-controls="sidebar-space-list"
            className="grid size-6 place-items-center rounded-md text-ink-500 transition hover:bg-white hover:text-brand-600 dark:hover:bg-ink-800"
            aria-label={t('nav.section.spaces')}
            title={t('nav.section.spaces')}
          >
            <ChevronDown className={cn('size-4 transition-transform duration-200', spacesOpen ? 'rotate-180' : '')} />
          </button>
        </div>
      </div>
      {!collapsed && spacesOpen && workspaces.length > 0 && (
        <ul id="sidebar-space-list" className={cn('mt-1 ms-[20px] space-y-0.5 border-s border-ink-200 ps-2 dark:border-ink-800', fade)} aria-label={t('nav.section.spaces')}>
          {ownedSpaces.map(renderSpaceLink)}
          {editorSpaces.length > 0 && (
            <li className="mt-2 border-t border-ink-200 px-2 pt-2 dark:border-ink-800">
              <span className="text-[11px] font-semibold text-ink-400 dark:text-ink-500">
                {t('nav.spaces.editorGroup')}
              </span>
            </li>
          )}
          {editorSpaces.map(renderSpaceLink)}
          {viewerSpaces.length > 0 && (
            <li className="mt-2 border-t border-ink-200 px-2 pt-2 dark:border-ink-800">
              <span className="text-[11px] font-semibold text-ink-400 dark:text-ink-500">
                {t('nav.spaces.viewerGroup')}
              </span>
            </li>
          )}
          {viewerSpaces.map(renderSpaceLink)}
        </ul>
      )}
    </div>
  );

  const workspaceNav = MAIN_NAV.filter((item) => !item.hidden && !item.more && item.group !== 'tools');
  const toolsNav = MAIN_NAV.filter((item) => !item.hidden && !item.more && item.group === 'tools');
  // Less-used pages sit under "More" so the menu stays short; it opens by itself on one of them.
  const moreNav = MAIN_NAV.filter((item) => !item.hidden && item.more);
  const onMorePage = moreNav.some((item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`));
  const moreShown = moreOpen || onMorePage;
  const moreLabel = lang === 'ar' ? 'المزيد' : 'More';

  return (
    // The scrollbar is hidden (wheel/touch/keyboard still scroll) so the icon column stays centred.
    <div className="flex h-full flex-col overflow-y-auto overflow-x-hidden px-4 pt-5 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <Logo compact={collapsed} tight active={activeMark} />

      <p className={cn(SECTION_LABEL, 'mt-7 mb-2', fade)}>{t('nav.section.workspace')}</p>
      <nav aria-label={t('nav.section.workspace')} className="space-y-1">
        {workspaceNav.map((item) => (item.to === '/app/spaces' ? renderSpacesItem(item) : renderNavItem(item)))}
      </nav>

      <p className={cn(SECTION_LABEL, 'mt-7 mb-2', fade)}>{t('nav.section.tools')}</p>
      <nav aria-label={t('nav.section.tools')} className="space-y-1">
        <NavLink
          to="/app/mia"
          onClick={onNavigate}
          className={cn('group transition-colors duration-150', ITEM, miaActive ? ACTIVE : IDLE)}
          aria-current={miaActive ? 'page' : undefined}
          {...tip(t('nav.mia'))}
        >
          <Brain className="ms-nav-icon size-5 shrink-0" weight="regular" aria-hidden="true" />
          <span className={cn('min-w-0 flex-1 truncate', fade)}>{t('nav.mia')}</span>
        </NavLink>
        {toolsNav.map(renderNavItem)}
        <button
          type="button"
          onClick={() => setMoreOpen((open) => { try { localStorage.setItem('ms-nav-more', open ? '0' : '1'); } catch { /* ignore */ } return !open; })}
          aria-expanded={moreShown}
          disabled={onMorePage}
          className={cn('w-full transition-colors duration-150 disabled:cursor-default', ITEM, IDLE)}
          {...tip(moreLabel)}
        >
          <DotsThree className="ms-nav-icon size-5 shrink-0" weight="regular" aria-hidden="true" />
          <span className={cn('min-w-0 flex-1 truncate text-start', fade)}>{moreLabel}</span>
          {!onMorePage && <CaretDown className={cn('size-3.5 shrink-0 transition-transform', moreShown && 'rotate-180', fade)} aria-hidden="true" />}
        </button>
        {moreShown && moreNav.map(renderNavItem)}
        {SECONDARY_NAV.map(renderNavItem)}
      </nav>

      {/* Collapse toggle: a quiet row at the bottom, styled like the other nav items. */}
      {onToggleCollapse && (
        <div className="mt-auto border-t border-ink-200 pt-3 dark:border-ink-800">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            title={toggleLabel}
            className={cn('w-full', ITEM, 'text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-900 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-white')}
          >
            <ChevronsLeft className={cn('size-[18px] shrink-0 transition-transform duration-300', collapsed ? 'rotate-180 rtl:rotate-0' : 'rtl:rotate-180')} strokeWidth={1.75} />
            <span className={cn('min-w-0 flex-1 truncate text-start', fade)}>{toggleLabel}</span>
          </button>
        </div>
      )}

      {createOpen && (
        <SpaceModal open={createOpen} onClose={() => setCreateOpen(false)} onSave={(data) => createSpace(data)} />
      )}
    </div>
  );
}
