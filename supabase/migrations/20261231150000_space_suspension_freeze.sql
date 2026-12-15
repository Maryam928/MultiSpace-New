-- =====================================================================
-- MultiSpace · Suspend = freeze the Space for every member
-- =====================================================================
-- Decision (product owner, 2026-12-15): suspending a Space FREEZES it.
--   * It applies to the whole Space (all members), set by the owner only.
--   * Everything stays readable; nothing is deleted or changed.
--   * While suspended, nobody (owner included) can add, edit or delete
--     tasks, assignments, files, folders, notes, apps, code projects,
--     events or planning data of that Space, and nobody can upload into
--     its storage folder. Resume unfreezes it exactly as it was.
--   * Isolation stays a personal setting in space_user_preferences.
--
-- Changes:
--   1. workspaces.is_suspended / suspended_at / suspended_by (one shared
--      state, readable by everyone who can read the Space).
--   2. Earlier owner suspensions saved in space_user_preferences
--      (20261231140000) are copied to the Space row. That column is no
--      longer written (kept, not dropped, so no data is destroyed).
--   3. set_space_suspended(): owner-only Suspend / Resume.
--      set_space_preference(..., p_is_suspended) now forwards to it.
--   4. A guard trigger on every Space content table refuses writes while
--      the Space is suspended. Triggers apply to RPCs too, so nothing can
--      go around it. Deleting / purging an archived (trashed) Space and
--      cascades from deleting the Space itself still work.
--   5. A RESTRICTIVE storage policy refuses uploads into a suspended
--      Space's folder (<user>/<space>/...).
--
-- Safe to run more than once. No existing policy is weakened.
-- Rollback (only if needed), in this order:
--   drop policy if exists space_files_no_upload_when_suspended on storage.objects;
--   do the reverse of section 4 (drop trigger trg_guard_suspended_space on each table);
--   drop function if exists public.guard_suspended_space();
--   drop function if exists public.guard_suspended_code_version();
--   drop function if exists public.set_space_suspended(uuid, boolean);
--   alter table public.workspaces drop column if exists suspended_by,
--     drop column if exists suspended_at, drop column if exists is_suspended;
-- =====================================================================

-- 1. Shared suspension state -------------------------------------------
alter table public.workspaces
  add column if not exists is_suspended boolean not null default false,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by uuid references auth.users (id) on delete set null;

-- 2. Carry over owner suspensions saved per user ------------------------
do $$
begin
  if to_regclass('public.space_user_preferences') is not null then
    update public.workspaces w
       set is_suspended = true,
           suspended_at = coalesce(w.suspended_at, p.updated_at),
           suspended_by = coalesce(w.suspended_by, p.user_id)
      from public.space_user_preferences p
     where p.workspace_id = w.id
       and p.user_id = w.user_id
       and p.is_suspended
       and not w.is_suspended;
    comment on column public.space_user_preferences.is_suspended is
      'Deprecated by 20261231150000: suspension now lives on workspaces.is_suspended (shared freeze). Not written any more.';
  end if;
end;
$$;

-- Small helpers ----------------------------------------------------------
create or replace function public.is_space_frozen(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select w.is_suspended and not coalesce(w.is_archived, false)
    from public.workspaces w
    where w.id = p_workspace_id
  ), false);
$$;

create or replace function public.is_space_frozen_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_part text := split_part(coalesce(p_name, ''), '/', 2);
begin
  if v_part !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_space_frozen(v_part::uuid);
end;
$$;

revoke all on function public.is_space_frozen(uuid) from public, anon;
revoke all on function public.is_space_frozen_path(text) from public, anon;
grant execute on function public.is_space_frozen(uuid) to authenticated;
grant execute on function public.is_space_frozen_path(text) to authenticated;

-- 3. Owner-only Suspend / Resume ----------------------------------------
create or replace function public.set_space_suspended(p_workspace_id uuid, p_suspended boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_row public.workspaces%rowtype;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_workspace_id is null or p_suspended is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if not public.is_space_owner(p_workspace_id) then
    raise exception 'only_owner_can_suspend' using errcode = '42501';
  end if;

  update public.workspaces
     set is_suspended = p_suspended,
         suspended_at = case when p_suspended then now() else null end,
         suspended_by = case when p_suspended then v_me else null end
   where id = p_workspace_id
  returning * into v_row;

  return jsonb_build_object(
    'workspace_id', v_row.id,
    'is_suspended', v_row.is_suspended,
    'suspended_at', v_row.suspended_at
  );
end;
$$;

revoke all on function public.set_space_suspended(uuid, boolean) from public, anon;
grant execute on function public.set_space_suspended(uuid, boolean) to authenticated;

-- set_space_preference keeps its signature; suspension is forwarded to the
-- Space row and isolation stays personal. One never resets the other.
create or replace function public.set_space_preference(
  p_workspace_id uuid,
  p_is_isolated boolean default null,
  p_is_suspended boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_isolated boolean;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_workspace_id is null or not public.is_space_member(p_workspace_id) then
    raise exception 'space_not_found' using errcode = '42501';
  end if;

  if p_is_suspended is not null then
    perform public.set_space_suspended(p_workspace_id, p_is_suspended);
  end if;

  if p_is_isolated is not null then
    insert into public.space_user_preferences as p (user_id, workspace_id, is_isolated)
    values (v_me, p_workspace_id, p_is_isolated)
    on conflict (user_id, workspace_id) do update
      set is_isolated = excluded.is_isolated,
          updated_at = now();
  end if;

  select p.is_isolated into v_isolated
    from public.space_user_preferences p
   where p.user_id = v_me and p.workspace_id = p_workspace_id;

  return jsonb_build_object(
    'workspace_id', p_workspace_id,
    'is_isolated', coalesce(v_isolated, false),
    'is_suspended', (select w.is_suspended from public.workspaces w where w.id = p_workspace_id)
  );
end;
$$;

revoke all on function public.set_space_preference(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_space_preference(uuid, boolean, boolean) to authenticated;

-- 4. Freeze guard on Space content -------------------------------------
create or replace function public.guard_suspended_space()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new uuid;
  v_old uuid;
begin
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := nullif(to_jsonb(new) ->> 'workspace_id', '')::uuid;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := nullif(to_jsonb(old) ->> 'workspace_id', '')::uuid;
  end if;

  if (v_new is not null and public.is_space_frozen(v_new))
     or (v_old is not null and v_old is distinct from v_new and public.is_space_frozen(v_old)) then
    raise exception 'space_suspended'
      using errcode = '42501',
            hint = 'This Space is suspended. Resume it to make changes.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.guard_suspended_code_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
begin
  if exists (
    select 1 from public.code_projects p
    where p.id = v_project and public.is_space_frozen(p.workspace_id)
  ) then
    raise exception 'space_suspended'
      using errcode = '42501',
            hint = 'This Space is suspended. Resume it to make changes.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_suspended_space() from public, anon, authenticated;
revoke all on function public.guard_suspended_code_version() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'tasks', 'task_assignees', 'task_dependencies', 'files', 'file_folders',
    'space_notes', 'connected_apps', 'code_projects', 'important_events',
    'planning_pinned_blocks', 'workspace_schedule_preferences', 'workspace_item_visibility'
  ] loop
    if to_regclass('public.' || v_table) is not null then
      execute format('drop trigger if exists trg_guard_suspended_space on public.%I', v_table);
      execute format(
        'create trigger trg_guard_suspended_space before insert or update or delete on public.%I
           for each row execute function public.guard_suspended_space()',
        v_table
      );
    end if;
  end loop;

  if to_regclass('public.code_versions') is not null then
    drop trigger if exists trg_guard_suspended_space on public.code_versions;
    create trigger trg_guard_suspended_space
      before insert or update or delete on public.code_versions
      for each row execute function public.guard_suspended_code_version();
  end if;
end;
$$;

-- 5. No uploads into a suspended Space's storage folder ----------------
drop policy if exists space_files_no_upload_when_suspended on storage.objects;
create policy space_files_no_upload_when_suspended
  on storage.objects
  as restrictive
  for insert
  to authenticated
  with check (bucket_id <> 'space-files' or not public.is_space_frozen_path(name));
