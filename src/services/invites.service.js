/**
 * Space invites.
 * Owners invite by email. Invitees accept inside the app after they sign in
 * with that same email. There is no separate invite email.
 */
import { supabase } from '../lib/supabase';
import { DEFAULT_SPACE_VIEW_PERMISSIONS, normalizeSpaceViewPermissions } from '../lib/spaceViewPermissions';

function missingClient() {
  return { data: null, error: new Error('Supabase client is not configured') };
}

function normalizeRpcError(error) {
  if (!error) return null;
  const message = error.message || 'Request failed';
  if (message.includes('update_space_member_access')) {
    return new Error('Member access editing is not enabled in Supabase yet. Apply 20261225120000_manage_space_member_access.sql after 20261224120000_viewer_space_content_permissions.sql.');
  }
  if (message.includes('list_invite_suggestions') || message.includes('invite_user_to_workspace')) {
    return new Error('Choosing people you know is not set up in Supabase yet. Apply 20261231130000_invite_suggestions_and_accept_notice.sql.');
  }
  if (message.includes('invite_to_workspace') || message.includes('list_my_invites') || error.code === 'PGRST202') {
    return new Error('Space invites are not set up in Supabase yet. Run the space invites SQL migration, then try again.');
  }
  return new Error(message.replace(/^.*ERROR:\s*/, ''));
}

export function parseInviteEmails(raw) {
  const parts = String(raw || '')
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(parts)].slice(0, 10);
}

const ROLES_STORAGE_KEY = 'ms-space-roles';

export function getLocalSpaceRoles() {
  try {
    return JSON.parse(localStorage.getItem(ROLES_STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

export function setLocalSpaceRole(workspaceId, role) {
  try {
    const roles = getLocalSpaceRoles();
    roles[workspaceId] = role;
    localStorage.setItem(ROLES_STORAGE_KEY, JSON.stringify(roles));
  } catch {}
}

export function getLocalSpaceRole(workspaceId, fallback = 'viewer') {
  const roles = getLocalSpaceRoles();
  return roles[workspaceId] || fallback;
}

export async function inviteToWorkspace(workspaceId, emails, role = 'viewer', viewPermissions = DEFAULT_SPACE_VIEW_PERMISSIONS) {
  if (!supabase) return missingClient();
  // Record assigned role locally for these space invites/members
  try {
    const rolesKey = `ms-invite-roles-${workspaceId}`;
    const stored = JSON.parse(localStorage.getItem(rolesKey) || '{}');
    emails.forEach((email) => {
      stored[email.toLowerCase()] = role;
    });
    localStorage.setItem(rolesKey, JSON.stringify(stored));
  } catch {}

  const res = await supabase.rpc('invite_to_workspace', {
    p_workspace_id: workspaceId,
    p_emails: emails,
    p_role: role,
    p_view_permissions: normalizeSpaceViewPermissions(viewPermissions),
  });
  return { data: res.data || [], error: normalizeRpcError(res.error) };
}

/** People the current user already deals with (chat, contacts, shared Spaces). No emails. */
export async function listInviteSuggestions() {
  if (!supabase) return missingClient();
  const res = await supabase.rpc('list_invite_suggestions');
  return { data: res.data || [], error: normalizeRpcError(res.error) };
}

/** Invites one known person by user id; the server looks up their email. */
export async function inviteUserToWorkspace(workspaceId, userId, role = 'viewer', viewPermissions = DEFAULT_SPACE_VIEW_PERMISSIONS) {
  if (!supabase) return missingClient();
  const res = await supabase.rpc('invite_user_to_workspace', {
    p_workspace_id: workspaceId,
    p_user_id: userId,
    p_role: role,
    p_view_permissions: normalizeSpaceViewPermissions(viewPermissions),
  });
  return { data: res.data || null, error: normalizeRpcError(res.error) };
}

export async function listMyInvites() {
  if (!supabase) return { data: [], error: null };
  const res = await supabase.rpc('list_my_invites');
  if (res.error) {
    if (res.error.code === 'PGRST202' || /list_my_invites/.test(res.error.message || '')) {
      return { data: [], error: null };
    }
    return { data: [], error: normalizeRpcError(res.error) };
  }
  return { data: Array.isArray(res.data) ? res.data : [], error: null };
}

export async function listSpacePeople(workspaceId) {
  if (!supabase || !workspaceId) return { data: null, error: null };
  const res = await supabase.rpc('list_space_people', { p_workspace_id: workspaceId });
  return { data: res.data, error: normalizeRpcError(res.error) };
}

export async function respondToInvite(inviteId, accept) {
  if (!supabase) return missingClient();
  const res = await supabase.rpc('respond_to_invite', {
    p_invite_id: inviteId,
    p_accept: accept,
  });
  return { data: res.data, error: normalizeRpcError(res.error) };
}

export async function revokeInvite(inviteId) {
  if (!supabase) return missingClient();
  const res = await supabase.rpc('revoke_invite', { p_invite_id: inviteId });
  return { data: res.data, error: normalizeRpcError(res.error) };
}

export async function removeSpaceMember(workspaceId, userId) {
  if (!supabase) return missingClient();
  const res = await supabase.rpc('remove_space_member', {
    p_workspace_id: workspaceId,
    p_user_id: userId,
  });
  return { data: res.data, error: normalizeRpcError(res.error) };
}

export async function updateSpaceMemberAccess(workspaceId, userId, role, viewPermissions) {
  if (!supabase) return missingClient();
  const res = await supabase.rpc('update_space_member_access', {
    p_workspace_id: workspaceId,
    p_user_id: userId,
    p_role: role,
    p_view_permissions: viewPermissions == null ? null : normalizeSpaceViewPermissions(viewPermissions),
  });
  return { data: res.data, error: normalizeRpcError(res.error) };
}

export async function leaveSpace(workspaceId) {
  if (!supabase) return missingClient();
  const res = await supabase.rpc('leave_space', { p_workspace_id: workspaceId });
  return { data: res.data, error: normalizeRpcError(res.error) };
}
