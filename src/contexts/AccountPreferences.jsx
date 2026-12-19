import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { useTheme } from './ThemeContext';
import { PREFS_OWNER_KEY, accountAppearance, claimDevicePrefs, notifKey, notificationPrefs } from '../lib/accountPrefs';

const AccountPreferencesContext = createContext(null);

/** Loads this account's appearance at sign-in and saves every later change to the account. */
export function AccountPreferencesProvider({ children }) {
  const { user, profile, updateProfile } = useAuth();
  const { loadAppearance, setSaveHandler } = useTheme();
  const userId = user?.id || null;
  const liveRef = useRef({});
  liveRef.current = { userId, profile, updateProfile };
  const appliedFor = useRef(null);
  const [localRevision, setLocalRevision] = useState(0);

  // One save at a time, each on top of the newest saved values.
  const queueRef = useRef(Promise.resolve());
  const savedRef = useRef({ userId: null, ui: {} });
  const saveUi = useCallback((patch, extra = {}) => {
    const owner = liveRef.current.userId;
    if (!owner) return Promise.resolve({ error: null });
    const run = async () => {
      const live = liveRef.current;
      if (live.userId !== owner) return { error: null };
      if (savedRef.current.userId !== owner) savedRef.current = { userId: owner, ui: live.profile?.ui_preferences || {} };
      const ui = { ...savedRef.current.ui, ...patch };
      const res = await live.updateProfile({ ...extra, ui_preferences: ui });
      if (!res.error) savedRef.current = { userId: owner, ui };
      return res;
    };
    queueRef.current = queueRef.current.then(run, run);
    return queueRef.current;
  }, []);

  useLayoutEffect(() => {
    if (!userId) { appliedFor.current = null; return; }
    if (!profile || profile.id !== userId || appliedFor.current === userId) return;
    appliedFor.current = userId;
    savedRef.current = { userId, ui: profile.ui_preferences || {} };
    let owner = null;
    try { owner = localStorage.getItem(PREFS_OWNER_KEY); } catch { /* storage unavailable */ }
    loadAppearance(accountAppearance(profile, owner));
    claimDevicePrefs(userId);
    setLocalRevision((n) => n + 1);
  }, [userId, profile, loadAppearance]);

  useEffect(() => {
    setSaveHandler((change) => {
      const extra = change.theme ? { preferred_theme: change.theme } : {};
      saveUi(change, extra).catch(() => {});
    });
    return () => setSaveHandler(null);
  }, [saveUi, setSaveHandler]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const notifications = useMemo(() => notificationPrefs(profile?.id === userId ? profile : null, userId), [profile, userId, localRevision]);
  const setNotifications = useCallback(async (next) => {
    const owner = liveRef.current.userId;
    const res = await saveUi({ notifications: next });
    if (!res.error && owner) {
      try { localStorage.setItem(notifKey(owner), JSON.stringify(next)); } catch { /* storage unavailable */ }
      setLocalRevision((n) => n + 1);
    }
    return res;
  }, [saveUi]);

  // How this person likes their schedule; null until the account has a copy.
  const schedule = (profile?.id === userId && profile?.ui_preferences?.schedule) || null;
  const setSchedule = useCallback(async (next) => {
    const res = await saveUi({ schedule: next });
    if (!res.error) setLocalRevision((n) => n + 1);
    return res;
  }, [saveUi]);

  // localRevision: an account that can't keep them yet reads this device's copy again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(() => ({ notifications, setNotifications, schedule, setSchedule }), [notifications, setNotifications, schedule, setSchedule, localRevision]);
  return <AccountPreferencesContext.Provider value={value}>{children}</AccountPreferencesContext.Provider>;
}

export function useAccountPreferences() {
  const ctx = useContext(AccountPreferencesContext);
  if (!ctx) throw new Error('useAccountPreferences must be used inside <AccountPreferencesProvider>');
  return ctx;
}
