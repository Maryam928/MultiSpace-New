import { encryptSecret } from '../_shared/crypto.ts';
import {
  APP_OAUTH_CONFIG,
  getCallbackUrl,
  getGitHubCredentials,
  getGoogleCredentials,
  SupportedAppId,
} from '../_shared/oauth.ts';
import { getAdminClient } from '../_shared/supabase.ts';

function buildRedirect(baseUrl: string, params: Record<string, string>) {
  const url = new URL(baseUrl);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return Response.redirect(url.toString(), 302);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');

  if (!state) {
    return new Response('Missing OAuth state parameter.', { status: 400 });
  }

  const admin = getAdminClient();
  const { data: stateRow, error: stateErr } = await admin
    .from('oauth_states')
    .select('*')
    .eq('state', state)
    .maybeSingle();

  // Delete immediately (one-time use)
  await admin.from('oauth_states').delete().eq('state', state);

  if (stateErr || !stateRow) {
    return new Response('Invalid or expired OAuth state.', { status: 400 });
  }

  if (new Date(stateRow.expires_at).getTime() < Date.now()) {
    return buildRedirect(stateRow.redirect_to, {
      oauth: 'error',
      reason: 'expired_state',
      app: stateRow.app_id,
    });
  }

  if (oauthError || !code) {
    return buildRedirect(stateRow.redirect_to, {
      oauth: 'error',
      reason: oauthError || 'missing_code',
      app: stateRow.app_id,
    });
  }

  const appId = stateRow.app_id as SupportedAppId;
  const cfg = APP_OAUTH_CONFIG[appId];
  const callbackUrl = getCallbackUrl();

  try {
    let accessToken = '';
    let refreshToken: string | null = null;
    let expiresIn: number | null = null;
    let scopes = cfg.scopes;
    let externalId = '';
    let email = '';
    let name = '';
    let avatarUrl = '';

    if (cfg.provider === 'google') {
      const { clientId, clientSecret } = getGoogleCredentials();
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: callbackUrl,
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Google token exchange failed');
      }

      accessToken = tokenData.access_token;
      refreshToken = tokenData.refresh_token || null;
      expiresIn = tokenData.expires_in ? Number(tokenData.expires_in) : null;
      if (typeof tokenData.scope === 'string') {
        scopes = tokenData.scope.split(' ').filter(Boolean);
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const profile = await profileRes.json();
      if (!profileRes.ok) {
        throw new Error('Failed to read Google account profile');
      }
      externalId = String(profile.id || '');
      email = String(profile.email || '');
      name = String(profile.name || email);
      avatarUrl = String(profile.picture || '');
    } else {
      const { clientId, clientSecret } = getGitHubCredentials();
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: callbackUrl,
        }),
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'GitHub token exchange failed');
      }

      accessToken = tokenData.access_token;
      if (typeof tokenData.scope === 'string') {
        scopes = tokenData.scope.split(',').map((s: string) => s.trim()).filter(Boolean);
      }

      const profileRes = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });
      const profile = await profileRes.json();
      if (!profileRes.ok) {
        throw new Error('Failed to read GitHub account profile');
      }
      externalId = String(profile.id || '');
      name = String(profile.login || profile.name || '');
      email = String(profile.email || '');
      avatarUrl = String(profile.avatar_url || '');
    }

    const encryptedAccess = await encryptSecret(accessToken);
    const encryptedRefresh = refreshToken ? await encryptSecret(refreshToken) : null;
    const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;

    const { data: upsertedAccount, error: accErr } = await admin
      .from('connected_accounts')
      .upsert(
        {
          user_id: stateRow.user_id,
          app_id: appId,
          provider: cfg.provider,
          external_account_id: externalId,
          account_email: email || null,
          account_name: name || null,
          account_avatar_url: avatarUrl || null,
          scopes,
          connection_status: 'active',
          notification_support: cfg.notificationSupport,
          last_sync_at: new Date().toISOString(),
          last_error: null,
        },
        { onConflict: 'user_id,app_id' },
      )
      .select()
      .single();

    if (accErr || !upsertedAccount) {
      throw new Error(accErr?.message || 'Failed to save connected account');
    }

    // Preserve existing refresh_token if Google did not reissue one on re-consent
    let finalRefreshEncrypted = encryptedRefresh;
    if (!finalRefreshEncrypted) {
      const { data: prevSecret } = await admin
        .from('connected_account_secrets')
        .select('refresh_token_encrypted')
        .eq('account_id', upsertedAccount.id)
        .maybeSingle();
      finalRefreshEncrypted = prevSecret?.refresh_token_encrypted || null;
    }

    const { error: secErr } = await admin.from('connected_account_secrets').upsert(
      {
        account_id: upsertedAccount.id,
        user_id: stateRow.user_id,
        access_token_encrypted: encryptedAccess,
        refresh_token_encrypted: finalRefreshEncrypted,
        token_expires_at: expiresAt,
      },
      { onConflict: 'account_id' },
    );

    if (secErr) {
      throw new Error(secErr.message);
    }

    return buildRedirect(stateRow.redirect_to, {
      oauth: 'success',
      provider: cfg.provider,
      app: appId,
    });
  } catch (err) {
    return buildRedirect(stateRow.redirect_to, {
      oauth: 'error',
      reason: err instanceof Error ? err.message : 'oauth_exchange_failed',
      app: appId,
    });
  }
});
