-- =============================================================================
-- MultiSpace · Viewer / Editor role regression test
-- -----------------------------------------------------------------------------
-- Requires migration 20261130170000_space_roles_readonly.sql.
-- Runs as one transaction and ALWAYS ends with an exception, so every user,
-- space and row created here is rolled back. No live data is changed.
--
-- HOW TO RUN
--   Supabase Dashboard -> SQL Editor -> paste this file -> Run (postgres role).
--   The CLI also works but returns HTTP 400 for the intentional final exception.
--
-- HOW TO READ THE RESULT
--   Success: "ALL SPACE ROLE TESTS PASSED (rolled back, nothing saved)".
--   Failure: an error starting with "SPACE ROLE TESTS FAILED:".
-- =============================================================================

do $$
declare
  owner   uuid := gen_random_uuid();
  viewer  uuid := gen_random_uuid();
  editor  uuid := gen_random_uuid();
  legacy  uuid := gen_random_uuid();
  ws      uuid := gen_random_uuid();

  task_id uuid;
  file_id uuid;
  folder_id uuid;
  app_id uuid;
  project_id uuid;
  n int;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values
    (owner,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sr-owner-' || owner || '@test.invalid',  '{"display_name":"Role owner"}'::jsonb, now(), now()),
    (viewer, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sr-viewer-' || viewer || '@test.invalid', '{"display_name":"Role viewer"}'::jsonb, now(), now()),
    (editor, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sr-editor-' || editor || '@test.invalid', '{"display_name":"Role editor"}'::jsonb, now(), now()),
    (legacy, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sr-legacy-' || legacy || '@test.invalid', '{"display_name":"Legacy member"}'::jsonb, now(), now());

  -- Code projects require a coding space; the other tables work there too.
  insert into public.workspaces (id, user_id, name, type)
  values (ws, owner, 'Role test space', 'coding');

  insert into public.workspace_members (workspace_id, user_id, role, invited_by)
  values
    (ws, viewer, 'viewer', owner),
    (ws, editor, 'editor', owner),
    (ws, legacy, 'member', owner); -- legacy rows must remain read-only

  -- Seed one row of each writable type as the owner (runs as postgres).
  insert into public.tasks (workspace_id, user_id, title)
  values (ws, owner, 'Owner task') returning id into task_id;

  insert into public.files (workspace_id, user_id, file_name, storage_path, priority)
  values (ws, owner, 'owner.pdf', owner || '/' || ws || '/owner.pdf', 2) returning id into file_id;

  insert into public.file_folders (workspace_id, user_id, name)
  values (ws, owner, 'Owner folder') returning id into folder_id;

  insert into public.connected_apps (workspace_id, user_id, app_name, app_url)
  values (ws, owner, 'Owner app', 'https://example.invalid') returning id into app_id;

  insert into public.code_projects (workspace_id, user_id, project_name)
  values (ws, owner, 'Owner project') returning id into project_id;

  -- ── Viewer: can read everything, cannot write anything ─────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  if public.can_write_space(ws) then
    failures := failures || '[can_write_space() is true for viewer] ';
  end if;
  if public.storage_path_writable(viewer || '/' || ws || '/notes.pdf') then
    failures := failures || '[storage_path_writable() is true for viewer] ';
  end if;
  if public.storage_path_writable('code-vault/' || viewer || '/' || project_id || '/v1.zip') then
    failures := failures || '[viewer can write a code-vault path in a read-only space] ';
  end if;

  select count(*) into n from public.tasks where workspace_id = ws;
  if n <> 1 then failures := failures || format('[viewer sees %s tasks, expected 1] ', n); end if;
  select count(*) into n from public.files where workspace_id = ws;
  if n <> 1 then failures := failures || format('[viewer sees %s files, expected 1] ', n); end if;
  select count(*) into n from public.file_folders where workspace_id = ws;
  if n <> 1 then failures := failures || format('[viewer sees %s folders, expected 1] ', n); end if;
  select count(*) into n from public.connected_apps where workspace_id = ws;
  if n <> 1 then failures := failures || format('[viewer sees %s apps, expected 1] ', n); end if;
  select count(*) into n from public.code_projects where workspace_id = ws;
  if n <> 1 then failures := failures || format('[viewer sees %s projects, expected 1] ', n); end if;

  begin
    insert into public.tasks (workspace_id, user_id, title) values (ws, viewer, 'Viewer task');
    failures := failures || '[viewer inserted a task] ';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.files (workspace_id, user_id, file_name, priority) values (ws, viewer, 'viewer.pdf', 2);
    failures := failures || '[viewer inserted a file row] ';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.file_folders (workspace_id, user_id, name) values (ws, viewer, 'Viewer folder');
    failures := failures || '[viewer inserted a folder] ';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.connected_apps (workspace_id, user_id, app_name, app_url) values (ws, viewer, 'Viewer app', 'https://viewer.invalid');
    failures := failures || '[viewer inserted an app] ';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.code_projects (workspace_id, user_id, project_name) values (ws, viewer, 'Viewer project');
    failures := failures || '[viewer inserted a project] ';
  exception when insufficient_privilege then null;
  end;

  update public.tasks set title = 'Hacked by viewer' where id = task_id;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[viewer updated a task] '; end if;

  delete from public.tasks where id = task_id;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[viewer deleted a task] '; end if;

  delete from public.files where id = file_id;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[viewer deleted a file row] '; end if;

  delete from public.file_folders where id = folder_id;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[viewer deleted a folder] '; end if;

  delete from public.connected_apps where id = app_id;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[viewer deleted an app] '; end if;

  delete from public.code_projects where id = project_id;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[viewer deleted a project] '; end if;

  execute 'reset role';

  -- ── Legacy member: still treated as read-only ─────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', legacy, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if public.can_write_space(ws) then
    failures := failures || '[legacy member role was silently upgraded to editor] ';
  end if;
  execute 'reset role';

  -- ── Editor: full write access to space content ────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  if not public.can_write_space(ws) then
    failures := failures || '[editor cannot write to the shared space] ';
  end if;
  if not public.storage_path_writable(editor || '/' || ws || '/notes.pdf') then
    failures := failures || '[editor cannot write a space-files path] ';
  end if;

  begin
    insert into public.tasks (workspace_id, user_id, title) values (ws, editor, 'Editor task') returning id into task_id;
  exception when others then
    failures := failures || format('[editor could not insert a task: %s] ', SQLERRM);
  end;
  begin
    insert into public.files (workspace_id, user_id, file_name, storage_path, priority) values (ws, editor, 'editor.pdf', editor || '/' || ws || '/editor.pdf', 2) returning id into file_id;
  exception when others then
    failures := failures || format('[editor could not insert a file row: %s] ', SQLERRM);
  end;
  begin
    insert into public.file_folders (workspace_id, user_id, name) values (ws, editor, 'Editor folder') returning id into folder_id;
  exception when others then
    failures := failures || format('[editor could not insert a folder: %s] ', SQLERRM);
  end;
  begin
    insert into public.connected_apps (workspace_id, user_id, app_name, app_url) values (ws, editor, 'Editor app', 'https://editor.invalid') returning id into app_id;
  exception when others then
    failures := failures || format('[editor could not insert an app: %s] ', SQLERRM);
  end;
  begin
    insert into public.code_projects (workspace_id, user_id, project_name) values (ws, editor, 'Editor project') returning id into project_id;
  exception when others then
    failures := failures || format('[editor could not insert a project: %s] ', SQLERRM);
  end;

  if not public.storage_path_writable('code-vault/' || editor || '/' || project_id || '/v1.zip') then
    failures := failures || '[editor cannot write a code-vault path] ';
  end if;

  update public.tasks set title = 'Editor task updated' where id = task_id;
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[editor could not update own task] '; end if;

  delete from public.file_folders where id = folder_id;
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[editor could not delete own folder] '; end if;

  execute 'reset role';

  if failures <> '' then
    raise exception 'SPACE ROLE TESTS FAILED: %', failures;
  end if;

  raise exception 'ALL SPACE ROLE TESTS PASSED (rolled back, nothing saved)';
end;
$$;
