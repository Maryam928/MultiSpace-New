/**
 * The one and only Supabase client for the whole app (D-01, D-02).
 *
 * - Configured from environment variables (see .env.example). Nothing is hardcoded.
 * - Uses the PUBLISHABLE (public) key. Security comes from Postgres Row Level
 *   Security, not from hiding this key.
 * - Refuses to start if it detects a secret / service_role key, because anything
 *   in a VITE_ variable is shipped to every visitor's browser.
 *
 * Only files in `src/services/` import this module. Components never do.
 */
import { createClient } from '@supabase/supabase-js';

export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const supabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();

/** True when the key is a secret / service_role key that must never be in frontend code. */
export function looksLikeSecretKey(key) {
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return true;
  // Legacy keys are JWTs. Their payload says which role they grant.
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')));
      return payload.role === 'service_role';
    } catch {
      return false;
    }
  }
  return false;
}

function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Why the app can't talk to Supabase, or null when everything is fine.
 * Shown by <ConfigErrorPage /> so a missing .env is obvious instead of a blank screen.
 */
export const supabaseConfigProblem = (() => {
  if (!supabaseUrl || !supabaseKey) {
    return {
      code: 'missing',
      message: 'VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are not set.',
    };
  }
  if (!isHttpUrl(supabaseUrl)) {
    return { code: 'bad_url', message: 'VITE_SUPABASE_URL is not a valid URL (it should look like https://xxxx.supabase.co).' };
  }
  if (looksLikeSecretKey(supabaseKey)) {
    return {
      code: 'secret_key',
      message:
        'VITE_SUPABASE_PUBLISHABLE_KEY contains a secret / service_role key. That key must never be used in frontend code. Replace it with the publishable (or anon) key and rotate the exposed key in the Supabase dashboard.',
    };
  }
  return null;
})();

export const isSupabaseConfigured = supabaseConfigProblem === null;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true, // keep the user logged in across reloads (localStorage)
        autoRefreshToken: true, // silently renew the access token
        flowType: 'pkce', // safer e-mail links: a one-time code instead of tokens in the URL
        // We handle ?code=… ourselves on /auth/callback and /reset-password so the
        // result is deterministic (no timing races with React rendering).
        detectSessionInUrl: false,
      },
    })
  : null;
