import { supabase } from '../lib/supabase';
import { forgetShared, sharedRead } from '../lib/requestDedupe';
import { ensureTrashLoaded, withoutTrashed } from './hiddenItems.service';

const COLUMNS_LEGACY = 'id,user_id,workspace_id,title,description,starts_at,duration_minutes,impact,status,event_type,created_at,updated_at';
const COLUMNS = `${COLUMNS_LEGACY},location,prep_lead_minutes`;

// location / prep_lead_minutes arrive with migration 20261218120000. Until it is
// applied, reads and writes fall back to the original columns.
function isMissingColumn(error) {
  if (!error) return false;
  const message = error.message || '';
  return error.code === '42703' || error.code === 'PGRST204' || /location|prep_lead_minutes/.test(message) && /column|schema cache/i.test(message);
}
function isMissingTable(error, table) {
  if (!error) return false;
  const message = error.message || '';
  return error.code === '42P01' || error.code === 'PGRST205' || (message.includes(table) && /not find|does not exist/i.test(message));
}

/** Identical reads made close together (several screens on one load) share one request. */
export async function listImportantEvents(workspaceId = null, userId = null) {
  const [res] = await Promise.all([
    sharedRead('important_events', [workspaceId, userId], () => fetchImportantEvents(workspaceId, userId)),
    ensureTrashLoaded(),
  ]);
  // Events of a trashed Space wait there with it.
  return res.data ? { ...res, data: withoutTrashed('event', res.data) } : res;
}

async function fetchImportantEvents(workspaceId = null, userId = null) {
  const run = (columns) => {
    let query = supabase.from('important_events').select(columns);
    if (workspaceId && userId) {
      // In a Space schedule, load that Space's shared events plus the caller's
      // own events (which remain private Busy blocks there). RLS still decides
      // which shared events a Viewer is allowed to read.
      const isUuid = (value) => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(String(value));
      if (isUuid(workspaceId) && isUuid(userId)) {
        query = query.or(`workspace_id.eq.${workspaceId},user_id.eq.${userId}`);
      } else {
        query = query.eq('workspace_id', workspaceId);
      }
    } else if (workspaceId) {
      query = query.eq('workspace_id', workspaceId);
    }
    return query.order('starts_at', { ascending: true });
  };
  const res = await run(COLUMNS);
  if (isMissingColumn(res.error)) return run(COLUMNS_LEGACY);
  return res;
}

export async function saveImportantEvent(userId, event, id = null) {
  forgetShared('important_events|');
  const row = {
    user_id: userId, workspace_id: event.workspace_id || null,
    title: event.title.trim(), description: event.description?.trim() || null,
    starts_at: new Date(event.starts_at).toISOString(),
    duration_minutes: event.duration_minutes ? Number(event.duration_minutes) : null,
    impact: event.impact || 'medium', status: event.status || 'scheduled', event_type: event.event_type || 'other',
  };
  const extra = {};
  if (event.location !== undefined) extra.location = event.location?.trim() || null;
  if (event.prep_lead_minutes !== undefined) {
    extra.prep_lead_minutes = event.prep_lead_minutes === '' || event.prep_lead_minutes == null ? null : Number(event.prep_lead_minutes);
  }
  const run = (values, columns) => {
    const query = id ? supabase.from('important_events').update(values).eq('id', id) : supabase.from('important_events').insert(values);
    return query.select(columns).single();
  };
  const res = await run({ ...row, ...extra }, COLUMNS);
  if (isMissingColumn(res.error)) {
    // Without the migration the extra fields can't be stored: save the rest.
    const legacy = await run(row, COLUMNS_LEGACY);
    return { ...legacy, droppedFields: Object.keys(extra).length > 0 };
  }
  return res;
}

/* ── Preparation tasks (important_event_tasks) ─────────────── */
export function listEventPrepLinks() {
  return sharedRead('important_event_tasks', null, fetchEventPrepLinks);
}

async function fetchEventPrepLinks() {
  const res = await supabase.from('important_event_tasks').select('task_id,event_id').limit(5000);
  if (isMissingTable(res.error, 'important_event_tasks')) return { data: [], missing: true, error: null };
  return { data: res.data || [], missing: false, error: res.error || null };
}
export async function linkPrepTask(eventId, taskId) {
  forgetShared('important_event_tasks|');
  const res = await supabase.from('important_event_tasks').insert({ event_id: eventId, task_id: taskId }).select('task_id,event_id').single();
  if (isMissingTable(res.error, 'important_event_tasks')) return { data: null, missing: true, error: null };
  return { data: res.data || null, missing: false, error: res.error || null };
}
export async function unlinkPrepTask(taskId) {
  forgetShared('important_event_tasks|');
  const { error } = await supabase.from('important_event_tasks').delete().eq('task_id', taskId);
  return { error: error || null };
}
export async function deleteImportantEvent(id) { forgetShared('important_events|'); forgetShared('important_event_tasks|'); return supabase.from('important_events').delete().eq('id', id); }
export async function listScheduleProposals(workspaceId = null) {
  let query = supabase.from('schedule_proposals').select('*');
  if (workspaceId) query = query.like('source_key', `space:${workspaceId}:%`);
  else query = query.not('source_key', 'like', 'space:%');
  return query.order('created_at', { ascending: false });
}
export async function recordProposal(userId, insight, workspaceId = null) {
  const sourceKey = workspaceId ? `space:${workspaceId}:${insight.id}` : insight.id;
  return supabase.from('schedule_proposals').insert({
    user_id: userId,
    source_key: sourceKey,
    title: insight.title,
    explanation: insight.explanation,
    impact: insight.impact,
    proposal: {
      kind: insight.kind,
      eventId: insight.event?.id || null,
      taskIds: insight.tasks.map((task) => task.id),
      suggestedTaskId: insight.suggestedTaskId,
      recommendation: insight.recommendation,
      suggestedDeadline: insight.suggestedDeadline,
    },
  }).select().single();
}
export async function updateProposalStatus(id, status) {
  return supabase.from('schedule_proposals').update({ status }).eq('id', id).select().single();
}
