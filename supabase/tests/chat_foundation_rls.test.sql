-- =============================================================================
-- MultiSpace · Chat foundation RLS / integrity test
-- -----------------------------------------------------------------------------
-- Requires migration 20261202120000_chat_foundation.sql.
-- Runs in ONE transaction; pgTAP reports assertions and rollback removes fixtures.
--
-- SAFETY: Run ONLY against a disposable, isolated PostgreSQL test database.
--   NEVER run this file in the live/production Supabase project or in the
--   Supabase SQL Editor when it is connected to the real project.
--   Do not run it through a CLI that is linked to the live project.
--
-- TRANSACTION / EXPECTED RESULT
--   pgTAP reports each assertion; the final ROLLBACK removes all fixtures.
--
-- TWO-SESSION CONCURRENCY CHECK (manual, isolated database only)
--   Prepare two fresh test user pairs with accepted contact_requests and no
--   conversations. Use A as the caller in both sessions. For each statement
--   below, set the JWT claim before SET LOCAL ROLE authenticated:
--     select set_config('request.jwt.claims', '{"sub":"<A>","role":"authenticated"}', true);
--     set local role authenticated;
--
--   Order 1, creation acquires the contact lock first:
--     Session 1: begin; set JWT/role; select public.start_direct_conversation('<B>'::uuid);
--               Keep this transaction open.
--     Session 2: begin; set JWT/role; select public.remove_contact('<B>'::uuid);
--               This call should wait on the accepted contact_requests row.
--     Session 1: commit.
--     Session 2: the removal should return true; then commit.
--     Verify as the test database owner: one conversation exists and the
--     contact request is canceled. Creation serialized before removal.
--
--   Order 2, removal completes first (use the second fresh pair):
--     Session 1: begin; set JWT/role; select public.remove_contact('<B>'::uuid);
--               Commit after it returns true.
--     Session 2: begin; set JWT/role; call public.start_direct_conversation('<B>'::uuid).
--               It must raise "A contact relationship is required"; rollback.
--     Verify as the test database owner: zero conversations exist for the pair
--     and its accepted request is canceled. Do not run against a linked/live DB.
-- =============================================================================

begin;
select plan(50);
create temporary table chat_foundation_assertions (ordinal int not null, passed boolean not null, description text not null) on commit drop;
grant select, insert on chat_foundation_assertions to authenticated, anon;

do $$
declare
  a  uuid := gen_random_uuid();   -- first user
  b  uuid := gen_random_uuid();   -- second user
  c  uuid := gen_random_uuid();   -- third user

  cr_ab  uuid;
  cr_bc  uuid;
  cr_ac  uuid;
  cr_ac2 uuid;
  cr_ab2 uuid;

  conv_ab uuid;
  conv_bc uuid;
  conv_tmp uuid;

  v_request uuid;
  v_read_a  timestamptz;
  v_read_b  timestamptz;
  v_read_a2 timestamptz;
  v_read_b2 timestamptz;
  a_is_pa   boolean;
  n int;
begin
  -- ── Fixtures (as the migration owner) ─────────────────────────────────────
  insert into auth.users (id, instance_id, aud, role, email)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'chat-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'chat-b-' || b || '@test.invalid'),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
     'chat-c-' || c || '@test.invalid');

  -- The signup trigger may already have created profile rows. Upsert only the
  -- public fields used by the discovery RPC.
  insert into public.profiles (id, display_name)
  values
    (a, 'Alpha User'),
    (b, 'Bravo User'),
    (c, 'Al')
  on conflict (id) do update
    set display_name = excluded.display_name;

  -- ── A and B become contacts ────────────────────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  cr_ab := public.send_contact_request(b, 'Hello from A');
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  perform public.respond_contact_request(cr_ab, true);
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (not public.are_contacts(a, b)), 'A and B become contacts after acceptance'
  from pg_temp.chat_foundation_assertions;
  execute 'reset role';

  -- ── B and C become contacts (A is not a party) ─────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  cr_bc := public.send_contact_request(c, 'Hello from B');
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  perform public.respond_contact_request(cr_bc, true);
  execute 'reset role';

  -- ── Pending request, duplicate prevention, self / conflicting checks ────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  cr_ac := public.send_contact_request(c, 'First request');
  v_request := public.send_contact_request(c, 'Duplicate request');
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_request <> cr_ac), 'duplicate pending requests reuse the same row'
  from pg_temp.chat_foundation_assertions;

  -- A reverse-direction request must resolve to the same active pair.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated')::text,
    true
  );
  v_request := public.send_contact_request(a, 'Reverse request');
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_request <> cr_ac), 'reverse-direction request reuses the pending row'
  from pg_temp.chat_foundation_assertions;
  execute 'reset role';

  -- Back to A for the self-request and already-contacts checks.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  begin
    perform public.send_contact_request(a, 'Self');
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'self request was not rejected'
    from pg_temp.chat_foundation_assertions;
  exception when others then
    if sqlerrm not like '%yourself%' then
      raise;
    end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'self contact request is rejected'
      from pg_temp.chat_foundation_assertions;
  end;

  begin
    perform public.send_contact_request(b, 'Already contacts');
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'request to an existing contact was not rejected'
    from pg_temp.chat_foundation_assertions;
  exception when others then
    if sqlerrm not like '%Already contacts%' then
      raise;
    end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'request to an existing contact is rejected'
      from pg_temp.chat_foundation_assertions;
  end;

  -- Direct state changes are not granted; RPCs are the only write path.
  begin
    update public.contact_requests
       set status = 'accepted'
     where id = cr_ab;
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A cannot update contact request state directly'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'A cannot update contact request state directly'
    from pg_temp.chat_foundation_assertions;
  end;

  begin
    delete from public.contact_requests where id = cr_ab;
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A cannot delete a contact request directly'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'A cannot delete a contact request directly'
    from pg_temp.chat_foundation_assertions;
  end;

  execute 'reset role';

  -- Exactly one active A/C request must exist after all duplicate attempts.
  select count(*) into n
  from public.contact_requests
  where status in ('pending', 'accepted')
    and least(from_user, to_user) = least(a, c)
    and greatest(from_user, to_user) = greatest(a, c);
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 1), 'exactly one active A/C request exists'
  from pg_temp.chat_foundation_assertions;

  -- ── Rejected request cannot establish contact ──────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  perform public.respond_contact_request(cr_ac, false);
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (public.are_contacts(a, c)), 'rejected request does not create a contact'
  from pg_temp.chat_foundation_assertions;

  begin
    perform public.start_direct_conversation(c);
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'rejected request started a conversation'
    from pg_temp.chat_foundation_assertions;
  exception when others then
    if sqlerrm not like '%contact relationship%' then
      raise;
    end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'rejected request cannot start a conversation'
      from pg_temp.chat_foundation_assertions;
  end;
  select count(*) into n
  from public.conversations
  where least(participant_a, participant_b) = least(a, c)
    and greatest(participant_a, participant_b) = greatest(a, c);
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'rejected request leaves no conversation'
  from pg_temp.chat_foundation_assertions;
  execute 'reset role';

  -- ── Canceled accepted request cannot establish contact ─────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  cr_ac2 := public.send_contact_request(c, 'Second request');
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  perform public.respond_contact_request(cr_ac2, true);
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  perform public.cancel_contact_request(cr_ac2);

  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (public.are_contacts(a, c)), 'canceled request removes the contact'
  from pg_temp.chat_foundation_assertions;

  begin
    perform public.start_direct_conversation(c);
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'canceled contact started a conversation'
    from pg_temp.chat_foundation_assertions;
  exception when others then
    if sqlerrm not like '%contact relationship%' then
      raise;
    end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'canceled request cannot start a conversation'
      from pg_temp.chat_foundation_assertions;
  end;
  select count(*) into n
  from public.conversations
  where least(participant_a, participant_b) = least(a, c)
    and greatest(participant_a, participant_b) = greatest(a, c);
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'canceled contact leaves no conversation'
  from pg_temp.chat_foundation_assertions;
  execute 'reset role';

  -- ── Conversations and duplicate prevention ─────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  conv_ab := public.start_direct_conversation(b);
  execute 'reset role';

  -- Participant order is canonicalised with least()/greatest(), so A is not
  -- guaranteed to be participant_a. Remember which column belongs to A.
  select (participant_a = a) into a_is_pa
  from public.conversations
  where id = conv_ab;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  conv_tmp := public.start_direct_conversation(a);
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (conv_tmp <> conv_ab), 'reverse start reuses the existing conversation'
  from pg_temp.chat_foundation_assertions;
  conv_bc := public.start_direct_conversation(c);

  -- Authenticated clients cannot bypass start_direct_conversation with a
  -- direct INSERT, even when the pair is already a valid contact pair.
  begin
    insert into public.conversations (participant_a, participant_b, created_by)
    values (least(a, b), greatest(a, b), b);
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'authenticated direct conversation insert succeeded'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'authenticated direct conversation insert succeeded'
    from pg_temp.chat_foundation_assertions;
  end;
  execute 'reset role';

  -- As the migration owner, independently verify the canonical pair unique
  -- index itself (the client assertion above verifies the privilege boundary).
  begin
    insert into public.conversations (participant_a, participant_b, created_by)
    values (least(a, b), greatest(a, b), a);
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'duplicate conversation insert was accepted'
    from pg_temp.chat_foundation_assertions;
  exception when unique_violation then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'duplicate conversation insert was accepted'
    from pg_temp.chat_foundation_assertions;
  end;

  select count(*) into n from public.conversations x where x.participant_a in (a, b, c) or x.participant_b in (a, b, c);
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 2), 'exactly two conversations exist'
  from pg_temp.chat_foundation_assertions;

  -- ── Messages and read state ────────────────────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  insert into public.messages (conversation_id, sender_id, body)
  values (conv_ab, a, 'hello from A');
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  insert into public.messages (conversation_id, sender_id, body)
  values (conv_ab, b, 'hello from B');
  insert into public.messages (conversation_id, sender_id, body)
  values (conv_bc, b, 'hello B/C');
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  -- A cannot read B/C's private request.
  select count(*) into n from public.contact_requests where id = cr_bc;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'A cannot read B/C private contact request'
  from pg_temp.chat_foundation_assertions;

  -- A cannot read the B/C conversation or its messages.
  select count(*) into n from public.conversations where id = conv_bc;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'A cannot read unrelated conversation'
  from pg_temp.chat_foundation_assertions;
  select count(*) into n from public.messages where conversation_id = conv_bc;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'A cannot read unrelated messages'
  from pg_temp.chat_foundation_assertions;

  -- A cannot create a message as B, or inject into a conversation A is not in.
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, b, 'forged sender');
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A cannot insert a message as B'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'A cannot insert a message as B'
    from pg_temp.chat_foundation_assertions;
  end;

  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_bc, a, 'intruder');
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A inserted into an unrelated conversation'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'A cannot insert into unrelated conversation'
      from pg_temp.chat_foundation_assertions;
  when others then
    if sqlerrm not like '%Sender is not a conversation participant%' then
      raise;
    end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'A cannot insert into unrelated conversation'
      from pg_temp.chat_foundation_assertions;
  end;

  -- A cannot rewrite ownership or delete messages.
  begin
    update public.messages set sender_id = b where conversation_id = conv_ab;
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A cannot update message ownership'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'A cannot update message ownership'
    from pg_temp.chat_foundation_assertions;
  end;

  begin
    delete from public.messages where conversation_id = conv_ab;
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A cannot delete messages directly'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'A cannot delete messages directly'
    from pg_temp.chat_foundation_assertions;
  end;

  -- Direct conversation mutation is not granted either.
  begin
    update public.conversations set participant_a = c where id = conv_ab;
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A cannot update conversation participants directly'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'A cannot update conversation participants directly'
    from pg_temp.chat_foundation_assertions;
  end;

  -- A marks only A/B read. B's read position and B/C must stay untouched.
  perform public.mark_conversation_read(conv_ab);
  execute 'reset role';

  select
    case when a_is_pa then participant_a_last_read_at else participant_b_last_read_at end,
    case when a_is_pa then participant_b_last_read_at else participant_a_last_read_at end
    into v_read_a, v_read_b
  from public.conversations
  where id = conv_ab;

  select participant_a_last_read_at, participant_b_last_read_at
    into v_read_a2, v_read_b2
  from public.conversations
  where id = conv_bc;

  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_read_a <= 'epoch'::timestamptz), 'A read position is updated'
  from pg_temp.chat_foundation_assertions;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_read_b <> 'epoch'::timestamptz), 'A changed B''s read position'
  from pg_temp.chat_foundation_assertions;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_read_a2 <> 'epoch'::timestamptz or v_read_b2 <> 'epoch'::timestamptz), 'reading A/B leaves B/C unread'
  from pg_temp.chat_foundation_assertions;

  -- B marks A/B read. A's position must remain unchanged.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  perform public.mark_conversation_read(conv_ab);
  execute 'reset role';

  select
    case when a_is_pa then participant_a_last_read_at else participant_b_last_read_at end,
    case when a_is_pa then participant_b_last_read_at else participant_a_last_read_at end
    into v_read_a2, v_read_b2
  from public.conversations
  where id = conv_ab;

  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_read_b2 <= 'epoch'::timestamptz), 'B read position is updated'
  from pg_temp.chat_foundation_assertions;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_read_a2 <> v_read_a), 'B changed A''s read position'
  from pg_temp.chat_foundation_assertions;

  -- A's successful read position precedes a subsequent insert. The trigger
  -- must assign insert time after taking the conversation lock, even if a
  -- caller supplies a backdated value through a privileged path.
  insert into public.messages (conversation_id, sender_id, body, created_at)
  values (conv_ab, a, 'post-read timestamp regression', 'epoch'::timestamptz);
  select created_at into v_read_a2
  from public.messages
  where conversation_id = conv_ab
    and body = 'post-read timestamp regression';
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (v_read_a2 <= v_read_a), 'post-read message timestamp is newer than A read position'
  from pg_temp.chat_foundation_assertions;

  -- ── Third user cannot access A/B ───────────────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into n from public.conversations where id = conv_ab;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'C cannot read A/B conversation'
  from pg_temp.chat_foundation_assertions;

  select count(*) into n from public.messages where conversation_id = conv_ab;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'C cannot read A/B messages'
  from pg_temp.chat_foundation_assertions;

  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, c, 'third user');
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'C inserted into A/B conversation'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'C cannot insert into A/B conversation'
      from pg_temp.chat_foundation_assertions;
  when others then
    if sqlerrm not like '%Sender is not a conversation participant%' then
      raise;
    end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'C cannot insert into A/B conversation'
      from pg_temp.chat_foundation_assertions;
  end;

  -- Removing a contact keeps history readable while blocking sends for both
  -- participants. Reacceptance reuses the old conversation and restores sends.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (not public.remove_contact(b)), 'A can remove the accepted contact'
  from pg_temp.chat_foundation_assertions;
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, a, 'blocked after removal');
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'A sent a message after contact removal'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'A cannot send after contact removal'
      from pg_temp.chat_foundation_assertions;
  when others then
    if sqlerrm not like '%active contact relationship%' then raise; end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'A cannot send after contact removal'
      from pg_temp.chat_foundation_assertions;
  end;
  -- Simulate a privileged alternate insert path too: the trigger must reject
  -- stale contacts even when RLS is bypassed by the table owner.
  execute 'reset role';
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, a, 'privileged bypass after removal');
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'privileged insert bypassed contact removal'
    from pg_temp.chat_foundation_assertions;
  exception when others then
    if sqlerrm not like '%active contact relationship%' then raise; end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'trigger blocks privileged send after contact removal'
      from pg_temp.chat_foundation_assertions;
  end;
  select count(*) into n from public.messages where conversation_id = conv_ab;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 3), 'A retains all 3 messages after contact removal'
  from pg_temp.chat_foundation_assertions;
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  select count(*) into n from public.messages where conversation_id = conv_ab;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 3), 'B retains all 3 messages after contact removal'
  from pg_temp.chat_foundation_assertions;
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, b, 'blocked after removal');
        insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'B sent a message after contact removal'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'B cannot send after contact removal'
      from pg_temp.chat_foundation_assertions;
  when others then
    if sqlerrm not like '%active contact relationship%' then raise; end if;
            insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
      select coalesce(max(ordinal), 0) + 1, true, 'B cannot send after contact removal'
      from pg_temp.chat_foundation_assertions;
  end;
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  cr_ab2 := public.send_contact_request(b, 'Reconnect');
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  perform public.respond_contact_request(cr_ab2, true);
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  conv_tmp := public.start_direct_conversation(b);
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (conv_tmp <> conv_ab), 'reacceptance reuses the original conversation'
  from pg_temp.chat_foundation_assertions;
  insert into public.messages (conversation_id, sender_id, body)
  values (conv_ab, a, 'allowed after reacceptance');
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  insert into public.messages (conversation_id, sender_id, body)
  values (conv_ab, b, 'allowed after reacceptance from B');
  execute 'reset role';

  select count(*) into n from public.messages where conversation_id = conv_ab;
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 5), 'reaccepted conversation has five messages'
  from pg_temp.chat_foundation_assertions;

  select count(*) into n from public.conversations x where x.participant_a in (a, b, c) or x.participant_b in (a, b, c);
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 2), 'reacceptance leaves two conversations'
  from pg_temp.chat_foundation_assertions;

  -- ── Discovery RPC ──────────────────────────────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into n from public.search_users('Bravo User');
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 1), 'search finds one exact match'
  from pg_temp.chat_foundation_assertions;

  select count(*) into n from public.search_users('Alpha User');
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'search excludes the current user'
  from pg_temp.chat_foundation_assertions;

  -- 'Al' exists exactly but is under the 3-character minimum.
  select count(*) into n from public.search_users('Al');
  insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
  select coalesce(max(ordinal), 0) + 1, not (n <> 0), 'search rejects a query shorter than three characters'
  from pg_temp.chat_foundation_assertions;

  execute 'reset role';

  -- ── Anonymous denial ──────────────────────────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('role', 'anon')::text,
    true
  );
  execute 'set local role anon';

  begin
    select count(*) into n from public.contact_requests;
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'anonymous users cannot read contact_requests'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'anonymous users cannot read contact_requests'
    from pg_temp.chat_foundation_assertions;
  end;

  begin
    select count(*) into n from public.conversations x where x.participant_a in (a, b, c) or x.participant_b in (a, b, c);
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'anonymous users cannot read conversations'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'anonymous users cannot read conversations'
    from pg_temp.chat_foundation_assertions;
  end;

  begin
    select count(*) into n from public.messages;
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, false, 'anonymous users cannot read messages'
    from pg_temp.chat_foundation_assertions;
  exception when insufficient_privilege then
    insert into pg_temp.chat_foundation_assertions (ordinal, passed, description)
    select coalesce(max(ordinal), 0) + 1, true, 'anonymous users cannot read messages'
    from pg_temp.chat_foundation_assertions;
  end;

  execute 'reset role';

end;
$$;

select ok(passed, description) from pg_temp.chat_foundation_assertions order by ordinal;
select * from finish();
rollback;
