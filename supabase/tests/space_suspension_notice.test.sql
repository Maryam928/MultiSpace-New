-- =============================================================================
-- Members are told when a Space is suspended or resumed.
-- Requires 20261231150000_space_suspension_freeze.sql and
--          20261231160000_space_suspension_notice.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- Always ends with an exception, so NOTHING is saved.
-- Success: ERROR: P0001: ALL SUSPENSION NOTICE TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- editor
  c uuid := gen_random_uuid();   -- viewer
  x uuid := gen_random_uuid();   -- not a member
  ws uuid := gen_random_uuid();
  n int;
  meta jsonb;
begin
  if to_regprocedure('public.notify_workspace_suspension()') is null then
    raise exception 'SETUP: apply 20261231160000_space_suspension_notice.sql first';
  end if;
  insert into auth.users (id, instance_id, aud, role, email) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sn-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sn-b-' || b || '@test.invalid'),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sn-c-' || c || '@test.invalid'),
    (x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sn-x-' || x || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Notice test', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, b, 'editor', a), (ws, c, 'viewer', a);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_space_suspended(ws, true);
  execute 'reset role';

  -- N1 both members get exactly one "suspended" notice; owner and outsider get none
  select count(*) into n from public.app_notifications
   where workspace_id = ws and source_metadata ->> 'kind' = 'space_suspended' and user_id in (b, c);
  if n <> 2 then raise exception 'FAIL N1: expected 2 member notices, got %', n; end if;
  select count(*) into n from public.app_notifications where workspace_id = ws and user_id in (a, x);
  if n <> 0 then raise exception 'FAIL N2: owner or outsider was notified (%)', n; end if;
  select source_metadata into meta from public.app_notifications where workspace_id = ws and user_id = b limit 1;
  if meta ->> 'space_name' <> 'Notice test' or meta ->> 'suspended_at' is null then
    raise exception 'FAIL N3: notice details missing: %', meta; end if;

  -- N4 each member reads only their own notice
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.app_notifications where workspace_id = ws;
  if n <> 1 then raise exception 'FAIL N4: editor should see only their own notice, saw %', n; end if;
  execute 'reset role';

  -- N5 resume notifies again with the other kind
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_space_suspended(ws, false);
  -- N6 setting the same value again does not notify
  perform public.set_space_suspended(ws, false);
  execute 'reset role';
  select count(*) into n from public.app_notifications
   where workspace_id = ws and source_metadata ->> 'kind' = 'space_resumed';
  if n <> 2 then raise exception 'FAIL N5/N6: expected 2 resume notices, got %', n; end if;

  raise exception 'ALL SUSPENSION NOTICE TESTS PASSED (rolled back, nothing saved)';
end;
$$;
