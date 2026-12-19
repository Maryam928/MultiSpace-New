import { processStorageCleanupJobs } from './hiddenItems.service';
import { supabase } from '../lib/supabase';
import { STORAGE_BUCKET, generateStoragePath, getSignedFileUrl } from './files.service';
export { journeyProgress } from '../features/journey/journeyProgress';
export async function listJourneys() {
  const { data: journeys, error } = await supabase.from('journeys').select('*, journey_milestones(*, journey_milestone_tasks(task_id))').order('updated_at', { ascending: false });
  if (error || !journeys?.length) return { data: journeys || [], error };
  const ids = journeys.map((j) => j.id);
  const checkins = await supabase.from('journey_checkins').select('*, journey_checkin_media(*)').in('journey_id', ids).order('checkin_date', { ascending: false });
  const result = (journeys || []).map((journey) => ({ ...journey,
    milestones: (journey.journey_milestones || []).map((milestone) => ({
      ...milestone,
      task_ids: (milestone.journey_milestone_tasks || []).map((link) => link.task_id),
    })).sort((a,b) => a.position-b.position),
    checkins: (checkins.data || []).filter((c) => c.journey_id === journey.id),
  }));
  return { data: result, error: checkins.error };
}
export async function saveJourney(userId, values, id = null) {
  const row = { user_id:userId, workspace_id:values.workspace_id || null, title:values.title.trim(), description:values.description?.trim() || null, target_date:values.target_date || null, progress_mode:values.progress_mode || 'equal' };
  const q = id ? supabase.from('journeys').update(row).eq('id',id) : supabase.from('journeys').insert(row);
  return q.select().single();
}
export async function saveJourneyProgressMode(id, progressMode) {
  return supabase.from('journeys').update({ progress_mode: progressMode }).eq('id', id);
}
export async function deleteJourney(id) { return supabase.from('journeys').delete().eq('id',id); }
export async function linkTaskToMilestone(journeyId, milestoneId, taskId) {
  return supabase.from('journey_milestone_tasks').insert({ journey_id: journeyId, milestone_id: milestoneId, task_id: taskId });
}
export async function unlinkTaskFromMilestone(milestoneId, taskId) {
  return supabase.from('journey_milestone_tasks').delete().eq('milestone_id', milestoneId).eq('task_id', taskId);
}
export async function saveMilestone(journeyId, values, id = null) {
  const row = { journey_id:journeyId, title:values.title.trim(), description:values.description?.trim() || null, target_date:values.target_date || null, status:values.status || 'not_started', progress:Number(values.progress)||0, weight:Number(values.weight)||1, position:Number(values.position)||0 };
  const q = id ? supabase.from('journey_milestones').update(row).eq('id',id) : supabase.from('journey_milestones').insert(row);
  return q.select().single();
}
export async function deleteMilestone(id) { return supabase.from('journey_milestones').delete().eq('id',id); }
/** Today's date where the person is. toISOString() is UTC: yesterday, just after midnight in Cairo. */
function localToday() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
export async function saveCheckin(journeyId, values, id = null) {
  const row={journey_id:journeyId,description:values.description?.trim()||null,achievements:values.achievements?.trim()||null,checkin_date:values.checkin_date||localToday(),milestone_id:values.milestone_id||null};
  if (!id && values.milestones) row.milestone_snapshot=values.milestones.map(({id:milestoneId,title,status,progress,weight})=>({id:milestoneId,title,status,progress,weight}));
  const q=id?supabase.from('journey_checkins').update(row).eq('id',id):supabase.from('journey_checkins').insert(row);
  return q.select().single();
}
export async function deleteCheckin(id) { return supabase.from('journey_checkins').delete().eq('id',id); }
export async function deleteJourneyMediaObject(path) { return supabase.storage.from(STORAGE_BUCKET).remove([path]); }
/**
 * Removes photos whose journey / check-in is already deleted. The database keeps a list of
 * them (storage_cleanup_jobs), so one that fails now is tried again later.
 */
export async function removeJourneyPhotos(media = []) {
  const paths = (media || []).map((item) => item.storage_path).filter(Boolean);
  if (!paths.length) return;
  try { await supabase.storage.from(STORAGE_BUCKET).remove(paths); } catch { /* stays on the list */ }
  processStorageCleanupJobs().catch(() => {});
}
export async function uploadCheckinImages(userId, checkinId, files) {
  const out=[];
  for (const file of files) {
    if (!file.type.startsWith('image/') || file.size > 10*1024*1024) return { data:out, error:new Error('Choose images up to 10 MB each.') };
    const path=generateStoragePath(userId,'journey',file.name);
    const {error:uploadError}=await supabase.storage.from(STORAGE_BUCKET).upload(path,file,{upsert:false});
    if(uploadError) return {data:out,error:uploadError};
    const {data,error}=await supabase.from('journey_checkin_media').insert({checkin_id:checkinId,user_id:userId,storage_path:path,file_name:file.name,mime_type:file.type,file_size:file.size}).select().single();
    if(error){await supabase.storage.from(STORAGE_BUCKET).remove([path]);return {data:out,error};}
    out.push(data);
  }
  return {data:out,error:null};
}
export async function getJourneyImageUrl(path) { return getSignedFileUrl(path,{expiresIn:3600}); }
