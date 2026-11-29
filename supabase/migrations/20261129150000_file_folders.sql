-- =============================================================================
-- MultiSpace · Folders inside each space's Files
-- =============================================================================
-- Additive only:
--   * NEW table public.file_folders (folders can be nested)
--   * NEW nullable column public.files.folder_id (NULL = the space's main files)
-- Folders are logical: files stay at the same storage path, so storage rules are untouched.
-- Deleting a folder deletes its sub-folders; the files inside move back to the main files
-- (folder_id → NULL). No file is ever deleted by deleting a folder.
-- Permissions mirror public.files: members see and create; creator or space owner edit/delete.
-- Safe to run more than once.
-- =============================================================================

create table if not exists public.file_folders (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  parent_id    uuid references public.file_folders (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  color        text check (color is null or char_length(color) <= 32),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);

comment on table public.file_folders is 'Folders that organise a space''s files. Nested via parent_id.';

create index if not exists idx_file_folders_workspace_parent on public.file_folders (workspace_id, parent_id);

-- No two folders with the same name side by side (case-insensitive).
create unique index if not exists uq_file_folders_sibling_name
  on public.file_folders (workspace_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

drop trigger if exists trg_file_folders_updated_at on public.file_folders;
create trigger trg_file_folders_updated_at
  before update on public.file_folders
  for each row execute function public.set_updated_at();

-- A parent must be in the same space, and a folder may not be moved inside itself.
create or replace function public.file_folders_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ws uuid;
  v_cursor uuid;
  v_depth int := 0;
begin
  if new.parent_id is null then
    return new;
  end if;
  select workspace_id into v_ws from public.file_folders where id = new.parent_id;
  if v_ws is null or v_ws <> new.workspace_id then
    raise exception 'Parent folder must be in the same space' using errcode = '23514';
  end if;
  v_cursor := new.parent_id;
  while v_cursor is not null loop
    if v_cursor = new.id then
      raise exception 'A folder cannot be moved inside itself' using errcode = '23514';
    end if;
    v_depth := v_depth + 1;
    if v_depth > 10 then
      raise exception 'Folders can be nested at most 10 levels deep' using errcode = '23514';
    end if;
    select parent_id into v_cursor from public.file_folders where id = v_cursor;
  end loop;
  return new;
end;
$$;

drop trigger if exists trg_file_folders_validate on public.file_folders;
create trigger trg_file_folders_validate
  before insert or update of parent_id, workspace_id on public.file_folders
  for each row execute function public.file_folders_validate();

alter table public.file_folders enable row level security;

drop policy if exists "file_folders_select_member" on public.file_folders;
create policy "file_folders_select_member"
  on public.file_folders for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists "file_folders_insert_member" on public.file_folders;
create policy "file_folders_insert_member"
  on public.file_folders for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "file_folders_update_owner" on public.file_folders;
create policy "file_folders_update_owner"
  on public.file_folders for update to authenticated
  using ((select auth.uid()) = user_id or public.is_space_owner(workspace_id))
  with check (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.is_space_member(workspace_id));

drop policy if exists "file_folders_delete_owner" on public.file_folders;
create policy "file_folders_delete_owner"
  on public.file_folders for delete to authenticated
  using ((select auth.uid()) = user_id or public.is_space_owner(workspace_id));

revoke all on public.file_folders from anon;
grant select, insert, delete on public.file_folders to authenticated;
grant update (name, parent_id, color) on public.file_folders to authenticated;

-- Files ↔ folder ----------------------------------------------------------------
alter table public.files
  add column if not exists folder_id uuid references public.file_folders (id) on delete set null;

create index if not exists idx_files_folder on public.files (folder_id);

-- A file can only be placed in a folder of its own space.
create or replace function public.files_validate_folder()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ws uuid;
begin
  if new.folder_id is null then
    return new;
  end if;
  select workspace_id into v_ws from public.file_folders where id = new.folder_id;
  if v_ws is null or v_ws <> new.workspace_id then
    raise exception 'The folder must be in the same space as the file' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_files_validate_folder on public.files;
create trigger trg_files_validate_folder
  before insert or update of folder_id, workspace_id on public.files
  for each row execute function public.files_validate_folder();
