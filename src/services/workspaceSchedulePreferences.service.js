import { supabase } from '../lib/supabase';

const TABLE = 'workspace_schedule_preferences';
const COLUMNS = 'workspace_id, plan_style, view_mode, updated_by, updated_at';

function isMissingTable(error) {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205' ||
    (error.message || '').includes(TABLE) && /not find|does not exist/i.test(error.message || '');
}

export async function getWorkspaceSchedulePreferences(workspaceId) {
  if (!supabase || !workspaceId) return { data: null, missing: false, error: null };
  const { data, error } = await supabase
    .from(TABLE)
    .select(COLUMNS)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (isMissingTable(error)) return { data: null, missing: true, error: null };
  return { data: data || null, missing: false, error };
}

export async function saveWorkspaceSchedulePreferences(workspaceId, userId, value) {
  if (!supabase || !workspaceId || !userId) {
    return { data: null, missing: false, error: new Error('Schedule preferences are unavailable.') };
  }
  const { data, error } = await supabase
    .from(TABLE)
    .upsert({
      workspace_id: workspaceId,
      plan_style: value.plan_style,
      view_mode: value.view_mode,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'workspace_id' })
    .select(COLUMNS)
    .single();
  if (isMissingTable(error)) return { data: null, missing: true, error: null };
  return { data: data || null, missing: false, error };
}

export function subscribeWorkspaceSchedulePreferences(workspaceId, onChange) {
  if (!supabase || !workspaceId || typeof onChange !== 'function') return () => {};
  const channel = supabase
    .channel(`workspace-schedule-preferences:${workspaceId}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: TABLE,
      filter: `workspace_id=eq.${workspaceId}`,
    }, (payload) => onChange(payload.new || null))
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}
