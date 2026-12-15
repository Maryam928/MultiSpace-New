/**
 * Per-user Space preferences (Suspend / Isolate).
 * Reads go through RLS (own rows only); writes go through set_space_preference,
 * which checks Space access and that only the owner suspends.
 */
import { supabase } from '../lib/supabase';

function isMissing(error) {
  const text = `${error?.message || ''} ${error?.details || ''}`;
  return ['PGRST202', 'PGRST205', '42P01', '42883'].includes(error?.code)
    || /space_user_preferences|set_space_preference/.test(text) && /does not exist|not find|schema cache/i.test(text);
}

const NOT_SET_UP = 'Isolate is not set up in Supabase yet. Apply 20261231140000_space_user_preferences.sql.';
const FREEZE_NOT_SET_UP = 'Suspend is not set up in Supabase yet. Apply 20261231150000_space_suspension_freeze.sql.';

/** Returns { data: rows | null, missing } — data is null when the table is not there yet. */
export async function listMySpacePreferences() {
  if (!supabase) return { data: null, missing: true, error: null };
  const { data, error } = await supabase
    .from('space_user_preferences')
    .select('workspace_id, is_isolated, is_suspended');
  if (error) return { data: null, missing: isMissing(error), error };
  return { data: data || [], missing: false, error: null };
}

/** Personal isolation only. Suspension is not touched. */
export async function setSpacePreference(workspaceId, { isolated } = {}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  const { data, error } = await supabase.rpc('set_space_preference', {
    p_workspace_id: workspaceId,
    p_is_isolated: isolated === undefined ? null : Boolean(isolated),
    p_is_suspended: null,
  });
  if (error) {
    if (isMissing(error)) return { data: null, missing: true, error: new Error(NOT_SET_UP) };
    if (/only_owner_can_suspend/.test(error.message || '')) return { data: null, error: new Error('Only the Space owner can suspend it.') };
    return { data: null, error };
  }
  return { data, error: null };
}

/** Owner only: freezes (or unfreezes) the Space for every member. Isolation is not touched. */
export async function setSpaceSuspendedShared(workspaceId, suspended) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  const { data, error } = await supabase.rpc('set_space_suspended', {
    p_workspace_id: workspaceId,
    p_suspended: Boolean(suspended),
  });
  if (error) {
    const text = `${error.message || ''} ${error.details || ''}`;
    if (error.code === 'PGRST202' || /set_space_suspended/.test(text) && /not find|does not exist|schema cache/i.test(text)) {
      return { data: null, missing: true, error: new Error(FREEZE_NOT_SET_UP) };
    }
    if (/only_owner_can_suspend/.test(error.message || '')) return { data: null, error: new Error('Only the Space owner can suspend or resume it.') };
    return { data: null, error };
  }
  return { data, error: null };
}

/** True when a write failed because the Space is suspended (frozen). */
export function isSpaceSuspendedError(error) {
  return /space_suspended/.test(`${error?.message || ''} ${error?.hint || ''}`);
}
