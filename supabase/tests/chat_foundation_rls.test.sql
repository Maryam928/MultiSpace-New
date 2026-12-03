-- =============================================================================
-- MultiSpace · Chat foundation RLS / integrity test
-- -----------------------------------------------------------------------------
-- Requires migration 20261202120000_chat_foundation.sql.
-- Runs in ONE transaction and ALWAYS ends with an exception, so every test
-- user, profile, request, conversation and message is rolled back.
--
-- SAFETY: Run ONLY against a disposable, isolated PostgreSQL test database.
--   NEVER run this file in the live/production Supabase project or in the
--   Supabase SQL Editor when it is connected to the real project.
--   Do not run it through a CLI that is linked to the live project.
--
-- TRANSACTION / EXPECTED RESULT
--   The final intentional RAISE EXCEPTION aborts the test transaction so all
--   fixture data is rolled back. Therefore the success message is displayed
--   as an SQL error by design. A failure message beginning with
--   "CHAT FOUNDATION TESTS FAILED:" indicates an assertion failure.
--
-- SUCCESS MESSAGE: "ALL CHAT FOUNDATION TESTS PASSED (rolled back, nothing saved)".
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
  failures text := '';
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
  if not public.are_contacts(a, b) then
    failures := failures || '[A/B accepted request did not create a contact] ';
  end if;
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
  if v_request <> cr_ac then
    failures := failures || '[duplicate pending request created a second row] ';
  end if;

  -- A reverse-direction request must resolve to the same active pair.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated')::text,
    true
  );
  v_request := public.send_contact_request(a, 'Reverse request');
  if v_request <> cr_ac then
    failures := failures || '[reverse request created a conflicting row] ';
  end if;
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
    failures := failures || '[self contact request RPC accepted] ';
  exception when others then
    if sqlerrm not like '%yourself%' then
      raise;
    end if;
  end;

  begin
    perform public.send_contact_request(b, 'Already contacts');
    failures := failures || '[duplicate accepted contact request accepted] ';
  exception when others then
    if sqlerrm not like '%Already contacts%' then
      raise;
    end if;
  end;

  -- Direct state changes are not granted; RPCs are the only write path.
  begin
    update public.contact_requests
       set status = 'accepted'
     where id = cr_ab;
    failures := failures || '[A updated a contact request directly] ';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.contact_requests where id = cr_ab;
    failures := failures || '[A deleted a contact request directly] ';
  exception when insufficient_privilege then null;
  end;

  execute 'reset role';

  -- Exactly one active A/C request must exist after all duplicate attempts.
  select count(*) into n
  from public.contact_requests
  where status in ('pending', 'accepted')
    and least(from_user, to_user) = least(a, c)
    and greatest(from_user, to_user) = greatest(a, c);
  if n <> 1 then
    failures := failures || format('[A/C has %s active requests, expected 1] ', n);
  end if;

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

  if public.are_contacts(a, c) then
    failures := failures || '[rejected request produced a contact] ';
  end if;

  begin
    perform public.start_direct_conversation(c);
    failures := failures || '[rejected request started a conversation] ';
  exception when others then
    if sqlerrm not like '%contact relationship%' then
      raise;
    end if;
  end;
  select count(*) into n
  from public.conversations
  where least(participant_a, participant_b) = least(a, c)
    and greatest(participant_a, participant_b) = greatest(a, c);
  if n <> 0 then
    failures := failures || '[rejected request left a conversation row] ';
  end if;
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

  if public.are_contacts(a, c) then
    failures := failures || '[canceled accepted request still produced a contact] ';
  end if;

  begin
    perform public.start_direct_conversation(c);
    failures := failures || '[canceled contact started a conversation] ';
  exception when others then
    if sqlerrm not like '%contact relationship%' then
      raise;
    end if;
  end;
  select count(*) into n
  from public.conversations
  where least(participant_a, participant_b) = least(a, c)
    and greatest(participant_a, participant_b) = greatest(a, c);
  if n <> 0 then
    failures := failures || '[removed contact left a conversation row] ';
  end if;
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
  if conv_tmp <> conv_ab then
    failures := failures || '[reverse start_direct_conversation created a new row] ';
  end if;
  conv_bc := public.start_direct_conversation(c);

  -- Authenticated clients cannot bypass start_direct_conversation with a
  -- direct INSERT, even when the pair is already a valid contact pair.
  begin
    insert into public.conversations (participant_a, participant_b, created_by)
    values (least(a, b), greatest(a, b), b);
    failures := failures || '[authenticated direct conversation insert succeeded] ';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- As the migration owner, independently verify the canonical pair unique
  -- index itself (the client assertion above verifies the privilege boundary).
  begin
    insert into public.conversations (participant_a, participant_b, created_by)
    values (least(a, b), greatest(a, b), a);
    failures := failures || '[duplicate conversation insert accepted] ';
  exception when unique_violation then null;
  end;

  select count(*) into n from public.conversations;
  if n <> 2 then
    failures := failures || format('[%s conversations exist, expected 2] ', n);
  end if;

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
  if n <> 0 then
    failures := failures || '[A read B/C private contact request] ';
  end if;

  -- A cannot read the B/C conversation or its messages.
  select count(*) into n from public.conversations where id = conv_bc;
  if n <> 0 then
    failures := failures || '[A read unrelated conversation] ';
  end if;
  select count(*) into n from public.messages where conversation_id = conv_bc;
  if n <> 0 then
    failures := failures || '[A read unrelated messages] ';
  end if;

  -- A cannot create a message as B, or inject into a conversation A is not in.
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, b, 'forged sender');
    failures := failures || '[A inserted a message as B] ';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_bc, a, 'intruder');
    failures := failures || '[A inserted into an unrelated conversation] ';
  exception when insufficient_privilege then null;
  when others then
    if sqlerrm not like '%Sender is not a conversation participant%' then
      raise;
    end if;
  end;

  -- A cannot rewrite ownership or delete messages.
  begin
    update public.messages set sender_id = b where conversation_id = conv_ab;
    failures := failures || '[A updated message ownership] ';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.messages where conversation_id = conv_ab;
    failures := failures || '[A deleted messages directly] ';
  exception when insufficient_privilege then null;
  end;

  -- Direct conversation mutation is not granted either.
  begin
    update public.conversations set participant_a = c where id = conv_ab;
    failures := failures || '[A updated conversation participants] ';
  exception when insufficient_privilege then null;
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

  if v_read_a <= 'epoch'::timestamptz then
    failures := failures || '[A read position was not updated] ';
  end if;
  if v_read_b <> 'epoch'::timestamptz then
    failures := failures || '[A changed B''s read position] ';
  end if;
  if v_read_a2 <> 'epoch'::timestamptz or v_read_b2 <> 'epoch'::timestamptz then
    failures := failures || '[reading A/B marked B/C as read] ';
  end if;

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

  if v_read_b2 <= 'epoch'::timestamptz then
    failures := failures || '[B read position was not updated] ';
  end if;
  if v_read_a2 <> v_read_a then
    failures := failures || '[B changed A''s read position] ';
  end if;

  -- A's successful read position precedes a subsequent insert. The trigger
  -- must assign insert time after taking the conversation lock, even if a
  -- caller supplies a backdated value through a privileged path.
  insert into public.messages (conversation_id, sender_id, body, created_at)
  values (conv_ab, a, 'post-read timestamp regression', 'epoch'::timestamptz);
  select created_at into v_read_a2
  from public.messages
  where conversation_id = conv_ab
    and body = 'post-read timestamp regression';
  if v_read_a2 <= v_read_a then
    failures := failures || '[post-read message timestamp was backdated] ';
  end if;

  -- ── Third user cannot access A/B ───────────────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into n from public.conversations where id = conv_ab;
  if n <> 0 then
    failures := failures || '[C read A/B conversation] ';
  end if;

  select count(*) into n from public.messages where conversation_id = conv_ab;
  if n <> 0 then
    failures := failures || '[C read A/B messages] ';
  end if;

  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, c, 'third user');
    failures := failures || '[C inserted into A/B conversation] ';
  exception when insufficient_privilege then null;
  when others then
    if sqlerrm not like '%Sender is not a conversation participant%' then
      raise;
    end if;
  end;

  -- Removing a contact keeps history readable while blocking sends for both
  -- participants. Reacceptance reuses the old conversation and restores sends.
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  if not public.remove_contact(b) then
    failures := failures || '[A could not remove the accepted contact] ';
  end if;
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, a, 'blocked after removal');
    failures := failures || '[A sent a message after contact removal] ';
  exception when insufficient_privilege then null;
  when others then
    if sqlerrm not like '%active contact relationship%' then raise; end if;
  end;
  -- Simulate a privileged alternate insert path too: the trigger must reject
  -- stale contacts even when RLS is bypassed by the table owner.
  execute 'reset role';
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, a, 'privileged bypass after removal');
    failures := failures || '[privileged insert bypassed contact removal] ';
  exception when others then
    if sqlerrm not like '%active contact relationship%' then raise; end if;
  end;
  select count(*) into n from public.messages where conversation_id = conv_ab;
  if n <> 3 then
    failures := failures || format('[A lost message history after removal: %s rows] ', n);
  end if;
  execute 'reset role';

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', b, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';
  select count(*) into n from public.messages where conversation_id = conv_ab;
  if n <> 3 then
    failures := failures || format('[B lost message history after removal: %s rows] ', n);
  end if;
  begin
    insert into public.messages (conversation_id, sender_id, body)
    values (conv_ab, b, 'blocked after removal');
    failures := failures || '[B sent a message after contact removal] ';
  exception when insufficient_privilege then null;
  when others then
    if sqlerrm not like '%active contact relationship%' then raise; end if;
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
  if conv_tmp <> conv_ab then
    failures := failures || '[reacceptance created a different conversation] ';
  end if;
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
  if n <> 5 then
    failures := failures || format('[reaccepted conversation has %s messages, expected 5] ', n);
  end if;

  select count(*) into n from public.conversations;
  if n <> 2 then
    failures := failures || format('[reacceptance left %s conversations, expected 2] ', n);
  end if;

  -- ── Discovery RPC ──────────────────────────────────────────────────────────
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  select count(*) into n from public.search_users('Bravo User');
  if n <> 1 then
    failures := failures || format('[search found %s exact matches, expected 1] ', n);
  end if;

  select count(*) into n from public.search_users('Alpha User');
  if n <> 0 then
    failures := failures || '[search returned the current user] ';
  end if;

  -- 'Al' exists exactly but is under the 3-character minimum.
  select count(*) into n from public.search_users('Al');
  if n <> 0 then
    failures := failures || '[search accepted a query shorter than 3 characters] ';
  end if;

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
    failures := failures || '[anon read contact_requests] ';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into n from public.conversations;
    failures := failures || '[anon read conversations] ';
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into n from public.messages;
    failures := failures || '[anon read messages] ';
  exception when insufficient_privilege then null;
  end;

  execute 'reset role';

  -- ── Result ────────────────────────────────────────────────────────────────
  if failures <> '' then
    raise exception 'CHAT FOUNDATION TESTS FAILED: %', failures;
  end if;

  raise exception 'ALL CHAT FOUNDATION TESTS PASSED (rolled back, nothing saved)';
end;
$$;
