import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { useT } from './LanguageContext';
import {
  INTEGRATIONS,
  disconnectAccount,
  fetchAppFeed,
  listAppNotifications,
  listConnectedAccounts,
  markNotificationsRead,
  startOAuth,
  subscribeToIntegrations,
} from '../services/integrations.service';

const IntegrationsContext = createContext(null);

const BACKGROUND_SYNC_MS = 5 * 60 * 1000;

// The old browser-only "integration" kept provider tokens and fake account data here. Remove it.
const LEGACY_KEYS = [
  'ms-github-integration',
  'ms-google-integration',
  'ms-synced-accounts',
  'ms-app-notifications',
  'ms-connected-folder-name',
  'ms-connected-linkedin',
];
try {
  LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
} catch {
  /* storage unavailable */
}

/** Rows of apps the app offers. An account linked earlier to one that was removed is left alone: never synced or shown. */
const offered = (rows) => (rows || []).filter((row) => INTEGRATIONS[row.app_id]);

/** Missing table = the connected-accounts migration has not been run yet. */
function isMissingTable(error) {
  return error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message || ''));
}

/**
 * Real connected accounts + their notifications for the signed-in user.
 *   accounts        { [appId]: connected_accounts row }
 *   notifications   app_notifications rows, newest first
 *   feeds           { [appId]: { data, loading, error } } — live data the mini window draws
 *   setupMissing    true when the database migration was not applied
 */
export function IntegrationsProvider({ children }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { lang } = useT();
  const isAr = lang === 'ar';
  const location = useLocation();
  const navigate = useNavigate();

  const [accounts, setAccounts] = useState({});
  const [notifications, setNotifications] = useState([]);
  const [feeds, setFeeds] = useState({});
  const [ready, setReady] = useState(false);
  const [setupMissing, setSetupMissing] = useState(false);
  const inflight = useRef({});

  const reload = useCallback(async () => {
    if (!user?.id) return;
    const [acc, notifs] = await Promise.all([listConnectedAccounts(), listAppNotifications()]);
    if (isMissingTable(acc.error) || isMissingTable(notifs.error)) {
      setSetupMissing(true);
      setReady(true);
      return;
    }
    setSetupMissing(false);
    if (!acc.error) setAccounts(Object.fromEntries(offered(acc.data).map((a) => [a.app_id, a])));
    // The site's own notices (app_id 'multispace': assignments, finished parts, Space changes)
    // are not a connected app, but they live in the same table and must stay.
    if (!notifs.error) setNotifications((notifs.data || []).filter((row) => row.app_id === 'multispace' || INTEGRATIONS[row.app_id]));
    setReady(true);
  }, [user?.id]);

  const refreshFeed = useCallback(async (appId) => {
    if (inflight.current[appId]) return inflight.current[appId];
    setFeeds((f) => ({ ...f, [appId]: { ...f[appId], loading: true, error: null } }));
    const run = (async () => {
      const { data, error } = await fetchAppFeed(appId);
      setFeeds((f) => ({
        ...f,
        [appId]: { data: error ? f[appId]?.data || null : data, loading: false, error, fetchedAt: Date.now() },
      }));
      if (data?.notifications) {
        setNotifications((list) => {
          const others = list.filter((n) => n.app_id !== appId);
          return [...data.notifications, ...others].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        });
      }
      if (error?.code === 'reconnect') reload();
      inflight.current[appId] = null;
      return { data, error };
    })();
    inflight.current[appId] = run;
    return run;
  }, [reload]);

  // Initial load + realtime.
  useEffect(() => {
    if (!user?.id) {
      setAccounts({});
      setNotifications([]);
      setFeeds({});
      setReady(false);
      return undefined;
    }
    reload();
    let timer = null;
    const unsubscribe = subscribeToIntegrations(user.id, () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 400);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [user?.id, reload]);

  // Keep notifications fresh: sync every active account now and every few minutes while visible.
  const activeIds = useMemo(
    () => Object.values(accounts).filter((a) => a.connection_status === 'active').map((a) => a.app_id).sort().join(','),
    [accounts],
  );
  useEffect(() => {
    if (!activeIds) return undefined;
    const ids = activeIds.split(',');
    const syncAll = () => {
      if (document.visibilityState === 'visible') ids.forEach((id) => refreshFeed(id));
    };
    syncAll();
    const interval = setInterval(syncAll, BACKGROUND_SYNC_MS);
    return () => clearInterval(interval);
  }, [activeIds, refreshFeed]);

  // Coming back from the provider's consent screen: ?oauth=success|error&app=...
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const result = params.get('oauth');
    if (!result) return;
    const appId = params.get('app');
    const label = INTEGRATIONS[appId]?.label || appId || '';
    if (result === 'success') {
      toast({
        type: 'success',
        title: isAr ? `تم ربط ${label}` : `${label} connected`,
        description: isAr ? 'جاري تحميل بياناتك الحقيقية…' : 'Loading your real data…',
      });
      reload();
      if (appId && INTEGRATIONS[appId]) refreshFeed(appId);
    } else {
      toast({
        type: 'error',
        title: isAr ? `لم يتم ربط ${label}` : `Could not connect ${label}`,
        description: params.get('reason') || undefined,
        duration: 6000,
      });
    }
    ['oauth', 'app', 'provider', 'reason'].forEach((k) => params.delete(k));
    const search = params.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true });
  }, [location.search, location.pathname, navigate, toast, isAr, reload, refreshFeed]);

  const connect = useCallback(
    async (appId) => {
      const { error } = await startOAuth(appId);
      if (error) {
        toast({ type: 'error', title: isAr ? 'تعذّر بدء تسجيل الدخول' : 'Could not start sign-in', description: error.message, duration: 6000 });
      }
      return { error };
    },
    [toast, isAr],
  );

  const disconnect = useCallback(
    async (appId) => {
      const { error } = await disconnectAccount(appId);
      if (error) {
        toast({ type: 'error', title: isAr ? 'تعذّر فصل الحساب' : 'Could not disconnect', description: error.message });
        return { error };
      }
      setAccounts((a) => {
        const next = { ...a };
        delete next[appId];
        return next;
      });
      setNotifications((list) => list.filter((n) => n.app_id !== appId));
      setFeeds((f) => {
        const next = { ...f };
        delete next[appId];
        return next;
      });
      return { error: null };
    },
    [toast, isAr],
  );

  const markRead = useCallback(async (ids) => {
    if (!ids?.length) return;
    const set = new Set(ids);
    setNotifications((list) => list.map((n) => (set.has(n.id) ? { ...n, is_read: true } : n)));
    const { error } = await markNotificationsRead(ids);
    if (error) reload();
  }, [reload]);

  const value = useMemo(() => {
    const unreadByApp = {};
    notifications.forEach((n) => {
      if (!n.is_read) unreadByApp[n.app_id] = (unreadByApp[n.app_id] || 0) + 1;
    });
    return {
      ready,
      setupMissing,
      accounts,
      notifications,
      feeds,
      unreadByApp,
      connect,
      disconnect,
      refreshFeed,
      markRead,
      reload,
    };
  }, [ready, setupMissing, accounts, notifications, feeds, connect, disconnect, refreshFeed, markRead, reload]);

  return <IntegrationsContext.Provider value={value}>{children}</IntegrationsContext.Provider>;
}

export function useIntegrations() {
  const ctx = useContext(IntegrationsContext);
  if (!ctx) throw new Error('useIntegrations must be used inside <IntegrationsProvider>');
  return ctx;
}
