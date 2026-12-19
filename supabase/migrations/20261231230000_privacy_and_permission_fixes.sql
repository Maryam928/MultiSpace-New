-- =============================================================================
-- MultiSpace · privacy and permission fixes (audit 2026-12-19)
--
-- BUG-01 / BUG-28  Permanently deleted files, and failed uploads, stayed in
--                  Storage. Storage removes only objects the caller can SELECT,
--                  and the SELECT policies need the public.files row, which is
--                  already gone by then.
-- BUG-02           A Viewer could read an item the Owner put in the Trash by
--                  adding their own user_hidden_items row.
-- BUG-03           The same insert revealed the title of an item in an area the
--                  member may not view.
-- BUG-19           A Viewer could add Important Events to a shared Space.
--
-- Safe to run more than once. No table or user content is removed here; the app
-- retries the Storage removals that were already requested (section 4).
-- Regression test: supabase/tests/privacy_and_permission_fixes.test.sql
-- =============================================================================
begin;

-- ── 1. Storage objects that only wait to be removed ──────────────────────────
-- True when no file row uses the object any more and the caller either
--   * asked for the deletion or uploaded the file (open cleanup job), or
--   * owns the folder it is in (an upload whose database row was refused).
-- Code Vault, avatar, Journey and Share Only objects have their own rules.
create or replace function public.storage_object_awaits_cleanup(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (storage.foldername(p_name))[1] not in ('code-vault', 'share-only')
    and coalesce((storage.foldername(p_name))[2], '') not in ('vault', 'avatars', 'journey')
    and not exists (select 1 from public.files f where f.storage_path = p_name)
    and (
      (storage.foldername(p_name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from public.storage_cleanup_jobs j
        where j.bucket_id = 'space-files'
          and j.object_path = p_name
          and j.status <> 'done'
          and (select auth.uid()) in (j.requested_by, j.object_owner)
      )
    );
$$;

revoke all on function public.storage_object_awaits_cleanup(text) from public, anon;
grant execute on function public.storage_object_awaits_cleanup(text) to authenticated;

drop policy if exists "space_files_select_for_cleanup" on storage.objects;
create policy "space_files_select_for_cleanup"
  on storage.objects for select to authenticated
  using (bucket_id = 'space-files' and public.storage_object_awaits_cleanup(name));

drop policy if exists "space_files_delete_for_cleanup" on storage.objects;
create policy "space_files_delete_for_cleanup"
  on storage.objects for delete to authenticated
  using (bucket_id = 'space-files' and public.storage_object_awaits_cleanup(name));

-- ── 2. Trash: a personal hidden row gives access only to people who can manage it
-- The Owner and Editors still see trashed items (they can restore them).
create or replace function public.can_manage_space_trash(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_space_owner(p_workspace_id)
    or exists (
      select 1
      from public.workspace_members m
      where m.workspace_id = p_workspace_id
        and m.user_id = (select auth.uid())
        and m.role = 'editor'
    );
$$;

revoke all on function public.can_manage_space_trash(uuid) from public, anon;
grant execute on function public.can_manage_space_trash(uuid) to authenticated;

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
    or (
      public.can_manage_space_trash(workspace_id)
      and exists (
        select 1 from public.user_hidden_items h
        where h.user_id = (select auth.uid()) and h.entity_type = 'task' and h.entity_id = tasks.id
      )
    )
  )
);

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
    or (
      public.can_manage_space_trash(workspace_id)
      and exists (
        select 1 from public.user_hidden_items h
        where h.user_id = (select auth.uid()) and h.entity_type = 'file' and h.entity_id = files.id
      )
    )
  )
);

-- Hiding an item copies its name into the caller's row, so the caller must be
-- able to see it. The refusal is the same as for an item that does not exist.
create or replace function public.user_hidden_items_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_size  bigint;
  v_space text;  -- used for validation and the label of a hidden Space only
  -- Maintenance and jobs that act for someone else are not a person hiding an item.
  v_self  boolean := coalesce((select auth.uid()) = new.user_id, false);
begin
  select w.name into v_space from public.workspaces w where w.id = new.workspace_id;

  if new.entity_type = 'space' then
    if new.entity_id is distinct from new.workspace_id then
      raise exception 'A hidden space must reference itself' using errcode = '23514';
    end if;
    if v_space is null then
      raise exception 'Space not found' using errcode = '23503';
    end if;
    v_label := v_space;
  elsif new.entity_type = 'task' then
    select t.title into v_label
    from public.tasks t
    where t.id = new.entity_id and t.workspace_id = new.workspace_id
      and (
        not v_self
        or public.can_manage_space_trash(new.workspace_id)
        or (
          public.can_view_space_content(new.workspace_id, 'tasks')
          and not exists (
            select 1 from public.workspace_item_visibility v
            where v.workspace_id = new.workspace_id and v.task_id = t.id and v.is_hidden
          )
        )
      );
    if not found then
      raise exception 'Task not found in this space' using errcode = '23503';
    end if;
  elsif new.entity_type = 'file' then
    select f.file_name, f.file_size into v_label, v_size
    from public.files f
    where f.id = new.entity_id and f.workspace_id = new.workspace_id
      and (
        not v_self
        or public.can_manage_space_trash(new.workspace_id)
        or (
          public.can_view_space_content(new.workspace_id, 'files')
          and not exists (
            select 1 from public.workspace_item_visibility v
            where v.workspace_id = new.workspace_id and v.file_id = f.id and v.is_hidden
          )
        )
      );
    if not found then
      raise exception 'File not found in this space' using errcode = '23503';
    end if;
  else
    raise exception 'Unsupported item type' using errcode = '22023';
  end if;

  -- Display snapshot only (never content). Kept so the Trash can still show the
  -- item if the user later loses access. The Space itself is then shown as
  -- "Shared space" (approved decision), so its name is not copied here.
  new.label      := pg_catalog.left(v_label, 255);
  new.size_bytes := v_size;
  new.hidden_at  := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.user_hidden_items_validate() from public, anon, authenticated;

-- ── 3. Important Events: only people who can write in the Space may add them ──
-- Reading and deleting your own events is unchanged.
drop policy if exists important_events_own on public.important_events;
create policy important_events_own on public.important_events for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (workspace_id is null or public.can_write_space(workspace_id))
  );

-- ── 4. Deletions that were requested before this fix: let the app try again ───
update public.storage_cleanup_jobs
set status = 'pending',
    attempts = 0,
    awaiting_uploader = false,
    next_attempt_at = now(),
    updated_at = now()
where status <> 'done'
  and (requested_by is not null or object_owner is not null);

commit;
