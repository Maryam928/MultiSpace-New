-- Owner-managed access updates for existing Space members.
-- Depends on 20261224120000_viewer_space_content_permissions.sql.
begin;

create or replace function public.update_space_member_access(
  p_workspace_id uuid,
  p_user_id uuid,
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
  v_permissions jsonb;
  v_updated public.workspace_members%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if not public.is_space_owner(p_workspace_id) then
    raise exception 'Only the space owner can update member access' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = v_uid then
    raise exception 'The owner cannot change their own membership' using errcode = '22023';
  end if;
  if p_role is null or p_role not in ('viewer', 'editor') then
    raise exception 'Role must be viewer or editor' using errcode = '22023';
  end if;
  if p_view_permissions is not null and jsonb_typeof(p_view_permissions) <> 'object' then
    raise exception 'Invalid Viewer access settings' using errcode = '22023';
  end if;
  if p_view_permissions is not null and exists (
    select 1 from jsonb_each(p_view_permissions) permission
    where permission.key not in ('tasks', 'files', 'connected_apps', 'code_vault', 'smart_scheduling', 'notes')
      or jsonb_typeof(permission.value) is distinct from 'boolean'
  ) then raise exception 'Invalid Viewer access settings' using errcode = '22023'; end if;

  select * into v_updated
  from public.workspace_members m
  where m.workspace_id = p_workspace_id and m.user_id = p_user_id
  for update;
  if not found then raise exception 'Space member not found' using errcode = 'P0002'; end if;

  v_permissions := case
    when p_view_permissions is null then v_updated.view_permissions
    else public.normalize_space_view_permissions(p_view_permissions)
  end;
  if v_updated.role is distinct from p_role then
    -- The existing trigger removes task assignments when a member becomes a
    -- Viewer. Permission-only edits do not mention role and leave assignments intact.
    update public.workspace_members m
    set role = p_role, view_permissions = v_permissions
    where m.workspace_id = p_workspace_id and m.user_id = p_user_id
    returning m.* into v_updated;
  else
    update public.workspace_members m
    set view_permissions = v_permissions
    where m.workspace_id = p_workspace_id and m.user_id = p_user_id
    returning m.* into v_updated;
  end if;

  return jsonb_build_object(
    'ok', true,
    'user_id', v_updated.user_id,
    'role', v_updated.role,
    'view_permissions', v_updated.view_permissions
  );
end;
$$;
revoke all on function public.update_space_member_access(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.update_space_member_access(uuid, uuid, text, jsonb) to authenticated;

-- Only owners can see Viewers' section settings in the people panel.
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
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select w.user_id into v_owner from public.workspaces w where w.id = p_workspace_id;
  if v_owner is null or not public.is_space_member(p_workspace_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'owner', (
      select jsonb_build_object('user_id', pr.id, 'display_name', pr.display_name, 'role', 'owner')
      from public.profiles pr where pr.id = v_owner
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'display_name', pr.display_name,
        'role', m.role,
        'created_at', m.created_at,
        'view_permissions', case when v_owner = v_uid then m.view_permissions else null end
      ) order by m.created_at)
      from public.workspace_members m
      join public.profiles pr on pr.id = m.user_id
      where m.workspace_id = p_workspace_id
    ), '[]'::jsonb),
    'invites', case when v_owner = v_uid then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'email', case when i.recipient_user_id is null then i.email else coalesce(pr.display_name, 'Direct invitation') end,
        'recipient_user_id', i.recipient_user_id,
        'role', i.role,
        'created_at', i.created_at
      ) order by i.created_at desc)
      from public.workspace_invites i
      left join public.profiles pr on pr.id = i.recipient_user_id
      where i.workspace_id = p_workspace_id and i.status = 'pending'
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

-- Refresh a member's cached Space role/content visibility immediately when the
-- owner changes their membership row. Existing RLS limits rows to their user.
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'workspace_members'
     ) then
    execute 'alter publication supabase_realtime add table public.workspace_members';
  end if;
end;
$$;

commit;
