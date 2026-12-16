-- =============================================================================
-- MultiSpace: Focus Timer — atomic session ownership + idempotent pause checkpoints
-- =============================================================================
-- NOT APPLIED. Review, then run on DEVELOPMENT first, then run
-- supabase/tests/focus_session_owner_guard.test.sql.
--
-- Problem
--   The task-linked focus writes record the row as whoever the request is
--   authenticated as (auth.uid()). The browser checks "is the session's owner still
--   signed in?" just before sending, but the account can change between that check and
--   the request, so the write could land on the next account.
--
-- Fix
--   Each write gets an owner-guarded entry point that takes the session owner
--   (p_expected_user_id) and, INSIDE the same database call, refuses unless
--   auth.uid() = p_expected_user_id. A request's identity cannot change while it runs,
--   so check and write are atomic.
--   p_expected_user_id is NOT trusted for authorization: rows are still written as
--   auth.uid() under the existing RLS and triggers. It can only make the call refuse.
--
--   Pause checkpoints become idempotent per session: the server keeps the total already
--   saved for each client_session_key and adds only the part not yet counted, so two
--   tabs reporting the same interval count it once. Finalize uses that server total.
--
-- What it does NOT change
--   * record_task_focus_session / update_my_task_assignment stay as they are (old
--     clients keep working); the new functions call them.
--   * No existing row is modified. No RLS policy is weakened.
-- =============================================================================

begin;

-- 1. Checkpoints saved per focus session (one row per client session key) ----------
create table if not exists public.focus_session_checkpoints (
  client_session_key text primary key check (char_length(client_session_key) between 1 and 200),
  user_id            uuid not null references auth.users (id) on delete cascade,
  task_id            uuid references public.tasks (id) on delete cascade,
  flushed_seconds    int not null default 0 check (flushed_seconds >= 0),
  updated_at         timestamptz not null default now()
);

comment on table public.focus_session_checkpoints is
  'Focus seconds already added to the owner''s task progress by pause checkpoints, per focus session. Makes checkpoints idempotent across tabs.';

alter table public.focus_session_checkpoints enable row level security;

drop policy if exists "focus_session_checkpoints_select_own" on public.focus_session_checkpoints;
create policy "focus_session_checkpoints_select_own"
  on public.focus_session_checkpoints for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "focus_session_checkpoints_insert_own" on public.focus_session_checkpoints;
create policy "focus_session_checkpoints_insert_own"
  on public.focus_session_checkpoints for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "focus_session_checkpoints_update_own" on public.focus_session_checkpoints;
create policy "focus_session_checkpoints_update_own"
  on public.focus_session_checkpoints for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.focus_session_checkpoints from public, anon, authenticated;
grant select, insert (client_session_key, user_id, task_id, flushed_seconds), update (flushed_seconds, updated_at)
  on public.focus_session_checkpoints to authenticated;

-- 2. Owner-guarded pause checkpoint -----------------------------------------------
-- p_flushed_total_sec = total focus seconds of this session saved so far (client view).
-- Adds only max(0, p_flushed_total_sec - already saved) to the caller's own assignment.
create or replace function public.save_owned_task_focus_checkpoint(
  p_expected_user_id   uuid,
  p_task_id            uuid,
  p_client_session_key text,
  p_flushed_total_sec  int
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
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
$$;

-- 3. Owner-guarded finalize (Stop / Complete / Skip / Reset / Switch) --------------
-- Same arguments as record_task_focus_session plus the owner. Unsaved time is computed
-- against what the server already counted for this session (any tab).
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
  v_elapsed  int := greatest(0, coalesce(p_session_elapsed_sec, 0));
  v_ckpt     int := greatest(0, coalesce(p_checkpoint_sec, 0));
  v_unsaved  int := greatest(0, coalesce(p_unsaved_focus_sec, 0));
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_expected_user_id is distinct from v_uid then
    return jsonb_build_object('recorded', false, 'reason', 'owner_mismatch');
  end if;

  select c.flushed_seconds into v_flushed
  from public.focus_session_checkpoints c
  where c.client_session_key = p_client_session_key and c.user_id = v_uid;

  -- Already counted = the larger of the server total and what this tab says it saved
  -- (a session that paused once before this migration has its earlier checkpoint only
  -- in the client's number; a stale tab's number is too small and the server's wins).
  if found then
    v_ckpt := greatest(v_flushed, v_ckpt);
    v_unsaved := greatest(0, v_elapsed - v_ckpt);
  end if;

  return public.record_task_focus_session(
    p_task_id, p_workspace_id, p_preset, p_planned_seconds, v_elapsed,
    v_unsaved, v_ckpt, p_ended_reason, p_client_session_key, p_started_at, p_ended_at
  );
end;
$$;

-- 4. Owner-guarded status change when a session starts / resumes -----------------
create or replace function public.update_owned_task_assignment_status(
  p_expected_user_id uuid,
  p_task_id          uuid,
  p_status           text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_expected_user_id is distinct from v_uid then
    return jsonb_build_object('updated', false, 'reason', 'owner_mismatch');
  end if;
  return public.update_my_task_assignment(p_task_id, p_status, null);
end;
$$;

revoke all on function public.save_owned_task_focus_checkpoint(uuid, uuid, text, int) from public, anon;
grant execute on function public.save_owned_task_focus_checkpoint(uuid, uuid, text, int) to authenticated;
revoke all on function public.record_owned_task_focus_session(uuid, uuid, uuid, text, int, int, int, int, text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.record_owned_task_focus_session(uuid, uuid, uuid, text, int, int, int, int, text, text, timestamptz, timestamptz) to authenticated;
revoke all on function public.update_owned_task_assignment_status(uuid, uuid, text) from public, anon;
grant execute on function public.update_owned_task_assignment_status(uuid, uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
