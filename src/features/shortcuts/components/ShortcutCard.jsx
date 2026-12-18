import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Pencil, Trash2, Globe, AppWindow, Bell } from 'lucide-react';
import { getAccent } from '../../../lib/constants';
import { getWorkspace } from '../../../data/sampleData';
import { APP_ICONS_MAP } from './IconPicker';
import BrandAppIcon from './BrandAppIcon';
import { getEmbedUrlCompat } from '../../../services/appCompatibility.service';
import { integrationIdForApp } from '../../../services/integrations.service';
import { useIntegrations } from '../../../contexts/IntegrationsContext';
import { useT } from '../../../contexts/LanguageContext';
import AppNotificationsPanel from './AppNotificationsPanel';
import { cn } from '../../../utils/cn';

/** Only web links, mail and registered safe app protocols may open. */
export function isSafeUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const lower = url.trim().toLowerCase();
  return (
    !lower.startsWith('javascript:') &&
    !lower.startsWith('data:') &&
    !lower.startsWith('vbscript:') &&
    !lower.startsWith('file:')
  );
}

/** Describes the kind of link so users know what will happen on click. */
export function linkKind(url) {
  if (!url) return 'Website';
  if (url.startsWith('https://') || url.startsWith('http://')) return 'Website';
  if (url.startsWith('mailto:')) return 'Email';
  if (url.startsWith('vscode://')) return 'VS Code';
  if (url.startsWith('slack://')) return 'Slack';
  if (url.startsWith('teams://')) return 'Teams';
  if (url.startsWith('spotify://')) return 'Spotify';
  return 'Desktop App';
}

/** Formats URL for clean presentation (e.g. extracts hostname). */
export function displayDomain(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Checks if a URL can be embedded inside an in-app iframe.
 */
export function getEmbedUrl(url) {
  return getEmbedUrlCompat(url);
}

/**
 * Opens the application in a sleek, borderless floating companion popup window.
 */
export function openMiniWindow(url, title = 'Application') {
  if (!isSafeUrl(url)) return null;
  const width = Math.min(680, window.screen.availWidth - 40);
  const height = Math.min(840, window.screen.availHeight - 60);
  const left = Math.max(0, window.screen.availWidth - width - 30);
  const top = Math.max(0, Math.floor((window.screen.availHeight - height) / 2));
  const features = `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`;
  const sanitizedTitle = `MultiSpace_${(title || 'app').replace(/[^a-zA-Z0-9]/g, '_')}`;
  return window.open(url, sanitizedTitle, features);
}

/**
 * Application card with direct actions for Mini-Window, Full Tab, Edit, and Delete.
 */
export default function ShortcutCard({
  shortcut,
  showSpace = false,
  readOnly = false,
  workspaceName = '',
  onOpenViewer = null,
  onEdit = null,
  onDelete = null,
}) {
  const Icon = APP_ICONS_MAP[shortcut.icon] || Globe;
  const accent = getAccent(shortcut.color);
  const sampleSpace = getWorkspace(shortcut.workspace_id);
  const spaceLabel = workspaceName || sampleSpace?.name || '';
  const urlSafe = isSafeUrl(shortcut.url);

  const { accounts, unreadByApp } = useIntegrations();
  const { lang, t } = useT();
  const appId = integrationIdForApp(shortcut);
  const account = appId ? accounts[appId] : null;
  const connected = account?.connection_status === 'active';
  const unreadCount = appId ? unreadByApp[appId] || 0 : 0;
  const [notifsOpen, setNotifsOpen] = useState(false);
  const bellRef = useRef(null);

  useEffect(() => {
    if (!notifsOpen) return undefined;
    const handleOutside = (e) => {
      if (bellRef.current && !bellRef.current.contains(e.target)) {
        setNotifsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifsOpen]);

  const connectedLabel = !readOnly && connected ? account.account_name || account.account_email : null;
  const needsReconnect = !readOnly && account && !connected;


  function handleCardClick() {
    if (readOnly) return;
    if (onOpenViewer) {
      onOpenViewer(shortcut);
    } else {
      openMiniWindow(shortcut.url, shortcut.name);
    }
  }

  function handleLaunchMini(e) {
    e.stopPropagation();
    openMiniWindow(shortcut.url, shortcut.name);
  }

  function handleOpenFull(e) {
    e.stopPropagation();
    if (!urlSafe) return;
    window.open(shortcut.url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div
      onClick={readOnly ? undefined : handleCardClick}
      role={readOnly ? undefined : 'button'}
      tabIndex={readOnly ? undefined : 0}
      onKeyDown={!readOnly ? (e) => e.key === 'Enter' && handleCardClick() : undefined}
      className={cn(
        'group relative flex flex-col justify-between rounded-xl border border-ink-200 bg-white p-4 text-start dark:border-ink-800 dark:bg-ink-900',
        !readOnly && 'ms-lift ms-glow cursor-pointer hover:border-brand-200 dark:hover:border-brand-500/50',
        notifsOpen && 'z-40',
      )}
    >

      {/* Top Header Row */}
      <div className="relative flex items-center justify-between gap-3 w-full">
        {/* App Icon */}
        <span
          className={cn(
            'grid size-11 shrink-0 place-items-center rounded-lg bg-ink-100/70 p-2.5 dark:bg-ink-800',
          )}
        >
          <BrandAppIcon
            url={shortcut.url}
            name={shortcut.name}
            iconKey={shortcut.icon}
            fallbackIcon={Icon}
            className="size-6"
          />
        </span>

        {/* Action Controls */}
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {/* Notifications Bell */}
          {!readOnly && <div className="relative" ref={bellRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setNotifsOpen((v) => !v);
              }}
              title="التنبيهات"
              aria-label={t('ui.app_notifications')}
              className={cn(
                'relative rounded-lg p-1.5 transition',
                unreadCount > 0
                  ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                  : 'text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200'
              )}
            >
              <Bell className="size-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -end-1 flex size-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white shadow-sm">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {/* Real notifications for this app */}
            {notifsOpen && (
              <div
                className="absolute end-0 bottom-full z-50 mb-2 w-72 overflow-hidden rounded-2xl border border-ink-200/90 bg-white shadow-2xl dark:border-ink-700 dark:bg-ink-900 animate-pop-in"
                onClick={(e) => e.stopPropagation()}
              >
                <AppNotificationsPanel appId={appId} appName={shortcut.name} connected={connected} compact />
              </div>
            )}
          </div>}

          {/* Quick Launch Mini Window */}
          {!readOnly && (
            <button
              type="button"
              onClick={handleLaunchMini}
              title={t('ui.pop_out_to_a_separate_browser_window')}
              aria-label={t('ui.pop_out_to_a_separate_window')}
              className="rounded-lg p-1.5 text-brand-600 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950/40 transition"
            >
              <AppWindow className="size-4" />
            </button>
          )}

          {/* Open Full Tab */}
          {!readOnly && (
            <button
              type="button"
              onClick={handleOpenFull}
              title={t('ui.open_in_new_browser_tab')}
              aria-label={t('ui.launch_application')}
              className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200 transition"
            >
              <ExternalLink className="size-3.5" />
            </button>
          )}

          {!readOnly && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(shortcut)}
              title={t('ui.edit_application')}
              aria-label={t('ui.edit_application')}
              className="rounded-lg p-1.5 text-ink-400 opacity-60 hover:bg-ink-100 hover:text-ink-700 hover:opacity-100 dark:hover:bg-ink-800 dark:hover:text-ink-200 transition"
            >
              <Pencil className="size-3.5" />
            </button>
          )}

          {!readOnly && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(shortcut)}
              title={t('ui.remove_application')}
              aria-label={t('ui.remove_application')}
              className="rounded-lg p-1.5 text-ink-400 opacity-60 hover:bg-rose-50 hover:text-rose-600 hover:opacity-100 dark:hover:bg-rose-950/30 dark:hover:text-rose-400 transition"
            >
              <Trash2 className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* App Details Row */}
      <div className="relative mt-4 w-full min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <p className="truncate text-lg font-semibold tracking-tight text-ink-900 group-hover:text-brand-700 dark:text-white dark:group-hover:text-brand-300 transition-colors">
            {shortcut.name}
          </p>
          {connectedLabel && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#e8f5ef] px-2 py-0.5 text-[10px] font-medium text-[#247761] transition-colors duration-300 dark:bg-mint-500/15 dark:text-mint-300">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="max-w-[9rem] truncate">{connectedLabel}</span>
            </span>
          )}
          {needsReconnect && (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {t('ui.reconnect')}
            </span>
          )}
          {readOnly && (
            <span className="inline-flex items-center rounded-full bg-ink-100 px-2 py-0.5 text-[10px] font-medium text-ink-600 dark:bg-ink-800 dark:text-ink-300">
              {lang === 'ar' ? 'عرض فقط' : 'View only'}
            </span>
          )}
        </div>

        <p className="mt-0.5 truncate font-mono text-[11px] text-ink-500 dark:text-ink-400" dir="ltr">
          {displayDomain(shortcut.url)}
        </p>

        {/* Footer Badges */}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-ink-100 pt-3 text-xs dark:border-ink-800">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-[11px]',
              accent.soft,
              accent.text,
            )}
          >
            {(() => { const kind = linkKind(shortcut.url); return kind === 'Website' ? t('apps.kind.website') : kind === 'Email' ? t('apps.kind.email') : kind; })()}
          </span>

          {showSpace && spaceLabel && (
            <span className="truncate text-[11px] text-ink-400 font-medium">
              {spaceLabel}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Small one-line version of the app card for the Dashboard row: icon and name,
 * with the same actions (open, mini window, new tab, notifications).
 */
export function ShortcutChip({ shortcut, onOpenViewer = null }) {
  const Icon = APP_ICONS_MAP[shortcut.icon] || Globe;
  const { accounts, unreadByApp } = useIntegrations();
  const { t } = useT();
  const appId = integrationIdForApp(shortcut);
  const account = appId ? accounts[appId] : null;
  const connected = account?.connection_status === 'active';
  const unreadCount = appId ? unreadByApp[appId] || 0 : 0;
  const [panelAt, setPanelAt] = useState(null);
  const bellRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!panelAt) return undefined;
    const close = (e) => {
      if (bellRef.current?.contains(e.target) || panelRef.current?.contains(e.target)) return;
      setPanelAt(null);
    };
    const onKey = (e) => e.key === 'Escape' && setPanelAt(null);
    const onMove = () => setPanelAt(null);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [panelAt]);

  const open = () => (onOpenViewer ? onOpenViewer(shortcut) : openMiniWindow(shortcut.url, shortcut.name));
  const toggleBell = (e) => {
    e.stopPropagation();
    if (panelAt) return setPanelAt(null);
    const r = bellRef.current.getBoundingClientRect();
    const width = 288;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8);
    setPanelAt({ left, bottom: window.innerHeight - r.top + 8, width });
  };
  const iconBtn = 'grid size-6 place-items-center rounded-md text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200';

  return (
    <div className="flex h-14 min-w-0 items-center gap-1 rounded-xl border border-ink-200 bg-white ps-2 pe-2 dark:border-ink-800 dark:bg-ink-900">
      <button
        type="button"
        onClick={open}
        title={shortcut.name}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 pe-1 text-start focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        <span className="relative grid size-10 shrink-0 place-items-center rounded-lg bg-ink-100/70 p-2 dark:bg-ink-800">
          <BrandAppIcon url={shortcut.url} name={shortcut.name} iconKey={shortcut.icon} fallbackIcon={Icon} className="size-5" />
          {connected && <span className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-ink-900" title={account.account_name || account.account_email || ''} />}
        </span>
        <span className="min-w-0 truncate text-sm font-semibold text-ink-800 dark:text-ink-100">{shortcut.name}</span>
      </button>
      <span className="flex items-center">
        <button
          ref={bellRef}
          type="button"
          onClick={toggleBell}
          aria-label={t('ui.app_notifications')}
          title={t('ui.app_notifications')}
          className={cn(iconBtn, 'relative text-amber-500', unreadCount === 0 && !panelAt && 'hidden')}
        >
          <Bell className="size-3.5" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -end-1 grid min-w-3.5 place-items-center rounded-full bg-rose-500 px-0.5 text-[9px] font-bold leading-3.5 text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>
          )}
        </button>
      </span>
      {panelAt && createPortal(
        <div
          ref={panelRef}
          className="fixed z-[80] overflow-hidden rounded-2xl border border-ink-200/90 bg-white shadow-2xl dark:border-ink-700 dark:bg-ink-900 animate-pop-in"
          style={{ left: panelAt.left, bottom: panelAt.bottom, width: panelAt.width }}
        >
          <AppNotificationsPanel appId={appId} appName={shortcut.name} connected={connected} compact />
        </div>,
        document.body,
      )}
    </div>
  );
}
