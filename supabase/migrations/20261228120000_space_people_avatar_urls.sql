-- Expose existing profile avatars to current Space members through the
-- membership-checked people RPC used by the Space header and People dialog.
begin;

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
      select jsonb_build_object(
        'user_id', pr.id,
        'display_name', pr.display_name,
        'avatar_url', pr.avatar_url,
        'role', 'owner'
      )
      from public.profiles pr where pr.id = v_owner
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'display_name', pr.display_name,
        'avatar_url', pr.avatar_url,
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

revoke all on function public.list_space_people(uuid) from public, anon, authenticated;
grant execute on function public.list_space_people(uuid) to authenticated;

commit;
