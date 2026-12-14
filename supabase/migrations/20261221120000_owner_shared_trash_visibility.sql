-- Owner soft-deletes are shared with Space members while remaining restorable
-- from the owner's personal Trash. Member-initiated hides stay personal.
begin;

create table if not exists public.workspace_item_visibility (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  task_id      uuid unique references public.tasks (id) on delete cascade,
  file_id      uuid unique references public.files (id) on delete cascade,
  is_hidden    boolean not null default true,
  updated_at   timestamptz not null default now(),
  constraint workspace_item_visibility_one_entity
    check ((task_id is null) <> (file_id is null))
);

create index if not exists idx_workspace_item_visibility_hidden
  on public.workspace_item_visibility (workspace_id, is_hidden)
  where is_hidden;

alter table public.workspace_item_visibility enable row level security;
revoke all on table public.workspace_item_visibility from public, anon, authenticated;
grant select on table public.workspace_item_visibility to authenticated;

drop policy if exists "workspace_item_visibility_select_member" on public.workspace_item_visibility;
create policy "workspace_item_visibility_select_member"
  on public.workspace_item_visibility for select to authenticated
  using (public.is_space_member(workspace_id));

-- Only a Space owner can set the shared tombstone. The matching Trash row and
-- visibility update are in one transaction; false means the caller is not owner.
create or replace function public.set_owner_shared_item_visibility(
  p_entity_type text,
  p_entity_id uuid,
  p_is_hidden boolean
)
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
    select t.workspace_id into v_workspace_id
    from public.tasks t where t.id = p_entity_id;
  elsif p_entity_type = 'file' then
    select f.workspace_id into v_workspace_id
    from public.files f where f.id = p_entity_id;
  else
    raise exception 'Unsupported entity type' using errcode = '22023';
  end if;

  if v_workspace_id is null or not public.is_space_owner(v_workspace_id) then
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
    if p_entity_type = 'task' then
      update public.workspace_item_visibility
      set is_hidden = false, updated_at = pg_catalog.now()
      where task_id = p_entity_id and workspace_id = v_workspace_id;
    else
      update public.workspace_item_visibility
      set is_hidden = false, updated_at = pg_catalog.now()
      where file_id = p_entity_id and workspace_id = v_workspace_id;
    end if;

    delete from public.user_hidden_items h
    where h.user_id = v_user_id
      and h.entity_type = p_entity_type
      and h.entity_id = p_entity_id;
  end if;

  return true;
end;
$$;

revoke all on function public.set_owner_shared_item_visibility(text, uuid, boolean) from public, anon;
grant execute on function public.set_owner_shared_item_visibility(text, uuid, boolean) to authenticated;

-- Task and file SELECTs now honor owner tombstones and archived Spaces. Owners
-- retain access to recover their own deleted items from Trash.
drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_select_member" on public.tasks;
create policy "tasks_select_member" on public.tasks
  for select to authenticated
  using (
    public.is_space_member(workspace_id)
    and exists (
      select 1 from public.workspaces w
      where w.id = tasks.workspace_id and not w.is_archived
    )
    and (
      public.is_space_owner(workspace_id)
      or not exists (
        select 1 from public.workspace_item_visibility v
        where v.workspace_id = tasks.workspace_id
          and v.task_id = tasks.id
          and v.is_hidden
      )
    )
  );

drop policy if exists "files_select_own" on public.files;
drop policy if exists "files_select_member" on public.files;
create policy "files_select_member" on public.files
  for select to authenticated
  using (
    public.is_space_member(workspace_id)
    and exists (
      select 1 from public.workspaces w
      where w.id = files.workspace_id and not w.is_archived
    )
    and (
      public.is_space_owner(workspace_id)
      or not exists (
        select 1 from public.workspace_item_visibility v
        where v.workspace_id = files.workspace_id
          and v.file_id = files.id
          and v.is_hidden
      )
    )
  );

-- Do not let a previously broader Storage policy bypass the files-row RLS.
-- Profile avatars and private vault objects keep their existing owner/project rules.
drop policy if exists "Users can read their own space files" on storage.objects;

drop policy if exists "space_files_select_own" on storage.objects;
create policy "space_files_select_own"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and (
          (storage.foldername(name))[2] in ('avatars', 'vault')
          or exists (select 1 from public.files f where f.storage_path = name)
        )
      )
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and public.can_access_project(public.safe_uuid((storage.foldername(name))[3]))
      )
    )
  );

drop policy if exists "User can select own vault files" on storage.objects;
create policy "User can select own vault files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (
        (storage.foldername(name))[1] = (select auth.uid())::text
        and (
          (storage.foldername(name))[2] in ('avatars', 'vault')
          or exists (select 1 from public.files f where f.storage_path = name)
        )
      )
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
    )
  );

drop policy if exists "Members can read shared space files" on storage.objects;
create policy "Members can read shared space files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'space-files'
    and (
      exists (select 1 from public.files f where f.storage_path = name)
      or (
        (storage.foldername(name))[2] = 'vault'
        and public.can_access_project(public.safe_uuid((storage.foldername(name))[3]))
      )
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and public.can_access_project(public.safe_uuid((storage.foldername(name))[3]))
      )
    )
  );

-- Realtime events refresh open member views immediately. Add only when needed.
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workspace_item_visibility'
    ) then
      execute 'alter publication supabase_realtime add table public.workspace_item_visibility';
    end if;
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workspaces'
    ) then
      execute 'alter publication supabase_realtime add table public.workspaces';
    end if;
  end if;
end;
$$;

commit;
