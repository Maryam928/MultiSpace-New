-- =============================================================================
-- MultiSpace · Code Vault, versions added by an Editor: regression test
-- Requires migration 20261231270000_code_vault_editor_versions.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL EDITOR VERSION TESTS PASSED".
-- =============================================================================
do $$
declare
  a uuid := gen_random_uuid(); e uuid := gen_random_uuid(); v uuid := gen_random_uuid(); x uuid := gen_random_uuid();
  ws uuid := gen_random_uuid(); p uuid := gen_random_uuid();
  v1 uuid := gen_random_uuid(); v2 uuid := gen_random_uuid(); path text;
  n int; cur uuid; who uuid; failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ev-' || u || '@test.invalid'
  from unnest(array[a, e, v, x]) u;
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Shared vault', 'coding');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, e, 'editor', a), (ws, v, 'viewer', a);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.code_projects (id, user_id, workspace_id, project_name) values (p, a, ws, 'Project of the owner');
  insert into public.code_versions (id, user_id, project_id, version_name) values (v1, a, p, 'v1');
  perform public.set_current_code_version(v1);
  execute 'reset role';

  -- The Editor uploads a file, records the version and makes it current.
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  path := e || '/vault/' || p || '/1_v2.zip';
  begin
    insert into storage.objects (bucket_id, name) values ('space-files', path);
    insert into public.code_versions (id, user_id, project_id, version_name, storage_path) values (v2, e, p, 'v2', path);
    perform public.set_current_code_version(v2);
  exception when foreign_key_violation or insufficient_privilege then
    failures := failures || format('[an Editor cannot add a version: %s] ', sqlerrm);
  end;
  -- Nobody can add a version in somebody else's name.
  begin
    insert into public.code_versions (user_id, project_id, version_name) values (a, p, 'not mine');
    failures := failures || '[an Editor wrote in the name of the owner] ';
  exception when insufficient_privilege then null; end;
  execute 'reset role';

  -- The owner sees the version, its author and its file.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select user_id into who from public.code_versions where id = v2;
  select current_version_id into cur from public.code_projects where id = p;
  if who is distinct from e or cur is distinct from v2 then failures := failures || '[the owner does not see the version] '; end if;
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name = path;
  if n <> 1 then failures := failures || '[the owner cannot read the file] '; end if;
  execute 'reset role';

  -- A Viewer and an outsider still cannot add one.
  foreach who in array array[v, x] loop
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      insert into public.code_versions (user_id, project_id, version_name) values (who, p, 'no ' || who);
      failures := failures || '[a Viewer or an outsider added a version] ';
    exception when insufficient_privilege then null; end;
    execute 'reset role';
  end loop;
  perform set_config('request.jwt.claims', '', true);

  -- Deleting an account removes its versions; the project of the owner stays.
  perform set_config('ms.account_deletion', 'on', true);
  delete from auth.users where id = e;
  perform set_config('ms.account_deletion', '', true);
  select count(*) into n from public.code_versions where project_id = p;
  if n <> 1 then failures := failures || format('[%s versions after the account was deleted] ', n); end if;
  select current_version_id into cur from public.code_projects where id = p;
  if not found or cur is not null then failures := failures || '[project after the account was deleted] '; end if;

  -- Deleting the project removes its versions.
  delete from public.code_projects where id = p;
  if exists (select 1 from public.code_versions where project_id = p) then failures := failures || '[versions left behind] '; end if;

  if failures <> '' then raise exception 'EDITOR VERSION TESTS FAILED: %', failures; end if;
  raise exception 'ALL EDITOR VERSION TESTS PASSED';
end $$;
