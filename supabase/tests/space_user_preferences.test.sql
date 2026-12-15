-- =============================================================================
-- Space Suspend + Isolate (per-user preferences) test.
-- Requires 20261231140000_space_user_preferences.sql and 20261231150000_space_suspension_freeze.sql.
-- Suspension is shared on the Space row (freeze); isolation is personal.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- Always ends with an exception, so NOTHING is saved.
-- Success: ERROR: P0001: ALL SPACE PREFERENCE TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid();   -- owner
  b uuid := gen_random_uuid();   -- editor
  c uuid := gen_random_uuid();   -- viewer
  x uuid := gen_random_uuid();   -- stranger
  ws uuid := gen_random_uuid();
  ws_copy uuid := gen_random_uuid();   -- stands in for a Share Only copy owned by c
  tk uuid := gen_random_uuid();
  before_task jsonb;
  after_task jsonb;
  res jsonb;
  n int;
  ok boolean;
  iso boolean;
  sus boolean;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-b-' || b || '@test.invalid'),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-c-' || c || '@test.invalid'),
    (x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sp-x-' || x || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Pref test', 'study'), (ws_copy, c, 'Pref copy', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values
    (ws, b, 'editor', a), (ws, c, 'viewer', a);
  insert into public.tasks (id, user_id, workspace_id, title) values (tk, a, ws, 'Keep me as I am');
  select to_jsonb(t) - 'updated_at' into before_task from public.tasks t where t.id = tk;

  -- ---------------------------------------------------------------- owner A
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- P1 isolate only: suspension stays false
  res := public.set_space_preference(ws, true, null);
  if (res ->> 'is_isolated')::boolean is not true or (res ->> 'is_suspended')::boolean is not false then
    raise exception 'FAIL P1: isolate must not suspend, got %', res; end if;
  -- P2 suspend: isolation is kept
  res := public.set_space_preference(ws, null, true);
  if (res ->> 'is_isolated')::boolean is not true or (res ->> 'is_suspended')::boolean is not true then
    raise exception 'FAIL P2: suspend must keep isolation, got %', res; end if;
  -- P3 resume: isolation is kept
  res := public.set_space_preference(ws, null, false);
  if (res ->> 'is_isolated')::boolean is not true or (res ->> 'is_suspended')::boolean is not false then
    raise exception 'FAIL P3: resume must not remove isolation, got %', res; end if;
  -- P4 suspend again, then remove isolation: stays suspended
  perform public.set_space_preference(ws, null, true);
  res := public.set_space_preference(ws, false, null);
  if (res ->> 'is_isolated')::boolean is not false or (res ->> 'is_suspended')::boolean is not true then
    raise exception 'FAIL P4: removing isolation must not resume, got %', res; end if;
  -- P5 four combinations persist
  for iso, sus in select * from (values (false, false), (true, false), (false, true), (true, true)) v(i, s) loop
    perform public.set_space_preference(ws, iso, sus);
    select count(*) into n from public.space_user_preferences p
      join public.workspaces w on w.id = p.workspace_id
      where p.workspace_id = ws and p.user_id = a and p.is_isolated = iso and w.is_suspended = sus;
    if n <> 1 then raise exception 'FAIL P5: combination isolated=% suspended=% not stored', iso, sus; end if;
  end loop;
  -- A ends: isolated + suspended. The shared Space row is untouched.
  select count(*) into n from public.workspaces w where w.id = ws and w.is_archived is not true;
  if n <> 1 then raise exception 'FAIL P6: the Space must not be archived or deleted'; end if;
  execute 'reset role';

  -- P7 task data unchanged by any of the above
  select to_jsonb(t) - 'updated_at' into after_task from public.tasks t where t.id = tk;
  if after_task is distinct from before_task then raise exception 'FAIL P7: task data changed: % -> %', before_task, after_task; end if;

  -- ---------------------------------------------------------------- editor B
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- P8 B sees no settings of A, and its own defaults are "not isolated"
  select count(*) into n from public.space_user_preferences;
  if n <> 0 then raise exception 'FAIL P8: B must not see other people''s preferences (saw %)', n; end if;
  -- P9 B can isolate for itself
  res := public.set_space_preference(ws, true, null);
  if (res ->> 'is_isolated')::boolean is not true then raise exception 'FAIL P9: editor isolate failed'; end if;
  -- P10 B cannot suspend (owner only, same rule as before)
  ok := false;
  begin perform public.set_space_preference(ws, null, true);
  exception when others then ok := sqlerrm like '%only_owner_can_suspend%'; end;
  if not ok then raise exception 'FAIL P10: a non-owner must not suspend'; end if;
  -- P11 B cannot write rows directly (no table write grant)
  ok := false;
  begin
    insert into public.space_user_preferences (user_id, workspace_id, is_isolated) values (a, ws, false);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL P11: direct insert must be refused'; end if;
  ok := false;
  begin
    update public.space_user_preferences set is_isolated = false where user_id = a;
    get diagnostics n = row_count;
    ok := n = 0;
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL P12: B changed A''s preference'; end if;
  -- P13 B still reads the task: isolation never removes access
  select count(*) into n from public.tasks where id = tk;
  if n <> 1 then raise exception 'FAIL P13: isolation must not remove task access'; end if;
  execute 'reset role';

  -- ---------------------------------------------------------------- viewer C
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.space_user_preferences;
  if n <> 0 then raise exception 'FAIL P14: C must start with no preferences (saw %)', n; end if;
  -- P15 C owns its own copy: can suspend and isolate it independently
  res := public.set_space_preference(ws_copy, true, true);
  if (res ->> 'is_isolated')::boolean is not true or (res ->> 'is_suspended')::boolean is not true then
    raise exception 'FAIL P15: owner of a copy must control it, got %', res; end if;
  execute 'reset role';

  -- ---------------------------------------------------------------- stranger X
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin perform public.set_space_preference(ws, true, null);
  exception when others then ok := sqlerrm like '%space_not_found%'; end;
  if not ok then raise exception 'FAIL P16: a stranger must not set preferences on the Space'; end if;
  select count(*) into n from public.space_user_preferences;
  if n <> 0 then raise exception 'FAIL P17: stranger must see nothing'; end if;
  execute 'reset role';

  -- P18 final per-person isolation: A and B isolated, C none; suspension is the Space's
  select count(*) into n from public.space_user_preferences p where p.workspace_id = ws and p.is_isolated and p.user_id in (a, b);
  if n <> 2 then raise exception 'FAIL P18: per-member states were mixed up'; end if;
  select count(*) into n from public.workspaces w where w.id = ws and w.is_suspended;
  if n <> 1 then raise exception 'FAIL P18b: the Space should still be suspended by A'; end if;
  select count(*) into n from public.space_user_preferences p where p.workspace_id = ws and p.user_id = c;
  if n <> 0 then raise exception 'FAIL P19: C got a setting it never chose'; end if;
  -- P20 the copy's setting did not leak to the source Space
  select count(*) into n from public.space_user_preferences p where p.workspace_id = ws_copy and p.user_id <> c;
  if n <> 0 then raise exception 'FAIL P20: copy setting leaked'; end if;

  raise exception 'ALL SPACE PREFERENCE TESTS PASSED (rolled back, nothing saved)';
end;
$$;
