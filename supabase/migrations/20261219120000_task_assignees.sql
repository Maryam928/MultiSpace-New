-- =============================================================================
-- MultiSpace · Multi-assignee tasks
-- -----------------------------------------------------------------------------
-- A task (public.tasks) keeps its SHARED information: title, description,
-- priority, deadline, space, dependencies, event links, creator (user_id).
--
-- Each person responsible for it gets one row in public.task_assignees with
-- their PERSONAL execution data: status, estimate, remaining time, focus time,
-- completion time.
--
-- The personal columns on public.tasks (status, estimated_minutes,
-- original_estimated_minutes, focus_seconds, completed_at) become a DERIVED
-- summary, maintained by triggers, so every existing screen keeps working:
--   status            'done' only when EVERY assignee is done,
--                     'todo' when every assignee is still todo,
--                     otherwise 'in_progress'. 'cancelled' is shared and kept.
--   estimated_minutes the largest remaining estimate of an unfinished assignee
--                     (the largest of all when everyone is done), kept within
--                     1..100000 to satisfy the live tasks_estimated_minutes_check.
--                     Each person's real remaining time (may be 0) is on their
--                     assignment, which is what the schedule uses.
--   original_...      the largest original estimate.
--   focus_seconds     total focus time of all assignees.
--   completed_at      the last personal completion, only when the task is done.
-- With one assignee, these are exactly that person's values (unchanged behaviour).
--
-- Old clients that write tasks.status / estimated_minutes / focus_seconds
-- directly still work: the write is applied to the CALLER'S OWN assignment and
-- the summary is recomputed. A non-assignee cannot change personal progress.
--
-- Concurrency: every recomputation first locks the task row, then reads the
-- assignments with a fresh snapshot, so two assignees finishing at the same
-- moment always end with the task 'done'.
--
-- History: public.task_assignment_events (append-only, readable by members).
-- Notifications: a new assignee and the creator (on collective completion) get
-- an in-app notification in public.app_notifications (app_id 'multispace').
--
-- Safe to run once on top of 20261218120000. Existing tasks get their creator as
-- the single assignee (or the Space owner if the creator can no longer edit it).
-- =============================================================================

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Tables
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.task_assignees (
  id                         uuid primary key default gen_random_uuid(),
  task_id                    uuid not null references public.tasks (id) on delete cascade,
  workspace_id               uuid not null references public.workspaces (id) on delete cascade,
  user_id                    uuid not null references auth.users (id) on delete cascade,
  status                     text not null default 'todo'
                               check (status in ('todo', 'in_progress', 'done')),
  estimated_minutes          int not null default 30 check (estimated_minutes >= 0),
  original_estimated_minutes int check (original_estimated_minutes is null or original_estimated_minutes >= 0),
  focus_seconds              int not null default 0 check (focus_seconds >= 0),
  completed_at               timestamptz,
  assigned_by                uuid references auth.users (id) on delete set null,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint task_assignees_unique unique (task_id, user_id)
);

create index if not exists task_assignees_user_idx on public.task_assignees (user_id, status);
create index if not exists task_assignees_workspace_idx on public.task_assignees (workspace_id);

comment on table public.task_assignees is
  'Personal execution data of each person assigned to a task. tasks.status is derived from these rows.';

create table if not exists public.task_assignment_events (
  id              uuid primary key default gen_random_uuid(),
  task_id         uuid not null references public.tasks (id) on delete cascade,
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  actor_user_id   uuid references auth.users (id) on delete set null,
  subject_user_id uuid references auth.users (id) on delete set null,
  event_type      text not null check (event_type in (
                    'assignee_added', 'assignee_removed', 'assignee_status_changed',
                    'assignee_completed', 'task_completed', 'task_reopened')),
  status_from     text,
  status_to       text,
  created_at      timestamptz not null default now()
);

create index if not exists task_assignment_events_task_idx on public.task_assignment_events (task_id, created_at desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Helpers
-- ─────────────────────────────────────────────────────────────────────────────
-- Owner or Editor of the Space: the people who may be assigned work.
create or replace function public.can_be_assigned(p_workspace_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_workspace_id is not null and p_user_id is not null and (
    exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.user_id = p_user_id)
    or exists (
      select 1 from public.workspace_members m
      where m.workspace_id = p_workspace_id and m.user_id = p_user_id and m.role = 'editor'
    )
  );
$$;

-- Internal flag: set while triggers write derived/personal values themselves.
create or replace function public.task_assignee_sync_on()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('ms.task_assignee_sync', true), '') = 'on';
$$;

create or replace function public.task_log_assignment_event(
  p_task_id uuid, p_workspace_id uuid, p_subject uuid, p_type text, p_from text, p_to text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.task_assignment_events (task_id, workspace_id, actor_user_id, subject_user_id, event_type, status_from, status_to)
  select p_task_id, p_workspace_id, (select auth.uid()), p_subject, p_type, p_from, p_to
  where exists (select 1 from public.tasks t where t.id = p_task_id);
$$;

-- In-app notification, deduplicated by (user, app, key). Never notifies the actor.
create or replace function public.task_notify(
  p_user uuid, p_key text, p_kind text, p_task_id uuid, p_workspace_id uuid, p_title text
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.app_notifications (user_id, workspace_id, app_id, title, body, source_notification_id, source_metadata)
  select p_user, p_workspace_id, 'multispace', left(coalesce(p_title, 'Task'), 300), null, p_key,
         jsonb_build_object('kind', p_kind, 'task_id', p_task_id, 'task_title', left(p_title, 200), 'workspace_id', p_workspace_id)
  where p_user is not null and p_user is distinct from (select auth.uid())
  on conflict (user_id, app_id, source_notification_id) do nothing;
$$;

-- Recomputes the shared summary of one task from its assignments.
create or replace function public.task_recompute_from_assignees(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- Keeps at least one assignee: falls back to the creator if they can still edit,
-- otherwise the Space owner.
create or replace function public.task_ensure_assignee(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
  v_user uuid;
begin
  select * into v_task from public.tasks t where t.id = p_task_id;
  if not found or exists (select 1 from public.task_assignees a where a.task_id = p_task_id) then
    return;
  end if;
  v_user := case when public.can_be_assigned(v_task.workspace_id, v_task.user_id) then v_task.user_id
                 else (select w.user_id from public.workspaces w where w.id = v_task.workspace_id) end;
  if v_user is null then
    return;
  end if;
  insert into public.task_assignees (task_id, workspace_id, user_id, status, estimated_minutes, original_estimated_minutes)
  values (p_task_id, v_task.workspace_id, v_user, 'todo',
          coalesce(v_task.original_estimated_minutes, v_task.estimated_minutes, 30),
          coalesce(v_task.original_estimated_minutes, v_task.estimated_minutes, 30))
  on conflict (task_id, user_id) do nothing;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Triggers on task_assignees
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.task_assignees_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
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
$$;

drop trigger if exists task_assignees_before_write on public.task_assignees;
create trigger task_assignees_before_write
  before insert or update on public.task_assignees
  for each row execute function public.task_assignees_before_write();

create or replace function public.task_assignees_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  if tg_op = 'INSERT' then
    perform public.task_log_assignment_event(new.task_id, new.workspace_id, new.user_id, 'assignee_added', null, new.status);
    select t.title into v_title from public.tasks t where t.id = new.task_id;
    perform public.task_notify(new.user_id, 'task_assigned:' || new.task_id::text || ':' || new.user_id::text,
      'task_assigned', new.task_id, new.workspace_id, v_title);
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      perform public.task_log_assignment_event(new.task_id, new.workspace_id, new.user_id,
        case when new.status = 'done' then 'assignee_completed' else 'assignee_status_changed' end,
        old.status, new.status);
    end if;
  else
    perform public.task_log_assignment_event(old.task_id, old.workspace_id, old.user_id, 'assignee_removed', old.status, null);
    -- Their personal pins for this task are no longer meaningful.
    delete from public.planning_pinned_blocks p where p.task_id = old.task_id and p.user_id = old.user_id;
  end if;

  if public.task_assignee_sync_on() then
    return null;  -- the caller recomputes the summary itself
  end if;

  if tg_op = 'DELETE' then
    perform public.task_ensure_assignee(old.task_id);
    perform public.task_recompute_from_assignees(old.task_id);
  else
    perform public.task_recompute_from_assignees(new.task_id);
  end if;
  return null;
end;
$$;

drop trigger if exists task_assignees_after_write on public.task_assignees;
create trigger task_assignees_after_write
  after insert or update or delete on public.task_assignees
  for each row execute function public.task_assignees_after_write();

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Triggers on tasks
-- ─────────────────────────────────────────────────────────────────────────────
-- 4a. New task: its creator is the first assignee (the client may then replace
--     the list with set_task_assignees).
create or replace function public.tasks_after_insert_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  v_user := case when public.can_be_assigned(new.workspace_id, new.user_id) then new.user_id
                 else (select w.user_id from public.workspaces w where w.id = new.workspace_id) end;
  if v_user is null then
    return null;
  end if;
  perform set_config('ms.task_assignee_sync', 'on', true);
  insert into public.task_assignees (task_id, workspace_id, user_id, status, estimated_minutes,
                                     original_estimated_minutes, focus_seconds, completed_at, assigned_by)
  values (new.id, new.workspace_id, v_user,
          case when new.status in ('todo', 'in_progress', 'done') then new.status else 'todo' end,
          greatest(0, coalesce(new.estimated_minutes, 30)),
          coalesce(new.original_estimated_minutes, new.estimated_minutes, 30),
          greatest(0, coalesce(new.focus_seconds, 0)),
          new.completed_at,
          new.user_id)
  on conflict (task_id, user_id) do nothing;
  perform set_config('ms.task_assignee_sync', '', true);
  return null;
end;
$$;

drop trigger if exists tasks_after_insert_assignee on public.tasks;
create trigger tasks_after_insert_assignee
  after insert on public.tasks
  for each row execute function public.tasks_after_insert_assignee();

-- 4b. Writes to the personal columns of tasks go to the caller's assignment.
create or replace function public.tasks_before_update_assignees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_mine       public.task_assignees%rowtype;
  v_is_mine    boolean := false;
  v_cancel     boolean := new.status in ('cancelled', 'canceled');
  v_was_cancel boolean := old.status in ('cancelled', 'canceled');
  v_status_chg boolean := new.status is distinct from old.status;
  v_personal   boolean;
  v_n int; v_done int; v_todo int; v_est int; v_orig int; v_focus int; v_doneat timestamptz;
begin
  if public.task_assignee_sync_on() then
    return new;
  end if;
  if not exists (select 1 from public.task_assignees a where a.task_id = old.id) then
    return new;  -- not set up yet (should not happen after the backfill)
  end if;

  -- Personal change = status (other than cancelling / un-cancelling), estimate or focus time.
  v_personal := (v_status_chg and not v_cancel and not v_was_cancel)
             or new.estimated_minutes is distinct from old.estimated_minutes
             or new.original_estimated_minutes is distinct from old.original_estimated_minutes
             or new.focus_seconds is distinct from old.focus_seconds;

  if v_uid is not null then
    select * into v_mine from public.task_assignees a where a.task_id = old.id and a.user_id = v_uid for update;
    v_is_mine := found;
  end if;

  if v_personal and v_uid is not null and not v_is_mine then
    raise exception 'Only assignees can update their own progress on this task'
      using errcode = '42501', hint = 'task_not_assignee';
  end if;

  if v_is_mine and (v_personal or (v_was_cancel and not v_cancel and v_status_chg)) then
    perform set_config('ms.task_assignee_sync', 'on', true);
    update public.task_assignees a
    set status = case when v_status_chg and not v_cancel
                      then case when new.status in ('todo', 'in_progress', 'done') then new.status else a.status end
                      else a.status end,
        estimated_minutes = case when new.estimated_minutes is distinct from old.estimated_minutes
                                 then greatest(0, coalesce(new.estimated_minutes, 0)) else a.estimated_minutes end,
        original_estimated_minutes = case when new.original_estimated_minutes is distinct from old.original_estimated_minutes
                                          then greatest(0, coalesce(new.original_estimated_minutes, 0)) else a.original_estimated_minutes end,
        focus_seconds = case when new.focus_seconds is distinct from old.focus_seconds
                             then greatest(0, a.focus_seconds + (coalesce(new.focus_seconds, 0) - coalesce(old.focus_seconds, 0)))
                             else a.focus_seconds end
    where a.id = v_mine.id;
    perform set_config('ms.task_assignee_sync', '', true);
  end if;

  -- Re-derive the summary (this row is already locked by the UPDATE).
  select count(*),
         count(*) filter (where a.status = 'done'),
         count(*) filter (where a.status = 'todo'),
         coalesce(max(a.estimated_minutes) filter (where a.status <> 'done'), max(a.estimated_minutes), 0),
         max(coalesce(a.original_estimated_minutes, a.estimated_minutes)),
         coalesce(sum(a.focus_seconds), 0),
         max(a.completed_at)
    into v_n, v_done, v_todo, v_est, v_orig, v_focus, v_doneat
  from public.task_assignees a
  where a.task_id = old.id;

  -- Live tasks_estimated_minutes_check is 1..100000: a finished task keeps at least 1.
  new.estimated_minutes := greatest(1, least(100000, v_est));
  new.original_estimated_minutes := v_orig;
  new.focus_seconds := v_focus;
  if v_cancel then
    new.completed_at := case when v_was_cancel then old.completed_at else null end;
  else
    new.status := case when v_done = v_n then 'done' when v_todo = v_n then 'todo' else 'in_progress' end;
    new.completed_at := case when new.status = 'done' then coalesce(v_doneat, now()) else null end;
  end if;

  if new.status = 'done' and old.status is distinct from 'done' then
    perform public.task_log_assignment_event(old.id, old.workspace_id, null, 'task_completed', old.status, 'done');
    perform public.task_notify(old.user_id,
      'task_completed:' || old.id::text || ':' || floor(extract(epoch from new.completed_at))::text,
      'task_completed', old.id, old.workspace_id, new.title);
  elsif old.status = 'done' and new.status is distinct from 'done' then
    perform public.task_log_assignment_event(old.id, old.workspace_id, null, 'task_reopened', 'done', new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_before_update_assignees on public.tasks;
create trigger tasks_before_update_assignees
  before update of status, estimated_minutes, original_estimated_minutes, focus_seconds, completed_at on public.tasks
  for each row execute function public.tasks_before_update_assignees();

-- 4c. A task moved to another Space: assignments follow; people who cannot work
--     in the new Space are removed (at least one assignee always remains).
create or replace function public.tasks_after_space_change_assignees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('ms.task_assignee_sync', 'on', true);
  update public.task_assignees a set workspace_id = new.workspace_id where a.task_id = new.id;
  delete from public.task_assignees a
  where a.task_id = new.id and not public.can_be_assigned(new.workspace_id, a.user_id);
  perform set_config('ms.task_assignee_sync', '', true);
  update public.task_assignment_events e set workspace_id = new.workspace_id where e.task_id = new.id;
  perform public.task_ensure_assignee(new.id);
  perform public.task_recompute_from_assignees(new.id);
  return null;
end;
$$;

drop trigger if exists tasks_space_change_assignees on public.tasks;
create trigger tasks_space_change_assignees
  after update of workspace_id on public.tasks
  for each row
  when (old.workspace_id is distinct from new.workspace_id)
  execute function public.tasks_after_space_change_assignees();

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Members who leave, are removed or become Viewers lose their assignments
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.workspace_members_assignees_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if tg_op = 'UPDATE' and new.role = 'editor' then
    return null;
  end if;
  for r in
    delete from public.task_assignees a
    where a.workspace_id = old.workspace_id and a.user_id = old.user_id
    returning a.task_id
  loop
    null;  -- the delete trigger keeps one assignee and recomputes each task
  end loop;
  return null;
end;
$$;

drop trigger if exists workspace_members_assignees_cleanup on public.workspace_members;
create trigger workspace_members_assignees_cleanup
  after delete or update of role on public.workspace_members
  for each row execute function public.workspace_members_assignees_cleanup();

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. RPC: replace the assignee list of a task in one transaction
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.set_task_assignees(p_task_id uuid, p_user_ids uuid[])
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_task  public.tasks%rowtype;
  v_ids   uuid[];
  v_id    uuid;
  v_seed  int;
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select * into v_task from public.tasks t where t.id = p_task_id;
  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if not public.can_write_space(v_task.workspace_id) then
    raise exception 'Only the Space owner and editors can manage assignees'
      using errcode = '42501', hint = 'task_assignees_forbidden';
  end if;

  select coalesce(array_agg(distinct u), '{}') into v_ids from unnest(coalesce(p_user_ids, '{}')) u where u is not null;
  if cardinality(v_ids) = 0 then
    raise exception 'A task needs at least one assignee'
      using errcode = '23514', hint = 'task_assignees_empty';
  end if;
  if cardinality(v_ids) > 50 then
    raise exception 'Too many assignees' using errcode = '23514';
  end if;

  -- New people start with the task's original estimate; each can change their own.
  v_seed := coalesce(v_task.original_estimated_minutes, v_task.estimated_minutes, 30);

  -- Add first, then remove: the task is never left without an assignee.
  foreach v_id in array v_ids loop
    insert into public.task_assignees (task_id, workspace_id, user_id, status, estimated_minutes, original_estimated_minutes)
    values (p_task_id, v_task.workspace_id, v_id, 'todo', v_seed, v_seed)
    on conflict (task_id, user_id) do nothing;
  end loop;

  delete from public.task_assignees a
  where a.task_id = p_task_id and not (a.user_id = any (v_ids));

  return coalesce((
    select jsonb_agg(to_jsonb(a) order by a.created_at)
    from public.task_assignees a where a.task_id = p_task_id
  ), '[]'::jsonb);
end;
$$;

-- RPC: update my own part of a task (status and/or estimate).
create or replace function public.update_my_task_assignment(
  p_task_id uuid, p_status text default null, p_estimated_minutes int default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.task_assignees%rowtype;
begin
  if p_status is not null and p_status not in ('todo', 'in_progress', 'done') then
    raise exception 'Invalid status' using errcode = '23514';
  end if;
  -- Same lock order as every other writer (task, then assignment): no deadlocks.
  perform 1 from public.tasks t where t.id = p_task_id for update;
  update public.task_assignees a
  set status = coalesce(p_status, a.status),
      -- greatest(0, NULL) is 0 in Postgres, so test for NULL explicitly (no estimate = keep mine).
      estimated_minutes = case when p_estimated_minutes is null then a.estimated_minutes
                               else greatest(0, p_estimated_minutes) end,
      original_estimated_minutes = case when p_estimated_minutes is not null and a.focus_seconds = 0
                                        then greatest(0, p_estimated_minutes) else a.original_estimated_minutes end
  where a.task_id = p_task_id and a.user_id = (select auth.uid())
  returning * into v_row;
  if not found then
    raise exception 'You are not assigned to this task'
      using errcode = '42501', hint = 'task_not_assignee';
  end if;
  return to_jsonb(v_row);
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Focus Timer: sessions count against the caller's own assignment
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.record_task_focus_session(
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
    elsif coalesce(v_mine.estimated_minutes, 0) <= 0 then
      v_new_status := 'done';
    else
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
  elsif v_new_estimated <= 0 then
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
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Backfill: every existing task gets one assignee (no task values change)
-- ─────────────────────────────────────────────────────────────────────────────
select set_config('ms.task_assignee_sync', 'on', true);

insert into public.task_assignees (task_id, workspace_id, user_id, status, estimated_minutes,
                                   original_estimated_minutes, focus_seconds, completed_at, assigned_by, created_at)
select t.id, t.workspace_id,
       case when public.can_be_assigned(t.workspace_id, t.user_id) then t.user_id else w.user_id end,
       case when t.status in ('todo', 'in_progress', 'done') then t.status else 'todo' end,
       greatest(0, coalesce(t.estimated_minutes, 0)),
       coalesce(t.original_estimated_minutes, t.estimated_minutes),
       greatest(0, coalesce(t.focus_seconds, 0)),
       case when t.status = 'done' then coalesce(t.completed_at, t.updated_at) end,
       t.user_id,
       t.created_at
from public.tasks t
join public.workspaces w on w.id = t.workspace_id
where not exists (select 1 from public.task_assignees a where a.task_id = t.id)
on conflict (task_id, user_id) do nothing;

select set_config('ms.task_assignee_sync', '', true);

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. Row Level Security and grants
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.task_assignees enable row level security;
alter table public.task_assignment_events enable row level security;

drop policy if exists "task_assignees_select_member" on public.task_assignees;
create policy "task_assignees_select_member"
  on public.task_assignees for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists "task_assignees_insert_writer" on public.task_assignees;
create policy "task_assignees_insert_writer"
  on public.task_assignees for insert to authenticated
  with check (
    public.can_write_space(workspace_id)
    and exists (select 1 from public.tasks t where t.id = task_id and t.workspace_id = task_assignees.workspace_id)
  );

drop policy if exists "task_assignees_update_self" on public.task_assignees;
create policy "task_assignees_update_self"
  on public.task_assignees for update to authenticated
  using ((select auth.uid()) = user_id and public.can_write_space(workspace_id))
  with check ((select auth.uid()) = user_id and public.can_write_space(workspace_id));

drop policy if exists "task_assignees_delete_writer" on public.task_assignees;
create policy "task_assignees_delete_writer"
  on public.task_assignees for delete to authenticated
  using (public.can_write_space(workspace_id));

drop policy if exists "task_assignment_events_select_member" on public.task_assignment_events;
create policy "task_assignment_events_select_member"
  on public.task_assignment_events for select to authenticated
  using (public.is_space_member(workspace_id));

revoke all on public.task_assignees from public, anon, authenticated;
grant select, delete on public.task_assignees to authenticated;
grant insert (task_id, workspace_id, user_id, status, estimated_minutes, original_estimated_minutes) on public.task_assignees to authenticated;
grant update (status, estimated_minutes, original_estimated_minutes, focus_seconds) on public.task_assignees to authenticated;

revoke all on public.task_assignment_events from public, anon, authenticated;
grant select on public.task_assignment_events to authenticated;

revoke all on function public.can_be_assigned(uuid, uuid) from public, anon, authenticated;
revoke all on function public.task_assignee_sync_on() from public, anon, authenticated;
revoke all on function public.task_log_assignment_event(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.task_notify(uuid, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.task_recompute_from_assignees(uuid) from public, anon, authenticated;
revoke all on function public.task_ensure_assignee(uuid) from public, anon, authenticated;
revoke all on function public.task_assignees_before_write() from public, anon, authenticated;
revoke all on function public.task_assignees_after_write() from public, anon, authenticated;
revoke all on function public.tasks_after_insert_assignee() from public, anon, authenticated;
revoke all on function public.tasks_before_update_assignees() from public, anon, authenticated;
revoke all on function public.tasks_after_space_change_assignees() from public, anon, authenticated;
revoke all on function public.workspace_members_assignees_cleanup() from public, anon, authenticated;
revoke all on function public.set_task_assignees(uuid, uuid[]) from public, anon;
revoke all on function public.update_my_task_assignment(uuid, text, int) from public, anon;

grant execute on function public.set_task_assignees(uuid, uuid[]) to authenticated;
grant execute on function public.update_my_task_assignment(uuid, text, int) to authenticated;

revoke all on function public.record_task_focus_session(uuid, uuid, text, int, int, int, int, text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.record_task_focus_session(uuid, uuid, text, int, int, int, int, text, text, timestamptz, timestamptz) to authenticated;

commit;
