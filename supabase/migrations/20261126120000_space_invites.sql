-- =============================================================================
-- MultiSpace · Space invites
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → New query → paste this whole file → Run.
--   It is safe to run more than once.
--   Run it AFTER the spaces, files, and code vault migrations.
--   If you later re-run 20261123120000_spaces_management.sql, run this file
--   again so membership policies are restored.
--
-- WHAT IT DOES
--   1. workspace_invites — pending email invites for a space (owner only).
--   2. workspace_members — people who accepted an invite.
--   3. Security-definer functions to invite, accept, decline, revoke, and leave.
--   4. Row Level Security so members can open a shared space and its tasks,
--      files, apps, and code vault. Only the owner can edit or delete the space
--      itself, or send invites.
-- =============================================================================

-- 1. Tables ------------------------------------------------------------------
create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('member')),
  invited_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index if not exists idx_workspace_members_user
  on public.workspace_members (user_id);

create table if not exists public.workspace_invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email        text not null check (char_length(email) between 3 and 320),
  status       text not null default 'pending'
                 check (status in ('pending', 'accepted', 'declined', 'revoked')),
  invited_by   uuid not null references auth.users (id) on delete cascade,
  accepted_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_workspace_invites_email
  on public.workspace_invites (email)
  where status = 'pending';

create unique index if not exists workspace_invites_one_pending
  on public.workspace_invites (workspace_id, email)
  where status = 'pending';

drop trigger if exists workspace_invites_set_updated_at on public.workspace_invites;
create trigger workspace_invites_set_updated_at
  before update on public.workspace_invites
  for each row execute function public.set_updated_at();

alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;

revoke all on public.workspace_members from anon, authenticated;
revoke all on public.workspace_invites from anon, authenticated;

-- Direct table access stays closed. The app uses the functions below,
-- which run with elevated rights and check the caller themselves.

-- 2. Helpers -----------------------------------------------------------------
create or replace function public.safe_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_text is null or p_text = '' then
    return null;
  end if;
  return p_text::uuid;
exception
  when others then
    return null;
end;
$$;

create or replace function public.is_space_owner(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspaces w
    where w.id = p_workspace_id
      and w.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_space_member(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_workspace_id is not null
    and (
      public.is_space_owner(p_workspace_id)
      or exists (
        select 1
        from public.workspace_members m
        where m.workspace_id = p_workspace_id
          and m.user_id = (select auth.uid())
      )
    );
$$;

create or replace function public.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.code_projects cp
    where cp.id = p_project_id
      and public.is_space_member(cp.workspace_id)
  );
$$;

revoke all on function public.safe_uuid(text) from public, anon, authenticated;
revoke all on function public.is_space_owner(uuid) from public, anon, authenticated;
revoke all on function public.is_space_member(uuid) from public, anon, authenticated;
revoke all on function public.can_access_project(uuid) from public, anon, authenticated;

grant execute on function public.safe_uuid(text) to authenticated;
grant execute on function public.is_space_owner(uuid) to authenticated;
grant execute on function public.is_space_member(uuid) to authenticated;
grant execute on function public.can_access_project(uuid) to authenticated;

-- 3. Invite / membership functions ------------------------------------------
create or replace function public.invite_to_workspace(p_workspace_id uuid, p_emails text[])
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

    insert into public.workspace_invites (workspace_id, email, invited_by)
    values (p_workspace_id, v_email, v_uid);

    v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invited'));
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
    values (v_row.workspace_id, v_uid, 'member', v_row.invited_by)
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

create or replace function public.revoke_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select workspace_id into v_workspace
  from public.workspace_invites
  where id = p_invite_id and status = 'pending';

  if v_workspace is null or not public.is_space_owner(v_workspace) then
    raise exception 'Not allowed';
  end if;

  update public.workspace_invites
  set status = 'revoked'
  where id = p_invite_id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.remove_space_member(p_workspace_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if not public.is_space_owner(p_workspace_id) then
    raise exception 'Only the space owner can remove people';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'The owner cannot be removed';
  end if;

  delete from public.workspace_members
  where workspace_id = p_workspace_id and user_id = p_user_id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.leave_space(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if public.is_space_owner(p_workspace_id) then
    raise exception 'The owner cannot leave their own space';
  end if;

  delete from public.workspace_members
  where workspace_id = p_workspace_id and user_id = auth.uid();

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.invite_to_workspace(uuid, text[]) from public, anon;
revoke all on function public.list_my_invites() from public, anon;
revoke all on function public.list_space_people(uuid) from public, anon;
revoke all on function public.respond_to_invite(uuid, boolean) from public, anon;
revoke all on function public.revoke_invite(uuid) from public, anon;
revoke all on function public.remove_space_member(uuid, uuid) from public, anon;
revoke all on function public.leave_space(uuid) from public, anon;

grant execute on function public.invite_to_workspace(uuid, text[]) to authenticated;
grant execute on function public.list_my_invites() to authenticated;
grant execute on function public.list_space_people(uuid) to authenticated;
grant execute on function public.respond_to_invite(uuid, boolean) to authenticated;
grant execute on function public.revoke_invite(uuid) to authenticated;
grant execute on function public.remove_space_member(uuid, uuid) to authenticated;
grant execute on function public.leave_space(uuid) to authenticated;

-- 4. Space content policies --------------------------------------------------
-- Workspaces: members can open the space. Only the owner can change or delete it.
-- The direct user_id check is required so INSERT ... RETURNING can read back a
-- newly inserted row; is_space_member(id) alone cannot see that row yet.
drop policy if exists "workspaces_select_own" on public.workspaces;
drop policy if exists "workspaces_select_member" on public.workspaces;
create policy "workspaces_select_member" on public.workspaces
  for select to authenticated
  using (
    ((select auth.uid()) = user_id)
    or public.is_space_member(id)
  );

drop policy if exists "workspaces_insert_own" on public.workspaces;
create policy "workspaces_insert_own" on public.workspaces
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "workspaces_update_own" on public.workspaces;
drop policy if exists "workspaces_update_owner" on public.workspaces;
create policy "workspaces_update_owner" on public.workspaces
  for update to authenticated
  using (public.is_space_owner(id))
  with check (public.is_space_owner(id) and (select auth.uid()) = user_id);

drop policy if exists "workspaces_delete_own" on public.workspaces;
drop policy if exists "workspaces_delete_owner" on public.workspaces;
create policy "workspaces_delete_owner" on public.workspaces
  for delete to authenticated
  using (public.is_space_owner(id));

-- Tasks: everyone in the space can see and work on tasks.
drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_select_member" on public.tasks;
create policy "tasks_select_member" on public.tasks
  for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists "tasks_insert_own" on public.tasks;
drop policy if exists "tasks_insert_member" on public.tasks;
create policy "tasks_insert_member" on public.tasks
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "tasks_update_own" on public.tasks;
drop policy if exists "tasks_update_member" on public.tasks;
create policy "tasks_update_member" on public.tasks
  for update to authenticated
  using (public.is_space_member(workspace_id))
  with check (public.is_space_member(workspace_id));

drop policy if exists "tasks_delete_own" on public.tasks;
drop policy if exists "tasks_delete_member" on public.tasks;
create policy "tasks_delete_member" on public.tasks
  for delete to authenticated
  using (public.is_space_member(workspace_id));

-- Files: members can see files. Upload, edit, and delete stay with the person
-- who added the file, plus the space owner.
drop policy if exists "files_select_own" on public.files;
drop policy if exists "files_select_member" on public.files;
create policy "files_select_member" on public.files
  for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists "files_insert_own" on public.files;
drop policy if exists "files_insert_member" on public.files;
create policy "files_insert_member" on public.files
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "files_update_own" on public.files;
drop policy if exists "files_update_member" on public.files;
create policy "files_update_member" on public.files
  for update to authenticated
  using ((select auth.uid()) = user_id or public.is_space_owner(workspace_id))
  with check ((select auth.uid()) = user_id or public.is_space_owner(workspace_id));

drop policy if exists "files_delete_own" on public.files;
drop policy if exists "files_delete_member" on public.files;
create policy "files_delete_member" on public.files
  for delete to authenticated
  using ((select auth.uid()) = user_id or public.is_space_owner(workspace_id));

-- Connected apps
drop policy if exists "connected_apps_select_own" on public.connected_apps;
drop policy if exists "connected_apps_select_member" on public.connected_apps;
create policy "connected_apps_select_member" on public.connected_apps
  for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists "connected_apps_insert_own" on public.connected_apps;
drop policy if exists "connected_apps_insert_member" on public.connected_apps;
create policy "connected_apps_insert_member" on public.connected_apps
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "connected_apps_update_own" on public.connected_apps;
drop policy if exists "connected_apps_update_member" on public.connected_apps;
create policy "connected_apps_update_member" on public.connected_apps
  for update to authenticated
  using ((select auth.uid()) = user_id or public.is_space_owner(workspace_id))
  with check ((select auth.uid()) = user_id or public.is_space_owner(workspace_id));

drop policy if exists "connected_apps_delete_own" on public.connected_apps;
drop policy if exists "connected_apps_delete_member" on public.connected_apps;
create policy "connected_apps_delete_member" on public.connected_apps
  for delete to authenticated
  using ((select auth.uid()) = user_id or public.is_space_owner(workspace_id));

-- Code vault
drop policy if exists "code_projects_select_own" on public.code_projects;
drop policy if exists "code_projects_select_member" on public.code_projects;
create policy "code_projects_select_member" on public.code_projects
  for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists "code_projects_insert_own" on public.code_projects;
drop policy if exists "code_projects_insert_member" on public.code_projects;
create policy "code_projects_insert_member" on public.code_projects
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "code_projects_update_own" on public.code_projects;
drop policy if exists "code_projects_update_member" on public.code_projects;
create policy "code_projects_update_member" on public.code_projects
  for update to authenticated
  using (public.is_space_member(workspace_id))
  with check (public.is_space_member(workspace_id));

drop policy if exists "code_projects_delete_own" on public.code_projects;
drop policy if exists "code_projects_delete_member" on public.code_projects;
create policy "code_projects_delete_member" on public.code_projects
  for delete to authenticated
  using ((select auth.uid()) = user_id or public.is_space_owner(workspace_id));

drop policy if exists "code_versions_select_own" on public.code_versions;
drop policy if exists "code_versions_select_member" on public.code_versions;
create policy "code_versions_select_member" on public.code_versions
  for select to authenticated
  using (public.can_access_project(project_id));

drop policy if exists "code_versions_insert_own" on public.code_versions;
drop policy if exists "code_versions_insert_member" on public.code_versions;
create policy "code_versions_insert_member" on public.code_versions
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.can_access_project(project_id));

drop policy if exists "code_versions_update_own" on public.code_versions;
drop policy if exists "code_versions_update_member" on public.code_versions;
create policy "code_versions_update_member" on public.code_versions
  for update to authenticated
  using (public.can_access_project(project_id))
  with check (public.can_access_project(project_id));

drop policy if exists "code_versions_delete_own" on public.code_versions;
drop policy if exists "code_versions_delete_member" on public.code_versions;
create policy "code_versions_delete_member" on public.code_versions
  for delete to authenticated
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.code_projects cp
      where cp.id = project_id and public.is_space_owner(cp.workspace_id)
    )
  );

-- 5. Storage: members can download files that live in a shared space ----------
drop policy if exists "Members can read shared space files" on storage.objects;
create policy "Members can read shared space files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (
        (storage.foldername(name))[1] is distinct from 'code-vault'
        and (storage.foldername(name))[2] is distinct from 'vault'
        and public.is_space_member(public.safe_uuid((storage.foldername(name))[2]))
      )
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
