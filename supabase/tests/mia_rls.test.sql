-- =============================================================================
-- MIA RLS isolation test. Requires 20261129120000_mia_assistant.sql to be applied
-- (or prepended in the same transaction).
-- Everything runs in ONE transaction and always ends with an exception, so nothing is
-- ever saved. Success message: "ALL MIA RLS TESTS PASSED".
-- =============================================================================
do $$
declare
  a  uuid := gen_random_uuid();   -- space owner
  b  uuid := gen_random_uuid();   -- stranger
  m  uuid := gen_random_uuid();   -- member of A's space
  wa uuid := gen_random_uuid();   -- A's space
  wb uuid := gen_random_uuid();   -- B's space
  ca uuid := gen_random_uuid();   -- A's conversation in wa
  cm uuid := gen_random_uuid();   -- M's conversation in wa
  n  int;
  failures text := '';
  cb uuid := gen_random_uuid();   -- B's conversation for constraint tests
begin
  -- ── Fixtures (as the migration owner) ─────────────────────────────────────
  insert into auth.users (id, instance_id, aud, role, email)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mia-a-' || a || '@test.invalid'),
         (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mia-b-' || b || '@test.invalid'),
         (m, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mia-m-' || m || '@test.invalid');

  insert into public.workspaces (id, user_id, name, type) values (wa, a, 'A space', 'study'), (wb, b, 'B space', 'work');
  insert into public.workspace_members (workspace_id, user_id) values (wa, m);

  insert into public.mia_conversations (id, user_id, workspace_id, title) values (ca, a, wa, 'A chat'), (cm, m, wa, 'M chat');
  insert into public.mia_messages (conversation_id, user_id, role, content)
  values (ca, a, 'user', 'hello from A'), (ca, a, 'assistant', 'hi A'), (cm, m, 'user', 'hello from M');

  -- ── As A (owner) ──────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into n from public.mia_conversations;
  if n <> 1 then failures := failures || format('[A sees %s conversations, expected 1] ', n); end if;
  select count(*) into n from public.mia_messages;
  if n <> 2 then failures := failures || format('[A sees %s messages, expected 2] ', n); end if;

  -- A cannot insert (server-only writes)
  begin
    insert into public.mia_messages (conversation_id, user_id, role, content) values (ca, a, 'assistant', 'forged');
    failures := failures || '[A inserted a message] ';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.mia_conversations (user_id, workspace_id) values (a, wa);
    failures := failures || '[A inserted a conversation] ';
  exception when insufficient_privilege then null;
  end;
  -- A can rename own conversation, but not move it to another space
  update public.mia_conversations set title = 'Renamed' where id = ca;
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[A could not rename own conversation] '; end if;
  begin
    update public.mia_conversations set workspace_id = wb where id = ca;
    failures := failures || '[A changed workspace_id] ';
  exception when insufficient_privilege then null;
  end;
  -- A cannot touch M's conversation in the same space
  update public.mia_conversations set title = 'Hacked' where id = cm;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[A renamed M''s conversation] '; end if;
  delete from public.mia_conversations where id = cm;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[A deleted M''s conversation] '; end if;
  execute 'reset role';

  -- ── As B (stranger) ───────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.mia_conversations;
  if n <> 0 then failures := failures || format('[B sees %s conversations] ', n); end if;
  select count(*) into n from public.mia_messages;
  if n <> 0 then failures := failures || format('[B sees %s messages] ', n); end if;
  update public.mia_conversations set title = 'x' where id = ca;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[B renamed A''s conversation] '; end if;
  delete from public.mia_conversations where id = ca;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[B deleted A''s conversation] '; end if;
  execute 'reset role';

  -- ── As M (member of A's space) ────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.mia_conversations;
  if n <> 1 then failures := failures || format('[M sees %s conversations, expected 1 (own)] ', n); end if;
  select count(*) into n from public.mia_messages;
  if n <> 1 then failures := failures || format('[M sees %s messages, expected 1] ', n); end if;
  execute 'reset role';

  -- M removed from the space → loses access to own conversation in it
  delete from public.workspace_members where workspace_id = wa and user_id = m;
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.mia_conversations;
  if n <> 0 then failures := failures || format('[removed M still sees %s conversations] ', n); end if;
  select count(*) into n from public.mia_messages;
  if n <> 0 then failures := failures || format('[removed M still sees %s messages] ', n); end if;
  execute 'reset role';

  -- ── Anonymous ─────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.mia_conversations;
    failures := failures || '[anon could query conversations] ';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- ── Cascades ──────────────────────────────────────────────────────────────
  delete from public.mia_conversations where id = ca;
  select count(*) into n from public.mia_messages where conversation_id = ca;
  if n <> 0 then failures := failures || '[messages not cascaded on conversation delete] '; end if;
  delete from public.workspaces where id = wa;
  select count(*) into n from public.mia_conversations where workspace_id = wa;
  if n <> 0 then failures := failures || '[conversations not cascaded on space delete] '; end if;

  -- ── Constraints ───────────────────────────────────────────────────────────
  insert into public.mia_conversations (id, user_id, workspace_id) values (cb, b, wb);
  begin
    insert into public.mia_messages (conversation_id, user_id, role, content) values (cb, b, 'system', 'x');
    failures := failures || '[role "system" accepted] ';
  exception when check_violation then null;
  end;
  begin
    insert into public.mia_messages (conversation_id, user_id, role, content) values (cb, b, 'user', '');
    failures := failures || '[empty message accepted] ';
  exception when check_violation then null;
  end;

  if failures <> '' then
    raise exception 'MIA RLS TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL MIA RLS TESTS PASSED (rolled back, nothing saved)';
end;
$$;
