/**
 * Authentication calls. The only place (with profile.service.js) that talks to
 * Supabase Auth (D-02). Every function returns Supabase's `{ data, error }`
 * result unchanged; the UI turns errors into friendly text with `friendlyAuthError`.
 */
import { supabase } from '../lib/supabase';
import { LEGAL_VERSION } from '../lib/legal';

/** Where Supabase sends people after they click a link in an e-mail.
 *  On GitHub Pages the app lives under /MultiSpace-New/, so the deploy base must
 *  be part of the redirect URL or the link lands on a GitHub 404. */
const deployBase = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
const siteUrl = () => `${window.location.origin}${deployBase}`;
export const CONFIRM_REDIRECT_PATH = '/auth/callback';
export const RESET_REDIRECT_PATH = '/reset-password';

export function onAuthChange(callback) {
  const { data } = supabase.auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}

export function signUp({ email, password, displayName, acceptedTerms = false }) {
  return supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      // display_name is copied into the `profiles` table by a database trigger.
      // terms_* is a record, on the account itself, of when and which version of the
      // Terms of Use + Privacy Policy this person accepted.
      data: {
        display_name: displayName.trim(),
        ...(acceptedTerms ? { terms_accepted_at: new Date().toISOString(), terms_version: LEGAL_VERSION } : {}),
      },
      emailRedirectTo: `${siteUrl()}${CONFIRM_REDIRECT_PATH}`,
    },
  });
}

export function signIn({ email, password }) {
  return supabase.auth.signInWithPassword({ email: email.trim(), password });
}

/**
 * Signs out of THIS browser only ('local'). The local session is removed before
 * any network call, so signing out works even when offline.
 */
export function signOut() {
  return supabase.auth.signOut({ scope: 'local' });
}

/**
 * The account the Supabase client acts as right now (null when signed out). Read from
 * the client itself, so it is correct even before React state has caught up with a
 * sign-out or an account switch made in another tab.
 */
export async function getSignedInUserId() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id ?? null;
}

export function requestPasswordReset(email) {
  return supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${siteUrl()}${RESET_REDIRECT_PATH}`,
  });
}

export function resendConfirmation(email) {
  return supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: `${siteUrl()}${CONFIRM_REDIRECT_PATH}` },
  });
}

/**
 * Trades the one-time `?code=` from an e-mail link for a session.
 * A code can only be used once, and React StrictMode runs effects twice in
 * development, so the same code always shares one request.
 */
const pendingExchanges = new Map();
export function exchangeCode(code) {
  if (!pendingExchanges.has(code)) {
    pendingExchanges.set(code, supabase.auth.exchangeCodeForSession(code));
  }
  return pendingExchanges.get(code);
}

export function updatePassword(password) {
  return supabase.auth.updateUser({ password });
}
