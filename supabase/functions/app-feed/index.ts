/**
 * app-feed — returns the REAL current state of one connected account and stores its notifications.
 *
 * POST { appId: 'gmail' | 'github' | 'google-drive' }   (Authorization: Bearer <user JWT>)
 *
 * The browser never sees the provider token: it is decrypted here, used, and dropped.
 * Response:
 *   { account, view, notifications }
 *   - view: what the mini window draws (inbox / notifications + repos / recent files)
 *   - notifications: rows now stored in public.app_notifications for this app
 * On a provider 401 the account is marked `expired` and the response is { error, code: 'reconnect' }.
 */
import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { APP_OAUTH_CONFIG, getValidAccessToken, markAccountStatus, SupportedAppId } from '../_shared/oauth.ts';
import { getAdminClient, requireAuthUser } from '../_shared/supabase.ts';

type NotificationRow = {
  source_notification_id: string;
  title: string;
  body: string | null;
  destination_url: string | null;
  created_at: string;
  source_metadata?: Record<string, unknown>;
};

class ProviderAuthError extends Error {}

async function getJson(url: string, token: string, extraHeaders: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, ...extraHeaders } });
  if (res.status === 401) throw new ProviderAuthError('The provider rejected the saved sign-in.');
  if (!res.ok) throw new Error(`Provider request failed (${res.status})`);
  return res.json();
}

// ── Gmail ────────────────────────────────────────────────────────────────────
function header(headers: { name: string; value: string }[], name: string) {
  return headers.find((h) => h.name.toLowerCase() === name)?.value || '';
}

function senderName(from: string) {
  const m = from.match(/^\s*"?([^"<]+?)"?\s*<.+>$/);
  return (m ? m[1] : from).trim();
}

async function gmailFeed(token: string) {
  const base = 'https://gmail.googleapis.com/gmail/v1/users/me';
  const [inbox, list] = await Promise.all([
    getJson(`${base}/labels/INBOX`, token),
    getJson(`${base}/messages?maxResults=15&labelIds=INBOX`, token),
  ]);

  const ids: string[] = (list.messages || []).map((m: { id: string }) => m.id);
  const details = await Promise.all(
    ids.map((id) =>
      getJson(
        `${base}/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
        token,
      ).catch(() => null),
    ),
  );

  const messages = details.filter(Boolean).map((d) => {
    const hs = d.payload?.headers || [];
    const from = header(hs, 'from');
    return {
      id: d.id as string,
      threadId: d.threadId as string,
      subject: header(hs, 'subject') || '(no subject)',
      from: senderName(from),
      fromRaw: from,
      snippet: (d.snippet as string) || '',
      date: d.internalDate ? new Date(Number(d.internalDate)).toISOString() : new Date().toISOString(),
      unread: Array.isArray(d.labelIds) && d.labelIds.includes('UNREAD'),
      url: `https://mail.google.com/mail/u/0/#inbox/${d.threadId || d.id}`,
    };
  });

  const notifications: NotificationRow[] = messages
    .filter((m) => m.unread)
    .map((m) => ({
      source_notification_id: m.id,
      title: m.subject,
      body: `${m.from} — ${m.snippet}`.slice(0, 500),
      destination_url: m.url,
      created_at: m.date,
      source_metadata: { from: m.fromRaw, threadId: m.threadId },
    }));

  return {
    view: {
      kind: 'gmail',
      unreadCount: inbox.messagesUnread ?? 0,
      totalCount: inbox.messagesTotal ?? 0,
      messages,
    },
    notifications,
  };
}

// ── GitHub ───────────────────────────────────────────────────────────────────
/** Turns an API URL (api.github.com/repos/o/r/pulls/12) into the page people open. */
function githubHtmlUrl(apiUrl: string | null, repoHtml: string) {
  if (!apiUrl) return repoHtml;
  const m = apiUrl.match(/^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/(pulls|issues|commits|releases)\/(.+)$/);
  if (!m) return repoHtml;
  const kind = m[2] === 'pulls' ? 'pull' : m[2] === 'commits' ? 'commit' : m[2];
  return `https://github.com/${m[1]}/${kind}/${m[3]}`;
}

async function githubFeed(token: string) {
  const gh = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  const [notifs, repos] = await Promise.all([
    getJson('https://api.github.com/notifications?per_page=30', token, gh),
    getJson('https://api.github.com/user/repos?sort=updated&per_page=8', token, gh),
  ]);

  const items = (Array.isArray(notifs) ? notifs : []).map((n) => ({
    id: String(n.id),
    title: n.subject?.title || 'Notification',
    type: n.subject?.type || 'Update',
    reason: n.reason || '',
    repo: n.repository?.full_name || '',
    unread: Boolean(n.unread),
    updatedAt: n.updated_at,
    url: githubHtmlUrl(n.subject?.url || null, n.repository?.html_url || 'https://github.com/notifications'),
  }));

  // A GitHub thread keeps its id when new activity arrives, so the id + update time is one notification.
  const notifications: NotificationRow[] = items.map((n) => ({
    source_notification_id: `${n.id}:${n.updatedAt}`,
    title: n.title,
    body: `${n.type} · ${n.repo}${n.reason ? ` · ${n.reason.replace(/_/g, ' ')}` : ''}`,
    destination_url: n.url,
    created_at: n.updatedAt,
    source_metadata: { type: n.type, reason: n.reason, repo: n.repo },
  }));

  return {
    view: {
      kind: 'github',
      unreadCount: items.filter((n) => n.unread).length,
      notifications: items,
      repos: (Array.isArray(repos) ? repos : []).map((r) => ({
        id: r.id,
        name: r.full_name,
        description: r.description || '',
        language: r.language || '',
        stars: r.stargazers_count || 0,
        isPrivate: Boolean(r.private),
        updatedAt: r.pushed_at || r.updated_at,
        url: r.html_url,
      })),
    },
    notifications,
  };
}

// ── Google Drive ─────────────────────────────────────────────────────────────
async function driveFeed(token: string) {
  const fields = 'files(id,name,mimeType,modifiedTime,webViewLink,iconLink,owners(displayName),lastModifyingUser(displayName,me))';
  const data = await getJson(
    `https://www.googleapis.com/drive/v3/files?pageSize=20&orderBy=modifiedTime%20desc&q=trashed%3Dfalse&fields=${encodeURIComponent(fields)}`,
    token,
  );

  const files = (data.files || []).map((f: Record<string, any>) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedAt: f.modifiedTime,
    url: f.webViewLink,
    iconLink: f.iconLink,
    modifiedBy: f.lastModifyingUser?.displayName || '',
    modifiedByMe: Boolean(f.lastModifyingUser?.me),
  }));

  // Drive has no notification feed. The honest signal: a file someone ELSE changed in the last 3 days.
  const since = Date.now() - 3 * 24 * 60 * 60 * 1000;
  const notifications: NotificationRow[] = files
    .filter((f: any) => !f.modifiedByMe && f.modifiedBy && new Date(f.modifiedAt).getTime() > since)
    .map((f: any) => ({
      source_notification_id: `${f.id}:${f.modifiedAt}`,
      title: f.name,
      body: `Edited by ${f.modifiedBy}`,
      destination_url: f.url,
      created_at: f.modifiedAt,
      source_metadata: { mimeType: f.mimeType },
    }));

  return { view: { kind: 'google-drive', files }, notifications };
}

const FEEDS: Record<SupportedAppId, (token: string) => Promise<{ view: unknown; notifications: NotificationRow[] }>> = {
  gmail: gmailFeed,
  github: githubFeed,
  'google-drive': driveFeed,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const user = await requireAuthUser(req);
    const { appId } = await req.json();
    if (!appId || !(appId in APP_OAUTH_CONFIG)) {
      return errorResponse('Unsupported application.', 400, 'unsupported_app');
    }
    const safeAppId = appId as SupportedAppId;

    let account;
    let accessToken;
    try {
      ({ account, accessToken } = await getValidAccessToken(user.id, safeAppId));
    } catch (err) {
      return errorResponse(err instanceof Error ? err.message : 'Not connected', 409, 'reconnect');
    }

    let feed;
    try {
      feed = await FEEDS[safeAppId](accessToken);
    } catch (err) {
      if (err instanceof ProviderAuthError) {
        await markAccountStatus(account.id, 'expired', err.message);
        return errorResponse('Your sign-in for this app expired. Please connect it again.', 409, 'reconnect');
      }
      await markAccountStatus(account.id, 'error', err instanceof Error ? err.message : 'Sync failed');
      throw err;
    }

    const admin = getAdminClient();
    const ids = feed.notifications.map((n) => n.source_notification_id);

    if (feed.notifications.length) {
      // ignoreDuplicates keeps the user's own "read" flag on rows we already stored.
      const { error: upErr } = await admin.from('app_notifications').upsert(
        feed.notifications.map((n) => ({
          ...n,
          user_id: user.id,
          connected_account_id: account.id,
          app_id: safeAppId,
          title: n.title.slice(0, 300) || 'Notification',
          source_metadata: n.source_metadata || {},
        })),
        { onConflict: 'user_id,app_id,source_notification_id', ignoreDuplicates: true },
      );
      if (upErr) throw new Error(upErr.message);
    }

    // Anything the provider no longer reports as new (read in Gmail, done on GitHub) is read here too.
    let staleQuery = admin
      .from('app_notifications')
      .update({ is_read: true })
      .eq('user_id', user.id)
      .eq('app_id', safeAppId)
      .eq('is_read', false);
    if (ids.length) {
      staleQuery = staleQuery.not('source_notification_id', 'in', `(${ids.map((i) => `"${i.replace(/"/g, '')}"`).join(',')})`);
    }
    await staleQuery;

    await admin
      .from('connected_accounts')
      .update({ last_sync_at: new Date().toISOString(), connection_status: 'active', last_error: null })
      .eq('id', account.id);

    const { data: stored } = await admin
      .from('app_notifications')
      .select('*')
      .eq('user_id', user.id)
      .eq('app_id', safeAppId)
      .order('created_at', { ascending: false })
      .limit(50);

    return jsonResponse({
      account: {
        app_id: account.app_id,
        account_email: account.account_email,
        account_name: account.account_name,
        account_avatar_url: account.account_avatar_url,
      },
      view: feed.view,
      notifications: stored || [],
    });
  } catch (err) {
    if (err instanceof Response) return err;
    return errorResponse(err instanceof Error ? err.message : 'Failed to load app data', 500);
  }
});
