/**
 * Self-service account deletion.
 *
 * Order matters:
 *  1. check the database function exists (so nothing is removed if it doesn't);
 *  2. remove the person's stored files through the Storage API — everything under
 *     "<userId>/" (Space files, Code Vault ZIPs, journey photos, avatar), the legacy
 *     "code-vault/<userId>/" folder, and files other members uploaded to Spaces this
 *     person owns (those Spaces are deleted with the account);
 *  3. delete the account: the database cascades to all of the person's rows.
 */
import { supabase } from '../lib/supabase';

const BUCKET = 'space-files';
const PAGE = 1000;

/** Every object path under `prefix` (folders are walked recursively). */
async function listAll(prefix) {
  const out = [];
  const queue = [prefix];
  while (queue.length) {
    const folder = queue.shift();
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await supabase.storage.from(BUCKET).list(folder, { limit: PAGE, offset });
      if (error || !data?.length) break;
      for (const entry of data) {
        const full = `${folder}/${entry.name}`;
        if (entry.id) out.push(full); // a file
        else queue.push(full);        // a folder
      }
      if (data.length < PAGE) break;
    }
  }
  return out;
}

/** True when account deletion is available on this server (the migration is applied). */
export async function isAccountDeletionAvailable() {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('delete_my_account', { p_check_only: true });
  return !error && data === true;
}

/**
 * Deletes the signed-in account and all of its data.
 * `ownedSpaceIds` are the Spaces this person owns (removed with the account);
 * `suspendedOwnedSpaceIds` the suspended ones among them.
 * Returns { error, filesLeft } — filesLeft counts stored files that could not be removed.
 */
export async function deleteMyAccount({ userId, ownedSpaceIds = [], suspendedOwnedSpaceIds = [] }) {
  if (!supabase || !userId) return { error: new Error('Not signed in'), filesLeft: 0 };

  if (!(await isAccountDeletionAvailable())) {
    return { error: new Error('ACCOUNT_DELETION_UNAVAILABLE'), filesLeft: 0 };
  }

  // Suspended Spaces lock their files; resume the person's own ones (they are being
  // deleted anyway) so their stored files can be removed.
  for (const id of suspendedOwnedSpaceIds) {
    await supabase.rpc('set_space_suspended', { p_workspace_id: id, p_suspended: false });
  }

  // Files other members uploaded to Spaces this person owns.
  let memberFiles = [];
  if (ownedSpaceIds.length) {
    const { data } = await supabase.from('files').select('storage_path').in('workspace_id', ownedSpaceIds);
    memberFiles = (data || []).map((row) => row.storage_path).filter(Boolean);
  }

  const paths = [...new Set([
    ...(await listAll(userId)),
    ...(await listAll(`code-vault/${userId}`)),
    ...memberFiles,
  ])];

  let filesLeft = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    const { data, error } = await supabase.storage.from(BUCKET).remove(batch);
    if (error) filesLeft += batch.length;
    else filesLeft += Math.max(0, batch.length - (data?.length || 0));
  }

  const { error } = await supabase.rpc('delete_my_account', { p_check_only: false });
  if (error) return { error, filesLeft };

  // The session belongs to a user that no longer exists: clear it from this browser.
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  return { error: null, filesLeft };
}
