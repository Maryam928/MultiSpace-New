import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, CalendarDays, Camera, CheckCircle2, Clock, Compass, Flag, ImagePlus, Link2, Map as MapIcon, Mountain, PenLine, Pencil, Plus, Rocket, Settings2, Sparkles, Star, Target, Trash2, TrendingUp, Trophy, Unlink } from 'lucide-react';
import Button from '../components/ui/Button';
import Spinner from '../components/ui/Spinner';
import CountUp from '../components/ui/CountUp';
import Modal from '../components/ui/Modal';
import { Field, Input } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useFocus } from '../contexts/FocusContext';
import { computeTaskFocusMetrics, formatFocusDuration } from '../features/focus/focusTracking';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { listJourneys, saveJourney, deleteJourney, saveMilestone, deleteMilestone, saveCheckin, deleteCheckin, uploadCheckinImages, getJourneyImageUrl, removeJourneyPhotos, saveJourneyProgressMode, linkTaskToMilestone, unlinkTaskFromMilestone } from '../services/journey.service';
import { adjustMyTaskEstimate, createTask, taskErrorMessage, updateTask } from '../services/tasks.service';
import { journeyProgressDetails, taskFocusCredit, taskSizeMinutes, nextMilestonePosition } from '../features/journey/journeyProgress';
import { earlierMilestonesDone } from '../features/journey/milestoneOrder';
import { withoutTrashedLinks } from '../lib/trashFilter';
import { personalTaskView } from '../lib/taskAssignees';
import { workspaceChoiceLabel } from '../lib/workspaceLabels';

const initialJourney={title:'',description:'',target_date:'',workspace_id:''};
export default function JourneyPage(){
 const {user}=useAuth();const {workspaces,tasks:allTasks,trashedTasks,refreshWorkspaces,loading:workspaceLoading}=useWorkspaces();const {toast}=useToast();const {lang, t } = useT();
 const tr=(en,ar)=>lang==='ar'?ar:en;
 const [journeys,setJourneys]=useState([]),[selected,setSelected]=useState(''),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [journeyForm,setJourneyForm]=useState(initialJourney),[milestoneTitle,setMilestoneTitle]=useState(''),[milestoneTargetDate,setMilestoneTargetDate]=useState(''),[checkinText,setCheckinText]=useState(''),[images,setImages]=useState([]),[busy,setBusy]=useState(false),[preview,setPreview]=useState(null),[editMilestone,setEditMilestone]=useState(null),[editCheckin,setEditCheckin]=useState(null),[deletingJourney,setDeletingJourney]=useState(null),[deletingBusy,setDeletingBusy]=useState(false),[showCreate,setShowCreate]=useState(false),[settingsOpen,setSettingsOpen]=useState(false),[progressModeDraft,setProgressModeDraft]=useState('equal'),[taskSelections,setTaskSelections]=useState({}),[taskCreateMilestone,setTaskCreateMilestone]=useState(''),[taskDrafts,setTaskDrafts]=useState({}),[taskBusy,setTaskBusy]=useState(false),[taskOverrides,setTaskOverrides]=useState({}),[finishBusyId,setFinishBusyId]=useState('');
 const milestoneStatusSyncAttempts=useRef(new Set());
 const loadRequest=useRef(0); // only the newest load fills the page: a slower one would bring back statuses saved since
 const load=useCallback(async({silent=false}={})=>{if(!user?.id)return;const request=++loadRequest.current;if(!silent)setLoading(true);const r=await listJourneys();if(request!==loadRequest.current)return;if(r.error)setError(r.error.message);else{setJourneys(r.data||[]);setError('');setSelected((x)=>x&&r.data?.some(j=>j.id===x)?x:r.data?.[0]?.id||'');}setLoading(false);},[user?.id]);
 useEffect(()=>{load();},[load]);
 // Linked tasks in the Trash count as not linked; the link comes back when the task is restored.
 const journey=withoutTrashedLinks(journeys.find(j=>j.id===selected),trashedTasks);
 useEffect(()=>{
  setTaskOverrides(current=>{
   let changed=false;const next={...current};
   for(const [taskId,patch] of Object.entries(current)){
    const task=allTasks.find(row=>row.id===taskId);
    if(task&&Object.entries(patch).every(([key,value])=>task[key]===value)){delete next[taskId];changed=true;}
   }
   return changed?next:current;
  });
 },[allTasks]);
 const milestoneTaskStateKey=journey?JSON.stringify(journey.milestones.map(m=>[m.id,m.status,m.task_ids||[],(m.task_ids||[]).map(id=>{const task=allTasks.find(row=>row.id===id);return task?taskOverrides[id]?.status||task.status:null;})])):'';
 useEffect(()=>{
  if(!journey||workspaceLoading)return;
  for(const milestone of journey.milestones){
   if(milestone.status!=='completed')continue;
   const ids=milestone.task_ids||[];
   let nextStatus=null;
   // A Completed milestone without tasks stays Completed (only linked, unfinished tasks reopen it).
   if(ids.length===0)continue;
   {
    const tasks=ids.map(id=>{const task=allTasks.find(row=>row.id===id);return task?{...task,...taskOverrides[id]}:null;});
    if(tasks.some(task=>!task))continue;
    if(tasks.some(task=>task.status!=='done'&&task.status!=='completed'))nextStatus='in_progress';
   }
   if(!nextStatus)continue;
   const attemptKey=`${journey.id}:${milestone.id}:${nextStatus}:${ids.join(',')}:${milestoneTaskStateKey}`;
   if(milestoneStatusSyncAttempts.current.has(attemptKey))continue;
   milestoneStatusSyncAttempts.current.add(attemptKey);
   const ordered=journey.milestones.slice().sort((a,b)=>a.position-b.position);
   const index=ordered.findIndex(row=>row.id===milestone.id);
   const next=ordered[index+1];
   const updates=[{item:milestone,status:nextStatus}];
   if(nextStatus==='in_progress'&&next?.status==='in_progress')updates.push({item:next,status:'not_started'});
   setJourneys(current=>current.map(item=>item.id===journey.id?{...item,milestones:item.milestones.map(row=>{const update=updates.find(entry=>entry.item.id===row.id);return update?{...row,status:update.status}:row;})}:item));
   updates.forEach(({item,status})=>saveMilestone(journey.id,{...item,status},item.id).then(({error:err})=>{
    if(err){
     setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(entry=>entry.id===item.id&&entry.status===status?{...entry,status:item.status}:entry)}:row));
     toast({title:tr('Could not update milestone status','تعذّر تحديث حالة المرحلة'),description:err.message,type:'error'});
    }
   }));
  }
 },[milestoneTaskStateKey,journey?.id,workspaceLoading]);
 async function create(e){e.preventDefault();setBusy(true);const {error:err}=await saveJourney(user.id,journeyForm);if(err)toast({title:t('ui.could_not_create_journey'),description:err.message,type:'error'});else{setJourneyForm(initialJourney);await load({silent:true});toast({title:t('ui.journey_created'),type:'success'});}setBusy(false);}
 async function addMilestone(e){e.preventDefault();if(!journey||!milestoneTitle.trim())return;setBusy(true);const {data,error:err}=await saveMilestone(journey.id,{title:milestoneTitle,target_date:milestoneTargetDate||null,position:nextMilestonePosition(journey.milestones)});if(err)toast({title:t('ui.could_not_add_milestone'),description:err.message,type:'error'});else{setMilestoneTitle('');setMilestoneTargetDate('');setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:[...row.milestones,data].sort((a,b)=>a.position-b.position)}:row));}setBusy(false);}
 async function milestonePatch(item,patch){
  if(!journey)return;
  const previous=Object.fromEntries(Object.keys(patch).map(key=>[key,item[key]]));
  setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(m=>m.id===item.id?{...m,...patch}:m)}:row));
  const {error:err}=await saveMilestone(journey.id,{...item,...patch},item.id);
  if(err){setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(m=>m.id===item.id?{...m,...previous}:m)}:row));toast({title:t('ui.could_not_update_milestone'),description:err.message,type:'error'});}
 }
 // A milestone starts only after every earlier one is completed; taking one back also pauses the later ones that had started.
 async function changeMilestoneStatus(item,status){
  if(!journey||status===item.status||(status==='in_progress'&&!earlierMilestonesDone(journey.milestones,item.id)))return;
  const paused=item.status==='completed'?journey.milestones.filter(row=>row.position>item.position&&row.status==='in_progress'):[];
  await Promise.all([milestonePatch(item,{status}),...paused.map(row=>milestonePatch(row,{status:'not_started'}))]);
 }
 async function reopenForNewTask(milestone){
  if(!journey||milestone.status!=='completed')return;
  const ordered=journey.milestones.slice().sort((a,b)=>a.position-b.position);
  const next=ordered[ordered.findIndex(row=>row.id===milestone.id)+1];
  const changes=[{item:milestone,status:'in_progress'}];
  if(next?.status==='in_progress')changes.push({item:next,status:'not_started'});
  setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>{const change=changes.find(entry=>entry.item.id===item.id);return change?{...item,status:change.status}:item;})}:row));
  const results=await Promise.all(changes.map(({item,status})=>saveMilestone(journey.id,{...item,status},item.id)));
  results.forEach((result,index)=>{if(!result.error)return;const change=changes[index];setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>item.id===change.item.id&&item.status===change.status?{...item,status:change.item.status}:item)}:row));toast({title:tr('Task linked, but milestone status could not be saved','تم ربط المهمة لكن تعذّر حفظ حالة المرحلة'),description:result.error.message,type:'error'});});
 }
 async function finishMilestone(milestone,index,details){
  const noTasks=!(milestone.task_ids||[]).length; // nothing to track: it was finished before being added here
  if(!journey||finishBusyId||(!noTasks&&(details.totalTasks===0||details.completedTasks!==details.totalTasks)))return;
  const earlierDone=earlierMilestonesDone(journey.milestones,milestone.id);
  if(milestone.status==='not_started'&&!earlierDone)return;
  setFinishBusyId(milestone.id);
  const next=earlierDone?journey.milestones.slice().sort((a,b)=>a.position-b.position)[index+1]:undefined;
  setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>item.id===milestone.id?{...item,status:'completed',updated_at:new Date().toISOString()}:next?.id===item.id&&item.status==='not_started'?{...item,status:'in_progress'}:item)}:row));
  const {data:finished,error:finishError}=await saveMilestone(journey.id,{...milestone,status:'completed'},milestone.id);
  if(finishError){setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>item.id===milestone.id?{...item,status:milestone.status,updated_at:milestone.updated_at}:next?.id===item.id&&item.status==='not_started'?{...item,status:'not_started'}:item)}:row));setFinishBusyId('');toast({title:tr('Could not finish milestone','تعذّر إنهاء المرحلة'),description:finishError.message,type:'error'});return;}
  if(finished?.updated_at)setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>item.id===milestone.id?{...item,updated_at:finished.updated_at}:item)}:row));
  if(next&&next.status==='not_started'){
   const {error:nextError}=await saveMilestone(journey.id,{...next,status:'in_progress'},next.id);
   if(nextError){setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>item.id===next.id?{...item,status:next.status}:item)}:row));toast({title:tr('Milestone finished, next step not activated','انتهت المرحلة لكن لم يتم تفعيل التالية'),description:nextError.message,type:'error'});}
  }
  setFinishBusyId('');
 }
 const writableSpaces=workspaces.filter((space)=>!space.is_readonly&&!space.is_suspended);
 const canEditTask=(task)=>{const space=workspaces.find((item)=>item.id===task.workspace_id);return Boolean(space&&!space.is_readonly&&!space.is_suspended);};
 const journeyLinkableTasks=allTasks.flatMap((task)=>{
  const space=workspaces.find((item)=>item.id===task.workspace_id);
  if(!space||space.is_readonly||!['owner','editor'].includes(space.my_role))return [];
  const personalTask=personalTaskView(task,user?.id);
  if(!personalTask||['cancelled','canceled'].includes(String(personalTask.status||'').toLowerCase()))return [];
  const assigneeIds=new Set((task.assignees||[]).map((assignee)=>String(assignee.user_id)).filter(Boolean));
  if(assigneeIds.size>1)return [];
  return [personalTask];
 });
 const linkedMilestones=journey?(journey.milestones||[]).map((milestone)=>({...milestone,linkedTasks:[...new Set(milestone.task_ids||[])].map((id)=>{const task=allTasks.find((row)=>row.id===id);return task?{...task,...taskOverrides[id]}:null;}).filter(Boolean)})):[];
 // The running timer moves the linked task's numbers every second, before anything is saved.
 const {activeTask:focusTask,liveTaskFocusSeconds,unfinalizedSessionSeconds}=useFocus();
 const isFocusTask=(task)=>focusTask?.id!=null&&String(focusTask.id)===String(task.id);
 const focusCredit=(task)=>taskFocusCredit(task,isFocusTask(task)?liveTaskFocusSeconds:0);
 const progressDetails=journey?journeyProgressDetails(linkedMilestones,journey.progress_mode||'equal',focusCredit):{progress:0,totalTasks:0,completedTasks:0,totalMinutes:0,completedMinutes:0,missingEstimates:0,milestoneCount:0,milestones:[]};
 async function saveProgressMode(){
  if(!journey)return;
  const {error:err}=await saveJourneyProgressMode(journey.id,progressModeDraft);
  if(err){toast({title:tr('Could not save Journey settings','تعذّر حفظ إعدادات الرحلة'),description:err.message,type:'error'});return;}
  setJourneys((current)=>current.map((item)=>item.id===journey.id?{...item,progress_mode:progressModeDraft}:item));
  setSettingsOpen(false);
 }
 async function addLinkedTask(milestone){
  const taskId=taskSelections[milestone.id];if(!taskId||!journey)return;
  const {error:err}=await linkTaskToMilestone(journey.id,milestone.id,taskId);
  if(err){toast({title:tr('Could not link task','تعذّر ربط المهمة'),description:err.message,type:'error'});return;}
  setJourneys((current)=>current.map((item)=>item.id===journey.id?{...item,milestones:item.milestones.map((row)=>row.id===milestone.id?{...row,task_ids:[...(row.task_ids||[]),taskId]}:row)}:item));
  setTaskSelections((current)=>({...current,[milestone.id]:''}));
  await reopenForNewTask(milestone);
 }
 async function removeLinkedTask(milestone,task){
  const {error:err}=await unlinkTaskFromMilestone(milestone.id,task.id);
  if(err){toast({title:tr('Could not unlink task','تعذّر إلغاء ربط المهمة'),description:err.message,type:'error'});return;}
  setJourneys((current)=>current.map((item)=>item.id===journey.id?{...item,milestones:item.milestones.map((row)=>row.id===milestone.id?{...row,task_ids:(row.task_ids||[]).filter((id)=>id!==task.id)}:row)}:item));
 }
 async function toggleLinkedTask(task){
  const status=task.status==='done'?'todo':'done';
  const regressions=[];
  if(status==='todo'&&journey){
   const milestones=[...journey.milestones].sort((a,b)=>a.position-b.position);
   const affected=milestones.filter(item=>item.status==='completed'&&(item.task_ids||[]).includes(task.id));
   const changes=new Map(affected.map(item=>[item.id,{item,status:'in_progress'}]));
   for(const item of affected){const next=milestones[milestones.findIndex(row=>row.id===item.id)+1];if(next?.status==='in_progress'&&!changes.has(next.id))changes.set(next.id,{item:next,status:'not_started'});}
   regressions.push(...changes.values());
   if(regressions.length)setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>{const change=changes.get(item.id);return change?{...item,status:change.status}:item;})}:row));
  }
  setTaskOverrides(current=>({...current,[task.id]:{...current[task.id],status}}));
  const {data,error:err}=await updateTask(task.id,user.id,{status});
  if(err){setTaskOverrides(current=>{const next={...current};delete next[task.id];return next;});if(regressions.length)setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>{const previous=regressions.find(change=>change.item.id===item.id);return previous&&item.status===previous.status?{...item,status:previous.item.status}:item;})}:row));toast({title:tr('Could not update task','تعذّر تحديث المهمة'),description:taskErrorMessage(err,t),type:'error'});return;}
  setTaskOverrides(current=>({...current,[task.id]:{...current[task.id],status:data.status}}));
  if(regressions.length){const saves=await Promise.all(regressions.map(({item,status:changeStatus})=>saveMilestone(journey.id,{...item,status:changeStatus},item.id)));saves.forEach((result,index)=>{if(!result.error)return;const change=regressions[index];setJourneys(current=>current.map(row=>row.id===journey.id?{...row,milestones:row.milestones.map(item=>item.id===change.item.id&&item.status===change.status?{...item,status:change.item.status}:item)}:row));toast({title:tr('Task updated, but milestone status could not be saved','تم تحديث المهمة لكن تعذّر حفظ حالة المرحلة'),description:result.error.message,type:'error'});});}
  void refreshWorkspaces(true);
 }
 async function saveTaskEstimate(task,value,input){
  const minutes=Math.max(0,Math.round(Number(value)||0));
  if(minutes===Number(task.estimated_minutes||0))return;
  setTaskOverrides(current=>({...current,[task.id]:{...current[task.id],estimated_minutes:minutes}}));
  // The field is the time LEFT on my part: the difference is added or taken off (both the
  // planned time and the time left move by it, the same rule as the task window).
  const {data:fresh,error:err}=await adjustMyTaskEstimate(task.id,minutes-Number(task.estimated_minutes||0));
  const data=fresh?(personalTaskView(fresh,user?.id)||fresh):null;
  if(err){setTaskOverrides(current=>{const next={...current};delete next[task.id];return next;});if(input)input.value=String(task.estimated_minutes||0);toast({title:tr('Could not update the time left','تعذّر تحديث الوقت الباقي'),description:taskErrorMessage(err,t)||err.message,type:'error'});return;}
  setTaskOverrides(current=>({...current,[task.id]:{...current[task.id],estimated_minutes:data.estimated_minutes}}));
  await refreshWorkspaces(true);
 }
 async function createLinkedTask(event,milestone){
  event.preventDefault();
  const draft=taskDrafts[milestone.id]||{};
  if(!draft.title?.trim()||!draft.workspaceId)return;
  setTaskBusy(true);
  const created=await createTask({userId:user.id,workspaceId:draft.workspaceId,title:draft.title,status:'todo',priority:3,estimatedMinutes:draft.estimatedMinutes===''?0:Number(draft.estimatedMinutes),deadline:draft.deadline});
  if(created.error){setTaskBusy(false);toast({title:tr('Could not create task','تعذّر إنشاء المهمة'),description:created.error.message,type:'error'});return;}
  const linked=await linkTaskToMilestone(journey.id,milestone.id,created.data.id);
  setTaskBusy(false);
  setTaskCreateMilestone('');
  setTaskDrafts((current)=>({...current,[milestone.id]:undefined}));
  if(linked.error){void refreshWorkspaces(true);toast({title:tr('Task created but not linked','تم إنشاء المهمة دون ربطها'),description:linked.error.message,type:'error'});return;}
  setJourneys((current)=>current.map((item)=>item.id===journey.id?{...item,milestones:item.milestones.map((row)=>row.id===milestone.id?{...row,task_ids:[...(row.task_ids||[]),created.data.id]}:row)}:item));
  void refreshWorkspaces(true);
  await reopenForNewTask(milestone);
 }
 async function addCheckin(e){e.preventDefault();if(!journey)return;setBusy(true);const {data,error:err}=await saveCheckin(journey.id,{description:checkinText,achievements:checkinText,milestones:journey.milestones});if(err){toast({title:t('ui.could_not_save_checkin'),description:err.message,type:'error'});setBusy(false);return;}if(images.length){const up=await uploadCheckinImages(user.id,data.id,images);if(up.error)toast({title:t('ui.checkin_saved_image_upload_failed'),description:up.error.message,type:'error'});}setCheckinText('');setImages([]);await load({silent:true});setBusy(false);}
 async function openImage(media){const {signedUrl,error:err}=await getJourneyImageUrl(media.storage_path);if(err||!signedUrl){toast({title:t('ui.could_not_open_image'),description:err?.message,type:'error'});return;}setPreview({media,url:signedUrl});}
 async function move(item,delta){const ordered=[...journey.milestones].sort((a,b)=>a.position-b.position);const i=ordered.findIndex(m=>m.id===item.id),j=i+delta;if(j<0||j>=ordered.length)return;const [x]=ordered.splice(i,1);ordered.splice(j,0,x);for(let k=0;k<ordered.length;k++)await saveMilestone(journey.id,{...ordered[k],position:k},ordered[k].id);await load({silent:true});}
 // The journey first: its photos are removed only once it is really gone. Behind the app's own confirm dialog.
 async function confirmDeleteJourney(){
  const target=deletingJourney;if(!target)return;
  setDeletingBusy(true);
  const {error:err}=await deleteJourney(target.id);
  if(!err)await removeJourneyPhotos((target.checkins||[]).flatMap(c=>c.journey_checkin_media||[]));
  setDeletingBusy(false);
  if(err){toast({title:tr('Could not delete journey','تعذّر حذف الرحلة'),description:err.message,type:'error'});return;}
  setDeletingJourney(null);
  await load({silent:true});
  toast({title:tr('Journey deleted','تم حذف الرحلة'),type:'success'});
 }
 // ── Derived, display-only values (no new data; everything comes from the loaded journey) ──
 const ordered=journey?[...journey.milestones].sort((a,b)=>a.position-b.position):[];
 const doneCount=ordered.filter(m=>m.status==='completed').length;
 const activeCount=ordered.filter(m=>m.status==='in_progress').length;
 const upcomingCount=ordered.filter(m=>m.status==='not_started').length;
 const currentId=(ordered.find(m=>m.status==='in_progress')||ordered.find(m=>m.status==='not_started'))?.id;
 const percent=progressDetails.progress;
 const lastActivity=journey?(journey.checkins[0]?.checkin_date||journey.updated_at||journey.created_at):null;
 const weeks=journey?weeklyActivity(journey.checkins):[];
 const fmtDate=(d)=>d?new Intl.DateTimeFormat(lang==='ar'?'ar':undefined,{month:'short',day:'numeric',year:'numeric'}).format(new Date(String(d).length===10?`${d}T00:00:00`:d)):'—';
 const STATUS={completed:tr('Completed','مكتملة'),in_progress:tr('In progress','قيد التنفيذ'),not_started:tr('Not started','لم تبدأ')};

 return <div className="journey-page mx-auto max-w-6xl space-y-6">
  {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-200">{error}</p>}

  {/* ── Hero ── */}
  <section className="journey-hero relative overflow-clip rounded-3xl border border-ink-200/70 p-6 sm:p-8 dark:border-ink-800">
   <div className="pointer-events-none absolute -end-16 -top-20 size-72 rounded-full bg-brand-500/10 blur-3xl" aria-hidden="true"/>
   <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
    <div className="ms-stagger min-w-0">
     <h1 className="text-[30px] leading-tight font-bold tracking-tight text-ink-900 sm:text-[38px] dark:text-white">{tr('Your journey, ','رحلتك، ')}<span className="journey-script">{tr('your progress.','تقدّمك.')}</span></h1>
     {journey?<>
      <div className="mt-4 flex flex-wrap items-center gap-2">
       <h2 className="text-lg font-semibold text-ink-900 dark:text-white">{journey.title}</h2>
       {journey.target_date&&<span className="inline-flex items-center gap-1 rounded-full bg-white/70 px-2.5 py-1 text-xs font-medium text-ink-700 ring-1 ring-ink-200 dark:bg-ink-900/60 dark:text-ink-200 dark:ring-ink-700"><CalendarDays className="size-3.5"/>{tr('Target','الموعد المستهدف')} {fmtDate(journey.target_date)}</span>}
      </div>
      <p className="mt-1 max-w-xl text-sm text-ink-600 dark:text-ink-300">{journey.description||tr('Your progress, at your pace.','تقدّمك وفق إيقاعك الخاص.')}</p>
      <div className="mt-5 flex flex-wrap gap-2">
       <StatePill tone="done" icon={Trophy} value={doneCount} label={tr('completed','مكتملة')}/>
       <StatePill tone="active" icon={Sparkles} value={activeCount} label={tr('in progress','قيد التنفيذ')}/>
       <StatePill tone="next" icon={Flag} value={upcomingCount} label={tr('upcoming','قادمة')}/>
      </div>
     </>:<p className="mt-3 max-w-xl text-sm text-ink-600 dark:text-ink-300">{tr('Build a roadmap for learning, goals, or projects. Your progress comes from the milestones you track.','إنشاء مسار للتعلّم أو الأهداف أو المشاريع، ومتابعة التقدّم عبر المراحل.')}</p>}
    </div>
    {journey&&<div className="flex items-center gap-5 justify-self-start lg:justify-self-end">
     <ProgressRing value={percent} label={tr('overall','الإجمالي')}/>
    </div>}
   </div>

   {/* Journey switcher + actions */}
   <div className="relative mt-6 flex flex-wrap items-center gap-2 border-t border-ink-200/70 pt-4 dark:border-ink-800">
    {journeys.map(j=><button key={j.id} type="button" onClick={()=>setSelected(j.id)} aria-pressed={selected===j.id} className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${selected===j.id?'bg-ink-900 text-white dark:bg-white dark:text-ink-900':'bg-white/70 text-ink-700 ring-1 ring-ink-200 hover:bg-white dark:bg-ink-900/60 dark:text-ink-200 dark:ring-ink-700 dark:hover:bg-ink-800 dark:hover:text-white'}`}>{j.title}</button>)}
    <span className="flex w-full flex-wrap items-center gap-2 sm:ms-auto sm:w-auto">
     <Button size="sm" variant={showCreate||journeys.length===0?'soft':'secondary'} icon={Plus} onClick={()=>setShowCreate(v=>!v)} aria-expanded={showCreate||journeys.length===0}>{tr('New journey','رحلة جديدة')}</Button>
     {journey&&<Button size="sm" variant="secondary" icon={Settings2} onClick={()=>{setProgressModeDraft(journey.progress_mode||'equal');setSettingsOpen(true);}}>{tr('Settings','الإعدادات')}</Button>}
     {journey&&<Button size="sm" variant="ghost" icon={Trash2} onClick={()=>setDeletingJourney(journey)}>{tr('Delete','حذف')}</Button>}
    </span>
   </div>

   {(showCreate||(!loading&&journeys.length===0))&&<form onSubmit={async e=>{await create(e);setShowCreate(false);}} className="ms-item-in relative mt-4 grid gap-3 rounded-2xl bg-white/80 p-4 ring-1 ring-ink-200 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.4fr_1fr_1fr_auto] lg:items-end dark:bg-ink-900/70 dark:ring-ink-700">
    <Field label={tr('Title','العنوان')}><Input required maxLength={160} value={journeyForm.title} onChange={e=>setJourneyForm({...journeyForm,title:e.target.value})} placeholder={tr('Learn product design','تعلّم تصميم المنتجات')}/></Field>
    <Field label={tr('Description','الوصف')}><Input value={journeyForm.description} onChange={e=>setJourneyForm({...journeyForm,description:e.target.value})} placeholder={tr('What do you want to achieve?','الهدف من الرحلة…')}/></Field>
    <Field label={tr('Target date (optional)','التاريخ المستهدف (اختياري)')}><Input type="date" value={journeyForm.target_date} onChange={e=>setJourneyForm({...journeyForm,target_date:e.target.value})}/></Field>
    <Field label={tr('Related Space (optional)','مساحة مرتبطة (اختياري)')}><select className="h-10 w-full rounded-[10px] border border-ink-200 bg-white px-3 text-[13px] dark:border-ink-700 dark:bg-ink-850" value={journeyForm.workspace_id} onChange={e=>setJourneyForm({...journeyForm,workspace_id:e.target.value})}><option value="">{tr('Personal journey','رحلة شخصية')}</option>{workspaces.map(w=><option key={w.id} value={w.id}>{workspaceChoiceLabel(w,tr('Shared','مشتركة'))}</option>)}</select></Field>
    <Button type="submit" icon={Plus} loading={busy} className="h-10">{tr('Create journey','إنشاء الرحلة')}</Button>
   </form>}
  </section>

  {loading?<div className="flex min-h-48 items-center justify-center gap-3 text-sm text-ink-500"><Spinner className="size-6 text-brand-500"/>{tr('Loading journeys…','جارٍ تحميل الرحلات…')}</div>
  :journeys.length===0?<div className="flex flex-col items-center rounded-3xl border border-dashed border-ink-200 px-6 py-14 text-center dark:border-ink-800"><span className="ms-float grid size-16 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"><MapIcon className="size-7"/></span><h2 className="mt-4 text-lg font-semibold text-ink-900 dark:text-white">{tr('Your first journey starts here','تبدأ رحلتك الأولى من هنا')}</h2><p className="mt-1 max-w-sm text-sm text-ink-500">{tr('Create a journey above, then add milestones and weekly check-ins as you go.','البداية بإنشاء رحلة من فوق، وبعدها إضافة مراحل وتحديثات أسبوعية مع التقدّم.')}</p></div>
  :journey&&<>
   {/* ── Summary ── */}
   <section className="ms-stagger grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={tr('Journey summary','ملخص الرحلة')}>
    <SummaryTile icon={MapIcon} label={tr('Total milestones','إجمالي المراحل')} value={<CountUp value={ordered.length}/>}/>
    <SummaryTile icon={Trophy} label={tr('Completed','المكتملة')} value={<CountUp value={doneCount}/>}/>
    <SummaryTile icon={TrendingUp} label={tr('Current progress','التقدم الحالي')} value={percent===null?'—':<><CountUp value={percent}/>%</>}/>
    <SummaryTile icon={Clock} label={tr('Last activity','آخر نشاط')} value={<span className="text-lg">{fmtDate(lastActivity)}</span>}/>
   </section>

   <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)]">
    {/* ── Interactive timeline ── */}
    <section className="rounded-3xl border border-ink-200/70 bg-white p-5 sm:p-6 dark:border-ink-800 dark:bg-ink-900">
     <div className="flex items-end justify-between gap-3">
      <div><h2 className="text-xl font-semibold tracking-tight text-ink-900 dark:text-white">{tr('The path','المسار')}</h2><p className="mt-0.5 text-xs text-ink-500">{tr('Every milestone you reach moves the whole journey forward.','كل مرحلة بتوصلها بتحرّك الرحلة كلها لقدّام.')}</p></div>
     </div>
     {ordered.length===0&&<p className="mt-6 rounded-2xl bg-ink-50 p-5 text-center text-sm text-ink-500 dark:bg-ink-850">{tr('Add your first milestone below to draw the path.','إضافة أول مرحلة تحت بترسم المسار.')}</p>}
     <ol className="journey-path relative mt-6">
      {ordered.map((m,i)=>{const isCurrent=m.id===currentId;const Icon=m.status==='completed'?Trophy:MILESTONE_ICONS[i%MILESTONE_ICONS.length];const linked=journey.checkins.filter(c=>c.milestone_id===m.id).flatMap(c=>c.journey_checkin_media||[]);const linkedTasks=linkedMilestones.find(row=>row.id===m.id)?.linkedTasks||[];const milestoneDetails=journeyProgressDetails([{linkedTasks}],journey.progress_mode||'equal',focusCredit);const doneTime=formatFocusDuration(milestoneDetails.completedMinutes*60,lang),totalTime=formatFocusDuration(milestoneDetails.totalMinutes*60,lang);const milestoneContribution=progressDetails.milestones.find(row=>row.milestoneId===m.id);const locked=m.status!=='in_progress'&&!earlierMilestonesDone(journey.milestones,m.id);const canMarkDone=m.status!=='completed'&&!(locked&&m.status==='not_started')&&!(m.task_ids||[]).length;const canFinish=!(locked&&m.status==='not_started')&&milestoneDetails.totalTasks>0&&milestoneDetails.completedTasks===milestoneDetails.totalTasks;const usedTaskIds=new Set(journey.milestones.flatMap(row=>row.task_ids||[]));const availableTasks=journeyLinkableTasks.filter(task=>!usedTaskIds.has(task.id));
       return <Reveal as="li" key={m.id} className={`journey-step is-${m.status}${isCurrent?' is-current':''} relative flex gap-4 pb-7 last:pb-0`}>
        <div className="relative flex flex-col items-center">
         <span key={m.status} className={`journey-node z-10 grid size-11 shrink-0 place-items-center rounded-2xl ${m.status==='completed'?'ms-pop':''}`} aria-hidden="true"><Icon className="size-5" strokeWidth={1.8}/></span>
         {i<ordered.length-1&&<span className="journey-line absolute top-11 bottom-0 w-[3px] rounded-full"/>}
        </div>
        <div className="journey-card ms-lift min-w-0 flex-1 rounded-2xl border p-4">
         <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
           <div className="flex flex-wrap items-center gap-2">
            <p className={`font-semibold text-ink-900 transition-colors duration-300 dark:text-white ${m.status==='completed'?'text-[#247761] dark:!text-mint-200':''}`}>{m.title}</p>
            <span className={`journey-badge rounded-full px-2 py-0.5 text-[10.5px] font-semibold`}>{isCurrent&&m.status!=='completed'?tr('Current · ','الحالية · '):''}{STATUS[m.status]}</span>
           </div>
           {m.description&&<p className="mt-1 text-sm text-ink-600 dark:text-ink-300">{m.description}</p>}
           <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-500">
            {m.target_date&&<span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5"/>{tr('Target','الموعد')} {fmtDate(m.target_date)}</span>}
            {m.status==='completed'&&m.updated_at&&<span className="inline-flex items-center rounded-full bg-[#e8f5ef] px-2 py-0.5 font-medium text-[#247761] dark:bg-emerald-400/10 dark:text-mint-300">{tr('Completed','اكتملت')} · {fmtDate(m.updated_at)}</span>}
           </p>
           <p className="mt-2 text-xs font-medium text-brand-700 dark:text-brand-300"><span className="text-ink-500">{tr('Milestone','المرحلة')} · </span>{linkedTasks.length===0?(m.status==='completed'?<>{tr('No linked tasks · marked completed','لا توجد مهام مرتبطة · متعلَّمة مكتملة')} · <bdi dir="ltr">100%</bdi></>:<>{tr('No linked tasks','لا توجد مهام مرتبطة')} · <bdi dir="ltr">0%</bdi></>):journey.progress_mode==='weighted'?(milestoneDetails.missingEstimates?`${doneTime} / ${totalTime} ${tr('done · estimate needed','تم إنجازها · يلزم إدخال مدة')}`:`${doneTime} / ${totalTime} ${tr('done','تم إنجازها')} · ${milestoneDetails.progress}%`):`${milestoneDetails.completedTasks} / ${milestoneDetails.totalTasks} ${tr('tasks completed','مهام مكتملة')} · ${milestoneDetails.progress}%`}{' · '}{milestoneContribution?.contribution===null?tr(`Journey share ${milestoneContribution.share.toFixed(1)}% needs estimates`,`حصة الرحلة ${milestoneContribution.share.toFixed(1)}٪ وتحتاج مددًا مقدّرة`):<>{tr('Journey contribution','مساهمة الرحلة')} <bdi dir="ltr">{(milestoneContribution?.contribution||0).toFixed(1)} / {(milestoneContribution?.share||0).toFixed(1)}%</bdi></>}</p>
          </div>
          <div className="flex items-center gap-0.5 text-ink-500">
           <IconBtn label={tr('Move milestone earlier','نقل المرحلة لأعلى')} onClick={()=>move(m,-1)} disabled={i===0}><ArrowUp className="size-4"/></IconBtn>
           <IconBtn label={tr('Move milestone later','نقل المرحلة لأسفل')} onClick={()=>move(m,1)} disabled={i===ordered.length-1}><ArrowDown className="size-4"/></IconBtn>
           <IconBtn label={tr(`Edit ${m.title}`,`تعديل ${m.title}`)} onClick={()=>setEditMilestone(m)}><Pencil className="size-4"/></IconBtn>
           <IconBtn label={tr(`Delete ${m.title}`,`حذف ${m.title}`)} danger onClick={async()=>{await deleteMilestone(m.id);await load({silent:true});}}><Trash2 className="size-4"/></IconBtn>
          </div>
         </div>
         <div className="mt-3"><select aria-label={tr(`Status for ${m.title}`,`حالة ${m.title}`)} className="h-9 rounded-[10px] border border-ink-200 bg-white px-2 text-xs dark:border-ink-700 dark:bg-ink-850" value={m.status} aria-describedby={locked?`milestone-locked-${m.id}`:undefined} onChange={e=>changeMilestoneStatus(m,e.target.value)}><option value="not_started">{STATUS.not_started}</option><option value="in_progress" disabled={locked}>{STATUS.in_progress}</option><option value="completed" disabled={m.status!=='completed'}>{STATUS.completed}</option></select>{locked&&<p id={`milestone-locked-${m.id}`} className="mt-1.5 text-[11px] text-ink-500">{tr('Opens once all earlier milestones are completed.','تُفتح بعد اكتمال كل المراحل السابقة.')}</p>}</div>
         <div className="mt-4 border-t border-ink-100 pt-3 dark:border-ink-800">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-ink-700 dark:text-ink-200">{tr('Linked tasks','المهام المرتبطة')}</p><button type="button" className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-300" onClick={()=>{setTaskCreateMilestone(taskCreateMilestone===m.id?'':m.id);setTaskDrafts(current=>({...current,[m.id]:current[m.id]||{title:'',estimatedMinutes:'',deadline:'',workspaceId:(writableSpaces.find(space=>space.id===journey.workspace_id)||writableSpaces[0])?.id||''}}));}}>{taskCreateMilestone===m.id?tr('Cancel','إلغاء'):tr('Create task','إنشاء مهمة')}</button></div>
          {linkedTasks.length>0&&<div className="mt-2 space-y-2">{linkedTasks.map(task=>{const editable=canEditTask(task);const minutes=Number(task.estimated_minutes)||0;const taskContribution=milestoneContribution?.taskContributions.find(entry=>entry.taskId===task.id)?.share;const focusMetrics=computeTaskFocusMetrics(task,isFocusTask(task)?liveTaskFocusSeconds:0,isFocusTask(task)?unfinalizedSessionSeconds:0);const showLeft=task.status!=='done'&&focusMetrics.hasEstimate&&(focusMetrics.totalSpentSeconds>0||(isFocusTask(task)&&unfinalizedSessionSeconds>0));return <div key={task.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-ink-50 px-2.5 py-2 dark:bg-ink-850">
           <button type="button" disabled={!editable} onClick={()=>toggleLinkedTask(task)} aria-label={task.status==='done'?tr(`Reopen ${task.title}`,`إعادة فتح ${task.title}`):tr(`Complete ${task.title}`,`إكمال ${task.title}`)} className="grid size-7 shrink-0 place-items-center rounded-lg text-emerald-700 disabled:opacity-50 dark:text-mint-300">{task.status==='done'?<CheckCircle2 className="size-4"/>:<span className="size-4 rounded-full border border-ink-300 dark:border-ink-600"/>}</button>
           <span className={`min-w-0 flex-1 truncate text-xs ${task.status==='done'?'text-ink-400 line-through':'text-ink-800 dark:text-ink-100'}`} title={task.title}>{task.title}</span>
           <span className="shrink-0 text-[10px] text-ink-500" title={tr('This task share of Journey progress','حصة هذه المهمة من تقدم الرحلة')}>{taskContribution===null||taskContribution===undefined?tr('Estimate needed','يلزم إدخال مدة'):task.status==='done'?`+${taskContribution.toFixed(1)}% ${tr('Journey','الرحلة')}`:`${taskContribution.toFixed(1)}% ${tr('Journey share','من الرحلة')}`}</span>
           <span className="inline-flex items-center gap-1 text-[11px] text-ink-500"><Clock className="size-3"/>{showLeft?<span className="tabular-nums">{tr(`${formatFocusDuration(focusMetrics.remainingSeconds,lang)} left of ${formatTaskEstimate(taskSizeMinutes(task),tr)}`,`باقي ${formatFocusDuration(focusMetrics.remainingSeconds,lang)} من ${formatTaskEstimate(taskSizeMinutes(task),tr)}`)}</span>:formatTaskEstimate(taskSizeMinutes(task),tr)}</span>
           <label className="flex items-center gap-1 text-[10px] text-ink-500" title={tr('Time left in minutes','الوقت الباقي بالدقائق')}><span>{tr('min','د')}</span><input aria-label={tr(`Minutes left for ${task.title}`,`الدقائق الباقية للمهمة ${task.title}`)} type="number" min="0" step="5" disabled={!editable} defaultValue={minutes} key={`${task.id}-${minutes}`} onBlur={e=>saveTaskEstimate(task,e.target.value,e.currentTarget)} className="h-7 w-16 rounded-md border border-ink-200 bg-white px-1.5 text-xs text-ink-800 disabled:opacity-50 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-100"/></label>
           {journey.progress_mode==='weighted'&&!taskSizeMinutes(task)&&<span className="w-full ps-9 text-[11px] font-medium text-amber-700 dark:text-amber-300">{tr('Add an estimate to calculate weighted progress','مطلوب إضافة مدة مقدّرة لحساب التقدم الموزون')}</span>}
           <button type="button" onClick={()=>removeLinkedTask(m,task)} className="grid size-7 place-items-center rounded-lg text-ink-400 hover:bg-white hover:text-rose-600 dark:hover:bg-ink-900" aria-label={tr(`Unlink ${task.title}`,`إلغاء ربط ${task.title}`)}><Unlink className="size-3.5"/></button>
          </div>;})}</div>}
          {linkedTasks.length===0&&<p className="mt-1 text-[11px] text-ink-500">{tr('Link tasks to calculate this Journey from Task Manager work.','ربط المهام يحسب تقدم الرحلة من مهام مدير المهام.')}</p>}
          {availableTasks.length>0&&<div className="mt-2 flex gap-2"><select aria-label={tr(`Choose a task for ${m.title}`,`اختيار مهمة لـ ${m.title}`)} className="h-9 min-w-0 flex-1 rounded-[10px] border border-ink-200 bg-white px-2 text-xs dark:border-ink-700 dark:bg-ink-850" value={taskSelections[m.id]||''} onChange={e=>setTaskSelections(current=>({...current,[m.id]:e.target.value}))}><option value="">{tr('Choose existing task…','اختيار مهمة موجودة…')}</option>{availableTasks.map(task=><option key={task.id} value={task.id}>{task.title} · {formatTaskEstimate(task.estimated_minutes,tr)}</option>)}</select><Button size="sm" variant="secondary" icon={Link2} disabled={!taskSelections[m.id]} onClick={()=>addLinkedTask(m)}>{tr('Link','ربط')}</Button></div>}
          {taskCreateMilestone===m.id&&<form onSubmit={e=>createLinkedTask(e,m)} className="mt-3 grid gap-2 rounded-xl border border-ink-200 p-3 sm:grid-cols-2 dark:border-ink-700">
           <Input required maxLength={200} value={taskDrafts[m.id]?.title||''} onChange={e=>setTaskDrafts(current=>({...current,[m.id]:{...current[m.id],title:e.target.value}}))} placeholder={tr('Task title','عنوان المهمة')} aria-label={tr('Task title','عنوان المهمة')}/>
           <Input type="datetime-local" required value={taskDrafts[m.id]?.deadline||''} onChange={e=>setTaskDrafts(current=>({...current,[m.id]:{...current[m.id],deadline:e.target.value}}))} aria-label={tr('Task deadline (required)','الموعد النهائي للمهمة (إلزامي)')} title={tr('Task deadline (required)','الموعد النهائي للمهمة (إلزامي)')}/>
           <Input type="number" min="0" step="5" value={taskDrafts[m.id]?.estimatedMinutes??''} onChange={e=>setTaskDrafts(current=>({...current,[m.id]:{...current[m.id],estimatedMinutes:e.target.value}}))} placeholder={tr('Estimated minutes (optional)','المدة بالدقائق (اختياري)')} aria-label={tr('Estimated minutes','المدة بالدقائق')}/>
           <select required aria-label={tr('Task Space','مساحة المهمة')} className="h-10 rounded-[10px] border border-ink-200 bg-white px-2 text-xs dark:border-ink-700 dark:bg-ink-850" value={taskDrafts[m.id]?.workspaceId||''} onChange={e=>setTaskDrafts(current=>({...current,[m.id]:{...current[m.id],workspaceId:e.target.value}}))}><option value="">{tr('Choose a writable Space','اختيار مساحة قابلة للتعديل')}</option>{writableSpaces.map(space=><option key={space.id} value={space.id}>{workspaceChoiceLabel(space,tr('Shared','مشتركة'))}</option>)}</select>
           <Button type="submit" size="sm" icon={Plus} loading={taskBusy} disabled={!writableSpaces.length}>{tr('Create and link task','إنشاء وربط المهمة')}</Button>
           {!writableSpaces.length&&<p className="text-xs text-amber-700 dark:text-amber-300 sm:col-span-2">{tr('You need edit access to a Space to create a Task Manager task.','يلزمك صلاحية تعديل في مساحة لإنشاء مهمة.')}</p>}
          </form>}
         </div>
         {linked.length>0&&<div className="mt-3 flex gap-2">{linked.slice(0,4).map(media=><div key={media.id} className="w-14"><JourneyThumb media={media} onOpen={openImage}/></div>)}</div>}
         <div className="mt-4 flex flex-col gap-2 border-t border-ink-100 pt-3 dark:border-ink-800 sm:flex-row sm:items-center sm:justify-between">
          <p className={`text-xs ${canFinish?'font-medium text-[#247761] dark:text-mint-300':'text-ink-500'}`}>{m.status==='completed'&&!(m.task_ids||[]).length?tr('This milestone is completed.','المرحلة دي مكتملة.'):canFinish?tr('All tasks completed! Ready to finish.','اكتملت كل المهام! المرحلة جاهزة للإنهاء.'):locked&&m.status==='not_started'?tr('Complete the earlier milestones first.','مطلوب إكمال المراحل السابقة أولًا.'):canMarkDone?tr('Add a task, or mark it as already done.','ممكن إضافة مهمة، أو تعليمها كمكتملة لو خلصت قبل كده.'):milestoneDetails.totalTasks===0?tr('Add at least one task first.','مطلوب إضافة مهمة واحدة على الأقل أولًا.'):tr('Complete all linked tasks to unlock.','الإنهاء بيتاح لما كل المهام المرتبطة تكتمل.')}</p>
          {canMarkDone?<Button size="sm" variant="secondary" icon={CheckCircle2} loading={finishBusyId===m.id} disabled={Boolean(finishBusyId)} onClick={()=>finishMilestone(m,i,milestoneDetails)} className="w-full sm:w-auto">{tr('Already done','خلصت قبل كده')}</Button>:<Button size="sm" loading={finishBusyId===m.id} disabled={!canFinish||Boolean(finishBusyId)} onClick={()=>finishMilestone(m,i,milestoneDetails)} className={`w-full sm:w-auto ${canFinish?'!bg-[#2f9a78] !text-white hover:!bg-[#247761]':'!bg-ink-100 !text-ink-400 hover:!bg-ink-100 hover:!text-ink-400 dark:!bg-ink-800 dark:!text-ink-500 dark:hover:!bg-ink-800 dark:hover:!text-ink-500'}`}>{tr('Finish milestone','إنهاء المرحلة')}</Button>}
         </div>
        </div>
       </Reveal>;})}
      {/* Next step: add a milestone at the end of the path */}
      <li className="relative flex gap-4 pt-1">
       <span className="grid size-11 shrink-0 place-items-center rounded-2xl border-2 border-dashed border-ink-300 text-ink-400 dark:border-ink-700" aria-hidden="true"><Plus className="size-5"/></span>
       <form onSubmit={addMilestone} className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_9.5rem_auto] sm:items-center"><Input required value={milestoneTitle} onChange={e=>setMilestoneTitle(e.target.value)} placeholder={tr('Add the next milestone','إضافة المرحلة الجاية')} aria-label={tr('Add a milestone','إضافة مرحلة')}/><Input type="date" value={milestoneTargetDate} onChange={e=>setMilestoneTargetDate(e.target.value)} aria-label={tr('Target date (optional)','الموعد المستهدف (اختياري)')} title={tr('Target date (optional)','الموعد المستهدف (اختياري)')} className="min-w-0 px-2 text-xs"/><Button type="submit" icon={Plus} loading={busy}>{tr('Add','إضافة')}</Button></form>
      </li>
     </ol>
    </section>

    <div className="space-y-6">
     {/* ── Progress visualization ── */}
     <section className="rounded-3xl border border-ink-200/70 bg-white p-5 dark:border-ink-800 dark:bg-ink-900">
      <h2 className="text-base font-semibold text-ink-900 dark:text-white">{tr('Overall Journey progress','تقدم الرحلة بالكامل')}</h2>
      <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800" role="img" aria-label={tr(`${percent===null?'Estimate needed':`${percent}% overall progress across ${progressDetails.milestoneCount} milestones`}`,`${percent===null?'يلزم إدخال مدة':`التقدم الإجمالي ${percent}% عبر ${progressDetails.milestoneCount} مراحل`}`)}>
       <span className="ms-fill h-full bg-brand-500" style={{width:`${percent??0}%`}}/>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600 dark:text-ink-400">
       <span>{journey.progress_mode==='weighted'?tr('Milestones share equally; tasks are weighted by estimated minutes within each milestone','تتساوى المراحل في النسبة، وتُوزن المهام بالدقائق المقدّرة داخل كل مرحلة'):tr('Milestones share equally; tasks contribute equally within each milestone','تتساوى المراحل في النسبة، وتتساوى المهام داخل كل مرحلة')}</span>
       <span>{progressDetails.milestoneCount} {tr('milestones','مراحل')} · {progressDetails.totalTasks} {tr('unique linked tasks','مهام مرتبطة فريدة')}</span>
       <span className="font-semibold">{percent===null?tr('Estimate needed','يلزم إدخال مدة'):`${percent}%`}</span>
      </div>
      {progressDetails.missingEstimates>0&&<p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">{tr(`${progressDetails.missingEstimates} linked task(s) need an estimate before weighted progress can be calculated.`,`تحتاج ${progressDetails.missingEstimates} مهام مرتبطة إلى مدة مقدّرة لحساب التقدم الموزون.`)}</p>}
      <div className="mt-6 flex items-end justify-between">
       <p className="text-xs font-semibold text-ink-500">{tr('Check-ins · last 8 weeks','التحديثات · آخر ٨ أسابيع')}</p>
       <p className="text-xs text-ink-500">{journey.checkins.length} {tr('total','إجمالي')}</p>
      </div>
      <div className="ms-stagger mt-3 flex h-24 items-end gap-2" dir="ltr">
       {weeks.map(w=><div key={w.key} className="flex flex-1 flex-col items-center gap-1.5" title={`${w.label}: ${w.count}`}>
        <div className={`w-full rounded-md ${w.count?'bg-brand-400 dark:bg-brand-400':'bg-ink-100 dark:bg-ink-800'}`} style={{height:`${Math.max(8,w.count/Math.max(1,...weeks.map(x=>x.count))*100)}%`}}/>
        <span className="text-[10px] text-ink-400">{w.short}</span>
       </div>)}
      </div>
     </section>

     {/* ── Weekly check-in (unchanged behavior) ── */}
     <section className="journey-checkin rounded-3xl border border-ink-200/70 p-5 dark:border-ink-800">
      <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-white text-brand-600 shadow-soft dark:bg-ink-900 dark:text-brand-300"><PenLine className="size-5"/></span><div><h2 className="text-base font-semibold text-ink-900 dark:text-white">{tr('Weekly check-in','تحديث أسبوعي')}</h2><p className="text-xs text-ink-500">{tr('Capture what moved forward and what you learned.','تسجيل ما تم إنجازه وتعلّمه.')}</p></div></div>
      <form onSubmit={addCheckin} className="mt-4 space-y-3">
       <Field label={tr('Progress and achievements','التقدم والإنجازات')}><textarea required rows="4" maxLength={2000} className="w-full rounded-xl border border-ink-200 bg-white p-3 text-sm transition-[border-color,box-shadow] focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 focus:outline-none dark:border-ink-700 dark:bg-ink-850" value={checkinText} onChange={e=>setCheckinText(e.target.value)} placeholder={tr('What did you accomplish this week?','ماذا أنجزت هذا الأسبوع؟')}/></Field>
       <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-700 transition hover:bg-white dark:text-brand-300 dark:hover:bg-ink-900"><ImagePlus className="size-4"/>{tr('Add photos','إضافة صور')}<input type="file" accept="image/*" multiple className="sr-only" onChange={e=>setImages([...e.target.files].slice(0,5))}/></label>
        <Button type="submit" loading={busy}>{tr('Save check-in','حفظ التحديث')}</Button>
       </div>
       {images.length>0&&<p className="text-xs text-ink-500">{images.length} {tr('image(s) selected · 10 MB max each','صور محددة · حد 10 ميجابايت لكل صورة')}</p>}
      </form>
     </section>
    </div>
   </div>

   {/* ── Memories (check-ins with notes and photos) ── */}
   <section>
    <div className="mb-4 flex items-end justify-between gap-3">
     <div><h2 className="text-xl font-semibold tracking-tight text-ink-900 dark:text-white">{tr('Journey memories','ذكريات الرحلة')}</h2><p className="mt-0.5 text-xs text-ink-500">{tr('Your check-ins, notes and photos, newest first.','تحديثاتك وملاحظاتك وصورك، الأحدث أولًا.')}</p></div>
    </div>
    {journey.checkins.length===0?<div className="flex flex-col items-center rounded-3xl border border-dashed border-ink-200 px-6 py-12 text-center dark:border-ink-800"><span className="ms-float grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"><Camera className="size-6"/></span><p className="mt-3 font-semibold text-ink-900 dark:text-white">{tr('No memories yet','لسه مفيش ذكريات')}</p><p className="mt-1 max-w-sm text-sm text-ink-500">{tr('Save a weekly check-in with a note or a photo and it will appear here.','أي تحديث أسبوعي فيه ملاحظة أو صورة هيظهر هنا بعد حفظه.')}</p></div>
    :<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
     {journey.checkins.map(c=>{const media=c.journey_checkin_media||[];return <Reveal as="article" key={c.id} className="journey-memory group ms-lift overflow-hidden rounded-3xl border border-ink-200/70 bg-white dark:border-ink-800 dark:bg-ink-900">
      {media.length>0&&<div className="relative"><JourneyCover media={media[0]} onOpen={openImage}/>{media.length>1&&<span className="absolute end-3 bottom-3 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">+{media.length-1}</span>}</div>}
      <div className="p-4">
       <div className="flex items-center justify-between gap-2">
        <time className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 dark:text-brand-300"><CalendarDays className="size-3.5"/>{fmtDate(c.checkin_date)}</time>
        <div className="flex gap-0.5 text-ink-500">
         <IconBtn label={tr('Edit check-in','تعديل التحديث')} onClick={()=>setEditCheckin(c)}><Pencil className="size-4"/></IconBtn>
         <IconBtn label={tr('Delete check-in','حذف التحديث')} danger onClick={async()=>{const {error:err}=await deleteCheckin(c.id);if(err){toast({title:tr('Could not delete check-in','تعذّر حذف التحديث'),description:err.message,type:'error'});return;}await removeJourneyPhotos(c.journey_checkin_media);await load({silent:true});}}><Trash2 className="size-4"/></IconBtn>
        </div>
       </div>
       <p className="mt-2 line-clamp-5 whitespace-pre-wrap text-sm text-ink-800 dark:text-ink-200">{c.achievements||c.description}</p>
       {media.length>1&&<div className="mt-3 grid grid-cols-4 gap-2">{media.slice(1,5).map(item=><JourneyThumb key={item.id} media={item} onOpen={openImage}/>)}</div>}
       {c.milestone_snapshot?.length>0&&<details className="mt-3 text-xs text-ink-500"><summary className="cursor-pointer font-medium text-ink-600 dark:text-ink-300">{tr('Milestones at the time','المراحل وقتها')}</summary><ul className="mt-1.5 space-y-1">{c.milestone_snapshot.map(m=><li key={m.id} className="flex justify-between gap-2"><span className="truncate">{m.title}</span><span>{STATUS[m.status]||m.status} · {m.progress}%</span></li>)}</ul></details>}
      </div>
     </Reveal>;})}
    </div>}
   </section>
  </>}
  <Modal open={settingsOpen} onClose={()=>setSettingsOpen(false)} title={tr('Journey progress settings','إعدادات تقدم الرحلة')} description={tr('Choose how linked Task Manager tasks contribute to this Journey.','طريقة احتساب مساهمة مهام مدير المهام المرتبطة بهذه الرحلة.')} footer={<><Button variant="ghost" onClick={()=>setSettingsOpen(false)}>{tr('Cancel','إلغاء')}</Button><Button onClick={saveProgressMode}>{tr('Save settings','حفظ الإعدادات')}</Button></>}>
   <div className="space-y-3">
    <label className={`block cursor-pointer rounded-2xl border p-4 transition ${progressModeDraft==='equal'?'border-brand-400 bg-brand-50/60 dark:bg-brand-500/10':'border-ink-200 dark:border-ink-700'}`}><span className="flex items-start gap-3"><input type="radio" name="journey-progress-mode" value="equal" checked={progressModeDraft==='equal'} onChange={()=>setProgressModeDraft('equal')} className="mt-1 accent-brand-600"/><span><span className="block text-sm font-semibold text-ink-900 dark:text-white">{tr('Equal Progress','تقدم متساوٍ')}</span><span className="mt-1 block text-xs text-ink-500">{tr('Each linked task counts the same, whatever its duration.','كل مهمة مرتبطة لها نفس التأثير مهما اختلفت مدتها.')}</span></span></span></label>
    <label className={`block cursor-pointer rounded-2xl border p-4 transition ${progressModeDraft==='weighted'?'border-brand-400 bg-brand-50/60 dark:bg-brand-500/10':'border-ink-200 dark:border-ink-700'}`}><span className="flex items-start gap-3"><input type="radio" name="journey-progress-mode" value="weighted" checked={progressModeDraft==='weighted'} onChange={()=>setProgressModeDraft('weighted')} className="mt-1 accent-brand-600"/><span><span className="block text-sm font-semibold text-ink-900 dark:text-white">{tr('Weighted Progress','تقدم موزون')}</span><span className="mt-1 block text-xs text-ink-500">{tr('Longer estimated tasks contribute more. Every linked task needs an estimate.','المهام الأطول مدةً مقدّرة يكون تأثيرها أكبر. يلزم إدخال مدة لكل مهمة مرتبطة.')}</span></span></span></label>
   </div>
  </Modal>
  <Modal open={Boolean(editMilestone)} onClose={()=>setEditMilestone(null)} title={t('ui.edit_milestone')} footer={<><Button variant="ghost" onClick={()=>setEditMilestone(null)}>{t('ui.cancel')}</Button><Button onClick={()=>{const item=editMilestone;if(!item)return;setEditMilestone(null);milestonePatch(item,{title:item.title,description:item.description,target_date:item.target_date});}}>{t('ui.save')}</Button></>}>{editMilestone&&<div className="space-y-3"><Field label={t('ui.title')}><Input value={editMilestone.title} onChange={e=>setEditMilestone({...editMilestone,title:e.target.value})}/></Field><Field label={t('ui.description')}><Input value={editMilestone.description||''} onChange={e=>setEditMilestone({...editMilestone,description:e.target.value})}/></Field><Field label={t('ui.target_date')}><Input type="date" value={editMilestone.target_date||''} onChange={e=>setEditMilestone({...editMilestone,target_date:e.target.value||null})}/></Field></div>}</Modal>
  <Modal open={Boolean(editCheckin)} onClose={()=>setEditCheckin(null)} title={t('ui.edit_checkin')} footer={<><Button variant="ghost" onClick={()=>setEditCheckin(null)}>{t('ui.cancel')}</Button><Button onClick={async()=>{const {error:err}=await saveCheckin(journey.id,editCheckin,editCheckin.id);if(err)toast({title:t('ui.could_not_update_checkin'),description:err.message,type:'error'});else{setEditCheckin(null);await load({silent:true});}}}>{t('ui.save')}</Button></>}>{editCheckin&&<div className="space-y-3"><Field label={t('ui.date')}><Input type="date" value={editCheckin.checkin_date} onChange={e=>setEditCheckin({...editCheckin,checkin_date:e.target.value})}/></Field><Field label={t('ui.achievements')}><textarea rows="5" className="w-full rounded-xl border border-ink-200 bg-white p-3 text-sm dark:border-ink-700 dark:bg-ink-850" value={editCheckin.achievements||editCheckin.description||''} onChange={e=>setEditCheckin({...editCheckin,achievements:e.target.value,description:e.target.value})}/></Field></div>}</Modal>
  <Modal
   open={Boolean(deletingJourney)}
   onClose={()=>{if(!deletingBusy)setDeletingJourney(null);}}
   title={tr('Delete this journey?','حذف هذه الرحلة؟')}
   description={tr('Its milestones, check-ins and photos will be deleted too. This can’t be undone.','هتتحذف معاها كل المراحل والتحديثات والصور، ومش هينفع ترجع.')}
   size="sm"
   footer={<><Button variant="ghost" onClick={()=>setDeletingJourney(null)} disabled={deletingBusy}>{tr('Cancel','إلغاء')}</Button><Button variant="danger" icon={Trash2} loading={deletingBusy} onClick={confirmDeleteJourney}>{tr('Delete journey','حذف الرحلة')}</Button></>}
  >
   {deletingJourney&&<div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200"><Trash2 className="mt-0.5 size-4 shrink-0"/><p><span className="font-semibold">{deletingJourney.title}</span> · {tr(`${deletingJourney.milestones?.length||0} milestones, ${deletingJourney.checkins?.length||0} check-ins`,`${deletingJourney.milestones?.length||0} مراحل، ${deletingJourney.checkins?.length||0} تحديثات`)}</p></div>}
  </Modal>
  <Modal open={Boolean(preview)} onClose={()=>setPreview(null)} title={preview?.media.file_name||'Journey photo'} size="lg">{preview&&<img src={preview.url} alt={preview.media.file_name} className="mx-auto max-h-[70vh] rounded-xl object-contain"/>}</Modal>
 </div>;
}
function JourneyThumb({media,onOpen}){const [url,setUrl]=useState('');useEffect(()=>{let mounted=true;getJourneyImageUrl(media.storage_path).then(r=>{if(mounted)setUrl(r.signedUrl||'');});return()=>{mounted=false;};},[media.storage_path]);return <button onClick={()=>onOpen(media)} className="group/thumb block aspect-square w-full overflow-hidden rounded-xl bg-ink-100 dark:bg-ink-800" aria-label={`Open ${media.file_name}`}>{url&&<img src={url} alt={media.file_name} className="size-full object-cover transition-transform duration-300 group-hover/thumb:scale-105"/>}</button>;}

function formatTaskEstimate(value,tr){
 const minutes=Math.max(0,Number(value)||0);
 if(!minutes)return tr('No estimate','بلا مدة مقدّرة');
 const hours=Math.floor(minutes/60),remaining=minutes%60;
 return [hours&&`${hours}${tr('h','س')}`,remaining&&`${remaining}${tr('m','د')}`].filter(Boolean).join(' ');
}

const MILESTONE_ICONS=[Flag,Compass,BookOpen,Mountain,Target,Rocket,Star,Sparkles];

/** Check-ins per rolling week for the last 8 weeks (oldest → newest). */
function weeklyActivity(checkins=[]){
 const today=new Date();today.setHours(0,0,0,0);
 return Array.from({length:8},(_,k)=>{
  const end=new Date(today);end.setDate(end.getDate()-(7-k)*7+7);
  const start=new Date(end);start.setDate(start.getDate()-7);
  const count=checkins.filter(c=>{const d=new Date(`${c.checkin_date}T00:00:00`);return d>=start&&d<end;}).length;
  return {key:start.toISOString().slice(0,10),count,label:start.toLocaleDateString(undefined,{month:'short',day:'numeric'}),short:k===7?'Now':`${7-k}w`};
 });
}

/** Big circular progress with an animated sweep on first paint. */
function ProgressRing({value,label}){
 const r=52,c=2*Math.PI*r;
 const numericValue=Number.isFinite(value)?Math.max(0,Math.min(100,value)):0;
 return <div className="relative grid size-40 place-items-center">
  <svg viewBox="0 0 120 120" className="size-40 -rotate-90" aria-hidden="true">
   <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" className="stroke-white/80 dark:stroke-ink-800"/>
   <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" strokeLinecap="round" className="journey-ring stroke-brand-500 transition-[stroke-dashoffset] duration-700" style={{strokeDasharray:c,strokeDashoffset:c*(1-numericValue/100),'--ring-c':c}}/>
  </svg>
  <div className="absolute text-center"><p className="text-4xl font-bold tracking-tight text-ink-900 tabular-nums dark:text-white">{value===null?'—':<><CountUp value={value}/><span className="text-xl">%</span></>}</p><p className="text-[11px] font-medium text-ink-500">{label}</p></div>
 </div>;
}

function StatePill({tone,icon:Icon,value,label}){
 const tones={done:'bg-[#e8f5ef] text-[#1d6b54] dark:bg-mint-500/15 dark:text-mint-200',active:'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',next:'bg-white/80 text-ink-700 ring-1 ring-ink-200 dark:bg-ink-900/60 dark:text-ink-300 dark:ring-ink-700'};
 return <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] ${tones[tone]}`}><Icon className="size-4"/><span className="font-bold tabular-nums">{value}</span>{label}</span>;
}

function SummaryTile({icon:Icon,label,value}){
 return <div className="group ms-lift rounded-2xl border border-ink-200/70 bg-white p-4 dark:border-ink-800 dark:bg-ink-900">
  <span className="ms-icon grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300"><Icon className="size-[18px]"/></span>
  <p className="mt-3 text-xs text-ink-500">{label}</p>
  <p className="mt-0.5 text-2xl font-bold tracking-tight text-ink-900 dark:text-white">{value}</p>
 </div>;
}

function IconBtn({label,onClick,danger=false,disabled=false,children}){
 return <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={`grid size-8 place-items-center rounded-lg transition disabled:opacity-30 ${danger?'hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10':'hover:bg-ink-100 hover:text-ink-900 dark:hover:bg-ink-800 dark:hover:text-white'}`}>{children}</button>;
}

/** Fades/rises an item in the first time it scrolls into view (instant with reduced motion). */
function Reveal({as:Tag='div',className='',children}){
 const ref=useRef(null);const [shown,setShown]=useState(false);
 useEffect(()=>{const el=ref.current;if(!el)return undefined;
  if(typeof IntersectionObserver==='undefined'||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){setShown(true);return undefined;}
  const io=new IntersectionObserver(([entry])=>{if(entry.isIntersecting){setShown(true);io.disconnect();}},{rootMargin:'0px 0px -40px 0px'});
  io.observe(el);return()=>io.disconnect();},[]);
 return <Tag ref={ref} className={`${className} ${shown?'ms-item-in':'opacity-0'}`}>{children}</Tag>;
}

/** Large cover photo for a memory card. */
function JourneyCover({media,onOpen}){const [url,setUrl]=useState('');useEffect(()=>{let mounted=true;getJourneyImageUrl(media.storage_path).then(r=>{if(mounted)setUrl(r.signedUrl||'');});return()=>{mounted=false;};},[media.storage_path]);return <button type="button" onClick={()=>onOpen(media)} className="block aspect-[16/10] w-full overflow-hidden bg-ink-100 dark:bg-ink-800" aria-label={`Open ${media.file_name}`}>{url&&<img src={url} alt={media.file_name} className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"/>}</button>;}
