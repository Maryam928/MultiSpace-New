import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import {
  APP_OAUTH_CONFIG,
  getCallbackUrl,
  getGitHubCredentials,
  getGoogleCredentials,
  SupportedAppId,
} from '../_shared/oauth.ts';
import { getAdminClient, requireAuthUser } from '../_shared/supabase.ts';

/**
 * The browser is sent back to `redirectTo` after the provider consent screen, so it must point at
 * this app — never at an arbitrary site. Allowed: the calling page's own origin, or an origin listed
 * in the APP_ALLOWED_ORIGINS secret (comma-separated, e.g. "https://multispace.example.com").
 */
function allowedOrigins(req: Request): Set<string> {
  const list = (Deno.env.get('APP_ALLOWED_ORIGINS') || '')
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  const origin = req.headers.get('origin');
  if (origin) list.push(origin);
  return new Set(list);
}

function isAllowedRedirect(redirectTo: string, origins: Set<string>): boolean {
  try {
    const u = new URL(redirectTo);
    return (u.protocol === 'https:' || u.protocol === 'http:') && origins.has(u.origin);
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const user = await requireAuthUser(req);
    const { appId, redirectTo } = await req.json();

    if (!appId || !(appId in APP_OAUTH_CONFIG)) {
      return errorResponse('Unsupported OAuth application.', 400, 'unsupported_app');
    }

    const safeAppId = appId as SupportedAppId;
    const cfg = APP_OAUTH_CONFIG[safeAppId];
    const origins = allowedOrigins(req);
    const fallbackOrigin = req.headers.get('origin') || [...origins][0];
    if (!fallbackOrigin) {
      return errorResponse('Cannot determine where to return after sign-in.', 400, 'bad_redirect');
    }
    const targetRedirect =
      redirectTo && isAllowedRedirect(redirectTo, origins)
        ? redirectTo
        : `${fallbackOrigin}/app/apps`;

    const state = crypto.randomUUID() + '-' + crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const admin = getAdminClient();

    // Clean up expired states opportunistically & insert new CSRF state
    await admin.from('oauth_states').delete().lt('expires_at', new Date().toISOString());
    const { error: stateErr } = await admin.from('oauth_states').insert({
      state,
      user_id: user.id,
      provider: cfg.provider,
      app_id: safeAppId,
      redirect_to: targetRedirect,
      expires_at: expiresAt,
    });

    if (stateErr) {
      return errorResponse(stateErr.message, 500, 'state_insert_failed');
    }

    const callbackUrl = getCallbackUrl();

    if (cfg.provider === 'google') {
      const { clientId } = getGoogleCredentials();
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: callbackUrl,
        response_type: 'code',
        scope: cfg.scopes.join(' '),
        access_type: 'offline',
        include_granted_scopes: 'true',
        prompt: 'consent',
        state,
      });
      return jsonResponse({
        authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
        provider: cfg.provider,
        appId: safeAppId,
      });
    }

    const { clientId } = getGitHubCredentials();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      scope: cfg.scopes.join(' '),
      state,
    });

    return jsonResponse({
      authUrl: `https://github.com/login/oauth/authorize?${params.toString()}`,
      provider: cfg.provider,
      appId: safeAppId,
    });
  } catch (err) {
    if (err instanceof Response) return err;
    return errorResponse(err instanceof Error ? err.message : 'Failed to start OAuth flow', 500);
  }
});
