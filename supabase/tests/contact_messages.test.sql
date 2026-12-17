-- =============================================================================
-- Contact form: table lock-down, validation and rate limits.
-- Requires 20261231220000_contact_messages.sql.
-- Paste into the SQL editor and run. Always ends with an exception, so NOTHING is saved.
-- Success: ERROR: P0001: ALL CONTACT TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  u uuid := gen_random_uuid();
  tag text := substr(md5(random()::text), 1, 8);
  ok boolean;
  n int;
  i int;
begin
  if to_regprocedure('public.submit_contact_message(text,text,text,text)') is null then
    raise exception 'SETUP: apply 20261231220000_contact_messages.sql first';
  end if;

  -- 1. Browsers have no table privileges at all.
  if has_table_privilege('anon', 'public.contact_messages', 'select')
     or has_table_privilege('anon', 'public.contact_messages', 'insert')
     or has_table_privilege('authenticated', 'public.contact_messages', 'select')
     or has_table_privilege('authenticated', 'public.contact_messages', 'update')
     or has_table_privilege('authenticated', 'public.contact_messages', 'delete') then
    raise exception 'FAIL 1: clients have direct table access';
  end if;
  if not has_function_privilege('anon', 'public.submit_contact_message(text,text,text,text)', 'execute') then
    raise exception 'FAIL 1b: visitors cannot send';
  end if;

  -- 2. Visitor (anon) can send a valid message; it is stored trimmed and lower-cased.
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  perform public.submit_contact_message('  Visitor ', 'V-' || tag || '@Example.com', 'Hello, this is a test message.', 'en');
  reset role;
  select count(*) into n from public.contact_messages
   where email = 'v-' || tag || '@example.com' and name = 'Visitor' and user_id is null and lang = 'en';
  if n <> 1 then raise exception 'FAIL 2: anon message not stored correctly (%)', n; end if;

  -- 3. Validation.
  set local role anon;
  begin perform public.submit_contact_message('', 'a-' || tag || '@x.co', 'long enough message'); ok := false;
  exception when others then ok := sqlerrm = 'contact_invalid_name'; end;
  if not ok then reset role; raise exception 'FAIL 3a: empty name accepted'; end if;
  begin perform public.submit_contact_message('A', 'not-an-email', 'long enough message'); ok := false;
  exception when others then ok := sqlerrm = 'contact_invalid_email'; end;
  if not ok then reset role; raise exception 'FAIL 3b: bad email accepted'; end if;
  begin perform public.submit_contact_message('A', 'b-' || tag || '@x.co', 'short'); ok := false;
  exception when others then ok := sqlerrm = 'contact_invalid_message'; end;
  if not ok then reset role; raise exception 'FAIL 3c: short message accepted'; end if;

  -- 4. Rate limit: 3 per address per hour (one already sent above).
  perform public.submit_contact_message('Visitor', 'v-' || tag || '@example.com', 'second message here');
  perform public.submit_contact_message('Visitor', 'v-' || tag || '@example.com', 'third message here');
  begin perform public.submit_contact_message('Visitor', 'V-' || tag || '@example.com', 'fourth message here'); ok := false;
  exception when others then ok := sqlerrm = 'contact_rate_limited'; end;
  reset role;
  if not ok then raise exception 'FAIL 4: per-address limit not enforced'; end if;

  -- 5. Signed-in account: user_id recorded, 5 per hour across addresses.
  insert into auth.users (id, instance_id, aud, role, email)
  values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cm-' || u || '@test.invalid');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for i in 1..5 loop
    perform public.submit_contact_message('Member', 'm' || i || '-' || tag || '@x.co', 'message from a member');
  end loop;
  begin perform public.submit_contact_message('Member', 'm6-' || tag || '@x.co', 'message from a member'); ok := false;
  exception when others then ok := sqlerrm = 'contact_rate_limited'; end;
  reset role;
  if not ok then raise exception 'FAIL 5: per-account limit not enforced'; end if;
  select count(*) into n from public.contact_messages where user_id = u;
  if n <> 5 then raise exception 'FAIL 5b: expected 5 member messages, got %', n; end if;

  raise exception 'ALL CONTACT TESTS PASSED (rolled back, nothing saved)';
end $$;
