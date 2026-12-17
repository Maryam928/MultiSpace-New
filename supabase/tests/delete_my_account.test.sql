-- =============================================================================
-- Self-service account deletion.
-- Requires 20261231210000_delete_my_account.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- Always ends with an exception, so NOTHING is saved.
-- Success: ERROR: P0001: ALL DELETE ACCOUNT TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid();   -- deletes their account; owns ws_a (suspended), member of ws_b
  b uuid := gen_random_uuid();   -- owns ws_b (suspended), editor in ws_a
  ws_a uuid := gen_random_uuid();
  ws_b uuid := gen_random_uuid();
  t_a uuid := gen_random_uuid(); -- task in ws_a by b
  t_b uuid := gen_random_uuid(); -- task in ws_b by a, assigned to a and b
  t_keep uuid := gen_random_uuid(); -- b's own task in ws_b
  n int;
  ok boolean;
begin
  if to_regprocedure('public.delete_my_account(boolean)') is null then
    raise exception 'SETUP: apply 20261231210000_delete_my_account.sql first';
  end if;
  insert into auth.users (id, instance_id, aud, role, email) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'da-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'da-b-' || b || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws_a, a, 'A space', 'study'), (ws_b, b, 'B space', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws_a, b, 'editor', a), (ws_b, a, 'editor', b);
  insert into public.tasks (id, user_id, workspace_id, title, deadline) values
    (t_a, b, ws_a, 'B in A', now() + interval '1 day'),
    (t_b, a, ws_b, 'A in B', now() + interval '1 day'),
    (t_keep, b, ws_b, 'B keeps this', now() + interval '1 day');
  insert into public.files (user_id, workspace_id, file_name, mime_type, file_size, storage_path, priority) values
    (a, ws_a, 'a.txt', 'text/plain', 1, a || '/' || ws_a || '/a.txt', 3),
    (b, ws_a, 'b.txt', 'text/plain', 1, b || '/' || ws_a || '/b.txt', 3),
    (a, ws_b, 'a2.txt', 'text/plain', 1, a || '/' || ws_b || '/a2.txt', 3);
  if to_regclass('public.task_assignees') is not null then
    insert into public.task_assignees (task_id, workspace_id, user_id) values (t_b, ws_b, a), (t_b, ws_b, b)
    on conflict do nothing;
  end if;
  update public.workspaces set is_suspended = true where id in (ws_a, ws_b);

  -- D1 anonymous callers are refused
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
  begin
    perform public.delete_my_account(true);
    raise exception 'FAIL D1: anon could call delete_my_account';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- D2 the availability check deletes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.delete_my_account(true);
  execute 'reset role';
  if not ok then raise exception 'FAIL D2: check returned false'; end if;
  select count(*) into n from auth.users where id = a;
  if n <> 1 then raise exception 'FAIL D2: check-only deleted the user'; end if;

  -- D3 real deletion works even with suspended Spaces, assignments and files
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.delete_my_account(false);
  execute 'reset role';

  select count(*) into n from auth.users where id = a;
  if n <> 0 then raise exception 'FAIL D3: user still exists'; end if;
  select count(*) into n from public.workspaces where id = ws_a;
  if n <> 0 then raise exception 'FAIL D4: owned Space was not deleted'; end if;
  select count(*) into n from public.files where workspace_id = ws_a or user_id = a;
  if n <> 0 then raise exception 'FAIL D5: % file rows left', n; end if;
  select count(*) into n from public.workspace_members where user_id = a;
  if n <> 0 then raise exception 'FAIL D6: memberships left'; end if;

  -- D7 the other person and their own data are untouched
  select count(*) into n from auth.users where id = b;
  if n <> 1 then raise exception 'FAIL D7: other user was deleted'; end if;
  select count(*) into n from public.workspaces where id = ws_b;
  if n <> 1 then raise exception 'FAIL D7: other user''s Space was deleted'; end if;
  select count(*) into n from public.tasks where id = t_keep;
  if n <> 1 then raise exception 'FAIL D7: other user''s task was deleted'; end if;

  -- D8 the freeze guard is back for everyone else after the deletion
  begin
    update public.tasks set title = 'changed' where id = t_keep;
    raise exception 'FAIL D8: suspended Space accepted a change';
  exception when insufficient_privilege then null;
  end;

  raise exception 'ALL DELETE ACCOUNT TESTS PASSED (rolled back, nothing saved)';
end;
$$;
