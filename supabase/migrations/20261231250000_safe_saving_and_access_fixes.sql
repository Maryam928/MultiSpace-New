-- =============================================================================
-- MultiSpace · safe saving, shared Spaces and smaller fixes (audit 2026-12-19)
--
-- BUG-12, 13, 14, 15  save_task: create / edit a task in one step (all or nothing),
--                     safe to repeat, and never over somebody else's newer text.
-- BUG-18  Restoring a shared item shows it again to the Editor who trashed it.
-- BUG-20  The Space Owner can delete an event left by a removed member.
-- BUG-23, 40  Task changes are sent live to the people who can see the task.
-- BUG-24  A removed member can still edit their own Journey.
-- BUG-25  Journey photos go to the storage cleanup list when their row is deleted.
-- BUG-30  set_current_code_version: one step, always exactly one current version.
-- BUG-31  profiles.ui_preferences: palette and notification choices per account.
-- BUG-32  "Available from" in the future cannot be after the deadline.
-- BUG-37  Connected Apps refuse script / data / file links.
-- BUG-39  One version name is used once per project.
--
-- Safe to run more than once. Existing rows are not changed.
-- Requires 20261231240000_focus_time_fixes.sql.
-- Regression test: supabase/tests/safe_saving_and_access_fixes.test.sql
-- =============================================================================
begin;

-- ── save_task ────────────────────────────────────────────────────────────────
-- SECURITY INVOKER: every existing policy, check and trigger still applies.
-- p_base = the values the person saw when the form opened. A field they changed that
-- somebody else has changed since then raises hint 'task_conflict' and saves nothing.
create or replace function public.save_task(
  p_task_id      uuid,
  p_fields       jsonb,
  p_create       boolean default false,
  p_base         jsonb   default null,
  p_assignee_ids uuid[]  default null,
  p_my_status    text    default null,
  p_my_estimate  int     default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_id       uuid := coalesce(p_task_id, gen_random_uuid());
  v_fields   jsonb := coalesce(p_fields, '{}'::jsonb);
  v_in       public.tasks%rowtype;
  v_seen     public.tasks%rowtype;
  v_task     public.tasks%rowtype;
  v_exists   boolean := false;
  v_changed  text[] := '{}';
  k          text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  v_in := jsonb_populate_record(null::public.tasks, v_fields);
  if v_in.user_id is not null and v_in.user_id <> v_uid then
    raise exception 'You are signed in with a different account.' using errcode = '42501';
  end if;

  if p_create then
    begin
      insert into public.tasks (id, user_id, workspace_id, title, description, status, priority,
                                estimated_minutes, original_estimated_minutes, focus_seconds, deadline, arrival_at)
      values (v_id, v_uid, v_in.workspace_id, v_in.title, v_in.description, coalesce(v_in.status, 'todo'),
              coalesce(v_in.priority, 3), coalesce(v_in.estimated_minutes, 30),
              coalesce(v_in.original_estimated_minutes, v_in.estimated_minutes, 30), 0,
              v_in.deadline, coalesce(v_in.arrival_at, now()));
    exception when unique_violation then
      -- The same form was sent again because the first answer was lost.
      select true into v_exists from public.tasks t
      where t.id = v_id and t.user_id = v_uid;
      if not coalesce(v_exists, false) then raise; end if;
    end;
  end if;

  if (not p_create or v_exists) and v_fields <> '{}'::jsonb then
    select * into v_task from public.tasks t where t.id = v_id for update;
    if not found then
      raise exception 'This task was deleted, or you can no longer change it.' using errcode = '42501';
    end if;

    if p_base is not null then
      v_seen := jsonb_populate_record(null::public.tasks, p_base);
      foreach k in array array['title', 'description', 'priority', 'deadline', 'arrival_at'] loop
        if v_fields ? k and p_base ? k
           and to_jsonb(v_task) -> k is distinct from to_jsonb(v_seen) -> k
           and to_jsonb(v_task) -> k is distinct from to_jsonb(v_in) -> k then
          v_changed := v_changed || k;
        end if;
      end loop;
      if cardinality(v_changed) > 0 then
        raise exception 'Someone else changed this task after it was opened.'
          using errcode = 'P0001', hint = 'task_conflict', detail = array_to_string(v_changed, ',');
      end if;
    end if;

    update public.tasks t
    set workspace_id       = case when p_create then v_in.workspace_id else t.workspace_id end,
        title              = case when v_fields ? 'title' then v_in.title else t.title end,
        description        = case when v_fields ? 'description' then v_in.description else t.description end,
        status             = case when v_fields ? 'status' then v_in.status else t.status end,
        completed_at       = case when not (v_fields ? 'status') then t.completed_at
                                  when v_in.status = 'done' then coalesce(t.completed_at, now()) else null end,
        priority           = case when v_fields ? 'priority' then v_in.priority else t.priority end,
        estimated_minutes  = case when v_fields ? 'estimated_minutes' then v_in.estimated_minutes else t.estimated_minutes end,
        original_estimated_minutes = case when v_fields ? 'original_estimated_minutes'
                                          then v_in.original_estimated_minutes else t.original_estimated_minutes end,
        deadline           = case when v_fields ? 'deadline' then v_in.deadline else t.deadline end,
        arrival_at         = case when v_fields ? 'arrival_at' then v_in.arrival_at else t.arrival_at end,
        updated_at         = now()
    where t.id = v_id;
    if not found then
      raise exception 'You can''t change this task.' using errcode = '42501';
    end if;
  end if;

  if p_my_status is not null or p_my_estimate is not null then
    perform public.update_my_task_assignment(v_id, p_my_status, p_my_estimate);
  end if;
  if p_assignee_ids is not null then
    perform public.set_task_assignees(v_id, p_assignee_ids);
  end if;

  select * into v_task from public.tasks t where t.id = v_id;
  if not found then
    raise exception 'This task was deleted, or you can no longer see it.' using errcode = '42501';
  end if;
  return to_jsonb(v_task);
end;
$$;
revoke all on function public.save_task(uuid, jsonb, boolean, jsonb, uuid[], text, int) from public, anon;
grant execute on function public.save_task(uuid, jsonb, boolean, jsonb, uuid[], text, int) to authenticated;

-- ── "Available from" after the deadline ──────────────────────────────────────
-- Checked only when one of the two dates changes. A date that is (about) now is the
-- default of a task that is already late, not a mistake.
create or replace function public.tasks_validate_dates()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.arrival_at is not null and new.deadline is not null
     and new.deadline <= new.arrival_at
     and new.arrival_at > now() + interval '5 minutes'
     and (tg_op = 'INSERT'
          or new.deadline is distinct from old.deadline
          or new.arrival_at is distinct from old.arrival_at) then
    raise exception 'The deadline must be after the "Available from" time.'
      using errcode = '23514', hint = 'task_dates_order';
  end if;
  return new;
end;
$$;
revoke all on function public.tasks_validate_dates() from public, anon, authenticated;
drop trigger if exists trg_tasks_validate_dates on public.tasks;
create trigger trg_tasks_validate_dates
  before insert or update of deadline, arrival_at on public.tasks
  for each row execute function public.tasks_validate_dates();

-- ── Notes: the server's clock says when a note changed ───────────────────────
-- The note window compares this value to notice that somebody else saved meanwhile.
drop trigger if exists space_notes_updated_at on public.space_notes;
create trigger space_notes_updated_at
  before update on public.space_notes
  for each row execute function public.set_updated_at();

-- ── Restore for everyone who could have trashed it ───────────────────────────
create or replace function public.set_owner_shared_item_visibility(p_entity_type text, p_entity_id uuid, p_is_hidden boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_workspace_id uuid;
begin
  if v_user_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if p_entity_type = 'task' then
    select t.workspace_id into v_workspace_id from public.tasks t where t.id = p_entity_id;
  elsif p_entity_type = 'file' then
    select f.workspace_id into v_workspace_id from public.files f where f.id = p_entity_id;
  else
    raise exception 'Unsupported entity type' using errcode = '22023';
  end if;

  if v_workspace_id is null or not public.can_write_space(v_workspace_id) then
    return false;
  end if;

  if p_is_hidden then
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (v_user_id, p_entity_type, p_entity_id, v_workspace_id)
    on conflict (user_id, entity_type, entity_id) do update
      set hidden_at = pg_catalog.now();

    if p_entity_type = 'task' then
      insert into public.workspace_item_visibility (workspace_id, task_id, is_hidden)
      values (v_workspace_id, p_entity_id, true)
      on conflict (task_id) do update
        set is_hidden = true, updated_at = pg_catalog.now();
    else
      insert into public.workspace_item_visibility (workspace_id, file_id, is_hidden)
      values (v_workspace_id, p_entity_id, true)
      on conflict (file_id) do update
        set is_hidden = true, updated_at = pg_catalog.now();
    end if;
  else
    -- The Owner's and Editors' Trash is shared, so their rows go together. A Viewer's
    -- row is a personal choice and stays. (Removed first: the live update below makes
    -- open screens reload.)
    delete from public.user_hidden_items h
    where h.entity_type = p_entity_type
      and h.entity_id = p_entity_id
      and (h.user_id = v_user_id
           or exists (select 1 from public.workspaces w
                      where w.id = v_workspace_id and w.user_id = h.user_id)
           or exists (select 1 from public.workspace_members m
                      where m.workspace_id = v_workspace_id and m.user_id = h.user_id and m.role = 'editor'));

    if p_entity_type = 'task' then
      update public.workspace_item_visibility
      set is_hidden = false, updated_at = pg_catalog.now()
      where task_id = p_entity_id and workspace_id = v_workspace_id;
    else
      update public.workspace_item_visibility
      set is_hidden = false, updated_at = pg_catalog.now()
      where file_id = p_entity_id and workspace_id = v_workspace_id;
    end if;
  end if;

  return true;
end;
$$;

-- ── Events left behind by a removed member ───────────────────────────────────
drop policy if exists important_events_space_owner_delete on public.important_events;
create policy important_events_space_owner_delete on public.important_events
  for delete to authenticated
  using (workspace_id is not null and public.is_space_owner(workspace_id));

-- ── Journeys belong to the person ────────────────────────────────────────────
-- The Space is checked when it is chosen, not on every later edit.
create or replace function public.journeys_validate_space()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and new.workspace_id is not null
     and (tg_op = 'INSERT' or new.workspace_id is distinct from old.workspace_id)
     and not public.is_space_member(new.workspace_id) then
    raise exception 'You can only link a Journey to a Space you belong to' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.journeys_validate_space() from public, anon, authenticated;
drop trigger if exists trg_journeys_validate_space on public.journeys;
create trigger trg_journeys_validate_space
  before insert or update on public.journeys
  for each row execute function public.journeys_validate_space();
-- The old CHECK asked the same question again on every edit; the trigger replaces it.
alter table public.journeys drop constraint if exists journeys_workspace_id_check;
drop policy if exists journeys_own on public.journeys;
create policy journeys_own on public.journeys
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ── Journey photos: never left in storage after their row is gone ────────────
create or replace function public.journey_media_enqueue_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.storage_cleanup_jobs (bucket_id, object_path, file_name, requested_by, object_owner)
  values ('space-files', old.storage_path, pg_catalog.left(old.file_name, 255),
          (select u.id from auth.users u where u.id = (select auth.uid())),
          (select u.id from auth.users u where u.id = old.user_id))
  on conflict (bucket_id, object_path) do nothing;
  return old;
end;
$$;
revoke all on function public.journey_media_enqueue_storage_cleanup() from public, anon, authenticated;
drop trigger if exists trg_journey_media_enqueue_storage_cleanup on public.journey_checkin_media;
create trigger trg_journey_media_enqueue_storage_cleanup
  after delete on public.journey_checkin_media
  for each row execute function public.journey_media_enqueue_storage_cleanup();

-- ── Code Vault ───────────────────────────────────────────────────────────────
create or replace function public.set_current_code_version(p_version_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select v.project_id into v_project from public.code_versions v where v.id = p_version_id;
  if v_project is null then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;
  update public.code_projects p
  set current_version_id = p_version_id, updated_at = now()
  where p.id = v_project;
  if not found then
    raise exception 'You can''t change this project' using errcode = '42501';
  end if;
  update public.code_versions v
  set is_current = (v.id = p_version_id)
  where v.project_id = v_project and v.is_current is distinct from (v.id = p_version_id);
end;
$$;
revoke all on function public.set_current_code_version(uuid) from public, anon;
grant execute on function public.set_current_code_version(uuid) to authenticated;

create or replace function public.code_versions_unique_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- One at a time per project, so two uploads at once cannot both pass the check.
  perform pg_advisory_xact_lock(hashtextextended('code_version_name:' || new.project_id::text, 0));
  if exists (
    select 1 from public.code_versions v
    where v.project_id = new.project_id and v.id <> new.id
      and lower(btrim(v.version_name)) = lower(btrim(new.version_name))
  ) then
    raise exception 'A version with this name already exists in the project.'
      using errcode = '23505', hint = 'code_version_name_taken';
  end if;
  return new;
end;
$$;
revoke all on function public.code_versions_unique_name() from public, anon, authenticated;
drop trigger if exists trg_code_versions_unique_name on public.code_versions;
create trigger trg_code_versions_unique_name
  before insert or update of version_name, project_id on public.code_versions
  for each row execute function public.code_versions_unique_name();

-- ── Connected Apps ───────────────────────────────────────────────────────────
-- NOT VALID: checked for new and edited rows only. Spaces and control characters are
-- removed first because browsers ignore them inside a scheme.
alter table public.connected_apps drop constraint if exists connected_apps_safe_url_check;
alter table public.connected_apps add constraint connected_apps_safe_url_check
  check (regexp_replace(app_url, '[[:space:][:cntrl:]]', '', 'g') !~* '^(javascript|data|vbscript|blob|file):') not valid;

-- ── Account preferences ──────────────────────────────────────────────────────
alter table public.profiles add column if not exists ui_preferences jsonb not null default '{}'::jsonb;
alter table public.profiles drop constraint if exists profiles_ui_preferences_check;
alter table public.profiles add constraint profiles_ui_preferences_check
  check (jsonb_typeof(ui_preferences) = 'object' and pg_column_size(ui_preferences) <= 4096);
grant update (ui_preferences) on public.profiles to authenticated;

-- ── Live task changes (row level security decides who receives them) ─────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tasks') then
    alter publication supabase_realtime add table public.tasks;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
