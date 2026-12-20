-- =============================================================================
-- A task cannot be started or finished before the tasks it waits for.
-- Requires 20261231280000_dependency_execution_guard.sql.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL DEPENDENCY GUARD TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  owner  uuid := gen_random_uuid();
  editor uuid := gen_random_uuid();
  ws     uuid := gen_random_uuid();
  first  uuid := gen_random_uuid();
  second uuid := gen_random_uuid();
  third  uuid := gen_random_uuid();
  free   uuid := gen_random_uuid();
  who    uuid;
  v_hint text;
  v_detail text;
  r      jsonb;
  a      public.task_assignees%rowtype;
  n      int;
  call   text;
begin
  insert into auth.users (id, instance_id, aud, role, email)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'guard-' || u || '@test.invalid'
  from unnest(array[owner, editor]) u;
  insert into public.workspaces (id, user_id, name, type) values (ws, owner, 'Guard space', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, editor, 'editor', owner);
  insert into public.tasks (id, user_id, workspace_id, title, estimated_minutes) values
    (first, owner, ws, 'Collect "data"', 60), (second, owner, ws, 'Analyse', 60),
    (third, owner, ws, 'Report', 60), (free, owner, ws, 'Free', 60);

  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_task_assignees(first, array[owner, editor]);
  insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (second, first, ws), (third, second, ws);

  -- 1. Every way to start or finish the waiting task is refused, and names what comes first.
  foreach call in array array[
    format('select public.update_my_task_assignment(%L, %L)', second, 'in_progress'),
    format('select public.update_my_task_assignment(%L, %L)', second, 'done'),
    format('select public.update_owned_task_assignment_status(%L, %L, %L)', owner, second, 'in_progress'),
    format('select public.save_task(%L, %L)', second, '{"status":"done"}'),
    format('select public.save_task(%L, %L, false, null, null, %L)', second, '{"title":"New name"}', 'done'),
    format('update public.tasks set status = %L where id = %L', 'done', second),
    format('update public.task_assignees set status = %L where task_id = %L', 'in_progress', second)
  ] loop
    v_hint := null;
    begin
      execute call;
    exception when others then
      get stacked diagnostics v_hint = pg_exception_hint, v_detail = pg_exception_detail;
    end;
    if v_hint is distinct from 'task_prerequisites_open' then raise exception 'FAIL 1: accepted or other error (%): %', v_hint, call; end if;
    if v_detail::jsonb <> '["Collect \"data\""]'::jsonb then raise exception 'FAIL 1: wrong names %', v_detail; end if;
  end loop;
  if (select title from public.tasks where id = second) <> 'Analyse' then raise exception 'FAIL 1: a refused save changed the task'; end if;
  if (select status from public.tasks where id = second) <> 'todo' then raise exception 'FAIL 1: status changed'; end if;

  -- 2. Other edits of a waiting task, and tasks without links, work as before.
  perform public.save_task(second, '{"title":"Analyse it","estimated_minutes":60}');
  perform public.update_my_task_assignment(free, 'in_progress');
  perform public.update_my_task_assignment(free, 'done');
  if (select status from public.tasks where id = free) <> 'done' then raise exception 'FAIL 2'; end if;

  -- 3. Time already worked is kept, but neither starts nor finishes the task.
  r := public.save_owned_task_focus_checkpoint(owner, second, 'guard-k1', 600);
  select * into a from public.task_assignees x where x.task_id = second and x.user_id = owner;
  if a.focus_seconds <> 600 or a.status <> 'todo' then raise exception 'FAIL 3a: % %', a.focus_seconds, a.status; end if;
  -- The whole hour, its first ten minutes counted by the checkpoint.
  r := public.record_owned_task_focus_session(owner, second, ws, 'pomodoro', 3600, 3600, 3000, 600, 'completed', 'guard-k1', now() - interval '1 hour', now());
  select * into a from public.task_assignees x where x.task_id = second and x.user_id = owner;
  if not (r ->> 'recorded')::boolean or a.focus_seconds <> 3600 or a.estimated_minutes <> 0 or a.status <> 'todo' or a.completed_at is not null then
    raise exception 'FAIL 3b: % % % %', r, a.focus_seconds, a.estimated_minutes, a.status;
  end if;
  -- The same session again changes nothing.
  r := public.record_owned_task_focus_session(owner, second, ws, 'pomodoro', 3600, 3600, 3000, 600, 'completed', 'guard-k1', now() - interval '1 hour', now());
  if (select focus_seconds from public.task_assignees where task_id = second) <> 3600 then raise exception 'FAIL 3c'; end if;
  -- Everything was counted by checkpoints: the finished session is still recorded.
  perform public.save_owned_task_focus_checkpoint(owner, third, 'guard-k2', 3600);
  r := public.record_owned_task_focus_session(owner, third, ws, 'pomodoro', 3600, 3600, 0, 3600, 'completed', 'guard-k2', now() - interval '1 hour', now());
  select * into a from public.task_assignees x where x.task_id = third;
  if not (r ->> 'recorded')::boolean or a.status <> 'todo' or a.focus_seconds <> 3600 then raise exception 'FAIL 3d: % %', r, a.status; end if;

  -- 4. One of two people finished the first task: it is still open.
  perform public.update_my_task_assignment(first, 'done');
  v_hint := null;
  begin
    perform public.update_my_task_assignment(second, 'in_progress');
  exception when others then get stacked diagnostics v_hint = pg_exception_hint;
  end;
  if v_hint is distinct from 'task_prerequisites_open' then raise exception 'FAIL 4: a half finished prerequisite must block'; end if;

  -- 5. Everyone finished it: the next one opens, and only that one.
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  perform public.update_my_task_assignment(first, 'done');
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  perform public.update_my_task_assignment(second, 'in_progress');
  v_hint := null;
  begin
    perform public.update_my_task_assignment(third, 'in_progress');
  exception when others then get stacked diagnostics v_hint = pg_exception_hint;
  end;
  if v_hint is distinct from 'task_prerequisites_open' then raise exception 'FAIL 5: third must still wait'; end if;
  perform public.update_my_task_assignment(second, 'done');
  perform public.update_my_task_assignment(third, 'done');

  -- 6. Started, then linked to an open task: it may go back or stay, not finish.
  execute 'reset role';
  insert into public.tasks (id, user_id, workspace_id, title) values (gen_random_uuid(), owner, ws, 'Late prerequisite') returning id into who;
  execute 'set local role authenticated';
  perform public.update_my_task_assignment(third, 'in_progress');
  insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (third, who, ws);
  v_hint := null;
  begin
    perform public.update_my_task_assignment(third, 'done');
  exception when others then get stacked diagnostics v_hint = pg_exception_hint;
  end;
  if v_hint is distinct from 'task_prerequisites_open' then raise exception 'FAIL 6a'; end if;
  perform public.save_task(third, '{"title":"Report 2"}', false, null, null, 'in_progress');
  -- A cancelled prerequisite no longer holds anything up.
  update public.tasks set status = 'cancelled' where id = who;
  perform public.update_my_task_assignment(third, 'done');

  -- 7. Deleting my assignment and writing it again finished is not a way around it.
  update public.tasks set status = 'todo' where id = who;
  perform public.update_my_task_assignment(third, 'todo');
  perform public.set_task_assignees(third, array[owner, editor]);
  delete from public.task_assignees where task_id = third and user_id = owner;
  insert into public.task_assignees (task_id, workspace_id, user_id, status) values (third, ws, owner, 'done');
  if (select status from public.task_assignees where task_id = third and user_id = owner) <> 'todo' then raise exception 'FAIL 7'; end if;

  -- 8. The helper reads past RLS, so it can't be called directly.
  v_hint := null;
  begin
    perform public.task_open_prerequisites(third);
    v_hint := 'called';
  exception when insufficient_privilege then null;
  end;
  if v_hint = 'called' then raise exception 'FAIL 8'; end if;

  execute 'reset role';
  raise exception 'ALL DEPENDENCY GUARD TESTS PASSED (rolled back, nothing saved)';
end;
$$;
