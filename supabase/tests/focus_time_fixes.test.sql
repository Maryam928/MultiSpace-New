-- =============================================================================
-- MultiSpace · focus time fixes: regression test
-- Requires migration 20261231240000_focus_time_fixes.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL FOCUS TIME TESTS PASSED".
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid();  e uuid := gen_random_uuid();
  ws uuid := gen_random_uuid(); wf uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid();
  t4 uuid := gen_random_uuid(); t5 uuid := gen_random_uuid(); t6 uuid := gen_random_uuid();
  k text := 'fs_test_' || gen_random_uuid();
  r jsonb; m public.task_assignees%rowtype; n int; failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ft-' || x || '@test.invalid'
  from unnest(array[a, e]) x;
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Focus', 'work'), (wf, a, 'Frozen', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, e, 'editor', a);
  insert into public.tasks (id, user_id, workspace_id, title, status, priority, estimated_minutes) values
    (t1, a, ws, 'Lost checkpoint', 'todo', 3, 60), (t2, a, ws, 'Late checkpoint', 'todo', 3, 60),
    (t3, a, ws, 'No estimate', 'todo', 3, 60), (t4, a, wf, 'Frozen', 'todo', 3, 60),
    (t5, a, ws, 'Shared', 'todo', 3, 60), (t6, a, ws, 'Runs out', 'todo', 3, 10);
  update public.task_assignees set estimated_minutes = 0 where task_id = t3;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- BUG-07: the client says 300 s were saved, the server never got them.
  perform public.record_owned_task_focus_session(a, t1, ws, 'pomodoro', 1500, 600, 300, 300, 'stopped', k || '1');
  select * into m from public.task_assignees where task_id = t1;
  if m.focus_seconds <> 600 or m.estimated_minutes <> 50 then
    failures := failures || format('[lost checkpoint: %s s, %s min left] ', m.focus_seconds, m.estimated_minutes); end if;

  -- One checkpoint arrived, the next did not.
  perform public.save_owned_task_focus_checkpoint(a, t2, k || '2', 300);
  perform public.record_owned_task_focus_session(a, t2, ws, 'pomodoro', 1500, 900, 300, 600, 'stopped', k || '2');
  -- The missing one arrives after the session is finished: counted already.
  perform public.save_owned_task_focus_checkpoint(a, t2, k || '2', 600);
  select * into m from public.task_assignees where task_id = t2;
  if m.focus_seconds <> 900 or m.estimated_minutes <> 45 then
    failures := failures || format('[late checkpoint: %s s, %s min left] ', m.focus_seconds, m.estimated_minutes); end if;

  -- BUG-09
  perform public.record_owned_task_focus_session(a, t3, ws, 'pomodoro', 1500, 5, 5, 0, 'stopped', k || '3');
  perform public.record_owned_task_focus_session(a, t3, ws, 'pomodoro', 1500, 0, 0, 0, 'stopped', k || '3z');
  select * into m from public.task_assignees where task_id = t3;
  if m.status = 'done' or m.focus_seconds <> 5 then failures := failures || '[a task without an estimate was completed] '; end if;
  -- …while an estimate that runs out still completes the task.
  perform public.record_owned_task_focus_session(a, t6, ws, 'pomodoro', 1500, 600, 600, 0, 'completed', k || '6');
  select * into m from public.task_assignees where task_id = t6;
  if m.status <> 'done' then failures := failures || '[finished estimate did not complete the task] '; end if;

  -- BUG-33
  r := public.record_owned_task_focus_session(a, t1, ws, 'pomodoro', 1500, 2592000, 2592000, 0, 'stopped', k || '7');
  select elapsed_seconds into n from public.focus_sessions where client_session_key = k || '7';
  if n <> 86400 then failures := failures || format('[session of %s s accepted] ', n); end if;

  -- BUG-08
  perform public.set_space_suspended(wf, true);
  for n in 1..2 loop
    r := public.record_owned_task_focus_session(a, t4, wf, 'pomodoro', 1500, 900, 900, 0, 'stopped', k || '4');
  end loop;
  select count(*) into n from public.focus_sessions where client_session_key = k || '4' and elapsed_seconds = 900 and task_id = t4;
  if n <> 1 then failures := failures || '[suspended Space: history lost] '; end if;
  if (r ->> 'duplicate')::boolean is not true then failures := failures || '[suspended Space: retry is not a duplicate] '; end if;
  select * into m from public.task_assignees where task_id = t4;
  if m.focus_seconds <> 0 then failures := failures || '[suspended Space: the task changed] '; end if;

  -- BUG-17
  perform public.set_task_assignees(t5, array[a, e]);
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  perform public.record_owned_task_focus_session(e, t5, ws, 'pomodoro', 1500, 1200, 1200, 0, 'stopped', k || '5');
  execute 'reset role';
  update public.workspace_members set role = 'viewer' where workspace_id = ws and user_id = e;
  select focus_seconds into n from public.tasks where id = t5;
  if n <> 1200 then failures := failures || format('[time after becoming a Viewer: %s] ', n); end if;
  update public.workspace_members set role = 'editor' where workspace_id = ws and user_id = e;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_task_assignees(t5, array[a, e]);
  select * into m from public.task_assignees where task_id = t5 and user_id = e;
  if m.focus_seconds <> 1200 or m.estimated_minutes <> 40 then failures := failures || '[their own progress did not come back] '; end if;
  select focus_seconds into n from public.tasks where id = t5;
  if n <> 1200 then failures := failures || format('[time after coming back: %s] ', n); end if;
  execute 'reset role';
  delete from public.workspace_members where workspace_id = ws and user_id = e;
  select focus_seconds into n from public.tasks where id = t5;
  if n <> 1200 then failures := failures || format('[time after removal: %s] ', n); end if;
  -- Deleting the Space or the account must still work.
  delete from public.workspaces where id = ws;

  if failures <> '' then raise exception 'FOCUS TIME TESTS FAILED: %', failures; end if;
  raise exception 'ALL FOCUS TIME TESTS PASSED';
end $$;
