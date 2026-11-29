import { decryptSecret, encryptSecret } from './crypto.ts';
import { getAdminClient } from './supabase.ts';

export type SupportedAppId = 'gmail' | 'google-drive' | 'github' | 'youtube' | 'google-calendar';
export type SupportedProvider = 'google' | 'github';

export const APP_OAUTH_CONFIG: Record<
  SupportedAppId,
  {
    provider: SupportedProvider;
    scopes: string[];
    notificationSupport: 'full' | 'partial' | 'none' | 'unsupported';
  }
> = {
  gmail: {
    provider: 'google',
    scopes: [
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/gmail.readonly',
    ],
    notificationSupport: 'partial',
  },
  'google-drive': {
    provider: 'google',
    scopes: [
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/drive.metadata.readonly',
    ],
    notificationSupport: 'partial',
  },
  youtube: {
    provider: 'google',
    scopes: [
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/youtube.readonly',
    ],
    notificationSupport: 'partial',
  },
  'google-calendar': {
    provider: 'google',
    scopes: [
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/calendar.readonly',
    ],
    notificationSupport: 'partial',
  },
  github: {
    provider: 'github',
    // `notifications` is enough to read the inbox; `repo` would grant write access to code.
    scopes: ['read:user', 'user:email', 'notifications'],
    notificationSupport: 'full',
  },
};

export function getGoogleCredentials() {
  const clientId = Deno.env.get('GOOGLE_CLIENT_ID');
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth secrets (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured.');
  }
  return { clientId, clientSecret };
}

export function getGitHubCredentials() {
  const clientId = Deno.env.get('GITHUB_CLIENT_ID');
  const clientSecret = Deno.env.get('GITHUB_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    throw new Error('GitHub OAuth secrets (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET) are not configured.');
  }
  return { clientId, clientSecret };
}

export function getCallbackUrl(): string {
  const explicit = Deno.env.get('OAUTH_CALLBACK_URL');
  if (explicit) return explicit;
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  return `${supabaseUrl.replace(/\/$/, '')}/functions/v1/oauth-callback`;
}

export async function markAccountStatus(
  accountId: string,
  status: 'active' | 'expired' | 'revoked' | 'error',
  lastError: string | null = null,
) {
  const admin = getAdminClient();
  await admin
    .from('connected_accounts')
    .update({ connection_status: status, last_error: lastError })
    .eq('id', accountId);
}

/**
 * Loads and decrypts an active OAuth access token for (userId, appId).
 * Automatically refreshes expired Google tokens using refresh_token.
 */
export async function getValidAccessToken(userId: string, appId: SupportedAppId) {
  const admin = getAdminClient();

  const { data: account, error: accErr } = await admin
    .from('connected_accounts')
    .select('*')
    .eq('user_id', userId)
    .eq('app_id', appId)
    .maybeSingle();

  if (accErr || !account) {
    throw new Error(`No connected account found for ${appId}. Please connect via OAuth.`);
  }

  if (account.connection_status === 'revoked') {
    throw new Error('Account permissions were revoked. Please reconnect.');
  }

  const { data: secretRow, error: secErr } = await admin
    .from('connected_account_secrets')
    .select('*')
    .eq('account_id', account.id)
    .maybeSingle();

  if (secErr || !secretRow) {
    await markAccountStatus(account.id, 'error', 'Missing encrypted credentials');
    throw new Error('Account credentials not found. Please reconnect.');
  }

  const accessToken = await decryptSecret(secretRow.access_token_encrypted);
  const expiresAt = secretRow.token_expires_at ? new Date(secretRow.token_expires_at).getTime() : null;
  const needsRefresh = expiresAt !== null && expiresAt - Date.now() < 60_000;

  if (!needsRefresh) {
    return { account, accessToken };
  }

  if (account.provider !== 'google' || !secretRow.refresh_token_encrypted) {
    await markAccountStatus(account.id, 'expired', 'Access token expired');
    throw new Error('Access token expired. Please reconnect.');
  }

  const refreshToken = await decryptSecret(secretRow.refresh_token_encrypted);
  const { clientId, clientSecret } = getGoogleCredentials();

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.access_token) {
    const isRevoked = tokenData?.error === 'invalid_grant';
    await markAccountStatus(
      account.id,
      isRevoked ? 'revoked' : 'expired',
      tokenData?.error_description || tokenData?.error || 'Failed to refresh Google token',
    );
    throw new Error(
      isRevoked
        ? 'Google access was revoked. Please reconnect your account.'
        : 'Failed to refresh Google access token. Please reconnect.',
    );
  }

  const newEncryptedAccess = await encryptSecret(tokenData.access_token);
  const newExpiresAt = tokenData.expires_in
    ? new Date(Date.now() + Number(tokenData.expires_in) * 1000).toISOString()
    : null;

  await admin
    .from('connected_account_secrets')
    .update({
      access_token_encrypted: newEncryptedAccess,
      token_expires_at: newExpiresAt,
    })
    .eq('account_id', account.id);

  await markAccountStatus(account.id, 'active', null);

  return { account, accessToken: tokenData.access_token as string };
}
