import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as authService from '../services/auth.service';
import * as profileService from '../services/profile.service';

const AuthContext = createContext(null);

/**
 * Global auth state (D-03).
 *
 * - `loading`  is true only until Supabase has restored (or not found) a saved
 *              session on startup. Routes wait for it so a refresh never flashes
 *              the login page at someone who is already signed in.
 * - `session`  comes from Supabase. It is saved in localStorage by the client, so
 *              the login persists across reloads and browser restarts, and tokens
 *              are renewed automatically.
 * - `profile`  is the user's row from `public.profiles` (null until loaded).
 * - `profileReady` turns true once the first profile fetch has finished (even if it
 *              failed), so the app can wait before showing the user's name.
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  // Which user the current profile attempt has FINISHED for (success or failure).
  const [profileSettledFor, setProfileSettledFor] = useState(null);
  const [profileError, setProfileError] = useState('');
  const [profileReload, setProfileReload] = useState(0);

  // Keep `session` in sync with Supabase (login, logout, token refresh, other tabs).
  // Note: never await other Supabase calls inside this callback (it can deadlock);
  // it only stores state, and effects below react to it.
  useEffect(() => {
    return authService.onAuthChange((_event, nextSession) => {
      setSession(nextSession ?? null);
      setLoading(false);
    });
  }, []);

  const user = session?.user ?? null;
  const userId = user?.id ?? null;

  // Load the profile whenever the signed-in user changes.
  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setProfileError('');
      setProfileLoading(false);
      setProfileSettledFor(null);
      return undefined;
    }
    let cancelled = false;
    setProfileLoading(true);
    setProfileError('');
    profileService.getMyProfile(userId).then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        // Only show error for real failures, not missing rows (data=null, error=null)
        const isRealError = error && (error.code !== 'PGRST116') && !error.message?.includes('no rows');
        if (isRealError) {
          setProfileError("We couldn't load your profile. Check your connection and try again.");
        }
      } else {
        setProfile(data);
      }
      setProfileLoading(false);
      setProfileSettledFor(userId);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, profileReload]);

  const refreshProfile = useCallback(() => setProfileReload((n) => n + 1), []);

  const updateProfile = useCallback(
    async (patch) => {
      const result = await profileService.updateMyProfile(userId, patch);
      if (!result.error && result.data) setProfile(result.data);
      return result;
    },
    [userId],
  );

  // False only while a signed-in user's profile is still being fetched for the first time.
  // Routes wait for this so the app never flashes a stale or placeholder name.
  const profileReady = !userId || profileSettledFor === userId;

  // Best available name: profile → sign-up metadata → start of the e-mail address.
  const displayName =
    profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '';

  // Best available avatar URL: profile → auth user_metadata → localStorage cache.
  const avatarUrl =
    profile?.avatar_url || user?.user_metadata?.avatar_url || profileService.readCachedAvatar(userId) || '';

  const value = useMemo(
    () => ({
      loading,
      session,
      user,
      profile,
      profileLoading,
      profileReady,
      profileError,
      displayName,
      avatarUrl,
      refreshProfile,
      updateProfile,
      signUp: authService.signUp,
      signIn: authService.signIn,
      signOut: authService.signOut,
      requestPasswordReset: authService.requestPasswordReset,
      resendConfirmation: authService.resendConfirmation,
      exchangeCode: authService.exchangeCode,
      updatePassword: authService.updatePassword,
    }),
    [loading, session, user, profile, profileLoading, profileReady, profileError, displayName, avatarUrl, refreshProfile, updateProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
