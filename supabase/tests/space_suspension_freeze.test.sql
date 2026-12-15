-- =============================================================================
-- Suspend = freeze the Space for every member.
-- Requires 20261231140000_space_user_preferences.sql and
--          20261231150000_space_suspension_freeze.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- Always ends with an exception, so NOTHING is saved.
-- Success: ERROR: P0001: ALL SUSPENSION FREEZE TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- editor
  ws uuid := gen_random_uuid();
  other_ws uuid := gen_random_uuid();   -- another Space of A, not suspended
  tk uuid := gen_random_uuid();
  before_task jsonb;
  after_task jsonb;
  res jsonb;
  n int;
  ok boolean;
  err text;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fz-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fz-b-' || b || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Freeze test', 'study'), (other_ws, a, 'Still active', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, b, 'editor', a);
  insert into public.tasks (id, user_id, workspace_id, title) values (tk, a, ws, 'Frozen task');
  select to_jsonb(t) - 'updated_at' into before_task from public.tasks t where t.id = tk;

  -- F1 the editor cannot suspend
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if to_regprocedure('public.set_space_suspended(uuid, boolean)') is null then
    raise exception 'SETUP: apply 20261231150000_space_suspension_freeze.sql first (set_space_suspended is missing)';
  end if;
  ok := false;
  err := 'no error: the editor suspended the Space';
  begin perform public.set_space_suspended(ws, true);
  exception when others then ok := sqlerrm like '%only_owner_can_suspend%'; err := sqlerrm; end;
  if not ok then raise exception 'FAIL F1: an editor must not suspend (%)', err; end if;
  execute 'reset role';

  -- F2 the owner suspends; isolation untouched
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_space_preference(ws, true, null);
  res := public.set_space_suspended(ws, true);
  if (res ->> 'is_suspended')::boolean is not true then raise exception 'FAIL F2: suspend failed %', res; end if;
  select count(*) into n from public.space_user_preferences where workspace_id = ws and user_id = a and is_isolated;
  if n <> 1 then raise exception 'FAIL F2b: suspending must keep isolation'; end if;

  -- F3 owner: no new task, no edit, no delete
  ok := false;
  begin insert into public.tasks (user_id, workspace_id, title) values (a, ws, 'New while frozen');
  exception when others then ok := sqlerrm like '%space_suspended%'; end;
  if not ok then raise exception 'FAIL F3: owner created a task in a suspended Space'; end if;
  ok := false;
  begin update public.tasks set title = 'Edited' where id = tk;
  exception when others then ok := sqlerrm like '%space_suspended%'; end;
  if not ok then raise exception 'FAIL F4: owner edited a task in a suspended Space'; end if;
  ok := false;
  begin delete from public.tasks where id = tk;
  exception when others then ok := sqlerrm like '%space_suspended%'; end;
  if not ok then raise exception 'FAIL F5: owner deleted a task in a suspended Space'; end if;
  -- F6 moving the task out of the Space is refused too
  ok := false;
  begin update public.tasks set workspace_id = other_ws where id = tk;
  exception when others then ok := sqlerrm like '%space_suspended%'; end;
  if not ok then raise exception 'FAIL F6: a task was moved out of a suspended Space'; end if;
  -- F7 no folder, no file row, no upload
  ok := false;
  begin insert into public.file_folders (workspace_id, user_id, name) values (ws, a, 'Frozen folder');
  exception when others then ok := sqlerrm like '%space_suspended%'; end;
  if not ok then raise exception 'FAIL F7: folder created in a suspended Space'; end if;
  ok := false;
  begin insert into public.files (user_id, workspace_id, file_name, storage_path) values (a, ws, 'x.pdf', a || '/' || ws || '/x.pdf');
  exception when others then ok := sqlerrm like '%space_suspended%'; end;
  if not ok then raise exception 'FAIL F8: file row created in a suspended Space'; end if;
  ok := false;
  begin insert into storage.objects (bucket_id, name, owner) values ('space-files', a || '/' || ws || '/frozen.pdf', a);
  exception when others then ok := true; err := sqlerrm; end;
  if not ok then raise exception 'FAIL F9: upload into a suspended Space folder was allowed'; end if;
  -- F10 the other Space of the same owner is not affected
  insert into public.tasks (user_id, workspace_id, title) values (a, other_ws, 'Elsewhere is fine');
  -- F11 reading still works
  select count(*) into n from public.tasks where id = tk;
  if n <> 1 then raise exception 'FAIL F11: owner must still read tasks'; end if;
  execute 'reset role';

  -- F12 editor sees the freeze, can read, cannot write, cannot resume
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.workspaces where id = ws and is_suspended;
  if n <> 1 then raise exception 'FAIL F12: the editor must see the Space as suspended'; end if;
  select count(*) into n from public.tasks where id = tk;
  if n <> 1 then raise exception 'FAIL F13: the editor must still read tasks'; end if;
  ok := false;
  begin insert into public.tasks (user_id, workspace_id, title) values (b, ws, 'Editor while frozen');
  exception when others then ok := sqlerrm like '%space_suspended%' or sqlstate = '42501'; end;
  if not ok then raise exception 'FAIL F14: editor created a task in a suspended Space'; end if;
  ok := false;
  begin perform public.set_space_suspended(ws, false);
  exception when others then ok := sqlerrm like '%only_owner_can_suspend%'; end;
  if not ok then raise exception 'FAIL F15: an editor must not resume'; end if;
  -- F16 the editor can still isolate for themself (personal)
  res := public.set_space_preference(ws, true, null);
  if (res ->> 'is_isolated')::boolean is not true then raise exception 'FAIL F16: editor isolate failed'; end if;
  execute 'reset role';

  -- F17 task data is exactly as before
  select to_jsonb(t) - 'updated_at' into after_task from public.tasks t where t.id = tk;
  if after_task is distinct from before_task then raise exception 'FAIL F17: task changed: % -> %', before_task, after_task; end if;

  -- F18 resume unfreezes; isolation stays
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  res := public.set_space_suspended(ws, false);
  if (res ->> 'is_suspended')::boolean is not false then raise exception 'FAIL F18: resume failed %', res; end if;
  select count(*) into n from public.space_user_preferences where workspace_id = ws and user_id = a and is_isolated;
  if n <> 1 then raise exception 'FAIL F19: resume must not remove isolation'; end if;
  insert into public.tasks (user_id, workspace_id, title) values (a, ws, 'After resume');
  update public.tasks set title = 'Frozen task (edited after resume)' where id = tk;
  execute 'reset role';

  -- F20 a suspended Space in the trash can still be purged (cascade works)
  update public.workspaces set is_suspended = true where id = ws;
  update public.workspaces set is_archived = true where id = ws;
  delete from public.workspaces where id = ws;
  select count(*) into n from public.tasks where workspace_id = ws;
  if n <> 0 then raise exception 'FAIL F20: purging a trashed suspended Space left tasks behind'; end if;

  raise exception 'ALL SUSPENSION FREEZE TESTS PASSED (rolled back, nothing saved)';
end;
$$;
