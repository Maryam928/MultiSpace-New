-- =============================================================================
-- MultiSpace · safe saving, shared Spaces and smaller fixes: regression test
-- Requires migration 20261231250000_safe_saving_and_access_fixes.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL SAFE SAVING TESTS PASSED".
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid(); e uuid := gen_random_uuid(); v uuid := gen_random_uuid(); x uuid := gen_random_uuid();
  ws uuid := gen_random_uuid(); wx uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); ev uuid := gen_random_uuid();
  j uuid := gen_random_uuid(); ci uuid := gen_random_uuid(); p uuid := gen_random_uuid();
  v1 uuid := gen_random_uuid(); v2 uuid := gen_random_uuid();
  base jsonb; r jsonb; n int; s text; failures text := ''; dl timestamptz := now() + interval '2 days';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ss-' || u || '@test.invalid'
  from unnest(array[a, e, v, x]) u;
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Saving', 'work'), (wx, x, 'Private', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, e, 'editor', a), (ws, v, 'viewer', a);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- BUG-12: the same form sent twice is one task, with the last text.
  perform public.save_task(t1, jsonb_build_object('workspace_id', ws, 'title', 'One', 'priority', 2, 'estimated_minutes', 45, 'deadline', dl), true);
  perform public.save_task(t1, jsonb_build_object('workspace_id', ws, 'title', 'One fixed', 'priority', 2, 'estimated_minutes', 45, 'deadline', dl), true, null, array[a, e]);
  select count(*), max(title) into n, s from public.tasks where workspace_id = ws;
  if n <> 1 or s <> 'One fixed' then failures := failures || format('[repeat: %s tasks, "%s"] ', n, s); end if;
  select count(*) into n from public.task_assignees where task_id = t1 and estimated_minutes = 45;
  if n <> 2 then failures := failures || '[repeat: assignees] '; end if;

  -- BUG-13: an assignee who cannot be assigned: nothing is saved.
  begin
    perform public.save_task(t2, jsonb_build_object('workspace_id', ws, 'title', 'Ghost', 'deadline', dl), true, null, array[a, x]);
    failures := failures || '[outsider was assigned] ';
  exception when check_violation then null; end;
  if exists (select 1 from public.tasks where id = t2) then failures := failures || '[ghost task] '; end if;
  -- BUG-14
  begin
    perform public.save_task(t1, '{"title":"Half"}', false, null, array[a, x]);
  exception when check_violation then null; end;
  select title into s from public.tasks where id = t1;
  if s <> 'One fixed' then failures := failures || '[half saved edit] '; end if;

  -- BUG-15
  select to_jsonb(t) into base from public.tasks t where id = t1;
  update public.tasks set title = 'By the other person' where id = t1;
  begin
    perform public.save_task(t1, '{"title":"Mine"}', false, base);
    failures := failures || '[overwrote newer text] ';
  exception when raise_exception then
    get stacked diagnostics s = pg_exception_hint;
    if s <> 'task_conflict' then raise; end if;
  end;
  perform public.save_task(t1, '{"description":"Mine"}', false, base);
  select title || '/' || description into s from public.tasks where id = t1;
  if s <> 'By the other person/Mine' then failures := failures || '[different fields were not merged] '; end if;

  -- BUG-32
  begin
    insert into public.tasks (user_id, workspace_id, title, deadline, arrival_at) values (a, ws, 'Dates', now() + interval '1 hour', now() + interval '2 hours');
    failures := failures || '[deadline before available from] ';
  exception when check_violation then null; end;
  insert into public.tasks (user_id, workspace_id, title, deadline, arrival_at) values (a, ws, 'Late', now() - interval '1 day', now());

  -- BUG-18
  execute 'reset role';
  insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id) values (v, 'task', t1, ws);
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  perform public.set_owner_shared_item_visibility('task', t1, true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.set_owner_shared_item_visibility('task', t1, false);
  select count(*) filter (where user_id = e), count(*) filter (where user_id = v) || '' into n, s from public.user_hidden_items where entity_id = t1;
  if n <> 0 then failures := failures || '[still hidden for the Editor] '; end if;
  if s <> '1' then failures := failures || '[the Viewer''s personal choice was removed] '; end if;

  -- BUG-24, part 1: a Journey tied to the Space, with a photo.
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.journeys (id, user_id, workspace_id, title) values (j, e, ws, 'Mine');
  insert into public.important_events (id, user_id, workspace_id, title, starts_at) values (ev, e, ws, 'Left behind', now() + interval '1 day');
  begin
    insert into public.journeys (user_id, workspace_id, title) values (e, wx, 'Foreign');
    failures := failures || '[Journey in a foreign Space] ';
  exception when insufficient_privilege then null; end;
  insert into public.journey_checkins (id, journey_id, description) values (ci, j, 'd');
  insert into public.journey_checkin_media (checkin_id, user_id, storage_path, file_name, mime_type, file_size)
  values (ci, e, e || '/journey/a.png', 'a.png', 'image/png', 4);
  execute 'reset role';
  delete from public.workspace_members where workspace_id = ws and user_id = e;
  execute 'set local role authenticated';
  update public.journeys set title = 'Renamed' where id = j;
  select title into s from public.journeys where id = j;
  if s is distinct from 'Renamed' then failures := failures || '[own Journey is stuck] '; end if;
  begin
    update public.journeys set workspace_id = wx where id = j;
    failures := failures || '[Journey moved into a foreign Space] ';
  exception when insufficient_privilege then null; end;
  -- BUG-25
  delete from public.journeys where id = j;
  execute 'reset role';
  select count(*) into n from public.storage_cleanup_jobs where object_path = e || '/journey/a.png' and object_owner = e;
  if n <> 1 then failures := failures || '[photo not queued for cleanup] '; end if;

  -- BUG-20: a Viewer cannot, the Owner can.
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  delete from public.important_events where id = ev;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select count(*) into n from public.important_events where id = ev;
  if n <> 1 then failures := failures || '[a Viewer deleted an event] '; end if;
  delete from public.important_events where id = ev;
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[the Owner cannot delete the event] '; end if;

  -- BUG-30, 39
  insert into public.code_projects (id, user_id, workspace_id, project_name) values (p, a, ws, 'Vault');
  insert into public.code_versions (id, user_id, project_id, version_name, is_current) values (v1, a, p, 'v1', true), (v2, a, p, 'v2', true);
  perform public.set_current_code_version(v1);
  select count(*) filter (where is_current), max(id::text) filter (where is_current) into n, s from public.code_versions where project_id = p;
  if n <> 1 or s <> v1::text then failures := failures || '[current version] '; end if;
  begin
    insert into public.code_versions (user_id, project_id, version_name) values (a, p, ' V2 ');
    failures := failures || '[version name used twice] ';
  exception when unique_violation then null; end;

  -- BUG-37
  foreach s in array array['javascript:alert(1)', E' java\nscript:alert(1)', 'DATA:text/html,x'] loop
    begin
      insert into public.connected_apps (user_id, workspace_id, app_name, app_url) values (a, ws, 'bad', s);
      failures := failures || '[unsafe link] ';
    exception when check_violation then null; end;
  end loop;
  insert into public.connected_apps (user_id, workspace_id, app_name, app_url) values (a, ws, 'ok', 'https://example.test/?q=javascript:x');

  -- BUG-31: own row only.
  perform 1 from public.profiles where id = a;
  if found then
    update public.profiles set ui_preferences = '{"preset":"plum"}' where id = a;
    get diagnostics n = row_count;
    if n <> 1 then failures := failures || '[preferences not saved] '; end if;
  end if;
  execute 'reset role';

  -- A Viewer gets nothing new.
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.save_task(t1, '{"title":"Viewer"}');
    failures := failures || '[a Viewer edited a task] ';
  exception when insufficient_privilege then null; end;
  begin
    perform public.set_current_code_version(v2);
    failures := failures || '[a Viewer changed the current version] ';
  exception when insufficient_privilege then null; end;
  execute 'reset role';

  if failures <> '' then raise exception 'SAFE SAVING TESTS FAILED: %', failures; end if;
  raise exception 'ALL SAFE SAVING TESTS PASSED';
end $$;
