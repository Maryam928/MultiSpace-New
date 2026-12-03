-- =============================================================================
-- MultiSpace · Direct Space invitations and durable chat share events
-- =============================================================================
-- Additive Phase 4.1 foundation. Existing email invitations remain supported.
-- Direct invitations target an auth user ID and do not store/expose an email.
-- Chat share events contain invitation metadata only; they never grant access
-- to workspace content. Workspace membership RLS remains authoritative.

begin;

-- Direct invitations have no email address. Legacy email invitations continue
-- to populate email; a known email invite may also be bound to its user ID.
alter table public.workspace_invites
  alter column email drop not null;

alter table public.workspace_invites
  add column if not exists recipient_user_id uuid
    references auth.users (id) on delete cascade;

alter table public.workspace_invites
  add constraint workspace_invites_has_recipient_check
  check (email is not null or recipient_user_id is not null);

create index if not exists workspace_invites_recipient_pending_idx
  on public.workspace_invites (recipient_user_id, created_at desc)
  where status = 'pending' and recipient_user_id is not null;

-- The email index remains in place for invitations to addresses without an
-- account. This index serializes direct/known-user duplicates, including
-- requests racing with the existing email invitation RPC.
create unique index if not exists workspace_invites_one_pending_user
  on public.workspace_invites (workspace_id, recipient_user_id)
  where status = 'pending' and recipient_user_id is not null;

-- One event per invitation. The copied Space name is invite metadata (the
-- existing invite flow already displays it to the recipient); no Space content
-- or member data is stored here.
create table if not exists public.conversation_space_shares (
  id                  uuid primary key default gen_random_uuid(),
  conversation_id     uuid not null references public.conversations (id) on delete cascade,
  workspace_id        uuid not null references public.workspaces (id) on delete cascade,
  invite_id           uuid not null unique references public.workspace_invites (id) on delete cascade,
  shared_by           uuid not null references auth.users (id) on delete cascade,
  recipient_user_id   uuid not null references auth.users (id) on delete cascade,
  workspace_name      text not null,
  role                text not null check (role in ('viewer', 'editor')),
  invite_status       text not null default 'pending'
                        check (invite_status in ('pending', 'accepted', 'declined', 'revoked')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists conversation_space_shares_conversation_idx
  on public.conversation_space_shares (conversation_id, created_at desc);

alter table public.conversation_space_shares enable row level security;
revoke all on public.conversation_space_shares from public, anon, authenticated;
grant select on public.conversation_space_shares to authenticated;

drop policy if exists "conversation_space_shares_select_participant"
  on public.conversation_space_shares;
create policy "conversation_space_shares_select_participant"
  on public.conversation_space_shares for select to authenticated
  using (public.is_conversation_participant(conversation_id));

-- Clients cannot insert/update/delete events. Invitation status is mirrored
-- by this trigger when the existing accept/decline/revoke paths change it.
create or replace function public.sync_conversation_space_share_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    update public.conversation_space_shares
       set invite_status = new.status,
           updated_at = pg_catalog.now()
     where invite_id = new.id
       and invite_status is distinct from new.status;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_conversation_space_share_status() from public, anon, authenticated;

drop trigger if exists workspace_invites_sync_chat_share on public.workspace_invites;
create trigger workspace_invites_sync_chat_share
  after update of status on public.workspace_invites
  for each row execute function public.sync_conversation_space_share_status();

-- Preserve the existing email invitation API. Registered email recipients are
-- now also bound to their user ID, closing the cross-path duplicate race.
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
  v_uid uuid := (select auth.uid());
  v_self text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_email text;
  v_results jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_recipient uuid;
  v_invite uuid;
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

    select u.id into v_recipient
      from auth.users u
     where lower(u.email) = v_email
     limit 1;

    if v_recipient is not null and exists (
      select 1 from public.workspace_members m
       where m.workspace_id = p_workspace_id and m.user_id = v_recipient
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_member'));
      continue;
    end if;
    if exists (
      select 1 from public.workspace_invites i
       where i.workspace_id = p_workspace_id and i.status = 'pending'
         and (i.email = v_email or (v_recipient is not null and i.recipient_user_id = v_recipient))
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_pending'));
      continue;
    end if;

    v_invite := null;
    begin
      insert into public.workspace_invites (workspace_id, email, recipient_user_id, invited_by, role)
      values (p_workspace_id, v_email, v_recipient, v_uid, p_role)
      on conflict (workspace_id, recipient_user_id)
        where status = 'pending' and recipient_user_id is not null
      do nothing
      returning id into v_invite;
    exception when unique_violation then
      -- Retain idempotent results for concurrent requests to the same email.
      if not exists (
        select 1 from public.workspace_invites i
         where i.workspace_id = p_workspace_id and i.email = v_email and i.status = 'pending'
      ) then
        raise;
      end if;
    end;
    if v_invite is null then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_pending'));
    else
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invited', 'role', p_role));
    end if;
  end loop;

  if v_results = '[]'::jsonb then raise exception 'Add at least one email'; end if;
  return v_results;
end;
$$;

-- Direct invite listing is keyed by recipient ID; legacy invites continue to
-- be listed by the signed-in email. Direct rows return a NULL email.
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
      ) order by i.created_at desc
    ), '[]'::jsonb
  )
  from public.workspace_invites i
  join public.workspaces w on w.id = i.workspace_id
  left join public.profiles p on p.id = i.invited_by
  where i.status = 'pending'
    and auth.uid() is not null
    and (i.recipient_user_id = auth.uid()
      or (i.recipient_user_id is null
        and lower(i.email) = lower(btrim(coalesce(auth.jwt() ->> 'email', '')))));
$$;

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
  if v_uid is null then raise exception 'Not authenticated'; end if;
  select * into v_row from public.workspace_invites where id = p_invite_id for update;
  if not found or v_row.status <> 'pending' then
    raise exception 'This invite is no longer available';
  end if;
  if (v_row.recipient_user_id is not null and v_row.recipient_user_id <> v_uid)
     or (v_row.recipient_user_id is null and lower(v_row.email) <> v_email) then
    raise exception 'Not allowed';
  end if;

  if coalesce(p_accept, false) then
    insert into public.workspace_members (workspace_id, user_id, role, invited_by)
    values (v_row.workspace_id, v_uid, coalesce(v_row.role, 'viewer'), v_row.invited_by)
    on conflict (workspace_id, user_id) do nothing;
    update public.workspace_invites set status = 'accepted', accepted_by = v_uid where id = v_row.id;
  else
    update public.workspace_invites set status = 'declined' where id = v_row.id;
  end if;

  return jsonb_build_object('ok', true, 'accepted', coalesce(p_accept, false), 'workspace_id', v_row.workspace_id);
end;
$$;

-- Keep the existing people panel useful without revealing email for direct
-- invitations. Email invitations retain their original display value.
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
  if v_uid is null then raise exception 'Not authenticated'; end if;
  select w.user_id into v_owner from public.workspaces w where w.id = p_workspace_id;
  if v_owner is null or not public.is_space_member(p_workspace_id) then
    raise exception 'Not allowed';
  end if;
  return jsonb_build_object(
    'owner', (
      select jsonb_build_object('user_id', pr.id, 'display_name', pr.display_name, 'role', 'owner')
        from public.profiles pr where pr.id = v_owner
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'display_name', pr.display_name, 'role', m.role, 'created_at', m.created_at
      ) order by m.created_at)
      from public.workspace_members m join public.profiles pr on pr.id = m.user_id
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

-- Direct invitation and event are one transaction. Lock order is
-- contact_requests -> conversations, matching cancel_contact_request() and
-- start_direct_conversation(). Only afterward does this function read the
-- workspace/invitation rows. No existing path takes a workspace/invite lock
-- and then requests a contact/conversation lock.
create or replace function public.invite_contact_to_workspace(
  p_conversation_id uuid,
  p_workspace_id uuid,
  p_recipient_user_id uuid,
  p_role text default 'viewer'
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
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('viewer', 'editor') then
    raise exception 'Role must be viewer or editor' using errcode = '22023';
  end if;
  if p_recipient_user_id is null or p_recipient_user_id = v_uid then
    raise exception 'Invalid recipient' using errcode = '22023';
  end if;
  if not public.is_space_owner(p_workspace_id) then
    raise exception 'Only the space owner can share this Space' using errcode = '42501';
  end if;

  -- Serialize against remove_contact/cancel_contact_request before locking
  -- the conversation. A removed relationship therefore cannot produce an
  -- invite or a chat event after removal commits.
  select cr.id into v_contact_id
    from public.contact_requests cr
   where cr.status = 'accepted'
     and ((cr.from_user = v_uid and cr.to_user = p_recipient_user_id)
       or (cr.from_user = p_recipient_user_id and cr.to_user = v_uid))
   for update;
  if v_contact_id is null or not exists (
    select 1 from auth.users u where u.id = p_recipient_user_id
  ) then
    raise exception 'An accepted contact is required' using errcode = '42501';
  end if;
  select lower(u.email) into v_recipient_email
    from auth.users u where u.id = p_recipient_user_id;

  select c.id into v_conversation
    from public.conversations c
   where c.id = p_conversation_id
     and ((c.participant_a = v_uid and c.participant_b = p_recipient_user_id)
       or (c.participant_b = v_uid and c.participant_a = p_recipient_user_id))
   for update;
  if v_conversation is null then
    raise exception 'Conversation not found or not available' using errcode = '42501';
  end if;

  select w.name into v_space_name
    from public.workspaces w
   where w.id = p_workspace_id and w.user_id = v_uid;
  if v_space_name is null then
    raise exception 'Only the space owner can share this Space' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.workspace_members m
     where m.workspace_id = p_workspace_id and m.user_id = p_recipient_user_id
  ) then
    return jsonb_build_object('status', 'already_member', 'role', p_role);
  end if;

  select i.id, i.role into v_invite_id, v_existing_role
    from public.workspace_invites i
   where i.workspace_id = p_workspace_id
     and i.status = 'pending'
     and (i.recipient_user_id = p_recipient_user_id
       or (i.recipient_user_id is null and v_recipient_email is not null
         and lower(i.email) = v_recipient_email))
   limit 1
   for update;

  if v_invite_id is null then
    -- A concurrent acceptance may have completed while this RPC waited for an
    -- older email invitation row to be locked. Recheck before issuing another.
    if exists (
      select 1 from public.workspace_members m
       where m.workspace_id = p_workspace_id and m.user_id = p_recipient_user_id
    ) then
      return jsonb_build_object('status', 'already_member', 'role', p_role);
    end if;
    insert into public.workspace_invites (workspace_id, email, recipient_user_id, invited_by, role)
    values (p_workspace_id, null, p_recipient_user_id, v_uid, p_role)
    on conflict (workspace_id, recipient_user_id)
      where status = 'pending' and recipient_user_id is not null
    do nothing
    returning id into v_invite_id;
    if v_invite_id is null then
      select i.id, i.role into v_invite_id, v_existing_role
        from public.workspace_invites i
       where i.workspace_id = p_workspace_id
         and i.status = 'pending'
         and (i.recipient_user_id = p_recipient_user_id
           or (i.recipient_user_id is null and v_recipient_email is not null
             and lower(i.email) = v_recipient_email))
       limit 1
       for update;
    end if;
  end if;

  if v_invite_id is null then
    if exists (
      select 1 from public.workspace_members m
       where m.workspace_id = p_workspace_id and m.user_id = p_recipient_user_id
    ) then
      return jsonb_build_object('status', 'already_member', 'role', p_role);
    end if;
    raise exception 'Invitation could not be created';
  end if;

  insert into public.conversation_space_shares (
    conversation_id, workspace_id, invite_id, shared_by,
    recipient_user_id, workspace_name, role, invite_status
  ) values (
    v_conversation, p_workspace_id, v_invite_id, v_uid,
    p_recipient_user_id, v_space_name, coalesce(v_existing_role, p_role), 'pending'
  ) on conflict (invite_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select e.id into v_event_id
      from public.conversation_space_shares e
     where e.invite_id = v_invite_id;
  end if;

  return jsonb_build_object(
    'status', case when v_existing_role is null then 'invited' else 'already_pending' end,
    'invite_id', v_invite_id,
    'event_id', v_event_id,
    'role', coalesce(v_existing_role, p_role)
  );
end;
$$;

comment on function public.invite_contact_to_workspace(uuid, uuid, uuid, text) is
  'Creates or reuses a pending Space invitation for an accepted contact and records one participant-visible conversation event. Does not grant membership.';

revoke all on function public.invite_to_workspace(uuid, text[], text) from public, anon, authenticated;
revoke all on function public.list_my_invites() from public, anon, authenticated;
revoke all on function public.respond_to_invite(uuid, boolean) from public, anon, authenticated;
revoke all on function public.list_space_people(uuid) from public, anon, authenticated;
revoke all on function public.invite_contact_to_workspace(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.invite_to_workspace(uuid, text[], text) to authenticated;
grant execute on function public.list_my_invites() to authenticated;
grant execute on function public.respond_to_invite(uuid, boolean) to authenticated;
grant execute on function public.list_space_people(uuid) to authenticated;
grant execute on function public.invite_contact_to_workspace(uuid, uuid, uuid, text) to authenticated;

-- Realtime rows contain invitation metadata only. RLS remains the read gate.
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'conversation_space_shares'
     ) then
    alter publication supabase_realtime add table public.conversation_space_shares;
  end if;
end;
$$;

commit;
