-- =============================================================================
-- Folder isolation & integrity test. Requires 20261129150000_file_folders.sql.
-- One transaction, always ends with an exception → nothing is saved.
-- Success message: "ALL FILE FOLDER TESTS PASSED".
-- =============================================================================
do $$
declare
  a  uuid := gen_random_uuid();   -- owner of space wa
  b  uuid := gen_random_uuid();   -- stranger (owns wb)
  m  uuid := gen_random_uuid();   -- member of wa
  wa uuid := gen_random_uuid();
  wb uuid := gen_random_uuid();
  fa uuid := gen_random_uuid();   -- A's folder in wa
  fsub uuid := gen_random_uuid(); -- sub-folder of fa
  fb uuid := gen_random_uuid();   -- B's folder in wb
  fm uuid;                        -- folder created by M
  file_a uuid := gen_random_uuid();
  n  int;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ff-a-' || a || '@test.invalid'),
         (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ff-b-' || b || '@test.invalid'),
         (m, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ff-m-' || m || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (wa, a, 'A space', 'study'), (wb, b, 'B space', 'work');
  insert into public.workspace_members (workspace_id, user_id) values (wa, m);
  insert into public.file_folders (id, workspace_id, user_id, name) values (fa, wa, a, 'Lectures'), (fb, wb, b, 'B docs');
  insert into public.file_folders (id, workspace_id, user_id, parent_id, name) values (fsub, wa, a, fa, 'Week 1');
  insert into public.files (id, workspace_id, user_id, file_name, storage_path, folder_id) values (file_a, wa, a, 'notes.pdf', a || '/' || wa || '/notes.pdf', fsub);

  -- ── Integrity (as owner of the tables) ────────────────────────────────────
  begin
    update public.files set folder_id = fb where id = file_a;
    failures := failures || '[file moved into a folder of another space] ';
  exception when check_violation then null;
  end;
  begin
    update public.file_folders set parent_id = fsub where id = fa;
    failures := failures || '[folder moved inside its own child] ';
  exception when check_violation then null;
  end;
  begin
    insert into public.file_folders (workspace_id, user_id, parent_id, name) values (wb, b, fa, 'cross');
    failures := failures || '[sub-folder created under another space''s folder] ';
  exception when check_violation then null;
  end;
  begin
    insert into public.file_folders (workspace_id, user_id, name) values (wa, a, '  lectures ');
    failures := failures || '[duplicate sibling folder name accepted] ';
  exception when unique_violation then null;
  end;

  -- ── Stranger B ────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.file_folders where workspace_id = wa;
  if n <> 0 then failures := failures || format('[B sees %s of A''s folders] ', n); end if;
  begin
    insert into public.file_folders (workspace_id, user_id, name) values (wa, b, 'intruder');
    failures := failures || '[B created a folder in A''s space] ';
  exception when insufficient_privilege then null;
  end;
  update public.file_folders set name = 'hacked' where id = fa;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[B renamed A''s folder] '; end if;
  delete from public.file_folders where id = fa;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[B deleted A''s folder] '; end if;
  execute 'reset role';

  -- ── Member M ──────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.file_folders where workspace_id = wa;
  if n <> 2 then failures := failures || format('[M sees %s folders, expected 2] ', n); end if;
  insert into public.file_folders (workspace_id, user_id, name) values (wa, m, 'Shared by M') returning id into fm;
  update public.file_folders set name = 'mine now' where id = fa;
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[member renamed the owner''s folder] '; end if;
  update public.file_folders set name = 'Renamed by M' where id = fm;
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[member could not rename own folder] '; end if;
  execute 'reset role';

  -- ── Owner A ───────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.file_folders set name = 'Owner tidied' where id = fm;
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[space owner could not rename a member''s folder] '; end if;
  update public.files set folder_id = fa where id = file_a;
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[owner could not move own file between folders] '; end if;
  -- Deleting a folder keeps its files (moved to the main files) and removes sub-folders.
  update public.files set folder_id = fsub where id = file_a;
  delete from public.file_folders where id = fa;
  select count(*) into n from public.files where id = file_a and folder_id is null;
  if n <> 1 then failures := failures || '[file was not moved back to the main files after folder delete] '; end if;
  select count(*) into n from public.file_folders where id = fsub;
  if n <> 0 then failures := failures || '[sub-folder survived its parent''s deletion] '; end if;
  execute 'reset role';

  -- ── Anonymous ─────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.file_folders;
    failures := failures || '[anon could query folders] ';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  if failures <> '' then
    raise exception 'FILE FOLDER TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL FILE FOLDER TESTS PASSED (rolled back, nothing saved)';
end;
$$;
