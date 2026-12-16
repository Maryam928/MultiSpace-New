/**
 * MultiSpace · Connected Apps Service
 * -----------------------------------
 * Handles web app launchers and desktop shortcuts for MultiSpace workspaces.
 *
 * Architecture Notes:
 *  - This version implements a secure App Launcher (fast one-click external launches).
 *  - It strictly enforces safe protocol verification (no javascript:/data: URLs).
 *  - Prepared with clean extensibility for future Phase 10b OAuth integrations.
 *  - It does NOT claim to read emails or modify third-party accounts without OAuth.
 */
import { supabase } from '../lib/supabase';
import { forgetShared, sharedRead } from '../lib/requestDedupe';

const APP_COLUMNS =
  'id, user_id, workspace_id, app_name, app_url, icon, color, created_at, updated_at';
const SHARED_APP_COLUMNS =
  'id, workspace_id, app_name, app_url, icon, color, created_at, updated_at';

/**
 * Curated preset suggestions categorized by workspace type.
 */
export const SUGGESTED_APPS = {
  work: [
    {
      name: 'Gmail',
      url: 'https://mail.google.com',
      icon: 'mail',
      color: 'rose',
      description: 'Email & communication',
    },
    {
      name: 'LinkedIn',
      url: 'https://www.linkedin.com',
      icon: 'briefcase',
      color: 'sky',
      description: 'Professional network & career',
    },
    {
      name: 'Google Calendar',
      url: 'https://calendar.google.com',
      icon: 'calendar',
      color: 'sky',
      description: 'Meetings, schedules & agendas',
    },
    {
      name: 'Microsoft Teams',
      url: 'https://teams.microsoft.com',
      icon: 'message-square',
      color: 'violet',
      description: 'Team chat, calls & collaboration',
    },
  ],
  coding: [
    {
      name: 'GitHub',
      url: 'https://github.com',
      icon: 'git-branch',
      color: 'violet',
      description: 'Repositories, PRs & issues',
    },
    {
      name: 'VS Code Web',
      url: 'https://vscode.dev',
      icon: 'terminal',
      color: 'sky',
      description: 'Lightweight web code editor',
    },
    {
      name: 'Stack Overflow',
      url: 'https://stackoverflow.com',
      icon: 'terminal',
      color: 'peach',
      description: 'Developer questions & answers',
    },
  ],
  study: [
    {
      name: 'Google Drive',
      url: 'https://drive.google.com',
      icon: 'database',
      color: 'mint',
      description: 'Cloud storage & shared lecture notes',
    },
    {
      name: 'Google Docs',
      url: 'https://docs.google.com',
      icon: 'book-open',
      color: 'sky',
      description: 'Collaborative writing & research papers',
    },
    {
      name: 'Notion',
      url: 'https://www.notion.so',
      icon: 'sparkles',
      color: 'lavender',
      description: 'Notes, knowledge base & study wikis',
    },
  ],
  personal: [
    {
      name: 'Google Calendar',
      url: 'https://calendar.google.com',
      icon: 'calendar',
      color: 'sky',
      description: 'Personal events, birthdays & routines',
    },
    {
      name: 'Spotify',
      url: 'https://open.spotify.com',
      icon: 'music',
      color: 'mint',
      description: 'Music, podcasts & study playlists',
    },
    {
      name: 'YouTube',
      url: 'https://www.youtube.com',
      icon: 'palette',
      color: 'rose',
      description: 'Tutorials, documentaries & video lectures',
    },
    {
      name: 'Todoist',
      url: 'https://todoist.com',
      icon: 'book-open',
      color: 'peach',
      description: 'Habit tracking & daily personal to-dos',
    },
  ],
};

/**
 * Returns suggestions appropriate for a given workspace type,
 * or all standard suggestions if workspace type is general or custom.
 */
export function getSuggestionsForSpaceType(spaceType) {
  if (spaceType && SUGGESTED_APPS[spaceType]) {
    return SUGGESTED_APPS[spaceType];
  }
  // Default general set
  return [
    ...SUGGESTED_APPS.work.slice(0, 2),
    ...SUGGESTED_APPS.coding.slice(0, 2),
    ...SUGGESTED_APPS.study.slice(0, 2),
  ];
}

/**
 * Validates and normalizes application URLs and links.
 * Automatically adds https:// to bare web addresses.
 * Rejects dangerous schemes like javascript:, data:, and file:.
 */
export function validateAppUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, normalizedUrl: '', error: 'URL or app protocol is required.' };
  }

  let cleaned = rawUrl.trim();
  const lower = cleaned.toLowerCase();

  // Block dangerous schemes
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return {
      valid: false,
      normalizedUrl: '',
      error: 'Unsafe URL scheme detected. Only secure web links and registered app protocols are allowed.',
    };
  }

  // Check known app protocols
  const knownProtocols = ['mailto:', 'vscode:', 'slack:', 'teams:', 'notion:', 'spotify:'];
  if (knownProtocols.some((proto) => lower.startsWith(proto))) {
    return { valid: true, normalizedUrl: cleaned, error: null };
  }

  // If no scheme, default to https://
  if (!/^https?:\/\//i.test(cleaned) && !/^[a-zA-Z0-9_-]+:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }

  // Verify web URL format
  try {
    const parsed = new URL(cleaned);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return {
        valid: false,
        normalizedUrl: '',
        error: 'Only HTTP and HTTPS web URLs or registered app protocols are supported.',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        valid: false,
        normalizedUrl: '',
        error: 'Please enter a valid website domain (e.g. https://github.com).',
      };
    }
    return { valid: true, normalizedUrl: parsed.toString(), error: null };
  } catch {
    return { valid: false, normalizedUrl: '', error: 'Invalid URL format.' };
  }
}

/**
 * Retrieves app shortcuts shared in a workspace. RLS limits this to members;
 * omit user_id so a read-only member only receives the app listing itself.
 */
export async function getAppsForWorkspace(workspaceId) {
  if (!supabase || !workspaceId) return { data: [], error: null };
  return supabase
    .from('connected_apps')
    .select(SHARED_APP_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });
}

/**
 * Retrieves all connected apps for a user across all spaces.
 */
export async function getAllAppsForUser(userId) {
  if (!supabase || !userId) return { data: [], error: null };
  return sharedRead('connected_apps', userId, async () => supabase
    .from('connected_apps')
    .select(APP_COLUMNS)
    .order('created_at', { ascending: false }));
}

/**
 * Connects a new application shortcut to a workspace.
 */
export async function createConnectedApp(args) {
  forgetShared('connected_apps|');
  return createConnectedAppNow(args);
}

async function createConnectedAppNow({
  userId,
  workspaceId,
  appName,
  appUrl,
  icon = 'globe',
  color = 'violet',
}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  if (!userId || !workspaceId) {
    return { data: null, error: new Error('User and Workspace identifiers are required.') };
  }

  const trimmedName = (appName || '').trim();
  if (!trimmedName) {
    return { data: null, error: new Error('Application name is required.') };
  }

  const urlCheck = validateAppUrl(appUrl);
  if (!urlCheck.valid) {
    return { data: null, error: new Error(urlCheck.error) };
  }

  const row = {
    user_id: userId,
    workspace_id: workspaceId,
    app_name: trimmedName,
    app_url: urlCheck.normalizedUrl,
    icon: icon || 'globe',
    color: color || 'violet',
  };

  return supabase
    .from('connected_apps')
    .insert(row)
    .select(APP_COLUMNS)
    .single();
}

/**
 * Updates an existing connected application.
 */
export async function updateConnectedApp(appId, userId, patch) {
  forgetShared('connected_apps|');
  if (!supabase || !appId || !userId) {
    return { data: null, error: new Error('Missing app or user identifier.') };
  }

  const updates = {
    updated_at: new Date().toISOString(),
  };

  if (patch.appName !== undefined || patch.app_name !== undefined) {
    const name = (patch.appName || patch.app_name || '').trim();
    if (!name) return { data: null, error: new Error('App name cannot be empty.') };
    updates.app_name = name;
  }

  if (patch.appUrl !== undefined || patch.app_url !== undefined) {
    const urlCheck = validateAppUrl(patch.appUrl || patch.app_url);
    if (!urlCheck.valid) return { data: null, error: new Error(urlCheck.error) };
    updates.app_url = urlCheck.normalizedUrl;
  }

  if (patch.icon !== undefined) updates.icon = patch.icon;
  if (patch.color !== undefined) updates.color = patch.color;
  if (patch.workspaceId !== undefined || patch.workspace_id !== undefined) {
    updates.workspace_id = patch.workspaceId || patch.workspace_id;
  }

  return supabase
    .from('connected_apps')
    .update(updates)
    .eq('id', appId)
    .eq('user_id', userId)
    .select(APP_COLUMNS)
    .single();
}

/**
 * Deletes a connected application record.
 */
export async function deleteConnectedApp(appId, userId) {
  forgetShared('connected_apps|');
  if (!supabase || !appId || !userId) {
    return { data: null, error: new Error('Supabase client is not configured') };
  }

  return supabase
    .from('connected_apps')
    .delete()
    .eq('id', appId)
    .eq('user_id', userId);
}
