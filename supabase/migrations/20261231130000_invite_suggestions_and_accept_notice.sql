-- =============================================================================
-- MultiSpace · Invite suggestions + "invite accepted" notification
-- -----------------------------------------------------------------------------
-- Requires 20261231120000_share_only_distribution.sql.
--
-- 1. list_invite_suggestions(): people the caller already deals with
--    (direct chat, contacts, members of the caller's Spaces, people in Spaces the
--    caller belongs to, people who accepted the caller's invites). Returns only
--    id, display_name and avatar_url, never an email.
-- 2. invite_user_to_workspace(): invite one of those people by user id. The
--    email is looked up on the server and the normal invite_to_workspace() rules
--    apply (owner only, roles, Share Only needs published content, ...). The
--    result never contains the email.
-- 3. When an invite becomes 'accepted', the person who sent it gets an in-app
--    notification (app_notifications, app_id 'multispace', kind 'invite_accepted').
--
-- Safe to run more than once. Changes no existing rows and no existing policy.
-- =============================================================================

begin;

-- Is p_other someone p_me already has a relationship with?
create or replace function public.invite_is_known_person(p_me uuid, p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_me is not null and p_other is not null and p_me <> p_other and (
    exists (select 1 from public.conversations c
            where (c.participant_a = p_me and c.participant_b = p_other)
               or (c.participant_a = p_other and c.participant_b = p_me))
    or exists (select 1 from public.contact_requests cr
               where cr.status = 'accepted'
                 and ((cr.from_user = p_me and cr.to_user = p_other)
                   or (cr.from_user = p_other and cr.to_user = p_me)))
    -- Shares a Space (as owner or member) with the caller.
    or exists (select 1
               from public.workspaces w
               where (w.user_id = p_me and exists (select 1 from public.workspace_members m
                                                    where m.workspace_id = w.id and m.user_id = p_other))
                  or (w.user_id = p_other and exists (select 1 from public.workspace_members m
                                                       where m.workspace_id = w.id and m.user_id = p_me)))
    or exists (select 1
               from public.workspace_members a
               join public.workspace_members b on b.workspace_id = a.workspace_id
               where a.user_id = p_me and b.user_id = p_other)
    -- Accepted one of the caller's invites (includes Share Only recipients).
    or exists (select 1 from public.workspace_invites i
               where i.invited_by = p_me and i.accepted_by = p_other and i.status = 'accepted')
  );
$$;

revoke all on function public.invite_is_known_person(uuid, uuid) from public, anon, authenticated;

create or replace function public.list_invite_suggestions()
returns table (id uuid, display_name text, avatar_url text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  return query
    with candidates as (
      select case when c.participant_a = v_uid then c.participant_b else c.participant_a end as uid
      from public.conversations c
      where c.participant_a = v_uid or c.participant_b = v_uid
      union
      select case when cr.from_user = v_uid then cr.to_user else cr.from_user end
      from public.contact_requests cr
      where cr.status = 'accepted' and (cr.from_user = v_uid or cr.to_user = v_uid)
      union
      select m.user_id from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      where w.user_id = v_uid
      union
      select w.user_id from public.workspaces w
      join public.workspace_members m on m.workspace_id = w.id
      where m.user_id = v_uid
      union
      select b.user_id from public.workspace_members a
      join public.workspace_members b on b.workspace_id = a.workspace_id
      where a.user_id = v_uid
      union
      select i.accepted_by from public.workspace_invites i
      where i.invited_by = v_uid and i.status = 'accepted'
    )
    select p.id, p.display_name, p.avatar_url
    from candidates c
    join public.profiles p on p.id = c.uid
    where c.uid is not null and c.uid <> v_uid
    order by lower(coalesce(p.display_name, '')), p.id
    limit 100;
end;
$$;

revoke all on function public.list_invite_suggestions() from public, anon, authenticated;
grant execute on function public.list_invite_suggestions() to authenticated;

create or replace function public.invite_user_to_workspace(
  p_workspace_id uuid,
  p_user_id uuid,
  p_role text,
  p_view_permissions jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_result jsonb;
  v_status text;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if not public.invite_is_known_person(v_uid, p_user_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = p_user_id;
  if v_email is null or v_email = '' then
    raise exception 'This person cannot be invited' using errcode = '22023';
  end if;
  -- All the usual checks (owner only, role, Share Only content, duplicates) live here.
  v_result := public.invite_to_workspace(p_workspace_id, array[v_email], p_role, p_view_permissions);
  v_status := coalesce(v_result -> 0 ->> 'status', 'invalid');
  return jsonb_build_object('user_id', p_user_id, 'status', v_status, 'role', v_result -> 0 ->> 'role');
end;
$$;

revoke all on function public.invite_user_to_workspace(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.invite_user_to_workspace(uuid, uuid, text, jsonb) to authenticated;

-- ── Notify the inviter when an invite is accepted ──────────────────────────
create or replace function public.workspace_invite_accepted_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space text;
  v_name text;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted'
     and new.invited_by is not null and new.accepted_by is distinct from new.invited_by then
    select w.name into v_space from public.workspaces w where w.id = new.workspace_id;
    select p.display_name into v_name from public.profiles p where p.id = new.accepted_by;
    insert into public.app_notifications (user_id, workspace_id, app_id, title, body, source_notification_id, source_metadata)
    values (
      new.invited_by, new.workspace_id, 'multispace',
      left('Invite accepted: ' || coalesce(v_space, 'Space'), 300), null,
      'invite-accepted:' || new.id::text,
      jsonb_build_object('kind', 'invite_accepted', 'workspace_id', new.workspace_id,
                         'space_name', left(coalesce(v_space, ''), 200),
                         'accepted_name', left(coalesce(v_name, ''), 200),
                         'role', new.role)
    )
    on conflict (user_id, app_id, source_notification_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.workspace_invite_accepted_notice() from public, anon, authenticated;

drop trigger if exists trg_workspace_invite_accepted_notice on public.workspace_invites;
create trigger trg_workspace_invite_accepted_notice
  after update of status on public.workspace_invites
  for each row execute function public.workspace_invite_accepted_notice();

commit;

-- Rollback (manual, only if needed):
--   drop trigger if exists trg_workspace_invite_accepted_notice on public.workspace_invites;
--   drop function if exists public.workspace_invite_accepted_notice();
--   drop function if exists public.invite_user_to_workspace(uuid, uuid, text, jsonb);
--   drop function if exists public.list_invite_suggestions();
--   drop function if exists public.invite_is_known_person(uuid, uuid);
