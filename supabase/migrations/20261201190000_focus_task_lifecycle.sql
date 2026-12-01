-- =============================================================================
-- MultiSpace · Focus Timer & Task Lifecycle Integration
-- =============================================================================
-- Safe, additive, idempotent migration for Supabase SQL Editor.
--
-- Changes:
--   1. Ensures `focus_seconds` and `original_estimated_minutes` exist on
--      `public.tasks` while keeping `estimated_minutes` as the live current
--      remaining estimate used by Task Manager and Smart Scheduling.
--   2. Backfills `original_estimated_minutes = estimated_minutes` for existing
--      tasks where it is NULL (no existing task durations or statuses altered).
--   3. Creates `public.focus_sessions` for focus history with strict user RLS
--      and `client_session_key` uniqueness to prevent duplicate records.
--   4. Adds `public.record_task_focus_session(...)` (`security invoker`) to
--      atomically log a session, update `focus_seconds`, deduct
--      `estimated_minutes`, and transition task status ('todo' vs 'done').
-- =============================================================================

begin;

-- 1. Extend public.tasks safely -----------------------------------------------
alter table public.tasks
  add column if not exists focus_seconds int not null default 0;

alter table public.tasks
  add column if not exists original_estimated_minutes int;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.tasks'::regclass
      and conname = 'tasks_focus_seconds_check'
  ) then
    alter table public.tasks
      add constraint tasks_focus_seconds_check check (focus_seconds >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.tasks'::regclass
      and conname = 'tasks_original_estimated_minutes_check'
  ) then
    alter table public.tasks
      add constraint tasks_original_estimated_minutes_check
      check (original_estimated_minutes is null or original_estimated_minutes >= 0);
  end if;
end $$;

update public.tasks
set original_estimated_minutes = estimated_minutes
where original_estimated_minutes is null;

-- 2. Create public.focus_sessions history table ------------------------------
create table if not exists public.focus_sessions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  task_id            uuid references public.tasks (id) on delete set null,
  workspace_id       uuid references public.workspaces (id) on delete set null,
  preset             text not null default 'pomodoro',
  planned_seconds    int not null default 0 check (planned_seconds >= 0),
  elapsed_seconds    int not null check (elapsed_seconds >= 0),
  ended_reason       text not null check (ended_reason in ('completed', 'stopped', 'skipped', 'reset', 'switched')),
  client_session_key text unique,
  started_at         timestamptz not null default now(),
  ended_at           timestamptz not null default now(),
  created_at         timestamptz not null default now()
);

create index if not exists idx_focus_sessions_user_task
  on public.focus_sessions (user_id, task_id, ended_at desc);

alter table public.focus_sessions enable row level security;

drop policy if exists "focus_sessions_select_own" on public.focus_sessions;
create policy "focus_sessions_select_own"
  on public.focus_sessions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "focus_sessions_insert_own" on public.focus_sessions;
create policy "focus_sessions_insert_own"
  on public.focus_sessions for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "focus_sessions_update_own" on public.focus_sessions;
create policy "focus_sessions_update_own"
  on public.focus_sessions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "focus_sessions_delete_own" on public.focus_sessions;
create policy "focus_sessions_delete_own"
  on public.focus_sessions for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.focus_sessions from public, anon;
grant select, insert, update, delete on table public.focus_sessions to authenticated;

-- 3. Atomic Focus Session Finalization RPC (SECURITY INVOKER) ----------------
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
  v_session_id       uuid;
  v_prior_finalized  int;
  v_new_focus_sec    int;
  v_deduct_min       int;
  v_new_estimated    int;
  v_new_status       text;
  v_new_completed_at timestamptz;
  v_orig_est         int;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if p_task_id is null then
    return jsonb_build_object('recorded', false, 'reason', 'no_task');
  end if;

  -- Lock task row under caller's RLS permissions (returns empty if deleted or inaccessible).
  select *
  into v_task
  from public.tasks
  where id = p_task_id
  for update;

  if not found then
    return jsonb_build_object('recorded', false, 'reason', 'task_not_found');
  end if;

  v_orig_est := coalesce(v_task.original_estimated_minutes, v_task.estimated_minutes);

  -- If no focus seconds were logged at all (e.g. instant reset at 0s), only restore status cleanly.
  if greatest(0, coalesce(p_session_elapsed_sec, 0)) = 0 then
    if v_task.status in ('done', 'cancelled', 'canceled') then
      v_new_status := v_task.status;
      v_new_completed_at := v_task.completed_at;
    elsif coalesce(v_task.estimated_minutes, 0) <= 0 then
      v_new_status := 'done';
      v_new_completed_at := coalesce(v_task.completed_at, now());
    else
      v_new_status := 'todo';
      v_new_completed_at := null;
    end if;

    update public.tasks
    set
      original_estimated_minutes = v_orig_est,
      status                     = v_new_status,
      completed_at               = v_new_completed_at,
      updated_at                 = now()
    where id = v_task.id
    returning * into v_task;

    return jsonb_build_object(
      'recorded', false,
      'duplicate', false,
      'deducted_minutes', 0,
      'task', to_jsonb(v_task)
    );
  end if;

  -- Idempotent session insert: duplicate client_session_key skips deduction and task update.
  insert into public.focus_sessions (
    user_id,
    task_id,
    workspace_id,
    preset,
    planned_seconds,
    elapsed_seconds,
    ended_reason,
    client_session_key,
    started_at,
    ended_at
  )
  values (
    v_uid,
    v_task.id,
    coalesce(p_workspace_id, v_task.workspace_id),
    coalesce(nullif(btrim(p_preset), ''), 'pomodoro'),
    greatest(0, coalesce(p_planned_seconds, 0)),
    greatest(0, coalesce(p_session_elapsed_sec, 0)),
    p_ended_reason,
    p_client_session_key,
    coalesce(p_started_at, now()),
    coalesce(p_ended_at, now())
  )
  on conflict (client_session_key) do nothing
  returning id into v_session_id;

  if v_session_id is null then
    return jsonb_build_object(
      'recorded', false,
      'duplicate', true,
      'task', to_jsonb(v_task)
    );
  end if;

  v_prior_finalized := greatest(0, coalesce(v_task.focus_seconds, 0) - greatest(0, coalesce(p_checkpoint_sec, 0)));
  v_new_focus_sec := greatest(0, coalesce(v_task.focus_seconds, 0)) + greatest(0, coalesce(p_unsaved_focus_sec, 0));
  v_deduct_min := greatest(0, floor(v_new_focus_sec / 60.0)::int - floor(v_prior_finalized / 60.0)::int);
  v_new_estimated := greatest(0, coalesce(v_task.estimated_minutes, 0) - v_deduct_min);

  if v_task.status in ('done', 'cancelled', 'canceled') then
    v_new_status := v_task.status;
    v_new_completed_at := v_task.completed_at;
  elsif v_new_estimated <= 0 then
    v_new_status := 'done';
    v_new_completed_at := coalesce(v_task.completed_at, now());
  else
    v_new_status := 'todo';
    v_new_completed_at := null;
  end if;

  update public.tasks
  set
    original_estimated_minutes = v_orig_est,
    focus_seconds              = v_new_focus_sec,
    estimated_minutes          = v_new_estimated,
    status                     = v_new_status,
    completed_at               = v_new_completed_at,
    updated_at                 = now()
  where id = v_task.id
  returning * into v_task;

  return jsonb_build_object(
    'recorded', true,
    'duplicate', false,
    'session_id', v_session_id,
    'deducted_minutes', v_deduct_min,
    'task', to_jsonb(v_task)
  );
end;
$$;

revoke all on function public.record_task_focus_session(uuid, uuid, text, int, int, int, int, text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.record_task_focus_session(uuid, uuid, text, int, int, int, int, text, text, timestamptz, timestamptz) to authenticated;

commit;
