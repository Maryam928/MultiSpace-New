-- =============================================================================
-- MultiSpace · Code Vault missing columns: regression test
-- Requires migration 20261231260000_code_vault_missing_columns.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL CODE VAULT TESTS PASSED".
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid(); v uuid := gen_random_uuid(); x uuid := gen_random_uuid();
  ws uuid := gen_random_uuid(); p uuid := gen_random_uuid();
  v1 uuid := gen_random_uuid(); v2 uuid := gen_random_uuid();
  n int; s text; cur uuid; failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cv-' || u || '@test.invalid'
  from unnest(array[a, v, x]) u;
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Vault', 'coding');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, v, 'viewer', a);

  -- The owner: the same values the app sends are kept.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.code_projects (id, user_id, workspace_id, project_name, repo_url, language)
  values (p, a, ws, 'Project', 'https://example.test/repo', 'Python');
  select repo_url || '/' || language into s from public.code_projects where id = p;
  if s is distinct from 'https://example.test/repo/Python' then failures := failures || '[link or language not saved] '; end if;

  insert into public.code_versions (id, user_id, project_id, version_name, version_notes, snippet_language, file_name, is_current)
  values (v1, a, p, 'v1', 'first', 'python', 'one.zip', false), (v2, a, p, 'v2', 'second', 'python', 'two.zip', false);

  -- Choosing the current version, then another one: always exactly one.
  perform public.set_current_code_version(v1);
  perform public.set_current_code_version(v2);
  select count(*) into n from public.code_versions where project_id = p and is_current;
  select current_version_id into cur from public.code_projects where id = p;
  if n <> 1 or cur is distinct from v2 then failures := failures || '[current version] '; end if;

  -- Script links are refused.
  foreach s in array array['javascript:alert(1)', E' java\nscript:alert(1)', 'DATA:text/html,x'] loop
    begin
      update public.code_projects set repo_url = s where id = p;
      failures := failures || '[unsafe link] ';
    exception when check_violation then null; end;
  end loop;

  -- Deleting the current version keeps the project and clears the pointer.
  delete from public.code_versions where id = v2;
  select count(*), max(current_version_id::text) into n, s from public.code_projects where id = p;
  if n <> 1 or s is not null then failures := failures || '[deleted version left behind] '; end if;
  perform public.set_current_code_version(v1);
  execute 'reset role';

  -- A Viewer can see the project but change nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.code_projects where id = p;
  if n <> 1 then failures := failures || '[a Viewer cannot see the project] '; end if;
  update public.code_projects set repo_url = 'https://example.test/other' where id = p;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[a Viewer edited a project] '; end if;
  begin
    insert into public.code_projects (user_id, workspace_id, project_name) values (v, ws, 'By the viewer');
    failures := failures || '[a Viewer added a project] ';
  exception when insufficient_privilege then null; end;
  begin
    perform public.set_current_code_version(v1);
    failures := failures || '[a Viewer changed the current version] ';
  exception when insufficient_privilege then null; end;
  execute 'reset role';

  -- Somebody outside the Space sees nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.code_projects where id = p;
  if n <> 0 then failures := failures || '[an outsider sees the project] '; end if;
  execute 'reset role';

  -- Deleting a project that has a current version removes its versions too.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.code_projects where id = p;
  execute 'reset role';
  select count(*) into n from public.code_versions where project_id = p;
  if n <> 0 then failures := failures || '[versions left after deleting the project] '; end if;

  if failures <> '' then raise exception 'CODE VAULT TESTS FAILED: %', failures; end if;
  raise exception 'ALL CODE VAULT TESTS PASSED';
end $$;
