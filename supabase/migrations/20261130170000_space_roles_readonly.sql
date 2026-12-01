-- =============================================================================
-- MultiSpace · real Viewer / Editor roles for shared spaces
-- -----------------------------------------------------------------------------
-- Before this migration the role picked in "Invite people" was only written to
-- the owner's localStorage. Every invitee therefore became a viewer (or a plain
-- "member"), and read-only was enforced by the UI alone.
--
-- This migration:
--   1. Stores the chosen role on the invite and on the membership row.
--   2. Exposes the role to the client (workspace_members becomes readable by
--      the signed-in member for their own rows).
--   3. Adds public.can_write_space() and uses it in every write policy, so a
--      viewer cannot insert/update/delete content even if they bypass the UI.
--   4. Applies the same rule to space-files storage writes.
--
-- Legacy rows with role = 'member' are treated as viewers (that is what the
-- UI already did), so no existing data or permissions are silently upgraded.
-- =============================================================================

begin;

-- 1. Schema ------------------------------------------------------------------
alter table public.workspace_invites
  add column if not exists role text not null default 'viewer'
  check (role in ('viewer', 'editor'));

alter table public.workspace_members
  drop constraint if exists workspace_members_role_check;
alter table public.workspace_members
  add constraint workspace_members_role_check
  check (role in ('member', 'viewer', 'editor'));
alter table public.workspace_members
  alter column role set default 'viewer';

-- 2. Helpers ----------------------------------------------------------------
create or replace function public.is_space_readonly(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_workspace_id is not null
    and exists (
      select 1
      from public.workspace_members m
      where m.workspace_id = p_workspace_id
        and m.user_id = (select auth.uid())
        and m.role in ('viewer', 'member')
    );
$$;

create or replace function public.can_write_space(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_space_member(p_workspace_id)
    and not public.is_space_readonly(p_workspace_id);
$$;

-- Storage paths: <user>/<workspace>/... or code-vault/<user>/<project>/...
create or replace function public.storage_path_writable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with parts as (
    select storage.foldername(p_name) as f
  )
  select case
    when f[1] = 'code-vault' then
      not public.is_space_readonly((
        select cp.workspace_id
        from public.code_projects cp
        where cp.id = public.safe_uuid(f[3])
        limit 1
      ))
    when f[2] in ('vault', 'avatars') then true
    else not public.is_space_readonly(public.safe_uuid(f[2]))
  end
  from parts;
$$;

revoke all on function public.is_space_readonly(uuid) from public, anon, authenticated;
revoke all on function public.can_write_space(uuid) from public, anon, authenticated;
revoke all on function public.storage_path_writable(text) from public, anon, authenticated;
grant execute on function public.is_space_readonly(uuid) to authenticated;
grant execute on function public.can_write_space(uuid) to authenticated;
grant execute on function public.storage_path_writable(text) to authenticated;

-- Members may read their own membership rows so the client can show the role.
drop policy if exists "workspace_members_select_own" on public.workspace_members;
create policy "workspace_members_select_own"
  on public.workspace_members for select to authenticated
  using ((select auth.uid()) = user_id);
grant select on public.workspace_members to authenticated;

-- 3. Invite / accept functions -----------------------------------------------
drop function if exists public.invite_to_workspace(uuid, text[]);
create or replace function public.invite_to_workspace(
  p_workspace_id uuid,
  p_emails text[],
  p_role text default 'viewer'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_self text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_email text;
  v_results jsonb := '[]'::jsonb;
  v_count int := 0;
  v_existing uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if not public.is_space_owner(p_workspace_id) then
    raise exception 'Only the space owner can send invites';
  end if;

  if coalesce(p_role, 'viewer') not in ('viewer', 'editor') then
    raise exception 'Role must be viewer or editor';
  end if;

  if p_emails is null then
    raise exception 'Add at least one email';
  end if;

  foreach v_email in array p_emails loop
    v_count := v_count + 1;
    if v_count > 10 then
      exit;
    end if;

    v_email := lower(btrim(coalesce(v_email, '')));
    if v_email = '' then
      continue;
    end if;

    if v_email !~ '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invalid'));
      continue;
    end if;

    if v_email = v_self then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'self'));
      continue;
    end if;

    select u.id into v_existing
    from auth.users u
    where lower(u.email) = v_email
    limit 1;

    if v_existing is not null and exists (
      select 1 from public.workspace_members m
      where m.workspace_id = p_workspace_id and m.user_id = v_existing
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_member'));
      continue;
    end if;

    if exists (
      select 1 from public.workspace_invites i
      where i.workspace_id = p_workspace_id
        and i.email = v_email
        and i.status = 'pending'
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_pending'));
      continue;
    end if;

    insert into public.workspace_invites (workspace_id, email, invited_by, role)
    values (p_workspace_id, v_email, v_uid, p_role);

    v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invited', 'role', p_role));
  end loop;

  if v_results = '[]'::jsonb then
    raise exception 'Add at least one email';
  end if;

  return v_results;
end;
$$;

create or replace function public.list_my_invites()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'workspace_id', i.workspace_id,
        'email', i.email,
        'role', i.role,
        'created_at', i.created_at,
        'space_name', w.name,
        'space_color', w.color,
        'space_icon', w.icon,
        'space_type', w.type,
        'inviter_name', p.display_name
      )
      order by i.created_at desc
    ),
    '[]'::jsonb
  )
  from public.workspace_invites i
  join public.workspaces w on w.id = i.workspace_id
  left join public.profiles p on p.id = i.invited_by
  where i.status = 'pending'
    and lower(i.email) = lower(btrim(coalesce(auth.jwt() ->> 'email', '')))
    and auth.uid() is not null;
$$;

create or replace function public.respond_to_invite(p_invite_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_row public.workspace_invites%rowtype;
begin
  if v_uid is null or v_email = '' then
    raise exception 'Not authenticated';
  end if;

  select * into v_row
  from public.workspace_invites
  where id = p_invite_id
  for update;

  if not found or v_row.status <> 'pending' then
    raise exception 'This invite is no longer available';
  end if;

  if lower(v_row.email) <> v_email then
    raise exception 'Not allowed';
  end if;

  if coalesce(p_accept, false) then
    insert into public.workspace_members (workspace_id, user_id, role, invited_by)
    values (v_row.workspace_id, v_uid, coalesce(v_row.role, 'viewer'), v_row.invited_by)
    on conflict (workspace_id, user_id) do nothing;

    update public.workspace_invites
    set status = 'accepted', accepted_by = v_uid
    where id = v_row.id;
  else
    update public.workspace_invites
    set status = 'declined'
    where id = v_row.id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'accepted', coalesce(p_accept, false),
    'workspace_id', v_row.workspace_id
  );
end;
$$;

-- Show the stored role on pending invites too.
create or replace function public.list_space_people(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select w.user_id into v_owner
  from public.workspaces w
  where w.id = p_workspace_id;

  if v_owner is null or not public.is_space_member(p_workspace_id) then
    raise exception 'Not allowed';
  end if;

  return jsonb_build_object(
    'owner', (
      select jsonb_build_object(
        'user_id', pr.id,
        'display_name', pr.display_name,
        'role', 'owner'
      )
      from public.profiles pr
      where pr.id = v_owner
    ),
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'user_id', m.user_id,
          'display_name', pr.display_name,
          'role', m.role,
          'created_at', m.created_at
        )
        order by m.created_at
      )
      from public.workspace_members m
      join public.profiles pr on pr.id = m.user_id
      where m.workspace_id = p_workspace_id
    ), '[]'::jsonb),
    'invites', case
      when v_owner = v_uid then coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', i.id,
            'email', i.email,
            'role', i.role,
            'created_at', i.created_at
          )
          order by i.created_at desc
        )
        from public.workspace_invites i
        where i.workspace_id = p_workspace_id
          and i.status = 'pending'
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

revoke all on function public.invite_to_workspace(uuid, text[], text) from public, anon, authenticated;
revoke all on function public.list_my_invites() from public, anon, authenticated;
revoke all on function public.list_space_people(uuid) from public, anon, authenticated;
revoke all on function public.respond_to_invite(uuid, boolean) from public, anon, authenticated;
grant execute on function public.invite_to_workspace(uuid, text[], text) to authenticated;
grant execute on function public.list_my_invites() to authenticated;
grant execute on function public.list_space_people(uuid) to authenticated;
grant execute on function public.respond_to_invite(uuid, boolean) to authenticated;

-- 4. Content write policies: editors/owners only -----------------------------
drop policy if exists "tasks_insert_member" on public.tasks;
create policy "tasks_insert_member" on public.tasks
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_write_space(workspace_id));

drop policy if exists "tasks_update_member" on public.tasks;
create policy "tasks_update_member" on public.tasks
  for update to authenticated
  using (public.can_write_space(workspace_id))
  with check (public.can_write_space(workspace_id));

drop policy if exists "tasks_delete_member" on public.tasks;
create policy "tasks_delete_member" on public.tasks
  for delete to authenticated
  using (public.can_write_space(workspace_id));

drop policy if exists "files_insert_member" on public.files;
create policy "files_insert_member" on public.files
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_write_space(workspace_id));

drop policy if exists "files_update_member" on public.files;
create policy "files_update_member" on public.files
  for update to authenticated
  using (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id))
  with check (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id));

drop policy if exists "files_delete_member" on public.files;
create policy "files_delete_member" on public.files
  for delete to authenticated
  using (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id));

drop policy if exists "file_folders_insert_member" on public.file_folders;
create policy "file_folders_insert_member" on public.file_folders
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_write_space(workspace_id));

drop policy if exists "file_folders_update_owner" on public.file_folders;
create policy "file_folders_update_owner" on public.file_folders
  for update to authenticated
  using (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id))
  with check (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id));

drop policy if exists "file_folders_delete_owner" on public.file_folders;
create policy "file_folders_delete_owner" on public.file_folders
  for delete to authenticated
  using (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id));

drop policy if exists "connected_apps_insert_member" on public.connected_apps;
create policy "connected_apps_insert_member" on public.connected_apps
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_write_space(workspace_id));

drop policy if exists "connected_apps_update_member" on public.connected_apps;
create policy "connected_apps_update_member" on public.connected_apps
  for update to authenticated
  using (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id))
  with check (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id));

drop policy if exists "connected_apps_delete_member" on public.connected_apps;
create policy "connected_apps_delete_member" on public.connected_apps
  for delete to authenticated
  using (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id));

drop policy if exists "code_projects_insert_member" on public.code_projects;
create policy "code_projects_insert_member" on public.code_projects
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_write_space(workspace_id));

drop policy if exists "code_projects_update_member" on public.code_projects;
create policy "code_projects_update_member" on public.code_projects
  for update to authenticated
  using (public.can_write_space(workspace_id))
  with check (public.can_write_space(workspace_id));

drop policy if exists "code_projects_delete_member" on public.code_projects;
create policy "code_projects_delete_member" on public.code_projects
  for delete to authenticated
  using (((select auth.uid()) = user_id or public.is_space_owner(workspace_id)) and public.can_write_space(workspace_id));

drop policy if exists "code_versions_insert_member" on public.code_versions;
create policy "code_versions_insert_member" on public.code_versions
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_write_space(
    (select workspace_id from public.code_projects where id = project_id)
  ));

drop policy if exists "code_versions_update_member" on public.code_versions;
create policy "code_versions_update_member" on public.code_versions
  for update to authenticated
  using (public.can_write_space((select workspace_id from public.code_projects where id = project_id)))
  with check (public.can_write_space((select workspace_id from public.code_projects where id = project_id)));

drop policy if exists "code_versions_delete_member" on public.code_versions;
create policy "code_versions_delete_member" on public.code_versions
  for delete to authenticated
  using (
    (
      (select auth.uid()) = user_id
      or exists (
        select 1 from public.code_projects cp
        where cp.id = project_id and public.is_space_owner(cp.workspace_id)
      )
    )
    and public.can_write_space((select workspace_id from public.code_projects where id = project_id))
  );

-- 5. Storage write policies: editors/owners only -----------------------------
drop policy if exists "Users can upload their own space files" on storage.objects;
create policy "Users can upload their own space files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_path_writable(name)
  );

drop policy if exists "Users can update their own space files" on storage.objects;
create policy "Users can update their own space files"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_path_writable(name)
  );

drop policy if exists "Users can delete their own space files" on storage.objects;
create policy "Users can delete their own space files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_path_writable(name)
  );

drop policy if exists "space_files_insert_own" on storage.objects;
create policy "space_files_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_path_writable(name)
  );

drop policy if exists "space_files_update_own" on storage.objects;
create policy "space_files_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_path_writable(name)
  )
  with check (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.storage_path_writable(name)
  );

drop policy if exists "space_files_delete_own_or_owner" on storage.objects;
create policy "space_files_delete_own_or_owner"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (
        (storage.foldername(name))[2] not in ('vault', 'avatars')
        and public.is_space_owner(public.safe_uuid((storage.foldername(name))[2]))
      )
    )
    and public.storage_path_writable(name)
  );

drop policy if exists "User can insert own vault files" on storage.objects;
create policy "User can insert own vault files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
    )
    and public.storage_path_writable(name)
  );

drop policy if exists "User can update own vault files" on storage.objects;
create policy "User can update own vault files"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
    )
    and public.storage_path_writable(name)
  );

drop policy if exists "User can delete own vault files" on storage.objects;
create policy "User can delete own vault files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (select auth.uid())::text
      )
    )
    and public.storage_path_writable(name)
  );

commit;
