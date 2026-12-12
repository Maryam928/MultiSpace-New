-- =============================================================================
-- Task dependencies & pinned blocks test.
-- Requires 20261217120000_task_dependencies_pinned_blocks.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL DEPENDENCY & PIN TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  owner  uuid := gen_random_uuid();
  editor uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  ws  uuid := gen_random_uuid();
  ws2 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid();
  t2 uuid := gen_random_uuid();
  t3 uuid := gen_random_uuid();
  tx uuid := gen_random_uuid();   -- task in another space
  t4 uuid := gen_random_uuid();
  t5 uuid := gen_random_uuid();
  n  int;
  ok boolean;
  who uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (owner,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dep-o-' || owner || '@test.invalid'),
    (editor,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dep-e-' || editor || '@test.invalid'),
    (viewer,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dep-v-' || viewer || '@test.invalid'),
    (outsider, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dep-x-' || outsider || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, owner, 'Dep space', 'study'), (ws2, owner, 'Other space', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values
    (ws, editor, 'editor', owner),
    (ws, viewer, 'viewer', owner);
  insert into public.tasks (id, user_id, workspace_id, title) values
    (t1, owner, ws, 'Collect data'),
    (t2, owner, ws, 'Analyse data'),
    (t3, editor, ws, 'Write report'),
    (tx, owner, ws2, 'Elsewhere');

  -- 1. Editor adds dependencies: t2 after t1, t3 after t2.
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (t2, t1, ws), (t3, t2, ws);
  select created_by into who from public.task_dependencies where task_id = t2;
  if who is distinct from editor then raise exception 'FAIL 1a: created_by must be the caller'; end if;

  -- 1b. A loop (t1 after t3) is refused.
  ok := false;
  begin
    insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (t1, t3, ws);
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 1b: dependency loop must be refused'; end if;

  -- 1c. Self dependency is refused.
  ok := false;
  begin
    insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (t1, t1, ws);
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 1c: self dependency must be refused'; end if;

  -- 1d. A task from another space is refused.
  ok := false;
  begin
    insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (t1, tx, ws);
  exception when check_violation or insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 1d: cross-space dependency must be refused'; end if;

  -- 2. Viewer can read but not add or remove.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_dependencies where workspace_id = ws;
  if n <> 2 then raise exception 'FAIL 2a: viewer should see 2 dependencies, saw %', n; end if;
  ok := false;
  begin
    insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (t3, t1, ws);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 2b: viewer must not add dependencies'; end if;
  delete from public.task_dependencies where workspace_id = ws;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 2c: viewer must not delete dependencies'; end if;

  -- 2d. Viewer can pin their own time (personal), only in their own name.
  insert into public.planning_pinned_blocks (task_id, workspace_id, starts_at, ends_at)
    values (t1, ws, '2026-12-20 09:00+00', '2026-12-20 10:00+00');
  select count(*) into n from public.planning_pinned_blocks where user_id = viewer;
  if n <> 1 then raise exception 'FAIL 2d: viewer pin should be saved for the viewer'; end if;

  -- 3. Outsider sees nothing and cannot pin tasks in the space.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_dependencies;
  if n <> 0 then raise exception 'FAIL 3a: outsider should see no dependencies, saw %', n; end if;
  select count(*) into n from public.planning_pinned_blocks;
  if n <> 0 then raise exception 'FAIL 3b: outsider should see no pins, saw %', n; end if;
  ok := false;
  begin
    insert into public.planning_pinned_blocks (task_id, workspace_id, starts_at, ends_at)
      values (t1, ws, '2026-12-20 11:00+00', '2026-12-20 12:00+00');
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 3c: outsider must not pin tasks of a space'; end if;

  -- 4. Pins are personal: the editor does not see the viewer's pin; shape checks.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.planning_pinned_blocks;
  if n <> 0 then raise exception 'FAIL 4a: editor must not see the viewer''s pins, saw %', n; end if;
  ok := false;
  begin
    insert into public.planning_pinned_blocks (task_id, workspace_id, starts_at, ends_at)
      values (t1, ws, '2026-12-20 10:00+00', '2026-12-20 09:00+00');
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 4b: end before start must be refused'; end if;
  ok := false;
  begin
    insert into public.planning_pinned_blocks (task_id, workspace_id, starts_at, ends_at)
      values (tx, ws, '2026-12-20 09:00+00', '2026-12-20 10:00+00');
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 4c: pin with a task from another space must be refused'; end if;
  update public.planning_pinned_blocks set starts_at = starts_at where user_id = viewer;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 4d: editor must not change the viewer''s pins'; end if;

  -- 5. Moving a task to another space drops its dependencies and pins.
  execute 'reset role';
  update public.tasks set workspace_id = ws2 where id = t2;
  select count(*) into n from public.task_dependencies where task_id = t2 or depends_on_task_id = t2;
  if n <> 0 then raise exception 'FAIL 5a: dependencies of a moved task must be removed, found %', n; end if;
  update public.tasks set workspace_id = ws2 where id = t1;
  select count(*) into n from public.planning_pinned_blocks where task_id = t1;
  if n <> 0 then raise exception 'FAIL 5b: pins of a moved task must be removed, found %', n; end if;

  -- 6. Deleting a task removes its links.
  insert into public.tasks (id, user_id, workspace_id, title) values (t4, owner, ws, 'First'), (t5, owner, ws, 'Second');
  insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (t5, t4, ws);
  delete from public.tasks where id = t4;
  select count(*) into n from public.task_dependencies where task_id = t5 or depends_on_task_id = t4;
  if n <> 0 then raise exception 'FAIL 6: dependencies must be removed with the task'; end if;

  raise exception 'ALL DEPENDENCY & PIN TESTS PASSED (rolled back, nothing saved)';
end;
$$;
