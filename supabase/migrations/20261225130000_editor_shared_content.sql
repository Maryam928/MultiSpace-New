begin;

-- Editors may manage shared files and folders in writable Spaces. Viewers and
-- ordinary members remain read-only through can_write_space().
drop policy if exists "files_delete_member" on public.files;
create policy "files_delete_member" on public.files
  for delete to authenticated
  using (public.can_write_space(workspace_id));

drop policy if exists "files_update_member" on public.files;
create policy "files_update_member" on public.files
  for update to authenticated
  using (public.can_write_space(workspace_id))
  with check (public.can_write_space(workspace_id));

drop policy if exists "file_folders_update_owner" on public.file_folders;
create policy "file_folders_update_owner" on public.file_folders
  for update to authenticated
  using (public.can_write_space(workspace_id))
  with check (public.can_write_space(workspace_id));

drop policy if exists "file_folders_delete_owner" on public.file_folders;
create policy "file_folders_delete_owner" on public.file_folders
  for delete to authenticated
  using (public.can_write_space(workspace_id));

-- Keep the existing function contract used by the app. Editors can create the
-- same shared Trash marker as owners; other members receive false and continue
-- to use their personal Trash. The row stays recoverable by its remover and
-- by the Space owner.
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

-- Editors can change shared task/file properties, but the original creator is
-- not an assignment field and must remain stable. Owners retain full control.
create or replace function public.preserve_shared_content_creator()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     and not public.is_space_owner(old.workspace_id) then
    raise exception 'Only the Space owner can change the content creator'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.preserve_shared_content_creator() from public, anon, authenticated;

drop trigger if exists trg_tasks_preserve_creator on public.tasks;
create trigger trg_tasks_preserve_creator
  before update of user_id on public.tasks
  for each row execute function public.preserve_shared_content_creator();

drop trigger if exists trg_files_preserve_creator on public.files;
create trigger trg_files_preserve_creator
  before update of user_id on public.files
  for each row execute function public.preserve_shared_content_creator();

-- A shared-hidden row is readable only to the Space owner or the member who
-- moved it to Trash. Other members cannot read the hidden record or its details.
drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_select_member" on public.tasks;
create policy "tasks_select_member" on public.tasks for select to authenticated
using (
  public.can_view_space_content(workspace_id, 'tasks')
  and exists (
    select 1 from public.workspaces w
    where w.id = tasks.workspace_id and not w.is_archived
  )
  and (
    not exists (
      select 1 from public.workspace_item_visibility v
      where v.workspace_id = tasks.workspace_id and v.task_id = tasks.id and v.is_hidden
    )
    or public.is_space_owner(workspace_id)
    or exists (
      select 1 from public.user_hidden_items h
      where h.user_id = (select auth.uid()) and h.entity_type = 'task' and h.entity_id = tasks.id
    )
  )
);

drop policy if exists "files_select_own" on public.files;
drop policy if exists "files_select_member" on public.files;
create policy "files_select_member" on public.files for select to authenticated
using (
  public.can_view_space_content(workspace_id, 'files')
  and exists (
    select 1 from public.workspaces w
    where w.id = files.workspace_id and not w.is_archived
  )
  and (
    not exists (
      select 1 from public.workspace_item_visibility v
      where v.workspace_id = files.workspace_id and v.file_id = files.id and v.is_hidden
    )
    or public.is_space_owner(workspace_id)
    or exists (
      select 1 from public.user_hidden_items h
      where h.user_id = (select auth.uid()) and h.entity_type = 'file' and h.entity_id = files.id
    )
  )
);

commit;
