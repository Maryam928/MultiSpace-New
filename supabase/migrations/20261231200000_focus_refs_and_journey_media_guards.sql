-- ─────────────────────────────────────────────────────────────────────────────
-- Focus session references + Journey photo reads (found by the local test run, 2026-12-16)
--
-- 1. FOCUS-04: focus_sessions_insert_own only checked user_id, so a signed-in user could
--    write a focus row pointing at someone else's task or Space (any UUID they knew).
--    New BEFORE trigger: when an end user writes task_id / workspace_id, the task / Space
--    must be visible to them (the check runs as the caller, so normal RLS decides).
--    Server functions (record_task_focus_session …) run as their owner and keep their own checks.
--
-- 2. FOCUS-05: memory_capture_focus_session (SECURITY DEFINER) copied the task title and
--    Space name into the writer's MIA memory without any access check. It now copies them
--    only when the session's owner is the task / Space owner or a member (not Share Only).
--
-- 3. JOURNEY-02: 20261221120000 limited reads of a person's own folder to avatars/ and
--    vault/ (or paths listed in public.files). Journey photos live at <uid>/journey/…
--    (enforced by journey_checkin_media's check constraint), so they could be uploaded but
--    never opened. New narrow SELECT policy: a person may read their own journey/ folder.
--    No other policy is changed.
-- ─────────────────────────────────────────────────────────────────────────────
begin;

-- 1 ───────────────────────────────────────────────────────────────────────────
create or replace function public.focus_sessions_validate_refs()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Only end users are checked; maintenance and SECURITY DEFINER functions pass.
  if (select auth.uid()) is null or current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.task_id is not distinct from old.task_id
     and new.workspace_id is not distinct from old.workspace_id then
    return new;
  end if;
  if new.task_id is not null
     and not exists (select 1 from public.tasks t where t.id = new.task_id) then
    raise exception 'You can only log focus time on a task you can see' using errcode = '42501';
  end if;
  if new.workspace_id is not null
     and not exists (select 1 from public.workspaces w where w.id = new.workspace_id) then
    raise exception 'You can only log focus time in a Space you can see' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.focus_sessions_validate_refs() from public, anon, authenticated;

drop trigger if exists trg_focus_sessions_validate_refs on public.focus_sessions;
create trigger trg_focus_sessions_validate_refs
  before insert or update of task_id, workspace_id on public.focus_sessions
  for each row execute function public.focus_sessions_validate_refs();

-- 2 ───────────────────────────────────────────────────────────────────────────
create or replace function public.memory_capture_focus_session()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_label text;
  v_title text;
begin
  if not exists (
    select 1 from public.memory_settings s where s.user_id = new.user_id and s.status = 'active'
  ) then
    return null;
  end if;

  -- Names are copied only when the session's owner may see them.
  select left(w.name, 120) into v_label
  from public.workspaces w
  where w.id = new.workspace_id
    and (
      w.user_id = new.user_id
      or exists (
        select 1 from public.workspace_members m
        where m.workspace_id = w.id and m.user_id = new.user_id and m.role <> 'share_only'
      )
    );

  select left(t.title, 120) into v_title
  from public.tasks t
  join public.workspaces w on w.id = t.workspace_id
  where t.id = new.task_id
    and (
      t.user_id = new.user_id
      or w.user_id = new.user_id
      or exists (
        select 1 from public.workspace_members m
        where m.workspace_id = t.workspace_id and m.user_id = new.user_id and m.role <> 'share_only'
      )
    );

  insert into public.memory_events (
    owner_user_id, event_type, source, occurred_at, workspace_id, workspace_label,
    entity_type, entity_id, actor_kind, actor_user_id, about_self, snapshot
  ) values (
    new.user_id, 'focus.session_recorded', 'captured', new.ended_at, new.workspace_id, v_label,
    'focus_session', new.id,
    case when v_actor is null then 'unknown' else 'user' end, v_actor,
    true,
    jsonb_strip_nulls(jsonb_build_object(
      'task_id', new.task_id,
      'task_title', v_title,
      'preset', left(new.preset, 40),
      'planned_seconds', new.planned_seconds,
      'elapsed_seconds', new.elapsed_seconds,
      'ended_reason', new.ended_reason,
      'started_at', new.started_at
    ))
  );
  return null;
end;
$$;

-- 3 ───────────────────────────────────────────────────────────────────────────
drop policy if exists "journey_media_select_own" on storage.objects;
create policy "journey_media_select_own"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] = 'journey'
  );

commit;
