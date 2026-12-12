-- =============================================================================
-- MIA "All spaces" mode test. Requires 20261215120000_mia_all_spaces.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL MIA ALL-SPACES TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  a  uuid := gen_random_uuid();   -- owner of the all-spaces chat
  b  uuid := gen_random_uuid();   -- another user
  wa uuid := gen_random_uuid();
  ca uuid := gen_random_uuid();   -- A's all-spaces conversation (workspace_id NULL)
  cs uuid := gen_random_uuid();   -- A's normal space conversation
  n  int;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mia-all-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mia-all-b-' || b || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (wa, a, 'A space', 'study');

  -- 1. A conversation can now have no space (the Edge Function writes it with the service role).
  insert into public.mia_conversations (id, user_id, workspace_id, title) values
    (ca, a, null, 'All spaces chat'),
    (cs, a, wa, 'Space chat');
  insert into public.mia_messages (conversation_id, user_id, role, content) values
    (ca, a, 'user', 'plan my week'),
    (ca, a, 'assistant', 'here is a plan');

  -- 2. As A: sees both conversations and the all-spaces messages; can rename it.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.mia_conversations;
  if n <> 2 then raise exception 'FAIL 2a: A should see 2 conversations, saw %', n; end if;
  select count(*) into n from public.mia_conversations where workspace_id is null;
  if n <> 1 then raise exception 'FAIL 2b: A should see the all-spaces conversation, saw %', n; end if;
  select count(*) into n from public.mia_messages where conversation_id = ca;
  if n <> 2 then raise exception 'FAIL 2c: A should see 2 all-spaces messages, saw %', n; end if;
  update public.mia_conversations set title = 'Renamed' where id = ca;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 2d: A should be able to rename the all-spaces conversation'; end if;

  -- 3. A still cannot create conversations or messages from the browser.
  begin
    insert into public.mia_conversations (user_id, workspace_id) values (a, null);
    raise exception 'FAIL 3a: browser insert of an all-spaces conversation was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.mia_messages (conversation_id, user_id, role, content) values (ca, a, 'assistant', 'forged');
    raise exception 'FAIL 3b: browser insert of a message was allowed';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);

  -- 4. As B: sees nothing of A's, cannot rename or delete it.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.mia_conversations where id in (ca, cs);
  if n <> 0 then raise exception 'FAIL 4a: B saw % of A''s conversations', n; end if;
  select count(*) into n from public.mia_messages where conversation_id = ca;
  if n <> 0 then raise exception 'FAIL 4b: B saw % of A''s messages', n; end if;
  update public.mia_conversations set title = 'Hijacked' where id = ca;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 4c: B renamed A''s conversation'; end if;
  delete from public.mia_conversations where id = ca;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 4d: B deleted A''s conversation'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);

  -- 5. Not signed in: nothing.
  execute 'set local role anon';
  begin
    select count(*) into n from public.mia_conversations;
    if n <> 0 then raise exception 'FAIL 5: anon saw % conversations', n; end if;
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- 6. As A: deleting the all-spaces conversation removes its messages.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.mia_conversations where id = ca;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 6a: A could not delete the all-spaces conversation'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  select count(*) into n from public.mia_messages where conversation_id = ca;
  if n <> 0 then raise exception 'FAIL 6b: % messages left after delete', n; end if;

  raise exception 'ALL MIA ALL-SPACES TESTS PASSED (rolled back, nothing saved)';
end
$$;
