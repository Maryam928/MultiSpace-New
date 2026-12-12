-- =============================================================================
-- Important Event preparation test.
-- Requires 20261218120000_important_event_preparation.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL EVENT PREPARATION TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  owner    uuid := gen_random_uuid();
  editor   uuid := gen_random_uuid();
  viewer   uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  ws  uuid := gen_random_uuid();
  ws2 uuid := gen_random_uuid();
  ev_space    uuid := gen_random_uuid();  -- owner's event in ws
  ev_personal uuid := gen_random_uuid();  -- owner's personal event
  ev_editor   uuid := gen_random_uuid();  -- editor's event in ws
  t1 uuid := gen_random_uuid();
  t2 uuid := gen_random_uuid();
  t3 uuid := gen_random_uuid();
  tx uuid := gen_random_uuid();           -- task in ws2
  n  int;
  ok boolean;
  who uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (owner,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prep-o-' || owner || '@test.invalid'),
    (editor,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prep-e-' || editor || '@test.invalid'),
    (viewer,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prep-v-' || viewer || '@test.invalid'),
    (outsider, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prep-x-' || outsider || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, owner, 'Prep space', 'study'), (ws2, owner, 'Other space', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values
    (ws, editor, 'editor', owner),
    (ws, viewer, 'viewer', owner);
  insert into public.tasks (id, user_id, workspace_id, title) values
    (t1, owner, ws, 'Review chapter 1'),
    (t2, owner, ws, 'Review chapter 2'),
    (t3, editor, ws, 'Practice questions'),
    (tx, owner, ws2, 'Elsewhere');
  -- important_events checks is_space_member(workspace_id) for the signed-in user,
  -- so each event is written as its owner.
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  insert into public.important_events (id, user_id, workspace_id, title, starts_at, location, prep_lead_minutes) values
    (ev_space,    owner,  ws,   'Final exam', now() + interval '7 days', 'Hall B', 60),
    (ev_personal, owner,  null, 'Interview',  now() + interval '3 days', null, null);
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  insert into public.important_events (id, user_id, workspace_id, title, starts_at) values
    (ev_editor,   editor, ws,   'Team demo',  now() + interval '5 days');
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);

  -- 0. Column checks.
  ok := false;
  begin
    update public.important_events set prep_lead_minutes = -5 where id = ev_space;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 0a: negative preparation lead must be refused'; end if;
  ok := false;
  begin
    update public.important_events set location = repeat('x', 201) where id = ev_space;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 0b: location over 200 chars must be refused'; end if;

  -- 1. Owner links tasks to their own event.
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.important_event_tasks (task_id, event_id) values (t1, ev_space), (t3, ev_space);
  select created_by into who from public.important_event_tasks where task_id = t1;
  if who is distinct from owner then raise exception 'FAIL 1a: created_by must be the caller'; end if;

  -- 1b. A task prepares for one event only.
  ok := false;
  begin
    insert into public.important_event_tasks (task_id, event_id) values (t1, ev_personal);
  exception when unique_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 1b: a task can only prepare for one event'; end if;

  -- 1c. A space event refuses a task from another space.
  ok := false;
  begin
    insert into public.important_event_tasks (task_id, event_id) values (tx, ev_space);
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 1c: cross-space preparation task must be refused'; end if;

  -- 1d. A personal event accepts a task from any space the owner can write.
  insert into public.important_event_tasks (task_id, event_id) values (tx, ev_personal);

  -- 1e. Owner cannot link a task to someone else's event.
  ok := false;
  begin
    insert into public.important_event_tasks (task_id, event_id) values (t2, ev_editor);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 1e: linking to another user''s event must be refused'; end if;

  -- 2. Viewer sees the space links but cannot add or remove them.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- A link is visible only when both the event and the task are visible, so check those first.
  select count(*) into n from public.important_events where id = ev_space;
  if n <> 1 then raise exception 'FAIL 2a-event: viewer cannot see the space event (is 20261210130000_important_events_space_member_read.sql applied?)'; end if;
  select count(*) into n from public.tasks where id in (t1, t3);
  if n <> 2 then raise exception 'FAIL 2a-tasks: viewer sees % of the 2 space tasks', n; end if;
  select count(*) into n from public.important_event_tasks where event_id = ev_space;
  if n <> 2 then raise exception 'FAIL 2a: viewer should see 2 space links, saw %', n; end if;
  select count(*) into n from public.important_event_tasks where task_id = tx;
  if n <> 0 then raise exception 'FAIL 2b: viewer must not see links of a personal event'; end if;
  delete from public.important_event_tasks where task_id = t1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 2c: viewer must not remove links'; end if;

  -- 3. Outsider sees nothing.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.important_event_tasks;
  if n <> 0 then raise exception 'FAIL 3: outsider saw % links', n; end if;

  -- 4. Editor (can write the task's space) may unlink a task from the owner's event.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.important_event_tasks where task_id = t3;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 4: editor should unlink their space task'; end if;

  -- 5. Moving a task to another space drops its space-event link (done as the owner).
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  update public.tasks set workspace_id = ws2 where id = t1;
  select count(*) into n from public.important_event_tasks where task_id = t1;
  if n <> 0 then raise exception 'FAIL 5a: link must go when the task leaves the event space'; end if;
  -- …but a personal event link survives a space move.
  update public.tasks set workspace_id = ws where id = tx;
  select count(*) into n from public.important_event_tasks where task_id = tx;
  if n <> 1 then raise exception 'FAIL 5b: personal event link must survive a space move'; end if;

  -- 6. Moving the personal event into ws2 drops tasks that are not in ws2 (tx is now in ws).
  update public.important_events set workspace_id = ws2 where id = ev_personal;
  select count(*) into n from public.important_event_tasks where event_id = ev_personal;
  if n <> 0 then raise exception 'FAIL 6: link must go when the event moves to another space'; end if;

  -- 7. Deleting the event removes its links; tasks stay.
  insert into public.important_event_tasks (task_id, event_id) values (t2, ev_space);
  delete from public.important_events where id = ev_space;
  select count(*) into n from public.important_event_tasks where task_id = t2;
  if n <> 0 then raise exception 'FAIL 7a: links must go with the event'; end if;
  select count(*) into n from public.tasks where id = t2;
  if n <> 1 then raise exception 'FAIL 7b: the task itself must stay'; end if;

  raise exception 'ALL EVENT PREPARATION TESTS PASSED (rolled back, nothing saved)';
end;
$$;
