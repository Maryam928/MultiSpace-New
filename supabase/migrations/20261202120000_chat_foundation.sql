-- =============================================================================
-- MultiSpace · Chat foundation (contacts, direct conversations, messages)
-- -----------------------------------------------------------------------------
-- This migration is ADDITIVE ONLY. It does not alter profiles, workspaces,
-- workspace_members, workspace_invites, existing RLS policies, or Storage.
--
-- Design decisions:
--   * No separate `contacts` table. A single accepted `contact_requests` row is
--     the authoritative, mutual contact relationship. This avoids two writes
--     drifting apart and keeps request history.
--   * A direct conversation stores exactly two participants on the row. That
--     makes "exactly two participants" a schema guarantee instead of a trigger.
--   * Read position is stored per participant on the conversation row. It is
--     independent, cheap to query, and does not need a receipt row per message.
--   * Contact and conversation writes go through SECURITY DEFINER RPCs. Direct
--     table writes are revoked, except message INSERT which is protected by RLS
--     and column-level grants.
--   * User discovery is an exact, case-insensitive display-name search through
--     a SECURITY DEFINER RPC. Existing profile policies stay unchanged.
--
-- Assumptions about the live database (verified against the migration history,
-- not by changing the live project):
--   * auth.users and public.profiles exist.
--   * public.profiles has at least id, display_name and avatar_url.
--   * The supabase_realtime publication exists.
--   * No previous chat tables/functions exist.
--
-- The historical migration chain is not claimed to be clean-replay safe. This
-- file only makes its OWN operations idempotent where practical.
-- =============================================================================

begin;

-- =============================================================================
-- 1. Tables
-- =============================================================================

-- Contact requests ------------------------------------------------------------

create table if not exists public.contact_requests (
  id           uuid primary key default gen_random_uuid(),
  from_user    uuid not null references auth.users (id) on delete cascade,
  to_user      uuid not null references auth.users (id) on delete cascade,
  status       text not null default 'pending'
                 check (status in ('pending', 'accepted', 'rejected', 'canceled')),
  message      text,
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  constraint contact_requests_no_self check (from_user <> to_user),
  constraint contact_requests_message_length
    check (message is null or char_length(btrim(message)) between 1 and 300)
);

-- At most one active request/relationship per unordered pair. Terminal rows
-- (rejected/canceled) are kept for history and do not block a later request.
create unique index if not exists contact_requests_active_pair_idx
  on public.contact_requests (
    least(from_user, to_user),
    greatest(from_user, to_user)
  )
  where status in ('pending', 'accepted');

create index if not exists contact_requests_incoming_idx
  on public.contact_requests (to_user, status, created_at desc);

create index if not exists contact_requests_outgoing_idx
  on public.contact_requests (from_user, status, created_at desc);

alter table public.contact_requests enable row level security;

revoke all on public.contact_requests from public, anon, authenticated;
grant select on public.contact_requests to authenticated;

-- Direct conversations --------------------------------------------------------

create table if not exists public.conversations (
  id                         uuid primary key default gen_random_uuid(),
  participant_a              uuid not null references auth.users (id) on delete cascade,
  participant_b              uuid not null references auth.users (id) on delete cascade,
  created_by                 uuid not null references auth.users (id) on delete cascade,
  created_at                 timestamptz not null default now(),
  last_message_at            timestamptz,
  participant_a_last_read_at timestamptz not null default 'epoch'::timestamptz,
  participant_b_last_read_at timestamptz not null default 'epoch'::timestamptz,
  constraint conversations_distinct_participants check (participant_a <> participant_b),
  constraint conversations_created_by_participant
    check (created_by = participant_a or created_by = participant_b)
);

-- One unordered pair = one direct conversation, regardless of insert order.
create unique index if not exists conversations_pair_unique_idx
  on public.conversations (
    least(participant_a, participant_b),
    greatest(participant_a, participant_b)
  );

create index if not exists conversations_participant_a_idx
  on public.conversations (participant_a, last_message_at desc nulls last);

create index if not exists conversations_participant_b_idx
  on public.conversations (participant_b, last_message_at desc nulls last);

alter table public.conversations enable row level security;

revoke all on public.conversations from public, anon, authenticated;
grant select on public.conversations to authenticated;

-- Messages --------------------------------------------------------------------

create table if not exists public.messages (
  id                uuid primary key default gen_random_uuid(),
  conversation_id   uuid not null references public.conversations (id) on delete cascade,
  sender_id         uuid not null references auth.users (id) on delete cascade,
  body              text not null,
  client_message_id uuid,
  created_at        timestamptz not null default now(),
  constraint messages_body_length
    check (char_length(btrim(body)) between 1 and 4000),
  constraint messages_sender_client_unique
    unique (sender_id, client_message_id)
);

-- Supports chronological reads and keyset pagination:
--   where conversation_id = $1 and (created_at, id) < ($2, $3)
--   order by created_at desc, id desc
create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at desc, id desc);

alter table public.messages enable row level security;

revoke all on public.messages from public, anon, authenticated;
grant select on public.messages to authenticated;
grant insert (conversation_id, sender_id, body, client_message_id)
  on public.messages to authenticated;

-- =============================================================================
-- 2. Helper functions (must exist before policies reference them)
-- =============================================================================

-- True only when the caller is one of the two conversation participants.
-- SECURITY DEFINER avoids recursive RLS when used from message policies.
create or replace function public.is_conversation_participant(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversations c
    where c.id = p_conversation_id
      and (select auth.uid()) in (c.participant_a, c.participant_b)
  );
$$;

-- True only when an accepted request exists for the unordered pair AND the
-- caller is one of those two users. Called by conversation creation.
create or replace function public.are_contacts(p_user_id uuid, p_other_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_user_id is not null
    and p_other_user_id is not null
    and p_user_id <> p_other_user_id
    and (select auth.uid()) in (p_user_id, p_other_user_id)
    and exists (
      select 1
      from public.contact_requests cr
      where cr.status = 'accepted'
        and (
          (cr.from_user = p_user_id and cr.to_user = p_other_user_id)
          or (cr.from_user = p_other_user_id and cr.to_user = p_user_id)
        )
    );
$$;

-- Exact, case-insensitive display-name search. It deliberately does not expose
-- email, preferences, auth metadata, or a browsable directory. A 3-character
-- minimum and a hard limit keep enumeration expensive; rate limiting can be
-- added at the Edge Function layer later. Existing profiles RLS is unchanged.
create or replace function public.search_users(p_query text)
returns table (
  id           uuid,
  display_name text,
  avatar_url   text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where (select auth.uid()) is not null
    and p.id <> (select auth.uid())
    and p.display_name is not null
    and char_length(btrim(p_query)) between 3 and 80
    and lower(btrim(p.display_name)) = lower(btrim(p_query))
  order by p.display_name, p.id
  limit 10;
$$;

-- =============================================================================
-- 3. RLS policies
-- =============================================================================

-- Contact requests: only the two parties can read a row.
drop policy if exists "contact_requests_select_participant" on public.contact_requests;
create policy "contact_requests_select_participant"
  on public.contact_requests for select to authenticated
  using (
    from_user = (select auth.uid())
    or to_user = (select auth.uid())
  );

-- Direct INSERT is not granted. This policy documents the only valid new row
-- shape and remains useful if a future grant is ever added.
drop policy if exists "contact_requests_insert_sender" on public.contact_requests;
create policy "contact_requests_insert_sender"
  on public.contact_requests for insert to authenticated
  with check (
    from_user = (select auth.uid())
    and to_user <> (select auth.uid())
    and status = 'pending'
  );

-- Direct UPDATE is not granted. These transition policies are defense in depth:
--   pending  -> canceled   by the sender
--   pending  -> accepted   by the recipient
--   pending  -> rejected   by the recipient
--   accepted -> canceled   by either participant (removes the contact)
drop policy if exists "contact_requests_sender_cancel_pending" on public.contact_requests;
create policy "contact_requests_sender_cancel_pending"
  on public.contact_requests for update to authenticated
  using (from_user = (select auth.uid()) and status = 'pending')
  with check (from_user = (select auth.uid()) and status = 'canceled');

drop policy if exists "contact_requests_recipient_respond_pending" on public.contact_requests;
create policy "contact_requests_recipient_respond_pending"
  on public.contact_requests for update to authenticated
  using (to_user = (select auth.uid()) and status = 'pending')
  with check (to_user = (select auth.uid()) and status in ('accepted', 'rejected'));

drop policy if exists "contact_requests_either_cancel_accepted" on public.contact_requests;
create policy "contact_requests_either_cancel_accepted"
  on public.contact_requests for update to authenticated
  using (
    (from_user = (select auth.uid()) or to_user = (select auth.uid()))
    and status = 'accepted'
  )
  with check (
    (from_user = (select auth.uid()) or to_user = (select auth.uid()))
    and status = 'canceled'
  );

-- History is never hard-deleted by clients.
drop policy if exists "contact_requests_no_delete" on public.contact_requests;
create policy "contact_requests_no_delete"
  on public.contact_requests for delete to authenticated
  using (false);

-- Conversations: only the two participants can see metadata.
drop policy if exists "conversations_select_participant" on public.conversations;
create policy "conversations_select_participant"
  on public.conversations for select to authenticated
  using (
    (select auth.uid()) = participant_a
    or (select auth.uid()) = participant_b
  );

-- Direct INSERT is not granted; start_direct_conversation() is the only path.
-- The policy still repeats the contact check as defense in depth.
drop policy if exists "conversations_insert_creator" on public.conversations;
create policy "conversations_insert_creator"
  on public.conversations for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (select auth.uid()) in (participant_a, participant_b)
    and public.are_contacts(participant_a, participant_b)
  );

-- Metadata and read positions are changed only by mark_conversation_read().
-- Keeping direct UPDATE/DELETE closed prevents participants from rewriting the
-- other participant's row or changing who the conversation belongs to.
drop policy if exists "conversations_no_update" on public.conversations;
create policy "conversations_no_update"
  on public.conversations for update to authenticated
  using (false)
  with check (false);

drop policy if exists "conversations_no_delete" on public.conversations;
create policy "conversations_no_delete"
  on public.conversations for delete to authenticated
  using (false);

-- Messages: only conversation participants can read.
drop policy if exists "messages_select_participant" on public.messages;
create policy "messages_select_participant"
  on public.messages for select to authenticated
  using (public.is_conversation_participant(conversation_id));

-- A sender can only create a message as themselves in a conversation they
-- belong to. Column grants above also prevent choosing id/created_at.
drop policy if exists "messages_insert_sender_participant" on public.messages;
create policy "messages_insert_sender_participant"
  on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and public.is_conversation_participant(conversation_id)
    and exists (
      select 1
      from public.conversations c
      where c.id = conversation_id
        and public.are_contacts(
          sender_id,
          case when sender_id = c.participant_a then c.participant_b else c.participant_a end
        )
    )
  );

-- No direct edit/delete in this foundation. Future edit/soft-delete needs a
-- dedicated RPC so ownership and conversation_id cannot be rewritten.
drop policy if exists "messages_no_update" on public.messages;
create policy "messages_no_update"
  on public.messages for update to authenticated
  using (false)
  with check (false);

drop policy if exists "messages_no_delete" on public.messages;
create policy "messages_no_delete"
  on public.messages for delete to authenticated
  using (false);

-- =============================================================================
-- 4. Contact request RPCs
-- =============================================================================

-- Idempotent for an existing pending request. Rejects self-requests and users
-- who are already contacts. Returns the new or existing active request id.
create or replace function public.send_contact_request(
  p_to_user_id uuid,
  p_message text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := (select auth.uid());
  v_low   uuid;
  v_high  uuid;
  v_id    uuid;
  v_body  text;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;

  if p_to_user_id is null or p_to_user_id = v_me then
    raise exception 'Cannot send a contact request to yourself';
  end if;

  if not exists (
    select 1 from auth.users u where u.id = p_to_user_id
  ) then
    raise exception 'Recipient not found';
  end if;

  if public.are_contacts(v_me, p_to_user_id) then
    raise exception 'Already contacts';
  end if;

  v_body := nullif(btrim(coalesce(p_message, '')), '');
  if v_body is not null and char_length(v_body) > 300 then
    raise exception 'Contact request message is too long';
  end if;

  v_low  := least(v_me, p_to_user_id);
  v_high := greatest(v_me, p_to_user_id);

  select cr.id into v_id
  from public.contact_requests cr
  where cr.status in ('pending', 'accepted')
    and least(cr.from_user, cr.to_user) = v_low
    and greatest(cr.from_user, cr.to_user) = v_high
  limit 1;

  if v_id is not null then
    return v_id;
  end if;

  begin
    insert into public.contact_requests (from_user, to_user, status, message)
    values (v_me, p_to_user_id, 'pending', v_body)
    returning id into v_id;
  exception when unique_violation then
    select cr.id into v_id
    from public.contact_requests cr
    where cr.status in ('pending', 'accepted')
      and least(cr.from_user, cr.to_user) = v_low
      and greatest(cr.from_user, cr.to_user) = v_high
    limit 1;

    if v_id is null then
      raise;
    end if;
  end;

  return v_id;
end;
$$;

-- Only the recipient can accept or reject a pending request.
create or replace function public.respond_contact_request(
  p_request_id uuid,
  p_accept boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  uuid := (select auth.uid());
  v_row public.contact_requests%rowtype;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;

  if p_accept is null then
    raise exception 'A response is required';
  end if;

  select * into v_row
  from public.contact_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Contact request not found';
  end if;

  if v_row.to_user <> v_me then
    raise exception 'Only the recipient can respond to this request';
  end if;

  if v_row.status <> 'pending' then
    raise exception 'This contact request is no longer pending';
  end if;

  update public.contact_requests
  set status = case when p_accept then 'accepted' else 'rejected' end,
      responded_at = now()
  where id = v_row.id;

  return v_row.id;
end;
$$;

-- Pending requests can be canceled only by the sender. An accepted relationship
-- can be removed by either participant; messages/conversations are untouched.
create or replace function public.cancel_contact_request(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  uuid := (select auth.uid());
  v_row public.contact_requests%rowtype;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_row
  from public.contact_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Contact request not found';
  end if;

  if v_row.status = 'pending' and v_row.from_user <> v_me then
    raise exception 'Only the sender can cancel a pending request';
  end if;

  if v_row.status = 'accepted'
     and v_row.from_user <> v_me
     and v_row.to_user <> v_me then
    raise exception 'Not allowed';
  end if;

  if v_row.status not in ('pending', 'accepted') then
    raise exception 'This contact request is already closed';
  end if;

  -- Serialize removal with message inserts. The message trigger locks the
  -- conversation before checking the active relationship.
  if v_row.status = 'accepted' then
    perform 1
    from public.conversations c
    where (c.participant_a = v_row.from_user and c.participant_b = v_row.to_user)
       or (c.participant_a = v_row.to_user and c.participant_b = v_row.from_user)
    order by c.id
    for update;
  end if;

  update public.contact_requests
  set status = 'canceled',
      responded_at = now()
  where id = v_row.id;

  return v_row.id;
end;
$$;

-- Convenience wrapper for "remove contact" in a future UI.
create or replace function public.remove_contact(p_other_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  uuid := (select auth.uid());
  v_id  uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;

  if p_other_user_id is null or p_other_user_id = v_me then
    raise exception 'Invalid contact';
  end if;

  select cr.id into v_id
  from public.contact_requests cr
  where cr.status = 'accepted'
    and (
      (cr.from_user = v_me and cr.to_user = p_other_user_id)
      or (cr.from_user = p_other_user_id and cr.to_user = v_me)
    )
  limit 1;

  if v_id is null then
    return false;
  end if;

  perform public.cancel_contact_request(v_id);
  return true;
end;
$$;

-- =============================================================================
-- 5. Conversation / read RPCs
-- =============================================================================

-- Requires an accepted contact relationship. This prevents unsolicited direct
-- messages until a separate privacy/block design is approved. The unique index
-- makes the operation idempotent even under a race.
create or replace function public.start_direct_conversation(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me                  uuid := (select auth.uid());
  v_low                 uuid;
  v_high                uuid;
  v_contact_request_id  uuid;
  v_id                  uuid;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;

  if p_other_user_id is null or p_other_user_id = v_me then
    raise exception 'Invalid conversation participant';
  end if;

  if not exists (
    select 1 from auth.users u where u.id = p_other_user_id
  ) then
    raise exception 'User not found';
  end if;

  -- Use the same lock order as cancel_contact_request(): accepted request
  -- first, conversation second. This keeps contact removal and conversation
  -- creation serialized for this pair without an inverse lock dependency.
  select cr.id into v_contact_request_id
  from public.contact_requests cr
  where cr.status = 'accepted'
    and (
      (cr.from_user = v_me and cr.to_user = p_other_user_id)
      or (cr.from_user = p_other_user_id and cr.to_user = v_me)
    )
  for update;

  if not found then
    raise exception 'A contact relationship is required';
  end if;

  v_low  := least(v_me, p_other_user_id);
  v_high := greatest(v_me, p_other_user_id);

  select c.id into v_id
  from public.conversations c
  where least(c.participant_a, c.participant_b) = v_low
    and greatest(c.participant_a, c.participant_b) = v_high;

  if v_id is not null then
    return v_id;
  end if;

  begin
    insert into public.conversations (participant_a, participant_b, created_by)
    values (v_low, v_high, v_me)
    returning id into v_id;
  exception when unique_violation then
    select c.id into v_id
    from public.conversations c
    where least(c.participant_a, c.participant_b) = v_low
      and greatest(c.participant_a, c.participant_b) = v_high;

    if v_id is null then
      raise;
    end if;
  end;

  return v_id;
end;
$$;

-- Moves only the caller's read position, and only when there is a newer
-- message. Re-reading with no new messages performs no write.
create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me      uuid := (select auth.uid());
  v_row     public.conversations%rowtype;
  v_latest  timestamptz;
  v_current timestamptz;
  -- clock_timestamp() (not now()) gives each read call a distinct wall-clock
  -- value, so two participants' positions in the same transaction stay
  -- independently observable. It is only ever written, never compared to
  -- message timestamps for ordering beyond "is there something newer".
  v_now     timestamptz;
begin
  if v_me is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_row
  from public.conversations
  where id = p_conversation_id
  for update;

  if not found then
    raise exception 'Conversation not found';
  end if;

  if v_me <> v_row.participant_a and v_me <> v_row.participant_b then
    raise exception 'Not allowed';
  end if;

  select max(m.created_at) into v_latest
  from public.messages m
  where m.conversation_id = p_conversation_id;

  if v_latest is null then
    return;
  end if;

  -- Read after locking the same row as message inserts. That gives a clear
  -- order when a transaction began earlier but its message is inserted later.
  v_now := clock_timestamp();

  if v_me = v_row.participant_a then
    v_current := v_row.participant_a_last_read_at;
    if v_current is not null and v_current >= v_latest then
      return;
    end if;

    update public.conversations
    set participant_a_last_read_at = v_now
    where id = p_conversation_id;
  else
    v_current := v_row.participant_b_last_read_at;
    if v_current is not null and v_current >= v_latest then
      return;
    end if;

    update public.conversations
    set participant_b_last_read_at = v_now
    where id = p_conversation_id;
  end if;
end;
$$;

-- =============================================================================
-- 6. Message integrity / last-message timestamp triggers
-- =============================================================================

-- The conversation lock serializes inserts with contact removal and read
-- tracking. Assign created_at after the lock so an older transaction cannot
-- insert a backdated message after a completed read. The trigger also protects
-- non-browser insert paths from stale contact state.
create or replace function public.messages_validate_sender()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant_a uuid;
  v_participant_b uuid;
begin
  select c.participant_a, c.participant_b
    into strict v_participant_a, v_participant_b
  from public.conversations c
  where c.id = new.conversation_id
  for update;

  if new.sender_id not in (v_participant_a, v_participant_b) then
    raise exception 'Sender is not a conversation participant';
  end if;

  if not exists (
    select 1
    from public.contact_requests cr
    where cr.status = 'accepted'
      and (
        (cr.from_user = v_participant_a and cr.to_user = v_participant_b)
        or (cr.from_user = v_participant_b and cr.to_user = v_participant_a)
      )
  ) then
    raise exception 'An active contact relationship is required to send messages';
  end if;

  new.created_at := clock_timestamp();

  return new;
end;
$$;

drop trigger if exists trg_messages_validate_sender on public.messages;
create trigger trg_messages_validate_sender
  before insert on public.messages
  for each row execute function public.messages_validate_sender();

create or replace function public.set_conversation_last_message_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations
  set last_message_at = greatest(
    coalesce(last_message_at, new.created_at),
    new.created_at
  )
  where id = new.conversation_id;

  return new;
end;
$$;

drop trigger if exists trg_messages_set_last_message_at on public.messages;
create trigger trg_messages_set_last_message_at
  after insert on public.messages
  for each row execute function public.set_conversation_last_message_at();

-- =============================================================================
-- 7. Function privileges
-- =============================================================================

revoke all on function public.is_conversation_participant(uuid)
  from public, anon, authenticated;
revoke all on function public.are_contacts(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.search_users(text)
  from public, anon, authenticated;
revoke all on function public.send_contact_request(uuid, text)
  from public, anon, authenticated;
revoke all on function public.respond_contact_request(uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.cancel_contact_request(uuid)
  from public, anon, authenticated;
revoke all on function public.remove_contact(uuid)
  from public, anon, authenticated;
revoke all on function public.start_direct_conversation(uuid)
  from public, anon, authenticated;
revoke all on function public.mark_conversation_read(uuid)
  from public, anon, authenticated;

grant execute on function public.is_conversation_participant(uuid) to authenticated;
grant execute on function public.are_contacts(uuid, uuid) to authenticated;
grant execute on function public.search_users(text) to authenticated;
grant execute on function public.send_contact_request(uuid, text) to authenticated;
grant execute on function public.respond_contact_request(uuid, boolean) to authenticated;
grant execute on function public.cancel_contact_request(uuid) to authenticated;
grant execute on function public.remove_contact(uuid) to authenticated;
grant execute on function public.start_direct_conversation(uuid) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

-- Trigger functions are not callable RPCs.
revoke all on function public.messages_validate_sender()
  from public, anon, authenticated;
revoke all on function public.set_conversation_last_message_at()
  from public, anon, authenticated;

-- =============================================================================
-- 8. Realtime publication (messages only)
-- =============================================================================

-- Add only messages. Do not remove or duplicate existing publication members.
do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

commit;
