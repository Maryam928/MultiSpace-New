-- Per-Viewer read access to Space content sections.
-- Owners and Editors retain their existing full access. Existing invitations
-- and memberships default to all sections visible for backward compatibility.
begin;

alter table public.workspace_invites
  add column if not exists view_permissions jsonb not null default
    '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb;
alter table public.workspace_members
  add column if not exists view_permissions jsonb not null default
    '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb;

update public.workspace_invites
set view_permissions = '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb
where view_permissions is null or jsonb_typeof(view_permissions) <> 'object';
update public.workspace_members
set view_permissions = '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb
where view_permissions is null or jsonb_typeof(view_permissions) <> 'object';

alter table public.workspace_invites alter column view_permissions set default
  '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb;
alter table public.workspace_members alter column view_permissions set default
  '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb;
alter table public.workspace_invites alter column view_permissions set not null;
alter table public.workspace_members alter column view_permissions set not null;

alter table public.workspace_invites
  drop constraint if exists workspace_invites_view_permissions_object_check;
alter table public.workspace_invites
  add constraint workspace_invites_view_permissions_object_check
  check (jsonb_typeof(view_permissions) = 'object');
alter table public.workspace_members
  drop constraint if exists workspace_members_view_permissions_object_check;
alter table public.workspace_members
  add constraint workspace_members_view_permissions_object_check
  check (jsonb_typeof(view_permissions) = 'object');

create or replace function public.normalize_space_view_permissions(p_permissions jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'tasks', coalesce(p_permissions -> 'tasks', 'true'::jsonb),
    'files', coalesce(p_permissions -> 'files', 'true'::jsonb),
    'connected_apps', coalesce(p_permissions -> 'connected_apps', 'true'::jsonb),
    'code_vault', coalesce(p_permissions -> 'code_vault', 'true'::jsonb),
    'smart_scheduling', coalesce(p_permissions -> 'smart_scheduling', 'true'::jsonb),
    'notes', coalesce(p_permissions -> 'notes', 'true'::jsonb)
  );
$$;

create or replace function public.can_view_space_content(p_workspace_id uuid, p_area text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_workspace_id is null or p_area not in (
      'tasks', 'files', 'connected_apps', 'code_vault', 'smart_scheduling', 'notes'
    ) then false
    when public.is_space_owner(p_workspace_id) then true
    else exists (
      select 1
      from public.workspace_members m
      where m.workspace_id = p_workspace_id
        and m.user_id = (select auth.uid())
        and (
          m.role = 'editor'
          or coalesce(m.view_permissions ->> p_area = 'true', false)
        )
    )
  end;
$$;

revoke all on function public.normalize_space_view_permissions(jsonb) from public, anon, authenticated;
revoke all on function public.can_view_space_content(uuid, text) from public, anon, authenticated;
grant execute on function public.normalize_space_view_permissions(jsonb) to authenticated;
grant execute on function public.can_view_space_content(uuid, text) to authenticated;

-- Email invitations keep the original RPC available; the new overload stores
-- the Viewer's selected sections. The three-argument wrapper preserves older clients.
drop function if exists public.invite_to_workspace(uuid, text[], text);
create or replace function public.invite_to_workspace(
  p_workspace_id uuid,
  p_emails text[],
  p_role text,
  p_view_permissions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_self text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_email text;
  v_results jsonb := '[]'::jsonb;
  v_count int := 0;
  v_existing uuid;
  v_permissions jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if not public.is_space_owner(p_workspace_id) then raise exception 'Only the space owner can send invites'; end if;
  if coalesce(p_role, 'viewer') not in ('viewer', 'editor') then raise exception 'Role must be viewer or editor'; end if;
  if p_emails is null then raise exception 'Add at least one email'; end if;
  if p_view_permissions is not null and jsonb_typeof(p_view_permissions) <> 'object' then
    raise exception 'Invalid Viewer access settings';
  end if;
  if p_view_permissions is not null and exists (
    select 1 from jsonb_each(p_view_permissions) permission
    where permission.key not in ('tasks', 'files', 'connected_apps', 'code_vault', 'smart_scheduling', 'notes')
      or jsonb_typeof(permission.value) is distinct from 'boolean'
  ) then raise exception 'Invalid Viewer access settings'; end if;
  v_permissions := public.normalize_space_view_permissions(p_view_permissions);

  foreach v_email in array p_emails loop
    v_count := v_count + 1;
    if v_count > 10 then exit; end if;
    v_email := lower(btrim(coalesce(v_email, '')));
    if v_email = '' then continue; end if;
    if v_email !~ '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invalid'));
      continue;
    end if;
    if v_email = v_self then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'self'));
      continue;
    end if;
    select u.id into v_existing from auth.users u where lower(u.email) = v_email limit 1;
    if v_existing is not null and exists (
      select 1 from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = v_existing
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_member'));
      continue;
    end if;
    if exists (
      select 1 from public.workspace_invites i
      where i.workspace_id = p_workspace_id and i.email = v_email and i.status = 'pending'
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_pending'));
      continue;
    end if;
    insert into public.workspace_invites (workspace_id, email, invited_by, role, view_permissions)
    values (p_workspace_id, v_email, v_uid, p_role, v_permissions);
    v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invited', 'role', p_role));
  end loop;
  if v_results = '[]'::jsonb then raise exception 'Add at least one email'; end if;
  return v_results;
end;
$$;

create or replace function public.invite_to_workspace(p_workspace_id uuid, p_emails text[], p_role text default 'viewer')
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.invite_to_workspace(
    p_workspace_id, p_emails, p_role,
    '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb
  );
$$;

-- Direct invitations from Chat use the same per-Viewer choices. Keep the old
-- four-argument RPC as a backward-compatible wrapper with the former defaults.
drop function if exists public.invite_contact_to_workspace(uuid, uuid, uuid, text);
create or replace function public.invite_contact_to_workspace(
  p_conversation_id uuid,
  p_workspace_id uuid,
  p_recipient_user_id uuid,
  p_role text,
  p_view_permissions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_contact_id uuid;
  v_conversation uuid;
  v_space_name text;
  v_recipient_email text;
  v_invite_id uuid;
  v_event_id uuid;
  v_existing_role text;
  v_permissions jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('viewer', 'editor') then raise exception 'Role must be viewer or editor' using errcode = '22023'; end if;
  if p_recipient_user_id is null or p_recipient_user_id = v_uid then raise exception 'Invalid recipient' using errcode = '22023'; end if;
  if not public.is_space_owner(p_workspace_id) then raise exception 'Only the space owner can share this Space' using errcode = '42501'; end if;
  if p_view_permissions is not null and jsonb_typeof(p_view_permissions) <> 'object' then
    raise exception 'Invalid Viewer access settings' using errcode = '22023';
  end if;
  if p_view_permissions is not null and exists (
    select 1 from jsonb_each(p_view_permissions) permission
    where permission.key not in ('tasks', 'files', 'connected_apps', 'code_vault', 'smart_scheduling', 'notes')
      or jsonb_typeof(permission.value) is distinct from 'boolean'
  ) then raise exception 'Invalid Viewer access settings' using errcode = '22023'; end if;
  v_permissions := public.normalize_space_view_permissions(p_view_permissions);

  select cr.id into v_contact_id from public.contact_requests cr
  where cr.status = 'accepted'
    and ((cr.from_user = v_uid and cr.to_user = p_recipient_user_id)
      or (cr.from_user = p_recipient_user_id and cr.to_user = v_uid))
  for update;
  if v_contact_id is null or not exists (select 1 from auth.users u where u.id = p_recipient_user_id) then
    raise exception 'An accepted contact is required' using errcode = '42501';
  end if;
  select lower(u.email) into v_recipient_email from auth.users u where u.id = p_recipient_user_id;
  select c.id into v_conversation from public.conversations c
  where c.id = p_conversation_id
    and ((c.participant_a = v_uid and c.participant_b = p_recipient_user_id)
      or (c.participant_b = v_uid and c.participant_a = p_recipient_user_id))
  for update;
  if v_conversation is null then raise exception 'Conversation not found or not available' using errcode = '42501'; end if;
  select w.name into v_space_name from public.workspaces w where w.id = p_workspace_id and w.user_id = v_uid;
  if v_space_name is null then raise exception 'Only the space owner can share this Space' using errcode = '42501'; end if;
  if exists (select 1 from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = p_recipient_user_id) then
    return jsonb_build_object('status', 'already_member', 'role', p_role);
  end if;

  select i.id, i.role into v_invite_id, v_existing_role from public.workspace_invites i
  where i.workspace_id = p_workspace_id and i.status = 'pending'
    and (i.recipient_user_id = p_recipient_user_id
      or (i.recipient_user_id is null and v_recipient_email is not null and lower(i.email) = v_recipient_email))
  limit 1 for update;
  if v_invite_id is null then
    if exists (select 1 from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = p_recipient_user_id) then
      return jsonb_build_object('status', 'already_member', 'role', p_role);
    end if;
    insert into public.workspace_invites (workspace_id, email, recipient_user_id, invited_by, role, view_permissions)
    values (p_workspace_id, null, p_recipient_user_id, v_uid, p_role, v_permissions)
    on conflict (workspace_id, recipient_user_id) where status = 'pending' and recipient_user_id is not null
    do nothing returning id into v_invite_id;
    if v_invite_id is null then
      select i.id, i.role into v_invite_id, v_existing_role from public.workspace_invites i
      where i.workspace_id = p_workspace_id and i.status = 'pending'
        and (i.recipient_user_id = p_recipient_user_id
          or (i.recipient_user_id is null and v_recipient_email is not null and lower(i.email) = v_recipient_email))
      limit 1 for update;
    end if;
  end if;
  if v_invite_id is null then raise exception 'Invitation could not be created'; end if;

  insert into public.conversation_space_shares (
    conversation_id, workspace_id, invite_id, shared_by, recipient_user_id, workspace_name, role, invite_status
  ) values (
    v_conversation, p_workspace_id, v_invite_id, v_uid, p_recipient_user_id, v_space_name,
    coalesce(v_existing_role, p_role), 'pending'
  ) on conflict (invite_id) do nothing returning id into v_event_id;
  if v_event_id is null then
    select e.id into v_event_id from public.conversation_space_shares e where e.invite_id = v_invite_id;
  end if;
  return jsonb_build_object(
    'status', case when v_existing_role is null then 'invited' else 'already_pending' end,
    'invite_id', v_invite_id, 'event_id', v_event_id, 'role', coalesce(v_existing_role, p_role)
  );
end;
$$;

create or replace function public.invite_contact_to_workspace(
  p_conversation_id uuid, p_workspace_id uuid, p_recipient_user_id uuid, p_role text default 'viewer'
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.invite_contact_to_workspace(
    p_conversation_id, p_workspace_id, p_recipient_user_id, p_role,
    '{"tasks":true,"files":true,"connected_apps":true,"code_vault":true,"smart_scheduling":true,"notes":true}'::jsonb
  );
$$;

revoke all on function public.invite_to_workspace(uuid, text[], text, jsonb) from public, anon, authenticated;
revoke all on function public.invite_to_workspace(uuid, text[], text) from public, anon, authenticated;
grant execute on function public.invite_to_workspace(uuid, text[], text, jsonb) to authenticated;
grant execute on function public.invite_to_workspace(uuid, text[], text) to authenticated;
revoke all on function public.invite_contact_to_workspace(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.invite_contact_to_workspace(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.invite_contact_to_workspace(uuid, uuid, uuid, text, jsonb) to authenticated;
grant execute on function public.invite_contact_to_workspace(uuid, uuid, uuid, text) to authenticated;

-- Acceptance atomically transfers the invitation's chosen settings to membership.
create or replace function public.respond_to_invite(p_invite_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_row public.workspace_invites%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into v_row from public.workspace_invites where id = p_invite_id for update;
  if not found or v_row.status <> 'pending' then raise exception 'This invite is no longer available'; end if;
  if (v_row.recipient_user_id is not null and v_row.recipient_user_id <> v_uid)
     or (v_row.recipient_user_id is null and lower(v_row.email) <> v_email) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if coalesce(p_accept, false) then
    insert into public.workspace_members (workspace_id, user_id, role, invited_by, view_permissions)
    values (v_row.workspace_id, v_uid, coalesce(v_row.role, 'viewer'), v_row.invited_by,
      public.normalize_space_view_permissions(v_row.view_permissions))
    on conflict (workspace_id, user_id) do update
      set role = excluded.role, view_permissions = excluded.view_permissions;
    update public.workspace_invites set status = 'accepted', accepted_by = v_uid where id = v_row.id;
  else
    update public.workspace_invites set status = 'declined' where id = v_row.id;
  end if;
  return jsonb_build_object('ok', true, 'accepted', coalesce(p_accept, false), 'workspace_id', v_row.workspace_id);
end;
$$;
revoke all on function public.respond_to_invite(uuid, boolean) from public, anon, authenticated;
grant execute on function public.respond_to_invite(uuid, boolean) to authenticated;

-- Row-level SELECT enforcement. Editors and owners continue to pass the helper.
drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_select_member" on public.tasks;
create policy "tasks_select_member" on public.tasks for select to authenticated
using (
  public.can_view_space_content(workspace_id, 'tasks')
  and exists (select 1 from public.workspaces w where w.id = tasks.workspace_id and not w.is_archived)
  and (public.is_space_owner(workspace_id) or not exists (
    select 1 from public.workspace_item_visibility v
    where v.workspace_id = tasks.workspace_id and v.task_id = tasks.id and v.is_hidden
  ))
);

drop policy if exists "files_select_own" on public.files;
drop policy if exists "files_select_member" on public.files;
create policy "files_select_member" on public.files for select to authenticated
using (
  public.can_view_space_content(workspace_id, 'files')
  and exists (select 1 from public.workspaces w where w.id = files.workspace_id and not w.is_archived)
  and (public.is_space_owner(workspace_id) or not exists (
    select 1 from public.workspace_item_visibility v
    where v.workspace_id = files.workspace_id and v.file_id = files.id and v.is_hidden
  ))
);

drop policy if exists "file_folders_select_member" on public.file_folders;
create policy "file_folders_select_member" on public.file_folders
for select to authenticated using (public.can_view_space_content(workspace_id, 'files'));

drop policy if exists "connected_apps_select_own" on public.connected_apps;
drop policy if exists "connected_apps_select_member" on public.connected_apps;
create policy "connected_apps_select_member" on public.connected_apps
for select to authenticated using (public.can_view_space_content(workspace_id, 'connected_apps'));

drop policy if exists "code_projects_select_own" on public.code_projects;
drop policy if exists "code_projects_select_member" on public.code_projects;
create policy "code_projects_select_member" on public.code_projects
for select to authenticated using (public.can_view_space_content(workspace_id, 'code_vault'));

drop policy if exists "code_versions_select_own" on public.code_versions;
drop policy if exists "code_versions_select_member" on public.code_versions;
create policy "code_versions_select_member" on public.code_versions
for select to authenticated using (
  exists (
    select 1 from public.code_projects cp
    where cp.id = code_versions.project_id
      and public.can_view_space_content(cp.workspace_id, 'code_vault')
  )
);

drop policy if exists important_events_workspace_member_read on public.important_events;
create policy important_events_workspace_member_read on public.important_events
for select to authenticated using (
  workspace_id is not null and public.can_view_space_content(workspace_id, 'smart_scheduling')
);

drop policy if exists "task_dependencies_select_member" on public.task_dependencies;
create policy "task_dependencies_select_member" on public.task_dependencies
for select to authenticated using (public.can_view_space_content(workspace_id, 'tasks'));

drop policy if exists "task_assignees_select_member" on public.task_assignees;
create policy "task_assignees_select_member" on public.task_assignees
for select to authenticated using (public.can_view_space_content(workspace_id, 'tasks'));

drop policy if exists "task_assignment_events_select_member" on public.task_assignment_events;
create policy "task_assignment_events_select_member" on public.task_assignment_events
for select to authenticated using (public.can_view_space_content(workspace_id, 'tasks'));

drop policy if exists "workspace_item_visibility_select_member" on public.workspace_item_visibility;
create policy "workspace_item_visibility_select_member" on public.workspace_item_visibility
for select to authenticated using (
  public.is_space_owner(workspace_id)
  or (task_id is not null and public.can_view_space_content(workspace_id, 'tasks'))
  or (file_id is not null and public.can_view_space_content(workspace_id, 'files'))
);

drop policy if exists workspace_schedule_preferences_select_members on public.workspace_schedule_preferences;
create policy workspace_schedule_preferences_select_members on public.workspace_schedule_preferences
for select to authenticated using (public.can_view_space_content(workspace_id, 'smart_scheduling'));

-- Workspace task and integration notifications can contain their source title
-- and body, so they follow the same section visibility as the source content.
drop policy if exists "app_notifications_select_own" on public.app_notifications;
create policy "app_notifications_select_own" on public.app_notifications
for select to authenticated using (
  (select auth.uid()) = user_id
  and (
    workspace_id is null
    or case
      when app_id = 'multispace' then public.can_view_space_content(workspace_id, 'tasks')
      else public.can_view_space_content(workspace_id, 'connected_apps')
    end
  )
);

-- Private file access follows the same file row RLS. Shared Code Vault objects
-- additionally require the Code Vault section permission.
drop policy if exists "space_files_select_own" on storage.objects;
create policy "space_files_select_own" on storage.objects
for select to authenticated using (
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
      and exists (
        select 1 from public.code_projects cp
        where cp.id = public.safe_uuid((storage.foldername(name))[3])
          and public.can_view_space_content(cp.workspace_id, 'code_vault')
      )
    )
  )
);

drop policy if exists "User can select own vault files" on storage.objects;
create policy "User can select own vault files" on storage.objects
for select to authenticated using (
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
      and public.can_access_project(public.safe_uuid((storage.foldername(name))[3]))
      and exists (
        select 1 from public.code_projects cp
        where cp.id = public.safe_uuid((storage.foldername(name))[3])
          and public.can_view_space_content(cp.workspace_id, 'code_vault')
      )
    )
  )
);

drop policy if exists "Members can read shared space files" on storage.objects;
create policy "Members can read shared space files" on storage.objects
for select to authenticated using (
  bucket_id = 'space-files'
  and (
    exists (select 1 from public.files f where f.storage_path = name)
    or (
      (storage.foldername(name))[2] = 'vault'
      and public.can_access_project(public.safe_uuid((storage.foldername(name))[3]))
      and exists (
        select 1 from public.code_projects cp
        where cp.id = public.safe_uuid((storage.foldername(name))[3])
          and public.can_view_space_content(cp.workspace_id, 'code_vault')
      )
    )
    or (
      (storage.foldername(name))[1] = 'code-vault'
      and public.can_access_project(public.safe_uuid((storage.foldername(name))[3]))
      and exists (
        select 1 from public.code_projects cp
        where cp.id = public.safe_uuid((storage.foldername(name))[3])
          and public.can_view_space_content(cp.workspace_id, 'code_vault')
      )
    )
  )
);

-- The shared-notes migration is optional in some existing deployments. If its
-- table exists, replace permissive read rules with section-aware read plus the
-- same owner/Editor write behavior used elsewhere.
do $$
declare
  v_policy record;
begin
  if to_regclass('public.space_notes') is not null then
    alter table public.space_notes enable row level security;
    for v_policy in
      select policyname from pg_catalog.pg_policies
      where schemaname = 'public' and tablename = 'space_notes'
    loop
      execute format('drop policy %I on public.space_notes', v_policy.policyname);
    end loop;
    execute $policy$
      create policy space_notes_viewer_select on public.space_notes for select to authenticated
      using (public.can_view_space_content(workspace_id, 'notes'))
    $policy$;
    execute $policy$
      create policy space_notes_editor_insert on public.space_notes for insert to authenticated
      with check (created_by = (select auth.uid()) and public.can_write_space(workspace_id))
    $policy$;
    execute $policy$
      create policy space_notes_editor_update on public.space_notes for update to authenticated
      using (public.can_write_space(workspace_id)) with check (public.can_write_space(workspace_id))
    $policy$;
    execute $policy$
      create policy space_notes_editor_delete on public.space_notes for delete to authenticated
      using (public.can_write_space(workspace_id))
    $policy$;
  end if;
end;
$$;

commit;
