/**
 * MultiSpace · Workspace (Space) Service
 * ---------------------------------------
 * Handles all database interactions for spaces/workspaces with Supabase.
 * Respects Row Level Security and filters by user_id.
 */
import { supabase } from '../lib/supabase';
import { hideItem, unhideItem, purgeEntity, processStorageCleanupJobs, isSpaceOwnerForUser } from './hiddenItems.service';
import { normalizeSpaceViewPermissions } from '../lib/spaceViewPermissions';

const WORKSPACE_COLUMNS = 'id, user_id, name, description, icon, color, type, is_archived, created_at, updated_at';
// Shared suspension (freeze) columns, added by 20261231150000_space_suspension_freeze.sql.
const WORKSPACE_READ_COLUMNS = `${WORKSPACE_COLUMNS}, is_suspended, suspended_at`;

function isMissingSuspensionColumn(error) {
  return error?.code === '42703' || /is_suspended|suspended_at/.test(error?.message || '');
}
const SUSPENDED_SPACES_KEY = 'ms-suspended-spaces';

export function getLocalSuspendedSpaces() {
  try {
    return JSON.parse(localStorage.getItem(SUSPENDED_SPACES_KEY) || '[]');
  } catch {
    return [];
  }
}

export function isSpaceSuspendedLocally(workspaceId) {
  const list = getLocalSuspendedSpaces();
  return list.includes(workspaceId);
}

export function setSpaceSuspendedLocally(workspaceId, suspended) {
  try {
    let list = getLocalSuspendedSpaces();
    if (suspended) {
      if (!list.includes(workspaceId)) list.push(workspaceId);
    } else {
      list = list.filter((id) => id !== workspaceId);
    }
    localStorage.setItem(SUSPENDED_SPACES_KEY, JSON.stringify(list));
  } catch {}
}

export const DEFAULT_STARTER_SPACES = [
  {
    name: 'Study',
    type: 'study',
    color: 'sky',
    icon: 'book-open',
    description: 'Operating systems, databases and exam prep.',
  },
  {
    name: 'Coding',
    type: 'coding',
    color: 'violet',
    icon: 'braces',
    description: 'MultiSpace itself, side projects and practice repos.',
  },
  {
    name: 'Work',
    type: 'work',
    color: 'peach',
    icon: 'briefcase',
    description: 'Internship tasks, meetings and reports.',
  },
  {
    name: 'Personal',
    type: 'personal',
    color: 'mint',
    icon: 'heart',
    description: 'Health, errands, reading and family plans.',
  },
];

/**
 * Fetches all active workspaces for a user.
 */
export async function getMyWorkspaces(userId) {
  if (!supabase || !userId) return { data: [], error: null };

  const listSpaces = (cols) => supabase
    .from('workspaces')
    .select(cols)
    .eq('is_archived', false)
    .order('created_at', { ascending: true });
  const [firstSpacesRes, membersRes] = await Promise.all([
    listSpaces(WORKSPACE_READ_COLUMNS),
    // RLS lets a member read only their own membership rows. `role` is the
    // source of truth for viewer / editor, so the UI never guesses it again.
    supabase.from('workspace_members').select('workspace_id, role, view_permissions').eq('user_id', userId),
  ]);

  // Before the freeze migration the columns do not exist: read without them.
  const spacesRes = firstSpacesRes.error && isMissingSuspensionColumn(firstSpacesRes.error)
    ? await listSpaces(WORKSPACE_COLUMNS)
    : firstSpacesRes;
  if (spacesRes.error) return { data: [], error: spacesRes.error };

  const roles = new Map(
    (membersRes.data || []).map((row) => [row.workspace_id, {
      role: row.role,
      view_permissions: normalizeSpaceViewPermissions(row.view_permissions),
    }]),
  );
  return {
    data: (spacesRes.data || []).map((space) => ({
      ...space,
      role: roles.get(space.id)?.role || null,
      view_permissions: roles.get(space.id)?.view_permissions || null,
    })),
    error: null,
  };
}

/**
 * Fetches a single workspace by ID for a user.
 */
export async function getWorkspaceById(workspaceId) {
  if (!supabase || !workspaceId) return { data: null, error: null };
  const res = await supabase.from('workspaces').select(WORKSPACE_READ_COLUMNS).eq('id', workspaceId).maybeSingle();
  if (res.error && isMissingSuspensionColumn(res.error)) {
    return supabase.from('workspaces').select(WORKSPACE_COLUMNS).eq('id', workspaceId).maybeSingle();
  }
  return res;
}

/**
 * Creates a new space in Supabase.
 */
export async function createWorkspace({ userId, name, description, icon, color, type }) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  const row = {
    user_id: userId,
    name: (name || '').trim(),
    description: description ? description.trim() : null,
    icon: icon || 'folder',
    color: color || 'violet',
    type: type || 'custom',
    is_archived: false,
  };

  return supabase
    .from('workspaces')
    .insert(row)
    .select(WORKSPACE_COLUMNS)
    .single();
}

/**
 * Updates an existing space in Supabase.
 */
export async function updateWorkspace(workspaceId, userId, patch) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  const updates = {
    updated_at: new Date().toISOString(),
  };

  if (patch.name !== undefined) updates.name = patch.name.trim();
  if (patch.description !== undefined) updates.description = patch.description ? patch.description.trim() : null;
  if (patch.icon !== undefined) updates.icon = patch.icon;
  if (patch.color !== undefined) updates.color = patch.color;
  if (patch.type !== undefined) updates.type = patch.type;
  if (patch.is_archived !== undefined) updates.is_archived = Boolean(patch.is_archived);
  if (patch.is_suspended !== undefined) {
    setSpaceSuspendedLocally(workspaceId, Boolean(patch.is_suspended));
  }

  return supabase
    .from('workspaces')
    .update(updates)
    .eq('id', workspaceId)
    .eq('user_id', userId)
    .select(WORKSPACE_COLUMNS)
    .single();
}

/** Space owners archive a Space for everyone; members can hide it personally. */
export async function softDeleteWorkspace(space, userId) {
  if (space?.id && userId) {
    const owner = await isSpaceOwnerForUser(space.id, userId);
    if (owner.error) return { error: owner.error };
    if (owner.isOwner) {
      const { data, error } = await supabase
        .from('workspaces')
        .update({ is_archived: true, updated_at: new Date().toISOString() })
        .eq('id', space.id)
        .eq('user_id', userId)
        .select('id')
        .maybeSingle();
      if (error) return { error };
      if (!data) return { error: new Error('Only the Space owner can delete this Space.') };
      return { error: null, shared: true };
    }
  }
  return hideItem({ type: 'space', id: space.id, workspaceId: space.id, userId });
}

/**
 * Restores a Space from the trash.
 * - Personally hidden Space → removes the hidden row.
 * - Space archived before the personal trash existed (is_archived = true, owner only)
 *   → un-archives it, which makes it visible to every member again.
 */
export async function restoreWorkspace(spaceId, userId, { archived = false } = {}) {
  if (!supabase || !userId) return { error: new Error('Not signed in') };
  if (!archived) return unhideItem({ type: 'space', id: spaceId, userId });

  const { data, error } = await supabase
    .from('workspaces')
    .update({ is_archived: false, updated_at: new Date().toISOString() })
    .eq('id', spaceId)
    .eq('user_id', userId)
    .select('id');
  if (error) return { error };
  if (!data?.length) return { error: new Error('Only the space owner can restore this space.') };
  return { error: null };
}

/** Spaces the user owns that were archived before the personal trash existed. */
export async function getMyArchivedWorkspaces(userId) {
  if (!supabase || !userId) return { data: [], error: null };
  const { data, error } = await supabase
    .from('workspaces')
    .select(WORKSPACE_COLUMNS)
    .eq('user_id', userId)
    .eq('is_archived', true)
    .order('updated_at', { ascending: false });
  return { data: data || [], error };
}

/**
 * Deletes a Space permanently for every member (owner only, enforced by RLS),
 * through purge_entity. Its files are queued for Storage removal in the same
 * transaction and cleaned up afterwards.
 */
export async function deleteWorkspace(workspaceId, userId, options) {
  const res = await purgeEntity('space', workspaceId, options);
  if (!res.error) await processStorageCleanupJobs();
  return res;
}

/**
 * Seeds default starter spaces for a user if they have no spaces yet.
 */
export async function seedDefaultWorkspaces(userId) {
  if (!supabase || !userId) return { data: [], error: null };

  const starterRows = DEFAULT_STARTER_SPACES.map((space) => ({
    user_id: userId,
    ...space,
    is_archived: false,
  }));

  return supabase
    .from('workspaces')
    .insert(starterRows)
    .select(WORKSPACE_COLUMNS);
}
