-- =============================================================================
-- MultiSpace · files moved between Spaces (SEC-01) regression test
-- Requires migration 20261231190000_files_move_owner_guard.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL FILES MOVE OWNER GUARD TESTS PASSED".
--   Supabase Dashboard -> SQL Editor -> paste this file -> Run (postgres role).
-- =============================================================================
do $$
declare
  a   uuid := gen_random_uuid();   -- owner of the shared Space
  e   uuid := gen_random_uuid();   -- editor of the shared Space
  ws  uuid := gen_random_uuid();   -- A's shared Space
  wa2 uuid := gen_random_uuid();   -- A's second Space
  we  uuid := gen_random_uuid();   -- E's private Space
  fa  uuid := gen_random_uuid();   -- file uploaded by A in ws
  fe  uuid := gen_random_uuid();   -- file uploaded by E in ws
  n   int;
  v_ws uuid;
  v_user uuid;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fm-a-' || a || '@test.invalid'),
         (e, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fm-e-' || e || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values
    (ws, a, 'Shared', 'work'), (wa2, a, 'A second', 'study'), (we, e, 'E private', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, e, 'editor', a);

  insert into storage.objects (bucket_id, name, owner) values
    ('space-files', a || '/' || ws || '/plan.pdf', a),
    ('space-files', e || '/' || ws || '/draft.pdf', e);
  -- (priority is set because some deployments keep files.priority NOT NULL.)
  insert into public.files (id, user_id, workspace_id, file_name, storage_path, priority) values
    (fa, a, ws, 'plan.pdf',  a || '/' || ws || '/plan.pdf', 2),
    (fe, e, ws, 'draft.pdf', e || '/' || ws || '/draft.pdf', 2);

  -- ── 1. Editor E ───────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- 1a. Cannot move the owner's file into E's private Space.
  begin
    update public.files set workspace_id = we where id = fa;
    get diagnostics n = row_count;
    failures := failures || format('[1a editor moved the owner''s file (%s row)] ', n);
  exception when insufficient_privilege then null;
  end;
  -- 1b. Cannot rewrite the uploader of the owner's file.
  begin
    update public.files set user_id = e where id = fa;
    get diagnostics n = row_count;
    failures := failures || format('[1b editor changed the uploader (%s row)] ', n);
  exception when insufficient_privilege then null;
  end;
  -- 1c. Ordinary editing of the shared file still works.
  begin
    update public.files set title = 'Renamed by editor' where id = fa;
    get diagnostics n = row_count;
    if n <> 1 then failures := failures || '[1c editor could not rename a shared file] '; end if;
  exception when others then
    failures := failures || '[1c editor rename raised: ' || sqlerrm || '] ';
  end;
  -- 1d. E may move E's own upload to E's private Space.
  begin
    update public.files set workspace_id = we where id = fe;
    get diagnostics n = row_count;
    if n <> 1 then failures := failures || '[1d uploader could not move own file] '; end if;
  exception when others then
    failures := failures || '[1d uploader move raised: ' || sqlerrm || '] ';
  end;
  execute 'reset role';

  select workspace_id, user_id into v_ws, v_user from public.files where id = fa;
  if v_ws is distinct from ws then failures := failures || '[owner''s file left the shared Space] '; end if;
  if v_user is distinct from a then failures := failures || '[owner''s file changed uploader] '; end if;

  -- ── 2. Owner A moves A's own upload between A's Spaces ────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    update public.files set workspace_id = wa2 where id = fa;
    get diagnostics n = row_count;
    if n <> 1 then failures := failures || '[2 owner could not move own file] '; end if;
  exception when others then
    failures := failures || '[2 owner move raised: ' || sqlerrm || '] ';
  end;
  -- Put it back for the next checks.
  update public.files set workspace_id = ws where id = fa;
  execute 'reset role';

  -- ── 3. Removed editor keeps no access to the owner's object ───────────────
  delete from public.workspace_members where workspace_id = ws and user_id = e;
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects
  where bucket_id = 'space-files' and name = a || '/' || ws || '/plan.pdf';
  if n <> 0 then failures := failures || '[3 removed editor can still read the owner''s object] '; end if;
  select count(*) into n from public.files where id = fa;
  if n <> 0 then failures := failures || '[3 removed editor can still see the owner''s file row] '; end if;
  execute 'reset role';

  -- ── 4. Maintenance (postgres, no end-user role) is not blocked ────────────
  perform set_config('request.jwt.claims', '', true);
  begin
    update public.files set workspace_id = wa2 where id = fa;
  exception when others then
    failures := failures || '[4 maintenance move raised: ' || sqlerrm || '] ';
  end;

  if failures <> '' then
    raise exception 'FILES MOVE OWNER GUARD TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL FILES MOVE OWNER GUARD TESTS PASSED (rolled back, nothing saved)';
end;
$$;
