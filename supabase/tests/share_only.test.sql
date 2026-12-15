-- =============================================================================
-- Share Only test (independent Space copies + published updates).
-- Requires 20261231120000_share_only_distribution.sql (and every earlier migration).
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL SHARE ONLY TESTS PASSED (rolled back, nothing saved)
-- Needs the 'space-files' storage bucket (it exists in every MultiSpace project).
-- =============================================================================
do $$
declare
  owner_u uuid := gen_random_uuid();
  a_u     uuid := gen_random_uuid();   -- Student A (Share Only)
  b_u     uuid := gen_random_uuid();   -- Student B (Share Only)
  c_u     uuid := gen_random_uuid();   -- declines
  v_u     uuid := gen_random_uuid();   -- normal Viewer
  e_u     uuid := gen_random_uuid();   -- Editor that B invites into B's own copy
  ws  uuid := gen_random_uuid();
  fold uuid := gen_random_uuid();
  f1 uuid := gen_random_uuid();
  n1 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid();
  t2 uuid := gen_random_uuid();
  t3 uuid := gen_random_uuid();
  n2 uuid := gen_random_uuid();
  pub uuid;
  obj1 text;
  obj2 text;
  owner_path text;
  ws_a uuid;
  ws_b uuid;
  inv_a uuid; inv_b uuid; inv_c uuid; inv_v uuid;
  rel2 uuid; rel3 uuid;
  res jsonb;
  item jsonb;
  n int;
  base_a int;
  base_c int;
  ok boolean;
  txt text;
  a_note uuid;
  a_file uuid;
  b_note uuid;
  res_note uuid;
  res_n2 uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (owner_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-o-' || owner_u || '@test.invalid'),
    (a_u,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-a-' || a_u || '@test.invalid'),
    (b_u,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-b-' || b_u || '@test.invalid'),
    (c_u,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-c-' || c_u || '@test.invalid'),
    (v_u,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-v-' || v_u || '@test.invalid'),
    (e_u,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-e-' || e_u || '@test.invalid');

  -- Some projects seed starter Spaces at sign-up: compare against these counts.
  select count(*) into base_a from public.workspaces where user_id = a_u;
  select count(*) into base_c from public.workspaces where user_id = c_u;

  owner_path := owner_u::text || '/' || ws::text || '/lecture1.pdf';
  insert into public.workspaces (id, user_id, name, type) values (ws, owner_u, 'CS Year 2', 'study');
  insert into storage.objects (bucket_id, name, owner) values ('space-files', owner_path, owner_u);

  -- ── Owner builds the source Space ──────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  insert into public.file_folders (id, workspace_id, user_id, name) values (fold, ws, owner_u, 'Lectures');
  insert into public.files (id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, title, folder_id, personal_note, priority)
  values (f1, owner_u, ws, 'lecture1.pdf', 'application/pdf', 1000, owner_path, 'Lecture 1', fold, 'owner private remark', 2);
  insert into public.space_notes (id, workspace_id, created_by, title, content) values (n1, ws, owner_u, 'Syllabus', 'Week 1: intro');
  insert into public.tasks (id, user_id, workspace_id, title, estimated_minutes) values (t1, owner_u, ws, 'Read chapter 1', 40);
  insert into public.tasks (id, user_id, workspace_id, title, estimated_minutes) values (t2, owner_u, ws, 'Solve sheet 1', 60);
  insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id) values (t2, t1, ws);
  update public.tasks set status = 'done' where id = t1;  -- owner's personal progress must not be copied

  -- A.0 Share Only needs published content first.
  ok := false;
  begin perform public.invite_to_workspace(ws, array['so-a-' || a_u || '@test.invalid'], 'share_only', null);
  exception when others then ok := sqlerrm like '%Publish content%'; end;
  if not ok then raise exception 'FAIL A0: Share Only invite must require published content'; end if;

  -- Publish release 1 (simulates storage.copy into the publication folder).
  res := public.share_publish_overview(ws);
  if jsonb_array_length(res -> 'items') <> 5 then raise exception 'FAIL P1: overview must list 5 items, got %', res -> 'items'; end if;
  pub := public.share_ensure_publication(ws);
  obj1 := 'share-only/' || pub::text || '/' || gen_random_uuid()::text || '/lecture1.pdf';
  if not public.share_can_write_object(obj1) then raise exception 'FAIL P2: owner must be able to write the publication folder'; end if;
  if public.share_can_write_object('share-only/' || gen_random_uuid()::text || '/x/y.pdf') then raise exception 'FAIL P3: unknown publication folder must be refused'; end if;
  execute 'reset role';
  insert into storage.objects (bucket_id, name, owner) values ('space-files', obj1, owner_u);
  execute 'set local role authenticated';
  -- Missing copy is refused.
  ok := false;
  begin perform public.share_publish(ws, jsonb_build_array(jsonb_build_object('kind', 'file', 'id', f1)), null, null);
  exception when others then ok := sqlerrm like '%file copy is missing%'; end;
  if not ok then raise exception 'FAIL P4: publishing a file without its copy must fail'; end if;
  res := public.share_publish(ws, jsonb_build_array(
    jsonb_build_object('kind', 'folder', 'id', fold),
    jsonb_build_object('kind', 'file', 'id', f1, 'object_path', obj1),
    jsonb_build_object('kind', 'note', 'id', n1),
    jsonb_build_object('kind', 'task', 'id', t1),
    jsonb_build_object('kind', 'task', 'id', t2)
  ), null, 'First release');
  if (res ->> 'release_no')::int <> 1 or (res ->> 'items')::int <> 5 then raise exception 'FAIL P5: release 1 with 5 items expected, got %', res; end if;
  -- Unchanged content: nothing to publish.
  ok := false;
  begin perform public.share_publish(ws, jsonb_build_array(jsonb_build_object('kind', 'note', 'id', n1)), null, null);
  exception when others then ok := sqlerrm like '%Nothing new%'; end;
  if not ok then raise exception 'FAIL P6: republishing unchanged content must be refused'; end if;

  -- A.1 Viewer invitation still behaves as before.
  res := public.invite_to_workspace(ws, array['so-v-' || v_u || '@test.invalid'], 'viewer', null);
  if res -> 0 ->> 'status' <> 'invited' then raise exception 'FAIL A1a: viewer invite, got %', res; end if;
  -- A.3 Share Only invitations to A, B and C.
  res := public.invite_to_workspace(ws, array['so-a-' || a_u || '@test.invalid', 'so-b-' || b_u || '@test.invalid', 'so-c-' || c_u || '@test.invalid'], 'share_only', null);
  if (select count(*) from jsonb_array_elements(res) x where x ->> 'status' = 'invited' and x ->> 'role' = 'share_only') <> 3 then
    raise exception 'FAIL A3: three share_only invites expected, got %', res;
  end if;
  execute 'reset role';
  select id into inv_v from public.workspace_invites where workspace_id = ws and email = 'so-v-' || v_u || '@test.invalid';
  select id into inv_a from public.workspace_invites where workspace_id = ws and email = 'so-a-' || a_u || '@test.invalid';
  select id into inv_b from public.workspace_invites where workspace_id = ws and email = 'so-b-' || b_u || '@test.invalid';
  select id into inv_c from public.workspace_invites where workspace_id = ws and email = 'so-c-' || c_u || '@test.invalid';

  -- A.1b Viewer accepts: normal membership, unchanged behaviour.
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated', 'email', 'so-v-' || v_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  res := public.respond_to_invite(inv_v, true);
  if (res ->> 'workspace_id')::uuid <> ws then raise exception 'FAIL A1b: viewer must join the source Space'; end if;
  select count(*) into n from public.tasks where workspace_id = ws;
  if n <> 2 then raise exception 'FAIL A1c: viewer must read source tasks, got %', n; end if;
  execute 'reset role';
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = v_u and role = 'viewer';
  if n <> 1 then raise exception 'FAIL A1d: viewer membership missing'; end if;

  -- A.4 C declines: no Space is created.
  perform set_config('request.jwt.claims', json_build_object('sub', c_u, 'role', 'authenticated', 'email', 'so-c-' || c_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  perform public.respond_to_invite(inv_c, false);
  execute 'reset role';
  select count(*) into n from public.workspaces where user_id = c_u;
  if n <> base_c then raise exception 'FAIL A4: declining must not create a Space'; end if;

  -- A.5 A accepts: exactly one independent Space owned by A.
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated', 'email', 'so-a-' || a_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  res := public.respond_to_invite(inv_a, true);
  ws_a := (res ->> 'workspace_id')::uuid;
  if ws_a is null or ws_a = ws or not coalesce((res ->> 'share_only')::boolean, false) then raise exception 'FAIL A5a: expected a new Space, got %', res; end if;
  select count(*) into n from public.workspaces where id = ws_a and user_id = a_u;
  if n <> 1 then raise exception 'FAIL A5b: A must own the copy'; end if;
  select count(*) into n from public.workspaces where id = ws;
  if n <> 0 then raise exception 'FAIL A5c: A must NOT see the source Space'; end if;
  select count(*) into n from public.tasks where workspace_id = ws_a and user_id = a_u and status = 'todo';
  if n <> 2 then raise exception 'FAIL A5d: two independent todo starter tasks expected, got %', n; end if;
  select count(*) into n from public.task_assignees ta join public.tasks t on t.id = ta.task_id
  where t.workspace_id = ws_a and ta.user_id = a_u;
  if n <> 2 then raise exception 'FAIL A5e: starter tasks must be assigned to A only, got %', n; end if;
  select count(*) into n from public.task_dependencies where workspace_id = ws_a;
  if n <> 1 then raise exception 'FAIL A5f: the dependency must be recreated, got %', n; end if;
  select count(*) into n from public.files f join public.file_folders ff on ff.id = f.folder_id
  where f.workspace_id = ws_a and ff.name = 'Lectures' and f.storage_path = obj1 and f.personal_note is null;
  if n <> 1 then raise exception 'FAIL A5g: file must be in the copied folder, use the published object and drop the personal note'; end if;
  select count(*) into n from public.space_notes where workspace_id = ws_a and created_by = a_u;
  if n <> 1 then raise exception 'FAIL A5h: note copy missing'; end if;
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name = obj1;
  if n <> 1 then raise exception 'FAIL A5i: A must be able to read the published object'; end if;
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name = owner_path;
  if n <> 0 then raise exception 'FAIL A5j: A must NOT read the owner''s private object'; end if;
  -- A.6 Accepting twice does not create another Space.
  ok := false;
  begin perform public.respond_to_invite(inv_a, true);
  exception when others then ok := sqlerrm like '%no longer available%'; end;
  if not ok then raise exception 'FAIL A6: second accept must be refused'; end if;
  execute 'reset role';
  select count(*) into n from public.workspace_members where workspace_id = ws and user_id = a_u;
  if n <> 0 then raise exception 'FAIL A5k: A must not become a member of the source'; end if;
  select count(*) into n from public.workspaces where user_id = a_u;
  if n <> base_a + 1 then raise exception 'FAIL A6b: exactly one new Space for A, got % (had %)', n, base_a; end if;

  -- A.7 Re-sending to A does not create a duplicate.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  res := public.invite_to_workspace(ws, array['so-a-' || a_u || '@test.invalid'], 'share_only', null);
  if res -> 0 ->> 'status' <> 'already_has_copy' then raise exception 'FAIL A7: resend must report already_has_copy, got %', res; end if;
  -- B.7 Owner cannot read A's copy.
  select count(*) into n from public.tasks where workspace_id = ws_a;
  if n <> 0 then raise exception 'FAIL B7a: owner must not read A''s tasks'; end if;
  select count(*) into n from public.files where workspace_id = ws_a;
  if n <> 0 then raise exception 'FAIL B7b: owner must not read A''s files'; end if;
  select count(*) into n from public.space_notes where workspace_id = ws_a;
  if n <> 0 then raise exception 'FAIL B7c: owner must not read A''s notes'; end if;
  select count(*) into n from public.workspaces where id = ws_a;
  if n <> 0 then raise exception 'FAIL B7d: owner must not see A''s Space'; end if;
  ok := false;
  begin perform public.share_review_update(ws_a, gen_random_uuid());
  exception when others then ok := sqlerrm like '%Not allowed%'; end;
  if not ok then raise exception 'FAIL B7e: owner must not open A''s update review'; end if;

  -- A.9 B accepts: a different Space.
  perform set_config('request.jwt.claims', json_build_object('sub', b_u, 'role', 'authenticated', 'email', 'so-b-' || b_u || '@test.invalid')::text, true);
  res := public.respond_to_invite(inv_b, true);
  ws_b := (res ->> 'workspace_id')::uuid;
  if ws_b is null or ws_b = ws_a or ws_b = ws then raise exception 'FAIL A9: B must get a separate Space'; end if;
  select id into b_note from public.space_notes where workspace_id = ws_b;

  -- B.1–B.3 Isolation between A and B.
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated', 'email', 'so-a-' || a_u || '@test.invalid')::text, true);
  insert into public.tasks (user_id, workspace_id, title) values (a_u, ws_a, 'A private task');
  select count(*) into n from public.tasks where workspace_id = ws_b;
  if n <> 0 then raise exception 'FAIL B1: A must not see B''s tasks'; end if;
  select count(*) into n from public.files where workspace_id = ws_b;
  if n <> 0 then raise exception 'FAIL B3: A must not see B''s files'; end if;
  ok := false;
  begin update public.space_notes set title = 'hack' where id = b_note; get diagnostics n = row_count; ok := n = 0;
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL B4a: A must not edit B''s note'; end if;
  -- B.4 A edits own note (this becomes a conflict later).
  select id into a_note from public.space_notes where workspace_id = ws_a;
  update public.space_notes set content = 'Week 1: intro + my notes' where id = a_note;
  -- B.8 Forged storage path is refused.
  ok := false;
  begin insert into public.files (user_id, workspace_id, file_name, storage_path, priority) values (a_u, ws_a, 'steal.pdf', owner_path, 2);
  exception when others then ok := (sqlerrm like '%own folder%' or sqlerrm like '%storage_path_in_user_folder%'); end;
  if not ok then raise exception 'FAIL B8a: forging another user''s storage path must fail'; end if;
  ok := false;
  begin perform public.share_publish(ws, '[]'::jsonb, null, null);
  exception when others then ok := sqlerrm like '%Only the space owner%'; end;
  if not ok then raise exception 'FAIL B8b: a recipient must not publish the source'; end if;
  ok := false;
  begin perform public.share_apply_update(ws_b, gen_random_uuid(), null);
  exception when others then ok := sqlerrm like '%Not allowed%'; end;
  if not ok then raise exception 'FAIL B8c: A must not apply updates to B''s copy'; end if;
  execute 'reset role';
  select content into txt from public.space_notes where id = b_note;
  if txt <> 'Week 1: intro' then raise exception 'FAIL B4b: B''s note must be unaffected'; end if;
  select content into txt from public.space_notes where id = n1;
  if txt <> 'Week 1: intro' then raise exception 'FAIL B4c: source note must be unaffected'; end if;
  select count(*) into n from public.tasks where id = t1 and status = 'done';
  if n <> 1 then raise exception 'FAIL B6: source task progress must be unaffected'; end if;

  -- ── C. Release 2: changed note, changed file, new task, removed task ──────
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  update public.space_notes set content = 'Week 1: intro (updated)' where id = n1;
  insert into public.tasks (id, user_id, workspace_id, title) values (t3, owner_u, ws, 'Quiz 1');
  update public.files set title = 'Lecture 1 (v2)', storage_path = owner_u::text || '/' || ws::text || '/lecture1-v2.pdf' where id = f1;
  obj2 := 'share-only/' || pub::text || '/' || gen_random_uuid()::text || '/lecture1-v2.pdf';
  execute 'reset role';
  insert into storage.objects (bucket_id, name, owner) values ('space-files', obj2, owner_u);
  execute 'set local role authenticated';
  res := public.share_publish(ws, jsonb_build_array(
    jsonb_build_object('kind', 'note', 'id', n1),
    jsonb_build_object('kind', 'task', 'id', t3),
    jsonb_build_object('kind', 'file', 'id', f1, 'object_path', obj2)
  ), null, 'Week 2');
  if (res ->> 'items')::int <> 3 or (res ->> 'delivered')::int <> 2 then raise exception 'FAIL C1: release 2 must deliver to A and B, got %', res; end if;
  execute 'reset role';
  select id into rel2 from public.share_releases where publication_id = pub and release_no = 2;
  select id into res_note from public.share_resources where publication_id = pub and kind = 'note' and source_entity_id = n1;
  select count(*) into n from public.app_notifications where user_id in (a_u, b_u) and source_metadata ->> 'kind' = 'share_update';
  if n <> 2 then raise exception 'FAIL C2: both recipients must be notified, got %', n; end if;
  select count(*) into n from public.app_notifications where user_id = owner_u and source_metadata ->> 'kind' = 'share_update';
  if n <> 0 then raise exception 'FAIL C2b: owner must not get recipient notifications'; end if;

  -- C.3 B rejects: nothing changes for B.
  perform set_config('request.jwt.claims', json_build_object('sub', b_u, 'role', 'authenticated', 'email', 'so-b-' || b_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  perform public.share_reject_update(ws_b, rel2);
  select count(*) into n from public.tasks where workspace_id = ws_b;
  if n <> 2 then raise exception 'FAIL C3: rejecting must not add tasks, got %', n; end if;

  -- C.7 A reviews: the locally edited note is a conflict.
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated', 'email', 'so-a-' || a_u || '@test.invalid')::text, true);
  res := public.share_review_update(ws_a, rel2);
  select x into item from jsonb_array_elements(res -> 'items') x where x ->> 'kind' = 'note';
  if item ->> 'change' <> 'conflict' or item ->> 'default_decision' <> 'keep' then raise exception 'FAIL C7: note must be a conflict defaulting to keep, got %', item; end if;
  select x into item from jsonb_array_elements(res -> 'items') x where x ->> 'kind' = 'file';
  if item ->> 'change' <> 'updated' then raise exception 'FAIL C5: file must be an update, got %', item; end if;
  select x into item from jsonb_array_elements(res -> 'items') x where x ->> 'kind' = 'task';
  if item ->> 'change' <> 'added' then raise exception 'FAIL C1b: new task must be added, got %', item; end if;
  if res::text like '%' || owner_path || '%' or res::text like '%personal_note%' then raise exception 'FAIL C7b: review must not expose owner paths or personal fields'; end if;
  -- C.4/C.6/C.8 Accept with defaults.
  res := public.share_apply_update(ws_a, rel2, null);
  select content into txt from public.space_notes where id = a_note;
  if txt <> 'Week 1: intro + my notes' then raise exception 'FAIL C8: conflicting note must keep A''s version, got %', txt; end if;
  select id into a_file from public.files where workspace_id = ws_a and title = 'Lecture 1 (v2)' and storage_path = obj2;
  if a_file is null then raise exception 'FAIL C6: A''s file must point to the new published version'; end if;
  select count(*) into n from public.tasks where workspace_id = ws_a and title = 'Quiz 1';
  if n <> 1 then raise exception 'FAIL C4: new task must be added once, got %', n; end if;
  -- C.10 Accepting again is idempotent.
  res := public.share_apply_update(ws_a, rel2, null);
  if not (res ->> 'already')::boolean then raise exception 'FAIL C10a: second accept must be a no-op'; end if;
  select count(*) into n from public.tasks where workspace_id = ws_a and title = 'Quiz 1';
  if n <> 1 then raise exception 'FAIL C10b: no duplicate content, got %', n; end if;
  execute 'reset role';
  -- C.9 B's status is still its own.
  select u.status into txt from public.share_instance_updates u join public.share_instances i on i.id = u.instance_id
  where i.workspace_id = ws_b and u.release_id = rel2;
  if txt <> 'rejected' then raise exception 'FAIL C9: B''s status must stay rejected, got %', txt; end if;
  -- C.5b Source and B files unchanged.
  select count(*) into n from public.files where workspace_id = ws_b and storage_path = obj1;
  if n <> 1 then raise exception 'FAIL C5b: B keeps the first file version'; end if;

  -- C.11 Owner removes a published task: recipient data is kept by default.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  delete from public.tasks where id = t1;
  res := public.share_publish_overview(ws);
  if jsonb_array_length(res -> 'removable') <> 1 then raise exception 'FAIL C11a: deleted source task must be offered as removal, got %', res -> 'removable'; end if;
  insert into public.space_notes (id, workspace_id, created_by, title, content) values (n2, ws, owner_u, 'Week 3', 'New');
  res := public.share_publish(ws, jsonb_build_array(jsonb_build_object('kind', 'note', 'id', n2)),
    array[((res -> 'removable' -> 0 ->> 'resource_id'))::uuid], 'Week 3');
  execute 'reset role';
  select id into rel3 from public.share_releases where publication_id = pub and release_no = 3;
  select id into res_n2 from public.share_resources where publication_id = pub and kind = 'note' and source_entity_id = n2;

  -- C.12 A failed update leaves nothing half-applied.
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated', 'email', 'so-a-' || a_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin perform public.share_apply_update(ws_a, rel3, jsonb_build_object(res_n2::text, 'remove'));
  exception when others then ok := sqlerrm like '%Invalid choice%'; end;
  if not ok then raise exception 'FAIL C12a: invalid choice must fail'; end if;
  select count(*) into n from public.space_notes where workspace_id = ws_a and title = 'Week 3';
  if n <> 0 then raise exception 'FAIL C12b: failed update must not add anything'; end if;
  res := public.share_apply_update(ws_a, rel3, null);
  select count(*) into n from public.tasks where workspace_id = ws_a and title = 'Read chapter 1';
  if n <> 1 then raise exception 'FAIL C11b: removal must not delete A''s task by default'; end if;
  select count(*) into n from public.space_notes where workspace_id = ws_a and title = 'Week 3';
  if n <> 1 then raise exception 'FAIL C12c: valid accept must add the note'; end if;

  -- Owner distribution view: status only, no content.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  res := public.share_list_distribution(ws);
  if jsonb_array_length(res -> 'recipients') <> 2 then raise exception 'FAIL O1: two accepted recipients expected, got %', res; end if;
  if res::text like '%my notes%' or res::text like '%A private task%' then raise exception 'FAIL O2: distribution must not expose recipient content'; end if;

  -- E: B invites an Editor into B's own copy; the Editor sees no source link.
  execute 'reset role';
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws_b, e_u, 'editor', b_u);
  perform set_config('request.jwt.claims', json_build_object('sub', e_u, 'role', 'authenticated', 'email', 'so-e-' || e_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  if public.share_instance_overview(ws_b) is not null then raise exception 'FAIL E1: members of a copy must not see source details'; end if;
  select count(*) into n from public.tasks where workspace_id = ws_b;
  if n <> 2 then raise exception 'FAIL E2: B''s editor works in B''s copy normally, got %', n; end if;

  -- D.3 Revoked pending invitation cannot be accepted.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  res := public.invite_to_workspace(ws, array['so-c-' || c_u || '@test.invalid'], 'share_only', null);
  execute 'reset role';
  select id into inv_c from public.workspace_invites where workspace_id = ws and email = 'so-c-' || c_u || '@test.invalid' and status = 'pending';
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  perform public.revoke_invite(inv_c);
  perform set_config('request.jwt.claims', json_build_object('sub', c_u, 'role', 'authenticated', 'email', 'so-c-' || c_u || '@test.invalid')::text, true);
  ok := false;
  begin perform public.respond_to_invite(inv_c, true);
  exception when others then ok := sqlerrm like '%no longer available%'; end;
  if not ok then raise exception 'FAIL D3: revoked invite must not be accepted'; end if;

  -- D.4 Deleting an accepted invitation keeps the copy.
  execute 'reset role';
  delete from public.workspace_invites where id = inv_b;
  select count(*) into n from public.workspaces where id = ws_b;
  if n <> 1 then raise exception 'FAIL D4: B''s copy must survive invite deletion'; end if;

  -- D.2 A deletes A's copy: source and B unaffected.
  perform set_config('request.jwt.claims', json_build_object('sub', a_u, 'role', 'authenticated', 'email', 'so-a-' || a_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  delete from public.workspaces where id = ws_a;
  execute 'reset role';
  select count(*) into n from public.tasks where workspace_id = ws;
  if n <> 2 then raise exception 'FAIL D2a: source must be unaffected, got %', n; end if;
  select count(*) into n from public.tasks where workspace_id = ws_b;
  if n <> 2 then raise exception 'FAIL D2b: B must be unaffected, got %', n; end if;
  select count(*) into n from public.storage_cleanup_jobs where object_path like 'share-only/%';
  if n <> 0 then raise exception 'FAIL D2c: published objects must never be queued for deletion'; end if;

  -- D.1 Owner deletes the source: B keeps a working Space.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'so-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  delete from public.workspaces where id = ws;
  perform set_config('request.jwt.claims', json_build_object('sub', b_u, 'role', 'authenticated', 'email', 'so-b-' || b_u || '@test.invalid')::text, true);
  select count(*) into n from public.tasks where workspace_id = ws_b;
  if n <> 2 then raise exception 'FAIL D1a: B''s tasks must remain, got %', n; end if;
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name = obj1;
  if n <> 1 then raise exception 'FAIL D1b: B must still read the published file'; end if;
  res := public.share_instance_overview(ws_b);
  if (res ->> 'source_available')::boolean then raise exception 'FAIL D1c: source must be marked unavailable'; end if;
  insert into public.tasks (user_id, workspace_id, title) values (b_u, ws_b, 'Still works');
  execute 'reset role';

  raise exception 'ALL SHARE ONLY TESTS PASSED (rolled back, nothing saved)';
end;
$$;
