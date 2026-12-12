-- =============================================================================
-- MultiSpace · MIA Personal Memory (Phase 2 — storage, consent, capture, import)
-- -----------------------------------------------------------------------------
-- Independent of the Personal Trash migrations. Purge integration lives in
-- 20261212130000_mia_memory_trash_forget.sql, which DOES depend on Trash.
--
-- Rules implemented here (approved decisions):
--   * Opt-in. Nothing is recorded until memory_enable('mia-personal-memory-v1').
--   * Events belong to ONE user (owner_user_id). No FK to workspaces / tasks /
--     files, so history is not destroyed when a source record is deleted.
--   * Append-only for clients: authenticated can only SELECT their own rows.
--     All writes go through security-definer triggers / RPCs.
--   * Capture is transactional (AFTER triggers): if writing an event fails, the
--     user's action fails too.
--   * Actor = auth.uid() of the request that changed the row. If it is null
--     (service / admin / cascade), actor_kind = 'unknown' — never guessed.
--     No ms.actor_id, no pg_trigger_depth().
--   * Snapshots are small (<= 1 KB): titles, numbers, statuses. Never file
--     contents or source code. Files and code are not captured at all.
--   * Access loss: the user's events in that Space keep their own details,
--     other members' details are removed, the Space name becomes "Shared space".
--   * Imported history = task.completion_observed, actor_kind 'system',
--     actor_user_id null, source 'imported'. Idempotent via import_key.
-- =============================================================================

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Settings (consent + state)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.memory_settings (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  status          text not null check (status in ('active', 'paused')),
  consent_version text not null,
  consented_at    timestamptz not null default now(),
  paused_at       timestamptz,
  resumed_at      timestamptz,
  last_import_at  timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.memory_settings enable row level security;

drop policy if exists "memory_settings_select_own" on public.memory_settings;
create policy "memory_settings_select_own"
  on public.memory_settings for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.memory_settings from anon, authenticated;
grant select on public.memory_settings to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Events (append-only, per user)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.memory_events (
  id              uuid primary key default gen_random_uuid(),
  owner_user_id   uuid not null references auth.users (id) on delete cascade,
  event_type      text not null check (event_type in (
                    'memory.enabled', 'memory.paused', 'memory.resumed',
                    'task.created', 'task.completed', 'task.status_changed',
                    'task.estimate_changed', 'task.completion_observed',
                    'focus.session_recorded', 'space.access_lost')),
  source          text not null default 'captured' check (source in ('captured', 'imported')),
  occurred_at     timestamptz not null default now(),
  recorded_at     timestamptz not null default now(),
  workspace_id    uuid,            -- no FK by design
  workspace_label text,            -- name at capture time; 'Shared space' after access loss
  entity_type     text check (entity_type in ('task', 'focus_session', 'space')),
  entity_id       uuid,            -- no FK by design
  actor_kind      text not null check (actor_kind in ('user', 'system', 'unknown')),
  actor_user_id   uuid,            -- no FK: kept even if that account is removed
  about_self      boolean not null default false,  -- the owner did it, or owns the item
  redacted        boolean not null default false,
  import_key      text,
  snapshot        jsonb not null default '{}'::jsonb
                    check (octet_length(snapshot::text) <= 1024),
  constraint memory_events_import_shape check (
    source <> 'imported'
    or (event_type = 'task.completion_observed' and actor_kind = 'system'
        and actor_user_id is null and import_key is not null)
  ),
  constraint memory_events_actor_shape check (
    (actor_kind = 'user') = (actor_user_id is not null)
  ),
  constraint memory_events_unique_import unique (owner_user_id, import_key)
);

create index if not exists idx_memory_events_owner_time
  on public.memory_events (owner_user_id, occurred_at desc);
create index if not exists idx_memory_events_owner_workspace
  on public.memory_events (owner_user_id, workspace_id);
create index if not exists idx_memory_events_owner_entity
  on public.memory_events (owner_user_id, entity_type, entity_id);

alter table public.memory_events enable row level security;

drop policy if exists "memory_events_select_own" on public.memory_events;
create policy "memory_events_select_own"
  on public.memory_events for select to authenticated
  using ((select auth.uid()) = owner_user_id);

-- No insert / update / delete policies and no grants: clients cannot write.
revoke all on public.memory_events from anon, authenticated;
grant select on public.memory_events to authenticated;

-- Even privileged code may only redact, never rewrite what happened.
create or replace function public.memory_events_guard_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.owner_user_id is distinct from old.owner_user_id
     or new.event_type  is distinct from old.event_type
     or new.source      is distinct from old.source
     or new.occurred_at is distinct from old.occurred_at
     or new.recorded_at is distinct from old.recorded_at
     or new.entity_type is distinct from old.entity_type
     or new.entity_id   is distinct from old.entity_id
     or new.workspace_id is distinct from old.workspace_id
     or new.import_key  is distinct from old.import_key
     or new.about_self  is distinct from old.about_self then
    raise exception 'Memory events are append-only (only redaction is allowed)' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_memory_events_guard_update on public.memory_events;
create trigger trg_memory_events_guard_update
  before update on public.memory_events
  for each row execute function public.memory_events_guard_update();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Internal helper: write one event per member of the Space with active memory
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.memory_emit_space_event(
  p_workspace_id  uuid,
  p_event_type    text,
  p_entity_type   text,
  p_entity_id     uuid,
  p_item_owner    uuid,
  p_snapshot      jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_space public.workspaces%rowtype;
begin
  select * into v_space from public.workspaces w where w.id = p_workspace_id;
  if not found then
    return;  -- Space is being deleted (cascade): nothing to attribute it to
  end if;

  insert into public.memory_events (
    owner_user_id, event_type, source, workspace_id, workspace_label,
    entity_type, entity_id, actor_kind, actor_user_id, about_self, snapshot
  )
  select s.user_id, p_event_type, 'captured', p_workspace_id, left(v_space.name, 120),
         p_entity_type, p_entity_id,
         case when v_actor is null then 'unknown' else 'user' end,
         v_actor,
         coalesce(v_actor = s.user_id, false) or coalesce(p_item_owner = s.user_id, false),
         jsonb_strip_nulls(coalesce(p_snapshot, '{}'::jsonb))
  from public.memory_settings s
  where s.status = 'active'
    and (
      s.user_id = v_space.user_id
      or exists (
        select 1 from public.workspace_members m
        where m.workspace_id = p_workspace_id and m.user_id = s.user_id
      )
    );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Capture: tasks
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.memory_capture_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base jsonb;
begin
  v_base := jsonb_build_object(
    'title', left(new.title, 120),
    'priority', new.priority,
    'estimate', new.estimated_minutes,
    'original_estimate', new.original_estimated_minutes,
    'focus_seconds', new.focus_seconds
  );

  if tg_op = 'INSERT' then
    perform public.memory_emit_space_event(new.workspace_id, 'task.created', 'task', new.id, new.user_id,
      v_base || jsonb_build_object('status', new.status));
    return null;
  end if;

  if new.status is distinct from old.status then
    perform public.memory_emit_space_event(
      new.workspace_id,
      case when new.status = 'done' then 'task.completed' else 'task.status_changed' end,
      'task', new.id, new.user_id,
      v_base || jsonb_build_object(
        'status_from', old.status,
        'status_to', new.status,
        'created_at', new.created_at,
        'deadline', new.deadline
      ));
  end if;

  if new.estimated_minutes is distinct from old.estimated_minutes then
    perform public.memory_emit_space_event(new.workspace_id, 'task.estimate_changed', 'task', new.id, new.user_id,
      v_base || jsonb_build_object(
        'estimate_from', old.estimated_minutes,
        'estimate_to', new.estimated_minutes,
        -- Observed from the row itself, not inferred: focus time moved in the same update.
        'cause', case when new.focus_seconds is distinct from old.focus_seconds
                      then 'focus_progress' else 'edit' end
      ));
  end if;

  return null;
end;
$$;

drop trigger if exists trg_tasks_memory_capture on public.tasks;
create trigger trg_tasks_memory_capture
  after insert or update on public.tasks
  for each row execute function public.memory_capture_task();

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Capture: focus sessions (personal — only the session owner's memory)
-- ─────────────────────────────────────────────────────────────────────────────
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

  select left(w.name, 120) into v_label from public.workspaces w where w.id = new.workspace_id;
  select left(t.title, 120) into v_title from public.tasks t where t.id = new.task_id;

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

drop trigger if exists trg_focus_sessions_memory_capture on public.focus_sessions;
create trigger trg_focus_sessions_memory_capture
  after insert on public.focus_sessions
  for each row execute function public.memory_capture_focus_session();

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Access loss: keep own history, redact other members, rename the Space
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.memory_on_access_lost()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Account being deleted: its memory is removed by the FK cascade.
  if not exists (select 1 from auth.users u where u.id = old.user_id) then
    return null;
  end if;

  -- Applies whether memory is active or paused: privacy does not pause.
  update public.memory_events e
  set workspace_label = 'Shared space',
      snapshot = case when e.about_self then e.snapshot
                      else e.snapshot - 'title' - 'task_title' end,
      actor_user_id = case when e.about_self then e.actor_user_id else null end,
      actor_kind = case when e.about_self or e.actor_kind <> 'user' then e.actor_kind else 'unknown' end,
      redacted = true
  where e.owner_user_id = old.user_id
    and e.workspace_id = old.workspace_id;

  if exists (select 1 from public.memory_settings s where s.user_id = old.user_id and s.status = 'active') then
    insert into public.memory_events (
      owner_user_id, event_type, source, workspace_id, workspace_label,
      entity_type, entity_id, actor_kind, actor_user_id, about_self, redacted
    ) values (
      old.user_id, 'space.access_lost', 'captured', old.workspace_id, 'Shared space',
      'space', old.workspace_id, 'system', null, true, true
    );
  end if;
  return null;
end;
$$;

drop trigger if exists trg_workspace_members_memory_access_lost on public.workspace_members;
create trigger trg_workspace_members_memory_access_lost
  after delete on public.workspace_members
  for each row execute function public.memory_on_access_lost();

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. User RPCs: consent / pause / resume
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.memory_enable(p_consent_version text)
returns public.memory_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.memory_settings%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_consent_version is distinct from 'mia-personal-memory-v1' then
    raise exception 'Unknown consent version' using errcode = '22023';
  end if;

  insert into public.memory_settings (user_id, status, consent_version, consented_at)
  values (v_uid, 'active', p_consent_version, now())
  on conflict (user_id) do update
    set status = 'active',
        consent_version = excluded.consent_version,
        consented_at = now(),
        resumed_at = case when public.memory_settings.status = 'paused' then now() else public.memory_settings.resumed_at end,
        updated_at = now()
  returning * into v_row;

  insert into public.memory_events (owner_user_id, event_type, actor_kind, actor_user_id, about_self, snapshot)
  values (v_uid, 'memory.enabled', 'user', v_uid, true,
          jsonb_build_object('consent_version', p_consent_version));
  return v_row;
end;
$$;

create or replace function public.memory_pause()
returns public.memory_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.memory_settings%rowtype;
begin
  update public.memory_settings
  set status = 'paused', paused_at = now(), updated_at = now()
  where user_id = v_uid and status = 'active'
  returning * into v_row;
  if not found then
    raise exception 'Memory is not active' using errcode = 'P0002';
  end if;
  -- Marks the start of a gap, so later analysis never treats it as inactivity.
  insert into public.memory_events (owner_user_id, event_type, actor_kind, actor_user_id, about_self)
  values (v_uid, 'memory.paused', 'user', v_uid, true);
  return v_row;
end;
$$;

create or replace function public.memory_resume()
returns public.memory_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.memory_settings%rowtype;
begin
  update public.memory_settings
  set status = 'active', resumed_at = now(), updated_at = now()
  where user_id = v_uid and status = 'paused' and consent_version = 'mia-personal-memory-v1'
  returning * into v_row;
  if not found then
    raise exception 'Memory is not paused (or consent must be given again)' using errcode = 'P0002';
  end if;
  insert into public.memory_events (owner_user_id, event_type, actor_kind, actor_user_id, about_self)
  values (v_uid, 'memory.resumed', 'user', v_uid, true);
  return v_row;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Historical import (idempotent)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.memory_import_history()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count int;
begin
  if not exists (select 1 from public.memory_settings s where s.user_id = v_uid and s.status = 'active') then
    raise exception 'Memory is not active' using errcode = '42501';
  end if;

  insert into public.memory_events (
    owner_user_id, event_type, source, occurred_at, workspace_id, workspace_label,
    entity_type, entity_id, actor_kind, actor_user_id, about_self, import_key, snapshot
  )
  select v_uid, 'task.completion_observed', 'imported',
         coalesce(t.completed_at, t.updated_at),
         t.workspace_id, left(w.name, 120), 'task', t.id,
         'system', null,
         t.user_id = v_uid,          -- item ownership only; who completed it is unknown
         'task.completion_observed:' || t.id::text,
         jsonb_strip_nulls(jsonb_build_object(
           'title', left(t.title, 120),
           'priority', t.priority,
           'estimate', t.estimated_minutes,
           'original_estimate', t.original_estimated_minutes,
           'focus_seconds', t.focus_seconds,
           'created_at', t.created_at,
           'deadline', t.deadline,
           -- Honest about precision: completed_at may be missing on old rows.
           'time_basis', case when t.completed_at is null then 'updated_at' else 'completed_at' end
         ))
  from public.tasks t
  join public.workspaces w on w.id = t.workspace_id
  where t.status = 'done'
    and (
      w.user_id = v_uid
      or exists (select 1 from public.workspace_members m where m.workspace_id = t.workspace_id and m.user_id = v_uid)
    )
    and not exists (
      select 1 from public.memory_events e
      where e.owner_user_id = v_uid and e.entity_type = 'task' and e.entity_id = t.id
        and e.event_type = 'task.completed'
    )
  order by coalesce(t.completed_at, t.updated_at) desc
  limit 5000
  on conflict (owner_user_id, import_key) do nothing;

  get diagnostics v_count = row_count;
  update public.memory_settings set last_import_at = now(), updated_at = now() where user_id = v_uid;
  return jsonb_build_object('imported', v_count);
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. Forgetting (only the caller's own memory)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.memory_forget(
  p_from         timestamptz default null,
  p_to           timestamptz default null,
  p_workspace_id uuid default null
)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count int;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  delete from public.memory_events e
  where e.owner_user_id = v_uid
    and (p_from is null or e.occurred_at >= p_from)
    and (p_to is null or e.occurred_at < p_to)
    and (p_workspace_id is null or e.workspace_id = p_workspace_id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.memory_forget_entity(p_entity_type text, p_entity_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count int;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_entity_type = 'space' then
    delete from public.memory_events e
    where e.owner_user_id = v_uid and e.workspace_id = p_entity_id;
  elsif p_entity_type = 'task' then
    delete from public.memory_events e
    where e.owner_user_id = v_uid
      and ((e.entity_type = 'task' and e.entity_id = p_entity_id)
           or (e.entity_type = 'focus_session' and e.snapshot ->> 'task_id' = p_entity_id::text));
  else
    -- Files are never captured, so there is nothing to forget for them.
    v_count := 0;
    return v_count;
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Privileges
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on function public.memory_events_guard_update() from public, anon, authenticated;
revoke all on function public.memory_emit_space_event(uuid, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.memory_capture_task() from public, anon, authenticated;
revoke all on function public.memory_capture_focus_session() from public, anon, authenticated;
revoke all on function public.memory_on_access_lost() from public, anon, authenticated;

revoke all on function public.memory_enable(text) from public, anon;
revoke all on function public.memory_pause() from public, anon;
revoke all on function public.memory_resume() from public, anon;
revoke all on function public.memory_import_history() from public, anon;
revoke all on function public.memory_forget(timestamptz, timestamptz, uuid) from public, anon;
revoke all on function public.memory_forget_entity(text, uuid) from public, anon;
grant execute on function public.memory_enable(text) to authenticated;
grant execute on function public.memory_pause() to authenticated;
grant execute on function public.memory_resume() to authenticated;
grant execute on function public.memory_import_history() to authenticated;
grant execute on function public.memory_forget(timestamptz, timestamptz, uuid) to authenticated;
grant execute on function public.memory_forget_entity(text, uuid) to authenticated;

commit;
