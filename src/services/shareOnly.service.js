/**
 * Share Only: independent Space copies with optional published updates.
 *
 * Every call goes through SECURITY DEFINER RPCs that check the signed-in user
 * on the server (see 20261231120000_share_only_distribution.sql). The client
 * never sends an owner id, and the share_* tables are closed to direct access.
 *
 * Publishing a file copies its object once into
 *   share-only/<publication id>/<random id>/<file name>
 * which nobody can change or delete afterwards. Recipients read it only through
 * their own files row.
 */
import { supabase } from '../lib/supabase';
import { STORAGE_BUCKET } from './files.service';
import { buildSharedObjectPath } from '../lib/shareOnly';

export { SHARE_DECISIONS } from '../lib/shareOnly';

function unavailable() {
  return { data: null, error: new Error('Supabase client is not configured') };
}

function normalizeError(error) {
  if (!error) return null;
  const message = String(error.message || 'Request failed');
  if (error.code === 'PGRST202' || /share_[a-z_]+\(/.test(message) || /function public\.share_/.test(message)) {
    return Object.assign(new Error('Share Only is not set up in Supabase yet. Apply 20261231120000_share_only_distribution.sql.'), { code: 'share_only_missing' });
  }
  return Object.assign(new Error(message.replace(/^.*ERROR:\s*/, '')), { code: error.code });
}

async function rpc(name, args) {
  if (!supabase) return unavailable();
  const res = await supabase.rpc(name, args);
  return { data: res.data ?? null, error: normalizeError(res.error) };
}

// ── Owner ──────────────────────────────────────────────────────────────────
export function getPublishOverview(workspaceId) {
  return rpc('share_publish_overview', { p_workspace_id: workspaceId });
}

export function getShareDistribution(workspaceId) {
  return rpc('share_list_distribution', { p_workspace_id: workspaceId });
}

/**
 * Publishes the selected items as one release.
 * @param {string} workspaceId source Space
 * @param {Array<{kind:string,id:string,needs_copy?:boolean,storage_path?:string,title?:string}>} items
 * @param {string[]} removeResourceIds published resources to mark as removed
 * @param {string} note optional update note
 */
export async function publishShareContent(workspaceId, items, removeResourceIds = [], note = '') {
  if (!supabase) return unavailable();
  const ensured = await rpc('share_ensure_publication', { p_workspace_id: workspaceId });
  if (ensured.error) return ensured;
  const publicationId = ensured.data;

  const payload = [];
  for (const item of items) {
    const entry = { kind: item.kind, id: item.id };
    if (item.kind === 'file' && item.needs_copy && item.storage_path) {
      const target = buildSharedObjectPath(publicationId, item.storage_path);
      const { error } = await supabase.storage.from(STORAGE_BUCKET).copy(item.storage_path, target);
      if (error) {
        return { data: null, error: Object.assign(new Error(`Could not copy “${item.title || 'file'}”: ${error.message}`), { code: 'copy_failed' }) };
      }
      entry.object_path = target;
    }
    payload.push(entry);
  }

  return rpc('share_publish', {
    p_workspace_id: workspaceId,
    p_items: payload,
    p_remove: removeResourceIds.length ? removeResourceIds : null,
    p_note: note?.trim() ? note.trim() : null,
  });
}

// ── Recipient ──────────────────────────────────────────────────────────────
export function listMyShareInstances() {
  return rpc('share_list_my_instances', {});
}

export function getShareInstance(workspaceId) {
  return rpc('share_instance_overview', { p_workspace_id: workspaceId });
}

export function reviewShareUpdate(workspaceId, releaseId) {
  return rpc('share_review_update', { p_workspace_id: workspaceId, p_release_id: releaseId });
}

export function acceptShareUpdate(workspaceId, releaseId, decisions) {
  return rpc('share_apply_update', {
    p_workspace_id: workspaceId,
    p_release_id: releaseId,
    p_decisions: decisions && Object.keys(decisions).length ? decisions : null,
  });
}

export function rejectShareUpdate(workspaceId, releaseId) {
  return rpc('share_reject_update', { p_workspace_id: workspaceId, p_release_id: releaseId });
}
