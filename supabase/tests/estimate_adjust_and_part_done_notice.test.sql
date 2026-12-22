-- =============================================================================
-- MultiSpace · adjust my estimate + "finished their part" notification: regression test
-- Requires migration 20261231300000_estimate_adjust_and_part_done_notice.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL ESTIMATE ADJUST TESTS PASSED".
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid();  e uuid := gen_random_uuid();
  ws uuid := gen_random_uuid();
  t_shared uuid := gen_random_uuid(); t_solo uuid := gen_random_uuid();
  k text := 'ea_test_' || gen_random_uuid();
  m public.task_assignees%rowtype; n int; v_meta jsonb; failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ea-' || x || '@test.invalid'
  from unnest(array[a, e]) x;
  insert into public.profiles (id, display_name) values (a, 'Amira'), (e, 'Eman')
  on conflict (id) do update set display_name = excluded.display_name;
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Adjust', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, e, 'editor', a);
  insert into public.tasks (id, user_id, workspace_id, title, status, priority, estimated_minutes) values
    (t_shared, a, ws, 'Shared', 'todo', 3, 60), (t_solo, a, ws, 'Solo', 'todo', 3, 30);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_task_assignees(t_shared, array[a, e]);

  -- Add before any work: the first estimate moves too.
  perform public.adjust_my_task_estimate(t_shared, 15);
  select * into m from public.task_assignees where task_id = t_shared and user_id = a;
  if m.estimated_minutes <> 75 or m.original_estimated_minutes <> 75 then
    failures := failures || format('[add before work: %s left, first %s] ', m.estimated_minutes, m.original_estimated_minutes); end if;

  -- Work 10 minutes, then add: only what is left moves, the first estimate stays.
  perform public.record_owned_task_focus_session(a, t_shared, ws, 'pomodoro', 1500, 600, 600, 0, 'stopped', k || '1');
  perform public.adjust_my_task_estimate(t_shared, 5);
  select * into m from public.task_assignees where task_id = t_shared and user_id = a;
  if m.estimated_minutes <> 70 or m.original_estimated_minutes <> 75 then
    failures := failures || format('[add after work: %s left, first %s] ', m.estimated_minutes, m.original_estimated_minutes); end if;

  -- Taking off more than is left is refused.
  begin
    perform public.adjust_my_task_estimate(t_shared, -71);
    failures := failures || '[took off more than was left] ';
  exception when others then
    if sqlerrm not like '%at most the time that is left%' then failures := failures || format('[wrong refusal: %s] ', sqlerrm); end if;
  end;
  -- Zero is refused.
  begin
    perform public.adjust_my_task_estimate(t_shared, 0);
    failures := failures || '[zero accepted] ';
  exception when others then null;
  end;

  -- Taking off all that is left finishes my part; the other person is told, I am not.
  perform public.adjust_my_task_estimate(t_shared, -70);
  select * into m from public.task_assignees where task_id = t_shared and user_id = a;
  if m.estimated_minutes <> 0 or m.status <> 'done' then
    failures := failures || format('[take off all: %s left, %s] ', m.estimated_minutes, m.status); end if;
  if (select status from public.tasks where id = t_shared) = 'done' then
    failures := failures || '[whole task done while the other part is open] '; end if;

  execute 'reset role';
  select count(*), (array_agg(source_metadata))[1] into n, v_meta from public.app_notifications
  where user_id = e and source_metadata ->> 'kind' = 'task_part_done' and source_metadata ->> 'task_id' = t_shared::text;
  if n <> 1 or v_meta ->> 'person_name' <> 'Amira' or (v_meta ->> 'person_id')::uuid <> a then
    failures := failures || format('[other person notice: %s, %s] ', n, v_meta); end if;
  select count(*) into n from public.app_notifications
  where user_id = a and source_metadata ->> 'kind' = 'task_part_done';
  if n <> 0 then failures := failures || '[the person who finished was notified] '; end if;
  execute 'set local role authenticated';

  -- Adding time to a finished part opens it again.
  perform public.adjust_my_task_estimate(t_shared, 10);
  select * into m from public.task_assignees where task_id = t_shared and user_id = a;
  if m.estimated_minutes <> 10 or m.status <> 'todo' then
    failures := failures || format('[reopen by adding: %s left, %s] ', m.estimated_minutes, m.status); end if;

  -- A task only I work on: finishing it tells nobody.
  perform public.adjust_my_task_estimate(t_solo, -30);
  if (select status from public.tasks where id = t_solo) <> 'done' then failures := failures || '[solo task not done] '; end if;
  execute 'reset role';
  select count(*) into n from public.app_notifications
  where source_metadata ->> 'kind' = 'task_part_done' and source_metadata ->> 'task_id' = t_solo::text;
  if n <> 0 then failures := failures || '[solo task sent a part notice] '; end if;

  -- Someone not on the task cannot change it.
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.adjust_my_task_estimate(t_solo, 10);
    failures := failures || '[non-assignee changed the estimate] ';
  exception when others then null;
  end;
  execute 'reset role';

  if failures <> '' then raise exception 'ESTIMATE ADJUST TESTS FAILED: %', failures; end if;
  raise exception 'ALL ESTIMATE ADJUST TESTS PASSED';
end $$;
