-- =============================================================================
-- MultiSpace · Personal Trash regression test
-- -----------------------------------------------------------------------------
-- Requires migrations 20261211120000_personal_trash_and_storage_cleanup.sql
-- and 20261211130000_personal_trash_followups.sql.
-- Inserts one fake row in storage.objects (bucket 'space-files' must exist);
-- it is rolled back with everything else.
-- Runs as one transaction and ALWAYS ends with an exception, so every user,
-- space and row created here is rolled back. No live data is changed.
--
-- HOW TO RUN
--   Supabase Dashboard -> SQL Editor -> paste this file -> Run (postgres role).
--   Run it on a development / staging project first, never on Production data.
--
-- HOW TO READ THE RESULT
--   Success: "ALL PERSONAL TRASH TESTS PASSED (rolled back, nothing saved)".
--   Failure: an error starting with "PERSONAL TRASH TESTS FAILED:".
-- =============================================================================

do $$
declare
  owner    uuid := gen_random_uuid();
  editor   uuid := gen_random_uuid();
  viewer   uuid := gen_random_uuid();
  outsider uuid := gen_random_uuid();
  ws       uuid := gen_random_uuid();
  other_ws uuid := gen_random_uuid();

  task_id        uuid;
  editor_file_id uuid;
  owner_file_id  uuid;
  editor_file2   uuid;
  owner_file3    uuid;
  editor_path2   text;
  job            public.storage_cleanup_jobs%rowtype;
  n int;
  i int;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values
    (owner,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pt-owner-' || owner || '@test.invalid',       '{"display_name":"Trash owner"}'::jsonb, now(), now()),
    (editor,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pt-editor-' || editor || '@test.invalid',     '{"display_name":"Trash editor"}'::jsonb, now(), now()),
    (viewer,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pt-viewer-' || viewer || '@test.invalid',     '{"display_name":"Trash viewer"}'::jsonb, now(), now()),
    (outsider, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pt-outsider-' || outsider || '@test.invalid', '{"display_name":"Outsider"}'::jsonb, now(), now());

  insert into public.workspaces (id, user_id, name, type)
  values (ws, owner, 'Trash test space', 'work'),
         (other_ws, outsider, 'Outsider space', 'work');

  insert into public.workspace_members (workspace_id, user_id, role, invited_by)
  values (ws, editor, 'editor', owner), (ws, viewer, 'viewer', owner);

  insert into public.tasks (workspace_id, user_id, title)
  values (ws, owner, 'Shared task') returning id into task_id;

  insert into public.files (workspace_id, user_id, file_name, storage_path, priority)
  values (ws, editor, 'editor.pdf', editor || '/' || ws || '/editor.pdf', 2) returning id into editor_file_id;
  insert into public.files (workspace_id, user_id, file_name, storage_path, priority)
  values (ws, owner, 'owner.pdf', owner || '/' || ws || '/owner.pdf', 2) returning id into owner_file_id;
  editor_path2 := editor || '/' || ws || '/still-in-storage.pdf';
  insert into public.files (workspace_id, user_id, file_name, storage_path, priority)
  values (ws, editor, 'still-in-storage.pdf', editor_path2, 2) returning id into editor_file2;
  insert into public.files (workspace_id, user_id, file_name, storage_path, priority)
  values (ws, owner, 'owner-shared.pdf', owner || '/' || ws || '/owner-shared.pdf', 2) returning id into owner_file3;
  -- A real-looking object, so the server sees it is still in storage.
  insert into storage.objects (bucket_id, name, owner) values ('space-files', editor_path2, editor);

  -- ── Viewer hides a task: personal only ─────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (viewer, 'task', task_id, ws);
  exception when others then
    failures := failures || format('[viewer could not hide a task: %s] ', SQLERRM);
  end;

  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (owner, 'task', task_id, ws);
    failures := failures || '[viewer hid an item for another user] ';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (viewer, 'space', other_ws, other_ws);
    failures := failures || '[viewer hid a space they are not a member of] ';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (viewer, 'space', ws, other_ws);
    failures := failures || '[hidden space accepted a different workspace_id] ';
  exception when others then null;
  end;

  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (viewer, 'task', gen_random_uuid(), ws);
    failures := failures || '[hid a task that does not exist] ';
  exception when others then null;
  end;

  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (viewer, 'space', ws, ws);
  exception when others then
    failures := failures || format('[viewer could not hide the space itself: %s] ', SQLERRM);
  end;

  -- Viewer cannot delete permanently.
  begin
    perform public.purge_entity('task', task_id, false);
    failures := failures || '[viewer purged a task] ';
  exception when insufficient_privilege then null;
  end;

  -- Viewer + forget_memory: refused either way (0A000 before the memory
  -- migration, 42501 after it — a viewer can never purge).
  begin
    perform public.purge_entity('task', task_id, true);
    failures := failures || '[viewer purge with forget_memory was accepted] ';
  exception when feature_not_supported then null;
           when insufficient_privilege then null;
  end;

  execute 'reset role';

  -- ── Editor still sees the task (hiding is personal) ────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into n from public.user_hidden_items;
  if n <> 0 then failures := failures || format('[editor sees %s hidden rows of others] ', n); end if;

  select count(*) into n from public.tasks where id = task_id;
  if n <> 1 then failures := failures || '[hidden task disappeared for another member] '; end if;

  -- Since 20261225130000_editor_shared_content.sql an Editor may delete any
  -- file in a Space they can write to (uses a separate file so later checks keep theirs).
  begin
    perform public.purge_entity('file', owner_file3, false);
  exception when others then
    failures := failures || format('[editor could not purge a shared file: %s] ', SQLERRM);
  end;

  -- Editor purges the task: shared deletion + every user's hidden row cleaned up.
  begin
    perform public.purge_entity('task', task_id, false);
  exception when others then
    failures := failures || format('[editor could not purge a task: %s] ', SQLERRM);
  end;

  -- Unknown id → not found, never silent success.
  begin
    perform public.purge_entity('task', gen_random_uuid(), false);
    failures := failures || '[purge of a missing task did not raise] ';
  exception when no_data_found then null;
  end;

  execute 'reset role';

  select count(*) into n from public.user_hidden_items where entity_type = 'task' and entity_id = task_id;
  if n <> 0 then failures := failures || '[hidden rows of a purged task were not cleaned up] '; end if;

  -- ── Owner purges another member''s file → outbox job ───────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  begin
    perform public.purge_entity('file', editor_file_id, false);
  exception when others then
    failures := failures || format('[owner could not purge a member file: %s] ', SQLERRM);
  end;

  select count(*) into n from public.storage_cleanup_jobs
  where source_file_id = editor_file_id and requested_by = owner and object_owner = editor and status = 'pending';
  if n <> 1 then failures := failures || '[purging a file did not enqueue its storage cleanup job] '; end if;

  -- The object does not exist in storage.objects in this test, so completing
  -- the job must mark it done (the server checks, not the client).
  begin
    perform public.complete_storage_cleanup_job(
      (select id from public.storage_cleanup_jobs where source_file_id = editor_file_id), null);
  exception when others then
    failures := failures || format('[owner could not complete own cleanup job: %s] ', SQLERRM);
  end;

  select count(*) into n from public.storage_cleanup_jobs where source_file_id = editor_file_id and status = 'done';
  if n <> 1 then failures := failures || '[cleanup job not marked done after the object was gone] '; end if;

  execute 'reset role';

  -- Uploader (editor) can also see that job; the viewer cannot.
  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.storage_cleanup_jobs;
  if n <> 0 then failures := failures || '[viewer can see cleanup jobs of others] '; end if;
  begin
    perform public.retry_storage_cleanup_job((select id from public.storage_cleanup_jobs limit 1));
  exception when others then null;
  end;
  execute 'reset role';

  -- ── Losing access keeps the member''s hidden rows (with their snapshot) ─────
  select count(*) into n from public.user_hidden_items where user_id = viewer and workspace_id = ws;
  delete from public.workspace_members where workspace_id = ws and user_id = viewer;
  if (select count(*) from public.user_hidden_items where user_id = viewer and workspace_id = ws) <> n or n = 0 then
    failures := failures || '[hidden rows were removed when the member lost access] ';
  end if;
  if not exists (select 1 from public.user_hidden_items
                 where user_id = viewer and entity_type = 'space' and entity_id = ws and label = 'Trash test space') then
    failures := failures || '[hidden space row has no display snapshot] ';
  end if;

  -- The former member still sees and can remove their own rows; cannot add new ones.
  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.user_hidden_items where workspace_id = ws;
  if n = 0 then failures := failures || '[former member cannot read their kept hidden rows] '; end if;
  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
    values (viewer, 'file', owner_file_id, ws);
    failures := failures || '[former member could hide a new item] ';
  exception when others then null;
  end;
  execute 'reset role';

  -- ── Deleting the Space cascades: remaining file → outbox job ──────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.purge_entity('space', ws, false);
  exception when others then
    failures := failures || format('[owner could not purge the space: %s] ', SQLERRM);
  end;
  execute 'reset role';

  select count(*) into n from public.storage_cleanup_jobs where source_file_id = owner_file_id and status = 'pending';
  if n <> 1 then failures := failures || '[space deletion did not enqueue its files for storage cleanup] '; end if;

  select count(*) into n from public.user_hidden_items where workspace_id = ws;
  if n <> 0 then failures := failures || '[hidden rows survived the space deletion] '; end if;

  -- ── Space gone, member's object still in storage → handed to the uploader ──
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  for i in 1..6 loop
    job := public.complete_storage_cleanup_job(
      (select id from public.storage_cleanup_jobs where object_path = editor_path2), 'not allowed');
  end loop;
  execute 'reset role';
  if job.status <> 'pending' or job.attempts <> 0 or not job.awaiting_uploader then
    failures := failures || format('[owner attempts after space deletion changed the job: status=%s attempts=%s awaiting=%s] ',
                                   job.status, job.attempts, job.awaiting_uploader);
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.storage_cleanup_jobs where object_path = editor_path2 and awaiting_uploader;
  if n <> 1 then failures := failures || '[uploader cannot see the job handed to them] '; end if;
  job := public.complete_storage_cleanup_job((select id from public.storage_cleanup_jobs where object_path = editor_path2), 'transient');
  if job.attempts <> 1 or job.awaiting_uploader or job.status <> 'pending' then
    failures := failures || '[uploader attempt was not counted correctly] ';
  end if;
  execute 'reset role';

  -- Simulate "the uploader removed the object". Supabase blocks direct DELETE on
  -- storage.objects (storage.protect_delete), so move it off the path instead:
  -- for the server check, nothing exists at editor_path2 any more. Rolled back.
  update storage.objects set name = editor_path2 || '.removed-by-test'
  where bucket_id = 'space-files' and name = editor_path2;
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  job := public.complete_storage_cleanup_job((select id from public.storage_cleanup_jobs where object_path = editor_path2), null);
  execute 'reset role';
  if job.status <> 'done' then failures := failures || '[uploader could not finish the handed-off job] '; end if;

  -- Uploader account gone → needs_admin, never a silent failure.
  insert into storage.objects (bucket_id, name, owner) values ('space-files', editor_path2 || '.orphan', null);
  insert into public.storage_cleanup_jobs (bucket_id, object_path, requested_by, object_owner, file_name)
  values ('space-files', editor_path2 || '.orphan', owner, null, 'orphan.pdf');
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  job := public.complete_storage_cleanup_job((select id from public.storage_cleanup_jobs where object_path = editor_path2 || '.orphan'), null);
  execute 'reset role';
  if job.status <> 'needs_admin' then failures := failures || '[orphaned object was not marked needs_admin] '; end if;

  if failures <> '' then
    raise exception 'PERSONAL TRASH TESTS FAILED: %', failures;
  end if;

  raise exception 'ALL PERSONAL TRASH TESTS PASSED (rolled back, nothing saved)';
end;
$$;
