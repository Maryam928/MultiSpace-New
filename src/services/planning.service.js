/**
 * Smart planner working hours, saved per user in `planning_availability`
 * (migration 20261216120000). Until that migration is applied, every call
 * reports `missing: true` and the planner keeps using this device's copy.
 */
import { supabase } from '../lib/supabase';

const COLUMNS = 'time_zone, days, breaks, unavailable, updated_at';

function isMissingTable(error) {
  if (!error) return false;
  const message = error.message || '';
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (/planning_availability/.test(message) && /not find|does not exist/i.test(message))
  );
}

/** Row -> availability object used by src/lib/planning. */
function fromRow(row) {
  return {
    timeZone: row.time_zone,
    days: row.days || {},
    breaks: row.breaks || [],
    unavailable: row.unavailable || [],
    updatedAt: row.updated_at,
  };
}

/** @returns {Promise<{data: object|null, missing: boolean, error: Error|null}>} */
export async function getPlanningAvailability(userId) {
  if (!userId) return { data: null, missing: false, error: null };
  const { data, error } = await supabase
    .from('planning_availability')
    .select(COLUMNS)
    .eq('user_id', userId)
    .maybeSingle();
  if (isMissingTable(error)) return { data: null, missing: true, error: null };
  if (error) return { data: null, missing: false, error };
  return { data: data ? fromRow(data) : null, missing: false, error: null };
}

/** Saves the editable availability (clock strings, ISO time off) for the signed-in user. */
export async function savePlanningAvailability(userId, value) {
  if (!userId) return { data: null, missing: false, error: new Error('Not signed in') };
  const row = {
    user_id: userId,
    time_zone: value.timeZone,
    days: value.days,
    breaks: value.breaks || [],
    unavailable: value.unavailable || [],
  };
  const { data, error } = await supabase
    .from('planning_availability')
    .upsert(row, { onConflict: 'user_id' })
    .select(COLUMNS)
    .single();
  if (isMissingTable(error)) return { data: null, missing: true, error: null };
  if (error) return { data: null, missing: false, error };
  return { data: fromRow(data), missing: false, error: null };
}
