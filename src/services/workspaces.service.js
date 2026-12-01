/**
 * MultiSpace · Workspace (Space) Service
 * ---------------------------------------
 * Handles all database interactions for spaces/workspaces with Supabase.
 * Respects Row Level Security and filters by user_id.
 */
import { supabase } from '../lib/supabase';

const WORKSPACE_COLUMNS = 'id, user_id, name, description, icon, color, type, is_archived, created_at, updated_at';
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

  const [spacesRes, membersRes] = await Promise.all([
    supabase
      .from('workspaces')
      .select(WORKSPACE_COLUMNS)
      .eq('is_archived', false)
      .order('created_at', { ascending: true }),
    // RLS lets a member read only their own membership rows. `role` is the
    // source of truth for viewer / editor, so the UI never guesses it again.
    supabase.from('workspace_members').select('workspace_id, role').eq('user_id', userId),
  ]);

  if (spacesRes.error) return { data: [], error: spacesRes.error };

  const roles = new Map(
    (membersRes.data || []).map((row) => [row.workspace_id, row.role]),
  );
  return {
    data: (spacesRes.data || []).map((space) => ({
      ...space,
      role: roles.get(space.id) || null,
    })),
    error: null,
  };
}

/**
 * Fetches a single workspace by ID for a user.
 */
export async function getWorkspaceById(workspaceId) {
  if (!supabase || !workspaceId) return { data: null, error: null };
  return supabase.from('workspaces').select(WORKSPACE_COLUMNS).eq('id', workspaceId).maybeSingle();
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

/**
 * Local storage fallback for soft-deleted spaces
 */
const TRASH_SPACES_KEY = 'ms-trash-spaces';

export function getLocalTrashSpaces() {
  try {
    const raw = localStorage.getItem(TRASH_SPACES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function softDeleteSpaceLocally(space) {
  try {
    const list = getLocalTrashSpaces();
    const existing = list.find((s) => s.id === space.id);
    if (!existing) {
      list.push({ ...space, deleted_at: new Date().toISOString() });
      localStorage.setItem(TRASH_SPACES_KEY, JSON.stringify(list));
    }
  } catch (err) {
    console.error('Failed to save soft-deleted space locally', err);
  }
}

export function restoreSpaceLocally(spaceId) {
  try {
    const list = getLocalTrashSpaces().filter((s) => s.id !== spaceId);
    localStorage.setItem(TRASH_SPACES_KEY, JSON.stringify(list));
  } catch (err) {
    console.error('Failed to restore space locally', err);
  }
}

export function purgeSpaceLocally(spaceId) {
  restoreSpaceLocally(spaceId);
}

/**
 * Soft deletes a space (moves to trash)
 */
export async function softDeleteWorkspace(space, userId) {
  softDeleteSpaceLocally(space);
  if (!supabase || !userId) return { error: null };

  try {
    const res = await supabase
      .from('workspaces')
      .update({ is_archived: true, updated_at: new Date().toISOString() })
      .eq('id', space.id)
      .eq('user_id', userId);
    return { error: res.error };
  } catch {
    return { error: null };
  }
}

/**
 * Restores a soft-deleted space from trash
 */
export async function restoreWorkspace(spaceId, userId) {
  restoreSpaceLocally(spaceId);
  if (!supabase || !userId) return { error: null };

  try {
    const res = await supabase
      .from('workspaces')
      .update({ is_archived: false, updated_at: new Date().toISOString() })
      .eq('id', spaceId)
      .eq('user_id', userId);
    return { error: res.error };
  } catch {
    return { error: null };
  }
}

/**
 * Deletes a space and its cascading records permanently from Supabase.
 */
export async function deleteWorkspace(workspaceId, userId) {
  purgeSpaceLocally(workspaceId);
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  return supabase
    .from('workspaces')
    .delete()
    .eq('id', workspaceId)
    .eq('user_id', userId);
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
