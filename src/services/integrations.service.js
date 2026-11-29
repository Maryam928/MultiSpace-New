/**
 * MultiSpace · Real account integrations (Gmail, GitHub, Google Drive)
 * --------------------------------------------------------------------
 * The browser NEVER holds a provider token. Sign-in, token storage and every provider API call
 * happen in Supabase Edge Functions (`oauth-start`, `oauth-callback`, `app-feed`). The browser only:
 *   - reads `connected_accounts` (safe metadata) and `app_notifications` through RLS,
 *   - marks notifications read, disconnects an account (cascade deletes its secrets + notifications),
 *   - asks `app-feed` for a fresh copy of the account's real data.
 */
import { supabase } from '../lib/supabase';
import { detectAppBrand } from '../features/shortcuts/components/BrandAppIcon';

/** Apps that have a real integration, keyed by the integration id the backend uses. */
export const INTEGRATIONS = {
  gmail: { id: 'gmail', provider: 'google', label: 'Gmail', siteUrl: 'https://mail.google.com' },
  github: { id: 'github', provider: 'github', label: 'GitHub', siteUrl: 'https://github.com' },
  'google-drive': {
    id: 'google-drive',
    provider: 'google',
    label: 'Google Drive',
    siteUrl: 'https://drive.google.com',
  },
  youtube: { id: 'youtube', provider: 'google', label: 'YouTube', siteUrl: 'https://www.youtube.com' },
  'google-calendar': {
    id: 'google-calendar',
    provider: 'google',
    label: 'Google Calendar',
    siteUrl: 'https://calendar.google.com',
  },
};

/** Which integration (if any) a connected-app shortcut belongs to. */
export function integrationIdForApp(app) {
  if (!app) return null;
  const brand = detectAppBrand(app.app_url || app.url || '', app.app_name || app.name || '', app.icon);
  return brand && INTEGRATIONS[brand] ? brand : null;
}

/** Edge Function errors carry a JSON body `{ error, code }`; surface it as a normal Error. */
async function unwrapFunctionError(error) {
  let message = error?.message || 'Request failed';
  let code = 'error';
  if (error?.context?.status === 404) {
    const err = new Error('The integrations server is not deployed yet (Edge Function not found).');
    err.code = 'not_deployed';
    return err;
  }
  try {
    const body = await error?.context?.json?.();
    if (body?.error) message = body.error;
    if (body?.code) code = body.code;
  } catch {
    /* body was not JSON */
  }
  if (/Failed to send a request|FunctionsFetchError/i.test(message) || error?.name === 'FunctionsFetchError') {
    message = 'The integrations server is not reachable. Make sure the Edge Functions are deployed.';
    code = 'not_deployed';
  }
  const err = new Error(message);
  err.code = code;
  return err;
}

export async function listConnectedAccounts() {
  const { data, error } = await supabase
    .from('connected_accounts')
    .select(
      'id, app_id, provider, account_email, account_name, account_avatar_url, connection_status, last_sync_at, last_error, created_at',
    )
    .order('created_at', { ascending: false });
  return { data: data || [], error };
}

/** Sends the browser to the provider's consent screen. Returns only on failure. */
export async function startOAuth(appId) {
  const back = new URL(window.location.href);
  ['oauth', 'app', 'provider', 'reason'].forEach((k) => back.searchParams.delete(k));
  const { data, error } = await supabase.functions.invoke('oauth-start', {
    body: { appId, redirectTo: back.toString() },
  });
  if (error) return { error: await unwrapFunctionError(error) };
  if (!data?.authUrl) return { error: new Error('The server did not return a sign-in address.') };
  window.location.assign(data.authUrl);
  return { error: null };
}

export async function disconnectAccount(appId) {
  const { error } = await supabase.from('connected_accounts').delete().eq('app_id', appId);
  return { error };
}

/** Fetches the account's live data through `app-feed`. */
export async function fetchAppFeed(appId) {
  const { data, error } = await supabase.functions.invoke('app-feed', { body: { appId } });
  if (error) return { data: null, error: await unwrapFunctionError(error) };
  return { data, error: null };
}

export async function listAppNotifications({ limit = 100 } = {}) {
  const { data, error } = await supabase
    .from('app_notifications')
    .select('id, app_id, title, body, destination_url, is_read, created_at, source_metadata')
    .order('created_at', { ascending: false })
    .limit(limit);
  return { data: data || [], error };
}

export async function markNotificationsRead(ids) {
  if (!ids?.length) return { error: null };
  const { error } = await supabase.from('app_notifications').update({ is_read: true }).in('id', ids);
  return { error };
}

/**
 * Live updates for this user's notifications and accounts. RLS also applies to Realtime,
 * so the filter is only an optimisation. Returns an unsubscribe function.
 */
export function subscribeToIntegrations(userId, onChange) {
  const channel = supabase
    .channel(`integrations:${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'app_notifications', filter: `user_id=eq.${userId}` },
      onChange,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'connected_accounts', filter: `user_id=eq.${userId}` },
      onChange,
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
