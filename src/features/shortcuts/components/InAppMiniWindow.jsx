import { useEffect, useState } from 'react';
import { X, Maximize2, Minimize2, ExternalLink, RotateCcw, Lock, Bell, PanelRightClose } from 'lucide-react';
import BrandAppIcon from './BrandAppIcon';
import AppIframeView from './AppIframeView';
import AppNotificationsPanel from './AppNotificationsPanel';
import { ConnectPrompt, RealAppView } from './RealAppViews';
import { isSafeUrl, displayDomain } from './ShortcutCard';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { useIntegrations } from '../../../contexts/IntegrationsContext';
import { integrationIdForApp } from '../../../services/integrations.service';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';

/**
 * The connected app, opened inside MultiSpace.
 *  - Gmail / GitHub / Google Drive: the user's REAL account data (via the app-feed Edge Function).
 *    These sites forbid being shown inside other sites, so an iframe would only show an error.
 *  - Any other site: the live site in an iframe (with a fallback when the site refuses).
 *  - A side panel with the app's real notifications.
 */
export default function InAppMiniWindow({ app, onClose, workspaceName = '' }) {
  const [windowState, setWindowState] = useState('window'); // 'window' | 'minimized' | 'expanded'
  const [refreshKey, setRefreshKey] = useState(0);
  // On phones the panel overlays the app, so start with it closed there.
  const [panelOpen, setPanelOpen] = useState(() => window.innerWidth >= 640);
  const { workspaces } = useWorkspaces();
  const { accounts, feeds, unreadByApp, setupMissing, connect, refreshFeed } = useIntegrations();
  const { lang } = useT();
  const isAr = lang === 'ar';

  const appId = integrationIdForApp(app);
  const account = appId ? accounts[appId] : null;
  const connected = account?.connection_status === 'active';
  const feed = appId ? feeds[appId] : null;
  const unread = appId ? unreadByApp[appId] || 0 : 0;

  // Fetch fresh data whenever the window opens on a connected app.
  useEffect(() => {
    if (appId && connected) refreshFeed(appId);
  }, [appId, connected, refreshFeed]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!app) return null;

  const appName = app.app_name || app.name || 'Application';
  const appUrl = app.app_url || app.url || '';
  const domain = displayDomain(appUrl);
  const resolvedWorkspaceName =
    workspaceName || workspaces.find((w) => w.id === app.workspace_id)?.name || '';

  const handleOpenBrowserTab = () => {
    if (!isSafeUrl(appUrl)) return;
    window.open(appUrl, '_blank', 'noopener,noreferrer');
  };

  const handleReload = () => {
    if (appId && connected) refreshFeed(appId);
    else setRefreshKey((k) => k + 1);
  };

  const iconBtn =
    'rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-200 hover:text-ink-900 dark:hover:bg-ink-700 dark:hover:text-white';

  if (windowState === 'minimized') {
    return (
      <div className="fixed bottom-5 end-5 z-50 animate-pop-in">
        <div className="flex items-center gap-3 rounded-2xl border border-ink-200/90 bg-white/95 px-4 py-2.5 shadow-2xl ring-1 ring-black/5 backdrop-blur-xl dark:border-ink-700/80 dark:bg-ink-900/95 dark:ring-white/10">
          <button type="button" onClick={() => setWindowState('window')} className="flex items-center gap-2">
            <BrandAppIcon url={appUrl} name={appName} iconKey={app.icon} className="size-5" />
            <span className="text-xs font-bold text-ink-900 dark:text-white">{appName}</span>
            {unread > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{unread}</span>
            )}
          </button>
          <div className="ms-1 flex items-center gap-1 border-s border-ink-200 ps-2 dark:border-ink-700">
            <button type="button" onClick={() => setWindowState('window')} className={iconBtn} title={isAr ? 'استعادة' : 'Restore'}>
              <Maximize2 className="size-3.5" />
            </button>
            <button type="button" onClick={onClose} className={iconBtn} title={isAr ? 'إغلاق' : 'Close'}>
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  let body;
  if (!appId) {
    body = (
      <AppIframeView key={refreshKey} app={app} url={appUrl} refreshKey={refreshKey} workspaceName={resolvedWorkspaceName} />
    );
  } else if (!connected) {
    body = (
      <ConnectPrompt
        appId={appId}
        account={account}
        setupMissing={setupMissing}
        error={feed?.error}
        onConnect={() => connect(appId)}
      />
    );
  } else {
    body = <RealAppView appId={appId} account={account} feed={feed} onRefresh={() => refreshFeed(appId)} />;
  }

  return (
    <div
      role="dialog"
      aria-label={appName}
      className={cn(
        'fixed z-50 flex flex-col overflow-hidden rounded-3xl border border-ink-300/80 bg-white/95 shadow-2xl backdrop-blur-2xl transition-all duration-300 dark:border-ink-700/80 dark:bg-ink-900/95',
        windowState === 'expanded'
          ? 'inset-3 sm:inset-6'
          : 'bottom-4 end-4 h-[min(650px,calc(100vh*var(--zoom-fix,1)-2rem))] w-[calc(100vw-2rem)] sm:w-[740px] md:w-[860px]',
      )}
    >
      {/* Titlebar */}
      <div className="flex h-12 shrink-0 select-none items-center justify-between gap-2 border-b border-ink-200/80 bg-ink-50/95 px-4 dark:border-ink-800 dark:bg-ink-900/95">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={onClose} className="size-3 rounded-full bg-rose-500 transition hover:opacity-80" title={isAr ? 'إغلاق' : 'Close'} />
            <button type="button" onClick={() => setWindowState('minimized')} className="size-3 rounded-full bg-amber-400 transition hover:opacity-80" title={isAr ? 'تصغير' : 'Minimize'} />
            <button
              type="button"
              onClick={() => setWindowState(windowState === 'expanded' ? 'window' : 'expanded')}
              className="size-3 rounded-full bg-emerald-500 transition hover:opacity-80"
              title={windowState === 'expanded' ? (isAr ? 'استعادة' : 'Restore') : (isAr ? 'ملء الشاشة' : 'Maximize')}
            />
          </div>
          <div className="flex min-w-0 items-center gap-2 border-s border-ink-200 ps-3 dark:border-ink-700">
            <BrandAppIcon url={appUrl} name={appName} iconKey={app.icon} className="size-4 shrink-0" />
            <span className="max-w-[140px] truncate text-xs font-bold text-ink-900 dark:text-white sm:max-w-[200px]">{appName}</span>
            {connected && (
              <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 sm:inline-flex">
                <span className="size-1.5 rounded-full bg-emerald-500" /> {isAr ? 'متصل' : 'Connected'}
              </span>
            )}
            {resolvedWorkspaceName && (
              <span className="hidden rounded-md bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-500 dark:bg-ink-800 dark:text-ink-400 md:inline-block">
                {resolvedWorkspaceName}
              </span>
            )}
          </div>
        </div>

        <div className="hidden max-w-[220px] items-center gap-1.5 rounded-full border border-ink-200/80 bg-white px-3 py-1 dark:border-ink-700 dark:bg-ink-800/80 lg:flex">
          <Lock className="size-3 shrink-0 text-emerald-500" />
          <span className="truncate font-mono text-[11px] text-ink-600 dark:text-ink-300" dir="ltr">{domain}</span>
        </div>

        <div className="flex items-center gap-1">
          <button type="button" onClick={handleReload} className={iconBtn} title={isAr ? 'تحديث' : 'Reload'}>
            <RotateCcw className="size-3.5" />
          </button>
          <button type="button" onClick={handleOpenBrowserTab} className={iconBtn} title={isAr ? 'فتح في تبويب جديد' : 'Open in new tab'}>
            <ExternalLink className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className={cn(iconBtn, 'relative', panelOpen && 'bg-ink-200/70 text-ink-900 dark:bg-ink-700 dark:text-white')}
            title={isAr ? 'التنبيهات' : 'Notifications'}
            aria-pressed={panelOpen}
          >
            {panelOpen ? <PanelRightClose className="size-3.5 rtl:-scale-x-100" /> : <Bell className="size-3.5" />}
            {!panelOpen && unread > 0 && (
              <span className="absolute -end-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-rose-500 text-[9px] font-bold text-white">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setWindowState(windowState === 'expanded' ? 'window' : 'expanded')}
            className={iconBtn}
            title={windowState === 'expanded' ? (isAr ? 'استعادة الحجم' : 'Restore size') : (isAr ? 'تكبير' : 'Maximize')}
          >
            {windowState === 'expanded' ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </button>
        </div>
      </div>

      {/* Body: app + notifications */}
      <div className="relative flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-white dark:bg-ink-950">{body}</div>
        {panelOpen && (
          <aside className="absolute inset-y-0 end-0 z-20 w-72 border-s border-ink-200/80 bg-white shadow-xl dark:border-ink-800 dark:bg-ink-900 sm:static sm:z-auto sm:shadow-none">
            <AppNotificationsPanel appId={appId} appName={appName} connected={connected} />
          </aside>
        )}
      </div>
    </div>
  );
}
