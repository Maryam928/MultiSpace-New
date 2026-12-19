-- =============================================================================
-- MultiSpace · privacy and permission fixes: regression test
-- Requires migration 20261231230000_privacy_and_permission_fixes.sql.
-- Runs in one transaction and ALWAYS ends with an exception, so nothing is saved.
-- Success message: "ALL PRIVACY AND PERMISSION TESTS PASSED".
-- =============================================================================
do $$
declare
  a   uuid := gen_random_uuid();   -- owner
  e   uuid := gen_random_uuid();   -- editor
  v   uuid := gen_random_uuid();   -- viewer: tasks + files + schedule
  n   uuid := gen_random_uuid();   -- viewer: notes only
  ws  uuid := gen_random_uuid();
  t_open uuid := gen_random_uuid();
  t_bin  uuid := gen_random_uuid();
  f_open uuid := gen_random_uuid();
  f_bin  uuid := gen_random_uuid();
  f_del  uuid := gen_random_uuid();
  p_open text; p_bin text; p_del text; p_orphan text; p_avatar text; p_a text;
  c int;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pp-' || x || '@test.invalid'
  from unnest(array[a, e, v, n]) x;
  insert into public.workspaces (id, user_id, name, type) values (ws, a, 'Shared', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, e, 'editor', a);
  insert into public.workspace_members (workspace_id, user_id, role, invited_by, view_permissions) values
    (ws, v, 'viewer', a, '{"tasks":true,"files":true,"smart_scheduling":true}'),
    (ws, n, 'viewer', a, '{"tasks":false,"files":false,"notes":true}');

  p_open := e || '/' || ws || '/open.pdf';   p_bin := e || '/' || ws || '/bin.pdf';
  p_del := e || '/' || ws || '/del.pdf';     p_orphan := e || '/' || ws || '/orphan.pdf';
  p_avatar := e || '/avatars/me.png';        p_a := a || '/' || ws || '/a-orphan.pdf';
  insert into storage.objects (bucket_id, name, owner) values
    ('space-files', p_open, e), ('space-files', p_bin, e), ('space-files', p_del, e),
    ('space-files', p_orphan, e), ('space-files', p_avatar, e), ('space-files', p_a, a);
  insert into public.files (id, user_id, workspace_id, file_name, storage_path, priority) values
    (f_open, e, ws, 'open.pdf', p_open, 2), (f_bin, e, ws, 'bin.pdf', p_bin, 2), (f_del, e, ws, 'del.pdf', p_del, 2);
  insert into public.tasks (id, user_id, workspace_id, title, status, priority, estimated_minutes) values
    (t_open, a, ws, 'Open task', 'todo', 3, 30), (t_bin, a, ws, 'Trashed task', 'todo', 3, 30);
  insert into public.workspace_item_visibility (workspace_id, task_id, is_hidden) values (ws, t_bin, true);
  insert into public.workspace_item_visibility (workspace_id, file_id, is_hidden) values (ws, f_bin, true);
  -- A row the viewer already had before the Owner used the Trash (or before this fix).
  insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id) values
    (v, 'task', t_bin, ws), (v, 'file', f_bin, ws);

  execute 'set local role authenticated';

  -- ── Viewer ────────────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  select count(*) into c from public.tasks where id = t_bin;
  if c <> 0 then failures := failures || '[viewer reads a trashed task] '; end if;
  select count(*) into c from public.files where id = f_bin;
  if c <> 0 then failures := failures || '[viewer reads a trashed file] '; end if;
  select count(*) into c from storage.objects where name = p_bin;
  if c <> 0 then failures := failures || '[viewer can open a trashed file] '; end if;
  select count(*) into c from public.tasks where id = t_open;
  if c <> 1 then failures := failures || '[viewer lost a normal task] '; end if;
  delete from public.user_hidden_items where user_id = v;
  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id) values (v, 'task', t_bin, ws);
    failures := failures || '[viewer hid a trashed task] ';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id) values (v, 'file', f_bin, ws);
    failures := failures || '[viewer hid a trashed file] ';
  exception when foreign_key_violation then null; end;
  insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id) values (v, 'task', t_open, ws), (v, 'file', f_open, ws);
  begin
    insert into public.important_events (user_id, workspace_id, title, starts_at) values (v, ws, 'Viewer event', now());
    failures := failures || '[viewer added an event to the Space] ';
  exception when insufficient_privilege then null; end;
  insert into public.important_events (user_id, title, starts_at) values (v, 'Personal event', now());

  -- ── Viewer without tasks and files ────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', n, 'role', 'authenticated')::text, true);
  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id) values (n, 'task', t_open, ws);
    failures := failures || '[member without Tasks learned a title] ';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id) values (n, 'file', f_open, ws);
    failures := failures || '[member without Files learned a name] ';
  exception when foreign_key_violation then null; end;

  -- ── Editor: own Trash, events, clean-up of own objects ────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  perform public.set_owner_shared_item_visibility('task', t_open, true);
  select count(*) into c from public.tasks where id = t_open;
  if c <> 1 then failures := failures || '[editor cannot see what they trashed] '; end if;
  insert into public.important_events (user_id, workspace_id, title, starts_at) values (e, ws, 'Editor event', now());
  select count(*) into c from storage.objects where name = p_orphan;
  if c <> 1 then failures := failures || '[uploader cannot reach a failed upload] '; end if;
  select count(*) into c from storage.objects where name = p_a;
  if c <> 0 then failures := failures || '[editor sees another person''s failed upload] '; end if;

  -- ── Owner deletes the Editor's file for good ──────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.purge_entity('file', f_del);
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where name = p_del;
  get diagnostics c = row_count;
  if c <> 1 then failures := failures || '[requester cannot remove a deleted file] '; end if;
  delete from storage.objects where name in (p_orphan, p_avatar);
  get diagnostics c = row_count;
  if c <> 0 then failures := failures || '[owner removed objects without a clean-up job] '; end if;

  -- ── Others gain nothing ───────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  delete from storage.objects where name in (p_open, p_bin, p_orphan, p_a, p_avatar);
  get diagnostics c = row_count;
  if c <> 0 then failures := failures || '[viewer removed stored files] '; end if;

  execute 'reset role';
  if failures <> '' then raise exception 'PRIVACY AND PERMISSION TESTS FAILED: %', failures; end if;
  raise exception 'ALL PRIVACY AND PERMISSION TESTS PASSED';
end $$;
