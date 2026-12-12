-- =============================================================================
-- Multi-assignee tasks test.
-- Requires 20261219120000_task_assignees.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL TASK ASSIGNEE TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  owner   uuid := gen_random_uuid();   -- "Maryam", Space owner
  editor  uuid := gen_random_uuid();   -- "Ahmed", editor
  editor2 uuid := gen_random_uuid();   -- "Sara", editor
  viewer  uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  ws  uuid := gen_random_uuid();
  ws2 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid();   -- single assignee
  t2 uuid := gen_random_uuid();   -- multi assignee
  t3 uuid := gen_random_uuid();   -- a fourth person, added later
  st text;
  n  int;
  ok boolean;
  res jsonb;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (owner,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'as-o-' || owner || '@test.invalid'),
    (editor,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'as-e-' || editor || '@test.invalid'),
    (editor2,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'as-s-' || editor2 || '@test.invalid'),
    (viewer,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'as-v-' || viewer || '@test.invalid'),
    (outsider, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'as-x-' || outsider || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, owner, 'Team space', 'study'), (ws2, owner, 'Solo space', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values
    (ws, editor, 'editor', owner), (ws, editor2, 'editor', owner), (ws, viewer, 'viewer', owner);

  -- 1. Single assignee: a new task is assigned to its creator; behaviour unchanged.
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.tasks (id, user_id, workspace_id, title, estimated_minutes) values (t1, owner, ws, 'Solo task', 45);
  select count(*) into n from public.task_assignees where task_id = t1 and user_id = owner and estimated_minutes = 45;
  if n <> 1 then raise exception 'FAIL 1a: creator must be the first assignee'; end if;
  update public.tasks set status = 'done' where id = t1;
  select status into st from public.tasks where id = t1;
  if st <> 'done' then raise exception 'FAIL 1b: single assignee completing must complete the task, got %', st; end if;
  update public.tasks set status = 'todo' where id = t1;
  select status into st from public.tasks where id = t1;
  if st <> 'todo' then raise exception 'FAIL 1c: reopening a single task must work, got %', st; end if;
  update public.tasks set estimated_minutes = 60 where id = t1;
  select estimated_minutes into n from public.task_assignees where task_id = t1 and user_id = owner;
  if n <> 60 then raise exception 'FAIL 1d: estimate edit must reach the creator''s assignment'; end if;

  -- 2. Multi-assignee creation by an editor (Maryam, Ahmed, Sara).
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.tasks (id, user_id, workspace_id, title, estimated_minutes) values (t2, editor, ws, 'Prepare presentation', 120);
  res := public.set_task_assignees(t2, array[owner, editor, editor2]);
  if jsonb_array_length(res) <> 3 then raise exception 'FAIL 2a: expected 3 assignees, got %', jsonb_array_length(res); end if;
  -- 2b. Duplicates are ignored.
  res := public.set_task_assignees(t2, array[owner, editor, editor2, editor]);
  if jsonb_array_length(res) <> 3 then raise exception 'FAIL 2b: duplicates must be ignored'; end if;
  -- 2c. Viewers and outsiders cannot be assigned.
  ok := false;
  begin perform public.set_task_assignees(t2, array[editor, viewer]);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL 2c: a viewer must not be assignable'; end if;
  ok := false;
  begin perform public.set_task_assignees(t2, array[editor, outsider]);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL 2d: an outsider must not be assignable'; end if;
  -- 2e. Empty list is refused.
  ok := false;
  begin perform public.set_task_assignees(t2, array[]::uuid[]);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL 2e: a task needs at least one assignee'; end if;

  -- 3. Independent personal data: Ahmed estimates 180, finishes his part.
  perform public.update_my_task_assignment(t2, null, 180);
  perform public.update_my_task_assignment(t2, 'done', null);
  select status into st from public.task_assignees where task_id = t2 and user_id = owner;
  if st <> 'todo' then raise exception 'FAIL 3a: Maryam''s part must stay todo, got %', st; end if;
  select status into st from public.tasks where id = t2;
  if st <> 'in_progress' then raise exception 'FAIL 3b: shared task must be in_progress, got %', st; end if;
  select estimated_minutes into n from public.task_assignees where task_id = t2 and user_id = owner;
  if n <> 120 then raise exception 'FAIL 3c: Maryam keeps her own estimate (120), got %', n; end if;

  -- 3d. Ahmed cannot change Maryam's progress (directly or through the task row).
  update public.task_assignees set status = 'done' where task_id = t2 and user_id = owner;
  select status into st from public.task_assignees where task_id = t2 and user_id = owner;
  if st <> 'todo' then raise exception 'FAIL 3d: another member must not change someone''s progress'; end if;

  -- 4. Collective completion: Maryam done, Sara still todo -> in_progress.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.tasks set status = 'done' where id = t2;   -- legacy write = my own part
  select status into st from public.tasks where id = t2;
  if st <> 'in_progress' then raise exception 'FAIL 4a: task must stay in_progress until Sara finishes, got %', st; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', editor2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.update_my_task_assignment(t2, 'done', null);
  select status into st from public.tasks where id = t2;
  if st <> 'done' then raise exception 'FAIL 4b: last assignee finishing must complete the task, got %', st; end if;
  select count(*) into n from public.task_assignment_events where task_id = t2 and event_type = 'task_completed';
  if n <> 1 then raise exception 'FAIL 4c: collective completion must be logged once, got %', n; end if;

  -- 5. Adding a new assignee to a done task reopens it.
  execute 'reset role';
  insert into auth.users (id, instance_id, aud, role, email) values
    (t3, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'as-n-' || t3 || '@test.invalid');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, t3, 'editor', owner);
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_task_assignees(t2, array[owner, editor, editor2, t3]);
  select status into st from public.tasks where id = t2;
  if st <> 'in_progress' then raise exception 'FAIL 5a: adding an assignee must reopen the task, got %', st; end if;
  select count(*) into n from public.task_assignment_events where task_id = t2 and event_type = 'task_reopened';
  if n <> 1 then raise exception 'FAIL 5b: reopening must be logged'; end if;

  -- 6. Removing the only incomplete assignee completes the task again.
  perform public.set_task_assignees(t2, array[owner, editor, editor2]);
  select status into st from public.tasks where id = t2;
  if st <> 'done' then raise exception 'FAIL 6: removing the incomplete assignee must recompute to done, got %', st; end if;

  -- 7. Viewer: reads, but cannot manage or update anything.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_assignees where task_id = t2;
  if n <> 3 then raise exception 'FAIL 7a: viewer should see 3 assignees, saw %', n; end if;
  ok := false;
  begin perform public.set_task_assignees(t2, array[owner]);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 7b: viewer must not manage assignees'; end if;
  delete from public.task_assignees where task_id = t2;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 7c: viewer must not remove assignees'; end if;
  ok := false;
  begin perform public.update_my_task_assignment(t2, 'todo', null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 7d: viewer has no assignment to update'; end if;

  -- 8. Outsider sees nothing.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.task_assignees where workspace_id = ws;
  if n <> 0 then raise exception 'FAIL 8: outsider must not see assignments'; end if;

  -- 9. Non-assignee writer cannot change personal progress through the task row.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin update public.tasks set status = 'done' where id = t1;   -- t1 belongs to the owner only
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL 9a: a non-assignee must not complete someone else''s task'; end if;
  -- 9b. ...but can still edit shared fields and cancel it (existing editor rights).
  update public.tasks set title = 'Solo task (renamed)', priority = 2 where id = t1;
  update public.tasks set status = 'cancelled' where id = t1;
  select status into st from public.tasks where id = t1;
  if st not in ('cancelled', 'canceled') then raise exception 'FAIL 9b: editor must still cancel a task, got %', st; end if;
  update public.tasks set status = 'todo' where id = t1;
  select status into st from public.tasks where id = t1;
  if st <> 'todo' then raise exception 'FAIL 9c: un-cancel must restore the derived status, got %', st; end if;

  -- 10. Focus timer counts against my own assignment only.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_task_assignees(t2, array[owner, editor]);
  update public.tasks set status = 'todo' where id = t2;   -- Maryam reopens her part
  res := public.record_task_focus_session(t2, ws, 'pomodoro', 1500, 1500, 1500, 0, 'completed', 'as-test-' || t2::text);
  if not (res ->> 'recorded')::boolean then raise exception 'FAIL 10a: focus session must be recorded: %', res; end if;
  select estimated_minutes into n from public.task_assignees where task_id = t2 and user_id = owner;
  if n <> 95 then raise exception 'FAIL 10b: Maryam''s remaining must drop 120 -> 95, got %', n; end if;
  select estimated_minutes into n from public.task_assignees where task_id = t2 and user_id = editor;
  if n <> 180 then raise exception 'FAIL 10c: Ahmed''s estimate must not change, got %', n; end if;
  select status into st from public.task_assignees where task_id = t2 and user_id = editor;
  if st <> 'done' then raise exception 'FAIL 10d: Ahmed''s status must not change, got %', st; end if;
  -- 10e. Focus that uses up my remaining time completes my part, and then the task.
  res := public.record_task_focus_session(t2, ws, 'custom', 6000, 6000, 6000, 0, 'completed', 'as-test2-' || t2::text);
  select status into st from public.tasks where id = t2;
  if st <> 'done' then raise exception 'FAIL 10e: finishing my remaining work must complete the task, got %', st; end if;

  -- 11. Both remaining assignees finish in either order -> done (order independence).
  perform public.set_task_assignees(t2, array[owner, editor, editor2]);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', editor2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.update_my_task_assignment(t2, 'in_progress', null);
  perform public.update_my_task_assignment(t2, 'done', null);
  select status into st from public.tasks where id = t2;
  if st <> 'done' then raise exception 'FAIL 11: task must be done once everyone is done, got %', st; end if;

  -- 12. A member who becomes a viewer loses their assignments; one assignee always remains.
  execute 'reset role';
  update public.workspace_members set role = 'viewer' where workspace_id = ws and user_id = editor2;
  select count(*) into n from public.task_assignees where task_id = t2 and user_id = editor2;
  if n <> 0 then raise exception 'FAIL 12a: a viewer must lose their assignments'; end if;
  insert into public.tasks (id, user_id, workspace_id, title) values (gen_random_uuid(), editor, ws, 'Ahmed only');
  delete from public.workspace_members where workspace_id = ws and user_id = editor;
  select count(*) into n from public.task_assignees a join public.tasks t on t.id = a.task_id
  where t.title = 'Ahmed only' and a.user_id = owner;
  if n <> 1 then raise exception 'FAIL 12b: a task left without assignees must fall back to the owner'; end if;

  -- 13. Moving a task to another Space keeps only people who can work there.
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.tasks set workspace_id = ws2 where id = t2;
  select count(*) into n from public.task_assignees where task_id = t2 and workspace_id = ws2;
  if n <> 1 then raise exception 'FAIL 13: only the owner can stay assigned in the solo space, got %', n; end if;

  -- 14. Notifications: Sara was notified once about her assignment.
  execute 'reset role';
  select count(*) into n from public.app_notifications
  where user_id = editor2 and app_id = 'multispace' and source_metadata ->> 'kind' = 'task_assigned';
  if n <> 1 then raise exception 'FAIL 14: expected one assignment notification for Sara, got %', n; end if;

  raise exception 'ALL TASK ASSIGNEE TESTS PASSED (rolled back, nothing saved)';
end;
$$;
