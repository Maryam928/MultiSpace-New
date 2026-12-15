-- =============================================================================
-- Storage isolation test for the `space-files` bucket.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL SPACE-FILES STORAGE TESTS PASSED".
-- Deletes set storage.allow_delete_query, exactly like the Storage API does.
-- =============================================================================
do $$
declare
  a  uuid := gen_random_uuid();   -- owner
  b  uuid := gen_random_uuid();   -- stranger
  m  uuid := gen_random_uuid();   -- member of A's space
  wa uuid := gen_random_uuid();
  wb uuid := gen_random_uuid();
  n  int;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'st-a-' || a || '@test.invalid'),
         (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'st-b-' || b || '@test.invalid'),
         (m, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'st-m-' || m || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (wa, a, 'A space', 'study'), (wb, b, 'B space', 'work');
  insert into public.workspace_members (workspace_id, user_id) values (wa, m);

  insert into storage.objects (bucket_id, name, owner) values
    ('space-files', a || '/' || wa || '/notes.pdf', a),
    ('space-files', a || '/avatars/me.png', a),
    ('space-files', a || '/vault/' || gen_random_uuid() || '/v1.zip', a),
    ('space-files', b || '/' || wb || '/b.pdf', b);
  -- Since 20261221120000 a Space-folder object is readable only through its files row.
  -- (priority is set because some deployments keep files.priority NOT NULL.)
  insert into public.files (user_id, workspace_id, file_name, storage_path, priority) values
    (a, wa, 'notes.pdf', a || '/' || wa || '/notes.pdf', 2),
    (b, wb, 'b.pdf', b || '/' || wb || '/b.pdf', 2);

  -- ── Stranger B ────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name like a || '/%';
  if n <> 0 then failures := failures || format('[B can see %s of A''s files] ', n); end if;
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name like b || '/%';
  if n <> 1 then failures := failures || format('[B sees %s own files, expected 1] ', n); end if;
  update storage.objects set metadata = '{"x":1}' where bucket_id = 'space-files' and name like a || '/%';
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[B overwrote A''s files] '; end if;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('space-files', a || '/' || wa || '/evil.pdf', b);
    failures := failures || '[B uploaded into A''s folder] ';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('space-files', b || '/' || wb || '/new.pdf', b);
  exception when others then
    failures := failures || '[B could not upload into own folder] ';
  end;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'space-files' and name like a || '/%';
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || format('[B deleted %s of A''s files] ', n); end if;
  perform set_config('storage.allow_delete_query', 'false', true);
  execute 'reset role';

  -- ── Member M of A's space ─────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name like a || '/%';
  if n <> 1 then failures := failures || format('[M sees %s of A''s files, expected 1 (the shared space file only)] ', n); end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'space-files' and name = a || '/avatars/me.png';
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[M deleted A''s avatar] '; end if;
  delete from storage.objects where bucket_id = 'space-files' and name = a || '/' || wa || '/notes.pdf';
  get diagnostics n = row_count;
  if n <> 0 then failures := failures || '[member M deleted the owner''s file (only uploader or space owner may)] '; end if;
  perform set_config('storage.allow_delete_query', 'false', true);
  execute 'reset role';

  -- ── Owner A ───────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name like a || '/%';
  if n <> 3 then failures := failures || format('[A sees %s own files, expected 3] ', n); end if;
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name like b || '/%';
  if n <> 0 then failures := failures || format('[A can see %s of B''s files] ', n); end if;
  update storage.objects set metadata = '{"ok":true}' where bucket_id = 'space-files' and name = a || '/avatars/me.png';
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[A could not update own avatar (upsert)] '; end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'space-files' and name = a || '/avatars/me.png';
  get diagnostics n = row_count;
  if n <> 1 then failures := failures || '[A could not delete own avatar] '; end if;
  perform set_config('storage.allow_delete_query', 'false', true);
  execute 'reset role';

  -- ── Anonymous ─────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin
    select count(*) into n from storage.objects where bucket_id = 'space-files';
    if n <> 0 then failures := failures || format('[anon sees %s files] ', n); end if;
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  if failures <> '' then
    raise exception 'SPACE-FILES STORAGE TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL SPACE-FILES STORAGE TESTS PASSED (rolled back, nothing saved)';
end;
$$;
