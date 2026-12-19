-- =============================================================================
-- MultiSpace · focus time fixes (audit 2026-12-19)
--
-- BUG-07  A pause checkpoint lost on the way was treated as saved: the time stayed
--         out of the task. The server's own total decides now.
-- BUG-08  A session finished after the Space was suspended (or after the person became
--         a Viewer) was refused. It is kept in the person's history.
-- BUG-09  A few seconds of focus completed a task that has no estimate.
-- BUG-17  Changing a member to Viewer, or removing them, erased the time they had
--         logged on tasks. It stays on the task and returns to them if they are
--         assigned again.
-- BUG-33  One session is at most 24 hours.
--
-- Requires 20261231180000_focus_session_owner_guard.sql and
--          20261227120000_auto_trash_completed_tasks.sql (schema private).
-- Safe to run more than once. Existing rows are not changed.
-- Regression test: supabase/tests/focus_time_fixes.test.sql
-- =============================================================================
begin;

create schema if not exists private;

-- Internal: no grants, so it is reachable only through the functions below.
create table if not exists private.task_focus_retained (
  task_id                    uuid not null references public.tasks (id) on delete cascade,
  user_id                    uuid not null references auth.users (id) on delete cascade,
  focus_seconds              int  not null check (focus_seconds > 0),
  estimated_minutes          int  not null,
  original_estimated_minutes int,
  created_at                 timestamptz not null default now(),
  primary key (task_id, user_id)
);
alter table private.task_focus_retained enable row level security;
revoke all on table private.task_focus_retained from public, anon, authenticated;

-- ── Time of people who lost their assignment ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.workspace_members_assignees_cleanup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
begin
  if tg_op = 'UPDATE' and new.role = 'editor' then
    return null;
  end if;
  -- Keep the time this person already logged (the rows below are deleted).
  insert into private.task_focus_retained (task_id, user_id, focus_seconds, estimated_minutes, original_estimated_minutes)
  select a.task_id, a.user_id, a.focus_seconds, a.estimated_minutes, a.original_estimated_minutes
  from public.task_assignees a
  where a.workspace_id = old.workspace_id and a.user_id = old.user_id and a.focus_seconds > 0
    -- Skipped when the Space or the account itself is being deleted.
    and exists (select 1 from public.workspaces w where w.id = old.workspace_id)
    and exists (select 1 from auth.users u where u.id = old.user_id)
  on conflict (task_id, user_id) do update
    set focus_seconds = private.task_focus_retained.focus_seconds + excluded.focus_seconds,
        estimated_minutes = excluded.estimated_minutes,
        original_estimated_minutes = excluded.original_estimated_minutes;
  for r in
    delete from public.task_assignees a
    where a.workspace_id = old.workspace_id and a.user_id = old.user_id
    returning a.task_id
  loop
    null;  -- the delete trigger keeps one assignee and recomputes each task
  end loop;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.task_assignees_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_task public.tasks%rowtype;
  v_kept private.task_focus_retained%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into v_task from public.tasks t where t.id = new.task_id;
    if not found then
      raise exception 'Task not found' using errcode = '23503';
    end if;
    new.workspace_id := v_task.workspace_id;  -- always the task's Space
    if not public.can_be_assigned(new.workspace_id, new.user_id) then
      raise exception 'Only the Space owner and editors can be assigned to a task'
        using errcode = '23514', hint = 'task_assignee_not_eligible';
    end if;
    new.assigned_by := coalesce(new.assigned_by, (select auth.uid()));
    if new.original_estimated_minutes is null then
      new.original_estimated_minutes := new.estimated_minutes;
    end if;
    -- Back on the task after losing access: their own logged time returns to them.
    delete from private.task_focus_retained r
    where r.task_id = new.task_id and r.user_id = new.user_id
    returning * into v_kept;
    if found then
      new.focus_seconds := coalesce(new.focus_seconds, 0) + v_kept.focus_seconds;
      new.estimated_minutes := v_kept.estimated_minutes;
      new.original_estimated_minutes := v_kept.original_estimated_minutes;
    end if;
  else
    if new.task_id is distinct from old.task_id or new.user_id is distinct from old.user_id then
      raise exception 'An assignment cannot be moved' using errcode = '23514';
    end if;
    -- Assignees may only be changed by themselves (RLS) or by internal sync.
    if not public.task_assignee_sync_on()
       and (select auth.uid()) is not null
       and (select auth.uid()) is distinct from old.user_id then
      raise exception 'Only the assignee can update their own progress'
        using errcode = '42501', hint = 'task_not_assignee';
    end if;
    new.updated_at := now();
  end if;

  if new.status = 'done' then
    new.completed_at := coalesce(case when tg_op = 'UPDATE' and old.status = 'done' then old.completed_at end, new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.task_recompute_from_assignees(p_task_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_task   public.tasks%rowtype;
  v_n      int;
  v_done   int;
  v_todo   int;
  v_status text;
  v_est    int;
  v_orig   int;
  v_focus  int;
  v_doneat timestamptz;
begin
  -- Lock first, then read with a fresh snapshot (serialises concurrent updates).
  select * into v_task from public.tasks t where t.id = p_task_id for update;
  if not found then
    return;  -- task is being deleted
  end if;

  select count(*),
         count(*) filter (where a.status = 'done'),
         count(*) filter (where a.status = 'todo'),
         coalesce(max(a.estimated_minutes) filter (where a.status <> 'done'), max(a.estimated_minutes), 0),
         max(coalesce(a.original_estimated_minutes, a.estimated_minutes)),
         coalesce(sum(a.focus_seconds), 0),
         max(a.completed_at)
    into v_n, v_done, v_todo, v_est, v_orig, v_focus, v_doneat
  from public.task_assignees a
  where a.task_id = p_task_id;

  if v_n = 0 then
    return;
  end if;

  -- Work logged by people who can no longer be assigned still belongs to the task.
  v_focus := v_focus + coalesce((
    select sum(r.focus_seconds) from private.task_focus_retained r where r.task_id = p_task_id
  ), 0);

  v_status := case when v_done = v_n then 'done' when v_todo = v_n then 'todo' else 'in_progress' end;

  -- Cancelled is a shared decision: assignment changes never un-cancel a task.
  if v_task.status in ('cancelled', 'canceled') then
    v_status := v_task.status;
  end if;

  if v_status is distinct from v_task.status
     or greatest(1, least(100000, v_est)) is distinct from v_task.estimated_minutes
     or v_orig is distinct from v_task.original_estimated_minutes
     or v_focus is distinct from v_task.focus_seconds
     or (case when v_status = 'done' then v_doneat else null end) is distinct from v_task.completed_at
        and v_task.status not in ('cancelled', 'canceled') then
    perform set_config('ms.task_assignee_sync', 'on', true);
    update public.tasks t
    set status = v_status,
        -- Live tasks_estimated_minutes_check is 1..100000: a finished task keeps at least 1.
        estimated_minutes = greatest(1, least(100000, v_est)),
        original_estimated_minutes = v_orig,
        focus_seconds = v_focus,
        completed_at = case when v_status = 'done' then coalesce(v_doneat, now())
                            when v_status in ('cancelled', 'canceled') then t.completed_at
                            else null end,
        updated_at = now()
    where t.id = p_task_id;
    perform set_config('ms.task_assignee_sync', '', true);
  end if;

  if v_status = 'done' and v_task.status is distinct from 'done' then
    perform public.task_log_assignment_event(p_task_id, v_task.workspace_id, null, 'task_completed', v_task.status, 'done');
    perform public.task_notify(v_task.user_id,
      'task_completed:' || p_task_id::text || ':' || floor(extract(epoch from coalesce(v_doneat, now())))::text,
      'task_completed', p_task_id, v_task.workspace_id, v_task.title);
  elsif v_task.status = 'done' and v_status is distinct from 'done' then
    perform public.task_log_assignment_event(p_task_id, v_task.workspace_id, null, 'task_reopened', 'done', v_status);
  end if;
end;
$function$;

-- ── Checkpoints and finished sessions ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.save_owned_task_focus_checkpoint(p_expected_user_id uuid, p_task_id uuid, p_client_session_key text, p_flushed_total_sec integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_uid    uuid := auth.uid();
  v_task   public.tasks%rowtype;
  v_mine   public.task_assignees%rowtype;
  v_cp     public.focus_session_checkpoints%rowtype;
  v_total  int := least(86400, greatest(0, coalesce(p_flushed_total_sec, 0)));
  v_delta  int;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_expected_user_id is distinct from v_uid then
    return jsonb_build_object('saved', false, 'reason', 'owner_mismatch');
  end if;
  if p_task_id is null or nullif(btrim(coalesce(p_client_session_key, '')), '') is null then
    return jsonb_build_object('saved', false, 'reason', 'bad_request');
  end if;

  -- Task first, then my assignment: same lock order as every other writer.
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    return jsonb_build_object('saved', false, 'reason', 'task_not_found');
  end if;
  select * into v_mine from public.task_assignees a
  where a.task_id = p_task_id and a.user_id = v_uid
  for update;
  if not found then
    -- Not my task: nobody's progress changes (same as before).
    return jsonb_build_object('saved', false, 'reason', 'not_assignee', 'task', to_jsonb(v_task));
  end if;

  -- A checkpoint that arrives after its session was finished is already counted.
  if exists (
    select 1 from public.focus_sessions s
    where s.client_session_key = p_client_session_key and s.user_id = v_uid
  ) then
    return jsonb_build_object('saved', true, 'added_seconds', 0, 'task', to_jsonb(v_task), 'assignment', to_jsonb(v_mine));
  end if;

  insert into public.focus_session_checkpoints (client_session_key, user_id, task_id, flushed_seconds)
  values (p_client_session_key, v_uid, p_task_id, 0)
  on conflict (client_session_key) do nothing;

  select * into v_cp from public.focus_session_checkpoints c
  where c.client_session_key = p_client_session_key
  for update;
  if not found or v_cp.user_id is distinct from v_uid then
    -- The key belongs to another account (RLS hides it): never add to it.
    return jsonb_build_object('saved', false, 'reason', 'owner_mismatch');
  end if;

  v_delta := greatest(0, v_total - v_cp.flushed_seconds);
  if v_delta > 0 then
    update public.focus_session_checkpoints c
    set flushed_seconds = c.flushed_seconds + v_delta, updated_at = now()
    where c.client_session_key = p_client_session_key;

    update public.task_assignees a
    set focus_seconds = a.focus_seconds + v_delta,
        original_estimated_minutes = coalesce(a.original_estimated_minutes, a.estimated_minutes),
        status = case
                   when a.status = 'done' or v_task.status in ('cancelled', 'canceled') then a.status
                   else 'in_progress'
                 end
    where a.id = v_mine.id;
  end if;

  select * into v_task from public.tasks where id = p_task_id;
  return jsonb_build_object(
    'saved', true,
    'added_seconds', v_delta,
    'task', to_jsonb(v_task),
    'assignment', (select to_jsonb(a) from public.task_assignees a where a.id = v_mine.id)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.record_task_focus_session(p_task_id uuid, p_workspace_id uuid, p_preset text, p_planned_seconds integer, p_session_elapsed_sec integer, p_unsaved_focus_sec integer, p_checkpoint_sec integer, p_ended_reason text, p_client_session_key text, p_started_at timestamp with time zone DEFAULT now(), p_ended_at timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_uid              uuid := auth.uid();
  v_task             public.tasks%rowtype;
  v_mine             public.task_assignees%rowtype;
  v_session_id       uuid;
  v_prior_finalized  int;
  v_new_focus_sec    int;
  v_deduct_min       int;
  v_new_estimated    int;
  v_new_status       text;
  v_orig_est         int;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_task_id is null then
    return jsonb_build_object('recorded', false, 'reason', 'no_task');
  end if;

  -- Task first, then my assignment: same lock order as every other writer.
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    return jsonb_build_object('recorded', false, 'reason', 'task_not_found');
  end if;

  select * into v_mine from public.task_assignees a
  where a.task_id = p_task_id and a.user_id = v_uid
  for update;

  if not found then
    -- Not my task: keep the focus history, never touch anyone's progress.
    if greatest(0, coalesce(p_session_elapsed_sec, 0)) > 0 then
      insert into public.focus_sessions (user_id, task_id, workspace_id, preset, planned_seconds, elapsed_seconds,
                                         ended_reason, client_session_key, started_at, ended_at)
      values (v_uid, v_task.id, coalesce(p_workspace_id, v_task.workspace_id),
              coalesce(nullif(btrim(p_preset), ''), 'pomodoro'), greatest(0, coalesce(p_planned_seconds, 0)),
              greatest(0, coalesce(p_session_elapsed_sec, 0)), p_ended_reason, p_client_session_key,
              coalesce(p_started_at, now()), coalesce(p_ended_at, now()))
      on conflict (client_session_key) do nothing;
    end if;
    return jsonb_build_object('recorded', false, 'reason', 'not_assignee', 'task', to_jsonb(v_task));
  end if;

  v_orig_est := coalesce(v_mine.original_estimated_minutes, v_mine.estimated_minutes);

  if greatest(0, coalesce(p_session_elapsed_sec, 0)) = 0 then
    if v_task.status in ('cancelled', 'canceled') or v_mine.status = 'done' then
      v_new_status := v_mine.status;
    else
      -- Nothing was worked, so nothing can be finished by it.
      v_new_status := 'todo';
    end if;

    update public.task_assignees a
    set original_estimated_minutes = v_orig_est, status = v_new_status
    where a.id = v_mine.id;

    select * into v_task from public.tasks where id = p_task_id;
    return jsonb_build_object('recorded', false, 'duplicate', false, 'deducted_minutes', 0,
                              'task', to_jsonb(v_task), 'assignment', (select to_jsonb(a) from public.task_assignees a where a.id = v_mine.id));
  end if;

  insert into public.focus_sessions (user_id, task_id, workspace_id, preset, planned_seconds, elapsed_seconds,
                                     ended_reason, client_session_key, started_at, ended_at)
  values (v_uid, v_task.id, coalesce(p_workspace_id, v_task.workspace_id),
          coalesce(nullif(btrim(p_preset), ''), 'pomodoro'), greatest(0, coalesce(p_planned_seconds, 0)),
          greatest(0, coalesce(p_session_elapsed_sec, 0)), p_ended_reason, p_client_session_key,
          coalesce(p_started_at, now()), coalesce(p_ended_at, now()))
  on conflict (client_session_key) do nothing
  returning id into v_session_id;

  if v_session_id is null then
    return jsonb_build_object('recorded', false, 'duplicate', true, 'task', to_jsonb(v_task));
  end if;

  v_prior_finalized := greatest(0, coalesce(v_mine.focus_seconds, 0) - greatest(0, coalesce(p_checkpoint_sec, 0)));
  v_new_focus_sec := greatest(0, coalesce(v_mine.focus_seconds, 0)) + greatest(0, coalesce(p_unsaved_focus_sec, 0));
  v_deduct_min := greatest(0, floor(v_new_focus_sec / 60.0)::int - floor(v_prior_finalized / 60.0)::int);
  v_new_estimated := greatest(0, coalesce(v_mine.estimated_minutes, 0) - v_deduct_min);

  if v_task.status in ('cancelled', 'canceled') or v_mine.status = 'done' then
    v_new_status := v_mine.status;
  elsif v_new_estimated <= 0 and coalesce(v_mine.estimated_minutes, 0) > 0 then
    -- Done only when an estimate runs out; without one, the person decides.
    v_new_status := 'done';
  else
    v_new_status := 'todo';
  end if;

  update public.task_assignees a
  set original_estimated_minutes = v_orig_est,
      focus_seconds = v_new_focus_sec,
      estimated_minutes = v_new_estimated,
      status = v_new_status
  where a.id = v_mine.id;

  select * into v_task from public.tasks where id = p_task_id;
  return jsonb_build_object(
    'recorded', true,
    'duplicate', false,
    'session_id', v_session_id,
    'deducted_minutes', v_deduct_min,
    'task', to_jsonb(v_task),
    'assignment', (select to_jsonb(a) from public.task_assignees a where a.id = v_mine.id)
  );
end;
$function$;

create or replace function public.record_owned_task_focus_session(
  p_expected_user_id      uuid,
  p_task_id               uuid,
  p_workspace_id          uuid,
  p_preset                text,
  p_planned_seconds       int,
  p_session_elapsed_sec   int,
  p_unsaved_focus_sec     int,
  p_checkpoint_sec        int,
  p_ended_reason          text,
  p_client_session_key    text,
  p_started_at            timestamptz default now(),
  p_ended_at              timestamptz default now()
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid      uuid := auth.uid();
  v_flushed  int;
  -- Same limit as a checkpoint: no single session is longer than a day.
  v_elapsed  int := least(86400, greatest(0, coalesce(p_session_elapsed_sec, 0)));
  v_res      jsonb;
  v_task     public.tasks%rowtype;
  v_id       uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_expected_user_id is distinct from v_uid then
    return jsonb_build_object('recorded', false, 'reason', 'owner_mismatch');
  end if;

  -- Lock the task before reading what is already counted, so a checkpoint on its way
  -- is either counted here or sees the finished session and adds nothing.
  perform 1 from public.tasks t where t.id = p_task_id for update;

  -- Only the server knows which checkpoints arrived. p_unsaved_focus_sec and
  -- p_checkpoint_sec are kept for compatibility; a lost checkpoint must not be
  -- treated as saved.
  select least(c.flushed_seconds, v_elapsed) into v_flushed
  from public.focus_session_checkpoints c
  where c.client_session_key = p_client_session_key and c.user_id = v_uid;
  v_flushed := coalesce(v_flushed, 0);

  begin
    v_res := public.record_task_focus_session(
      p_task_id, p_workspace_id, p_preset, p_planned_seconds, v_elapsed,
      v_elapsed - v_flushed, v_flushed, p_ended_reason, p_client_session_key, p_started_at, p_ended_at
    );
  exception when insufficient_privilege then
    if sqlerrm <> 'space_suspended' then raise; end if;
    v_res := null;
  end;
  if v_res is not null and v_res ->> 'reason' is distinct from 'task_not_found' then
    return v_res;
  end if;

  -- The task can be seen but not changed now (suspended Space, or the person became a
  -- Viewer during the session): keep the time in their own history, leave the task.
  select * into v_task from public.tasks t where t.id = p_task_id;
  if not found then
    return jsonb_build_object('recorded', false, 'reason', 'task_not_found');
  end if;
  if v_elapsed > 0 then
    insert into public.focus_sessions (user_id, task_id, workspace_id, preset, planned_seconds, elapsed_seconds,
                                       ended_reason, client_session_key, started_at, ended_at)
    values (v_uid, v_task.id, v_task.workspace_id,
            coalesce(nullif(btrim(p_preset), ''), 'pomodoro'), greatest(0, coalesce(p_planned_seconds, 0)),
            v_elapsed, p_ended_reason, p_client_session_key,
            coalesce(p_started_at, now()), coalesce(p_ended_at, now()))
    on conflict (client_session_key) do nothing
    returning id into v_id;
  end if;
  return jsonb_build_object('recorded', v_id is not null, 'duplicate', v_elapsed > 0 and v_id is null,
                            'reason', 'history_only', 'task', to_jsonb(v_task));
end;
$$;

notify pgrst, 'reload schema';

commit;
