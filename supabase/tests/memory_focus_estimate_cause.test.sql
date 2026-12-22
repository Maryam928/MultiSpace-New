-- =============================================================================
-- MultiSpace · MIA memory: timer time is focus progress, not an estimate edit
-- Requires migration 20261231290000_memory_focus_estimate_cause.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL MEMORY FOCUS CAUSE TESTS PASSED".
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid();
  ws uuid := gen_random_uuid();
  t_cp uuid := gen_random_uuid();     -- timer with checkpoints (the bug)
  t_plain uuid := gen_random_uuid();  -- timer without checkpoints
  t_edit uuid := gen_random_uuid();   -- estimate changed by hand
  k text := 'mfc_test_' || gen_random_uuid();
  m public.task_assignees%rowtype; v_cause text; n int; failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mfc-' || a || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Memory focus', 'work');
  insert into public.tasks (id, user_id, workspace_id, title, status, priority, estimated_minutes) values
    (t_cp, a, ws, 'Checkpointed', 'todo', 3, 60),
    (t_plain, a, ws, 'Plain', 'todo', 3, 60),
    (t_edit, a, ws, 'Edited', 'todo', 3, 60);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.memory_enable('mia-personal-memory-v1');

  -- The timer saved 118 s by checkpoint, then the session is finished with nothing unsaved.
  perform public.save_owned_task_focus_checkpoint(a, t_cp, k || 'cp', 118);
  perform public.record_owned_task_focus_session(a, t_cp, ws, 'pomodoro', 3600, 118, 0, 118, 'stopped', k || 'cp');
  select * into m from public.task_assignees where task_id = t_cp;
  if m.estimated_minutes <> 59 then failures := failures || format('[checkpointed: %s min left] ', m.estimated_minutes); end if;
  select count(*), max(snapshot ->> 'cause') into n, v_cause from public.memory_events
  where owner_user_id = a and event_type = 'task.estimate_changed' and entity_id = t_cp;
  if n <> 1 or v_cause is distinct from 'focus_progress' then
    failures := failures || format('[checkpointed session recorded as %s (%s events)] ', v_cause, n); end if;

  -- Without checkpoints the time and the estimate move together (already right before).
  perform public.record_owned_task_focus_session(a, t_plain, ws, 'pomodoro', 3600, 600, 600, 0, 'stopped', k || 'plain');
  select max(snapshot ->> 'cause') into v_cause from public.memory_events
  where owner_user_id = a and event_type = 'task.estimate_changed' and entity_id = t_plain;
  if v_cause is distinct from 'focus_progress' then failures := failures || format('[plain session recorded as %s] ', v_cause); end if;

  -- A change by hand stays an edit, even in a transaction where another task had a session.
  perform public.update_my_task_assignment(t_edit, null, 90);
  select max(snapshot ->> 'cause') into v_cause from public.memory_events
  where owner_user_id = a and event_type = 'task.estimate_changed' and entity_id = t_edit;
  if v_cause is distinct from 'edit' then failures := failures || format('[hand edit recorded as %s] ', v_cause); end if;

  execute 'reset role';
  if failures <> '' then raise exception 'MEMORY FOCUS CAUSE TESTS FAILED: %', failures; end if;
  raise exception 'ALL MEMORY FOCUS CAUSE TESTS PASSED';
end $$;
