-- =============================================================================
-- Direct Space invitation and chat share-event authorization tests
-- =============================================================================
-- SAFETY: Run ONLY on a disposable, isolated PostgreSQL/Supabase test database.
-- NEVER run this file against the live/production Supabase project or in a SQL
-- Editor connected to the real project. Never use a CLI linked to production.
--
-- Requires migrations through 20261204120000_direct_space_sharing.sql.
-- Run the entire file as the isolated test database owner (normally postgres).
-- Fixtures are created in one DO statement. Its final intentional RAISE EXCEPTION
-- rolls the statement back; the success message therefore appears as an SQL
-- error by design. A message beginning "DIRECT SPACE SHARING TESTS FAILED:" is
-- an assertion failure.
--
-- MANUAL TWO-SESSION DUPLICATE CHECK (isolated DB only; not run by this file):
--   Use an accepted contact A/B, an existing A/B conversation, and an A-owned
--   workspace. Both sessions authenticate as A and call
--   invite_contact_to_workspace(conversation_id, workspace_id, B, 'viewer')
--   concurrently. One should return invited; the other already_pending. After
--   both commit, exactly one pending invite and one event should exist. The
--   contact_requests row lock serializes the pair; the unique index is the
--   database backstop. Also test remove_contact racing the RPC: whichever
--   acquires the accepted contact row first determines whether sharing commits
--   before removal or is rejected after removal.
-- =============================================================================

do $$
declare
  a uuid := gen_random_uuid(); -- owner and conversation participant
  b uuid := gen_random_uuid(); -- accepted contact
  c uuid := gen_random_uuid(); -- another accepted contact
  d uuid := gen_random_uuid(); -- non-owner, accepted contact of B
  e uuid := gen_random_uuid(); -- unrelated recipient / email invitee
  f uuid := gen_random_uuid(); -- account created after an email invite
  missing_user uuid := gen_random_uuid();
  ws uuid;
  ws_member uuid;
  conv_ab uuid;
  conv_ac uuid;
  conv_db uuid;
  invite_b uuid;
  invite_c uuid;
  invite_f uuid;
  invite_declined uuid;
  event_b uuid;
  event_c uuid;
  event_declined uuid;
  event_id uuid;
  result jsonb;
  invite_list jsonb;
  n integer;
  affected integer;
  v_status text;
  v_error text;
  v_missing_error text;
  v_public_execute boolean;
  failures text := '';
begin
  -- Inspect direct RPC ACL and effective role access.
  select exists (
    select 1
      from pg_catalog.pg_proc p
      cross join lateral pg_catalog.aclexplode(
        coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) acl
     where p.oid = 'public.invite_contact_to_workspace(uuid,uuid,uuid,text)'::regprocedure
       and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
  ) into v_public_execute;
  if v_public_execute then failures := failures || '[PUBLIC can execute direct invite RPC] '; end if;
  if pg_catalog.has_function_privilege('anon', 'public.invite_contact_to_workspace(uuid,uuid,uuid,text)', 'EXECUTE') then
    failures := failures || '[anon can execute direct invite RPC] ';
  end if;
  if not pg_catalog.has_function_privilege('authenticated', 'public.invite_contact_to_workspace(uuid,uuid,uuid,text)', 'EXECUTE') then
    failures := failures || '[authenticated cannot execute direct invite RPC] ';
  end if;

  insert into auth.users (id, instance_id, aud, role, email)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'share-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'share-b-' || b || '@test.invalid'),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'share-c-' || c || '@test.invalid'),
    (d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'share-d-' || d || '@test.invalid'),
    (e, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'share-e-' || e || '@test.invalid');

  insert into public.profiles (id, display_name)
  values (a, 'Share Owner'), (b, 'Contact Bravo'), (c, 'Contact Charlie'),
         (d, 'Nonowner Delta'), (e, 'Invitee Echo')
  on conflict (id) do update set display_name = excluded.display_name;

  insert into public.workspaces (user_id, name) values (a, 'Direct Share Space') returning id into ws;
  insert into public.workspaces (user_id, name) values (a, 'Existing Member Space') returning id into ws_member;
  insert into public.workspace_members (workspace_id, user_id, role, invited_by)
  values (ws_member, b, 'viewer', a);

  -- Include an accepted relationship in reverse direction to validate unordered pairs.
  insert into public.contact_requests (from_user, to_user, status)
  values (b, a, 'accepted'), (a, c, 'accepted'), (d, b, 'accepted');

  insert into public.conversations (participant_a, participant_b, created_by)
  values (least(a, b), greatest(a, b), a) returning id into conv_ab;
  insert into public.conversations (participant_a, participant_b, created_by)
  values (least(a, c), greatest(a, c), a) returning id into conv_ac;
  insert into public.conversations (participant_a, participant_b, created_by)
  values (least(d, b), greatest(d, b), d) returning id into conv_db;

  -- Owner can invite an accepted contact. Direct target email is not stored or returned.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  result := public.invite_contact_to_workspace(conv_ab, ws, b, 'editor');
  if result->>'status' <> 'invited' or result ? 'email' then
    failures := failures || '[owner direct invite failed or returned an email] ';
  end if;
  invite_b := (result->>'invite_id')::uuid;
  event_b := (result->>'event_id')::uuid;
  if result->>'role' <> 'editor' then failures := failures || '[direct invite role was not preserved] '; end if;

  execute 'reset role';
  select count(*) into n from public.workspace_invites
   where id = invite_b and recipient_user_id = b and email is null and status = 'pending';
  if n <> 1 then failures := failures || '[direct invite did not target the user ID without email] '; end if;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  result := public.invite_contact_to_workspace(conv_ab, ws, b, 'viewer');
  if result->>'status' <> 'already_pending'
     or result->>'invite_id' <> invite_b::text
     or result->>'event_id' <> event_b::text then
    failures := failures || '[duplicate direct invite was not idempotent] ';
  end if;
  execute 'reset role';
  select count(*) into n from public.workspace_invites
   where workspace_id = ws and recipient_user_id = b and status = 'pending';
  if n <> 1 then failures := failures || '[duplicate pending direct invitations exist] '; end if;
  select count(*) into n from public.conversation_space_shares where invite_id = invite_b;
  if n <> 1 then failures := failures || '[duplicate share events exist] '; end if;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- Existing accepted member is an explicit non-error outcome.
  result := public.invite_contact_to_workspace(conv_ab, ws_member, b, 'viewer');
  if result->>'status' <> 'already_member' then failures := failures || '[existing member outcome was not returned] '; end if;

  -- A non-owner cannot share a Space, even when the target is their accepted contact.
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', d, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.invite_contact_to_workspace(conv_db, ws, b, 'viewer');
    failures := failures || '[non-owner shared another user Space] ';
  exception when sqlstate '42501' then null;
    when others then raise;
  end;
  execute 'reset role';

  -- An unrelated/non-contact user is rejected and not enumerated through a different result.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.invite_contact_to_workspace(conv_ab, ws, e, 'viewer');
    failures := failures || '[non-contact recipient was accepted] ';
  exception when sqlstate '42501' then
    get stacked diagnostics v_error = message_text;
    when others then raise;
  end;
  begin
    perform public.invite_contact_to_workspace(conv_ab, ws, missing_user, 'viewer');
    failures := failures || '[nonexistent recipient was accepted] ';
  exception when sqlstate '42501' then
    get stacked diagnostics v_missing_error = message_text;
    when others then raise;
  end;
  if v_error is distinct from v_missing_error then
    failures := failures || '[non-contact and nonexistent recipients were distinguishable] ';
  end if;
  begin
    perform public.invite_contact_to_workspace(conv_ab, ws, b, 'owner');
    failures := failures || '[unsupported role was accepted] ';
  exception when sqlstate '22023' then null;
    when others then raise;
  end;

  -- The recipient sees the direct invitation without an email and accepts it
  -- through the existing invitation RPC; membership remains the access grant.
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  invite_list := public.list_my_invites();
  if pg_catalog.jsonb_array_length(invite_list) <> 1
     or invite_list->0->>'id' <> invite_b::text
     or invite_list->0->'email' <> 'null'::jsonb then
    failures := failures || '[direct invitation listing exposed email or omitted the invitation] ';
  end if;
  select count(*) into n from public.workspaces where id = ws;
  if n <> 0 then failures := failures || '[pending invite exposed workspace before membership] '; end if;
  select count(*) into n from public.conversation_space_shares where id = event_b;
  if n <> 1 then failures := failures || '[conversation participant could not read event before membership] '; end if;
  perform public.respond_to_invite(invite_b, true);
  select count(*) into n from public.workspace_members
   where workspace_id = ws and user_id = b and role = 'editor';
  if n <> 1 then failures := failures || '[acceptance did not grant the invited role] '; end if;
  select count(*) into n from public.workspaces where id = ws;
  if n <> 1 then failures := failures || '[accepted member could not access the Space] '; end if;
  select invite_status into v_status from public.conversation_space_shares where id = event_b;
  if v_status <> 'accepted' then failures := failures || '[share event did not reflect acceptance] '; end if;
  execute 'reset role';

  -- After acceptance, retry returns already_member and creates no extra event.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  result := public.invite_contact_to_workspace(conv_ab, ws, b, 'viewer');
  if result->>'status' <> 'already_member' then failures := failures || '[accepted member was invited again] '; end if;

  -- Invitation cancellation/revocation updates the durable event state.
  result := public.invite_contact_to_workspace(conv_ac, ws, c, 'viewer');
  invite_c := (result->>'invite_id')::uuid;
  event_c := (result->>'event_id')::uuid;
  perform public.revoke_invite(invite_c);
  select invite_status into v_status from public.conversation_space_shares where id = event_c;
  if v_status <> 'revoked' then failures := failures || '[revocation did not update share event] '; end if;

  result := public.invite_contact_to_workspace(conv_ac, ws, c, 'viewer');
  invite_declined := (result->>'invite_id')::uuid;
  event_declined := (result->>'event_id')::uuid;
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.respond_to_invite(invite_declined, false);
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select invite_status into v_status from public.conversation_space_shares where id = event_declined;
  if v_status <> 'declined' then failures := failures || '[decline did not update share event] '; end if;
  execute 'reset role';

  -- A legacy-style email invitation created before its recipient has an
  -- account remains email-targeted and can be accepted after signup.
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  result := public.invite_to_workspace(ws, array['share-f-' || f || '@test.invalid'], 'viewer');
  if result->0->>'status' <> 'invited' then failures := failures || '[email invite RPC regression] '; end if;
  execute 'reset role';
  select id into invite_f from public.workspace_invites
   where workspace_id = ws and email = 'share-f-' || f || '@test.invalid'
     and recipient_user_id is null and status = 'pending';
  if invite_f is null then failures := failures || '[legacy email invitation was not retained] '; end if;
  insert into auth.users (id, instance_id, aud, role, email)
  values (f, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'share-f-' || f || '@test.invalid');
  insert into public.profiles (id, display_name)
  values (f, 'Later Signup Foxtrot')
  on conflict (id) do update set display_name = excluded.display_name;

  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', f, 'role', 'authenticated', 'email', 'share-f-' || f || '@test.invalid')::text,
    true
  );
  execute 'set local role authenticated';
  invite_list := public.list_my_invites();
  if pg_catalog.jsonb_array_length(invite_list) <> 1 or invite_list->0->>'id' <> invite_f::text then
    failures := failures || '[email invite listing regression] ';
  end if;
  perform public.respond_to_invite(invite_f, true);
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = f and role = 'viewer';
  if n <> 1 then failures := failures || '[email invite acceptance regression] '; end if;

  -- Only the two chat participants can read the event. E remains a non-member
  -- and is not a participant in A/B's conversation; F accepted the email invite.
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', e, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.conversation_space_shares where id = event_b;
  if n <> 0 then failures := failures || '[unrelated user read a conversation share event] '; end if;

  -- Even a conversation participant may read, but cannot write, share events.
  execute 'reset role';
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.conversation_space_shares (
      conversation_id, workspace_id, invite_id, shared_by,
      recipient_user_id, workspace_name, role
    ) values (conv_ab, ws, invite_b, e, e, 'forged', 'viewer');
    failures := failures || '[authenticated client inserted a share event] ';
  exception when insufficient_privilege then null;
    when others then raise;
  end;
  begin
    update public.conversation_space_shares
       set workspace_name = 'forged'
     where id = event_b;
    get diagnostics affected = row_count;
    if affected > 0 then failures := failures || '[authenticated client updated a share event] '; end if;
  exception when insufficient_privilege then null;
    when others then raise;
  end;
  begin
    delete from public.conversation_space_shares where id = event_b;
    get diagnostics affected = row_count;
    if affected > 0 then failures := failures || '[authenticated client deleted a share event] '; end if;
  exception when insufficient_privilege then null;
    when others then raise;
  end;
  select count(*) into n from public.conversation_space_shares where id = event_b;
  if n <> 1 then failures := failures || '[conversation participant could not read share event] '; end if;
  execute 'reset role';

  if failures <> '' then raise exception 'DIRECT SPACE SHARING TESTS FAILED: %', failures; end if;
  raise exception 'DIRECT SPACE SHARING TESTS PASSED (fixtures rolled back)';
end;
$$;
