import { useState, useEffect, useRef } from 'react';
import {
  ExternalLink,
  Pencil,
  Trash2,
  Globe,
  AppWindow,
  Bell,
} from 'lucide-react';
import { getAccent } from '../../../lib/constants';
import { getWorkspace } from '../../../data/sampleData';
import { APP_ICONS_MAP } from './IconPicker';
import BrandAppIcon from './BrandAppIcon';
import { getEmbedUrlCompat } from '../../../services/appCompatibility.service';
import { integrationIdForApp } from '../../../services/integrations.service';
import { useIntegrations } from '../../../contexts/IntegrationsContext';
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

  const connectedLabel = connected ? account.account_name || account.account_email : null;
  const needsReconnect = account && !connected;


  function handleCardClick() {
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
      onClick={handleCardClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && handleCardClick()}
      className={cn(
        'group relative flex flex-col justify-between rounded-3xl border border-ink-200/80 bg-white p-5 text-start shadow-soft transition-all duration-200 hover:-translate-y-1 hover:border-brand-300 hover:shadow-lift cursor-pointer dark:border-ink-800 dark:bg-ink-900 dark:hover:border-brand-500/50',
        notifsOpen && 'z-40',
      )}
    >
      {/* Background Accent Glow (clipped inside its own rounded layer so popovers never clip) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div
          className={cn(
            'absolute -end-8 -top-8 size-28 rounded-full blur-2xl opacity-50 transition-opacity group-hover:opacity-90',
            accent.soft,
          )}
        />
      </div>

      {/* Top Header Row */}
      <div className="relative flex items-center justify-between gap-3 w-full">
        {/* App Icon */}
        <span
          className={cn(
            'grid size-12 shrink-0 place-items-center rounded-2xl bg-white shadow-soft ring-1 ring-ink-100 p-2.5 transition-transform group-hover:scale-105 dark:bg-ink-800 dark:ring-ink-700/60',
          )}
        >
          <BrandAppIcon
            url={shortcut.url}
            name={shortcut.name}
            iconKey={shortcut.icon}
            fallbackIcon={Icon}
            className="size-7"
          />
        </span>

        {/* Action Controls */}
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          {/* Notifications Bell */}
          <div className="relative" ref={bellRef}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setNotifsOpen((v) => !v);
              }}
              title="التنبيهات"
              aria-label="App Notifications"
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
          </div>

          {/* Quick Launch Mini Window */}
          <button
            type="button"
            onClick={handleLaunchMini}
            title="Pop out to a separate browser window"
            aria-label="Pop out to a separate window"
            className="rounded-lg p-1.5 text-brand-600 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950/40 transition"
          >
            <AppWindow className="size-4" />
          </button>

          {/* Open Full Tab */}
          <button
            type="button"
            onClick={handleOpenFull}
            title="Open in new browser tab"
            aria-label="Launch application"
            className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200 transition"
          >
            <ExternalLink className="size-3.5" />
          </button>

          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(shortcut)}
              title="Edit application"
              aria-label="Edit application"
              className="rounded-lg p-1.5 text-ink-400 opacity-60 hover:bg-ink-100 hover:text-ink-700 hover:opacity-100 dark:hover:bg-ink-800 dark:hover:text-ink-200 transition"
            >
              <Pencil className="size-3.5" />
            </button>
          )}

          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(shortcut)}
              title="Remove application"
              aria-label="Remove application"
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
          <p className="truncate font-bold text-sm text-ink-900 group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-300 transition-colors">
            {shortcut.name}
          </p>
          {connectedLabel && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span className="max-w-[9rem] truncate">{connectedLabel}</span>
            </span>
          )}
          {needsReconnect && (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Reconnect
            </span>
          )}
        </div>

        <p className="mt-0.5 truncate font-mono text-[11px] text-ink-500 dark:text-ink-400" dir="ltr">
          {displayDomain(shortcut.url)}
        </p>

        {/* Footer Badges */}
        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium text-[11px]',
              accent.soft,
              accent.text,
            )}
          >
            {linkKind(shortcut.url)}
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
