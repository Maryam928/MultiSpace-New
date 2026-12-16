-- =============================================================================
-- Focus session references + Journey photo reads.
-- Requires 20261231200000_focus_refs_and_journey_media_guards.sql.
-- Paste into the SQL editor of a DEVELOPMENT / local project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL FOCUS REF AND JOURNEY MEDIA TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  ua uuid := gen_random_uuid();   -- outsider (A): knows B's ids, is not a member
  ub uuid := gen_random_uuid();   -- owner of the private Space (B)
  uc uuid := gen_random_uuid();   -- editor in B's Space (C)
  ws uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid();
  fs uuid;
  n int;
  v_title text;
  v_label text;
  ok boolean;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fr-a-' || ua || '@test.invalid'),
    (ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fr-b-' || ub || '@test.invalid'),
    (uc, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fr-c-' || uc || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, ub, 'B private space', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, uc, 'editor', ub);
  insert into public.tasks (id, user_id, workspace_id, title, estimated_minutes) values (t1, ub, ws, 'B secret task', 30);
  insert into public.memory_settings (user_id, status, consent_version) values (ua, 'active', 'test'), (uc, 'active', 'test');

  -- 1. A cannot write a focus row that points at B's task or Space.
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin
    insert into public.focus_sessions (user_id, task_id, elapsed_seconds, ended_reason) values (ua, t1, 60, 'completed');
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 1a: focus row on an invisible task must be refused'; end if;
  ok := false;
  begin
    insert into public.focus_sessions (user_id, workspace_id, elapsed_seconds, ended_reason) values (ua, ws, 60, 'completed');
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 1b: focus row in an invisible Space must be refused'; end if;

  -- 2. An untasked row is still fine, but A cannot re-point it at B's task later.
  insert into public.focus_sessions (user_id, elapsed_seconds, ended_reason) values (ua, 60, 'completed') returning id into fs;
  ok := false;
  begin
    update public.focus_sessions set task_id = t1 where id = fs;
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 2: re-pointing a row at an invisible task must be refused'; end if;
  execute 'reset role';

  -- 3. A member (C) may log focus on the shared task, and C's memory gets the title.
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.focus_sessions (user_id, task_id, workspace_id, elapsed_seconds, ended_reason, ended_at)
  values (uc, t1, ws, 60, 'completed', now()) returning id into fs;
  execute 'reset role';
  select snapshot->>'task_title', workspace_label into v_title, v_label from public.memory_events where entity_id = fs;
  if v_title is distinct from 'B secret task' or v_label is distinct from 'B private space' then
    raise exception 'FAIL 3: a member keeps the task title / Space name in memory (got %, %)', v_title, v_label;
  end if;

  -- 4. Defence in depth: even a server-side write for A (no access) does not copy B's names.
  perform set_config('request.jwt.claims', '', true);
  insert into public.focus_sessions (user_id, task_id, workspace_id, elapsed_seconds, ended_reason, ended_at)
  values (ua, t1, ws, 60, 'completed', now()) returning id into fs;
  select snapshot->>'task_title', workspace_label into v_title, v_label from public.memory_events where entity_id = fs;
  if v_title is not null or v_label is not null then
    raise exception 'FAIL 4: names of an inaccessible task / Space must not be copied (got %, %)', v_title, v_label;
  end if;

  -- 5. Journey photos: the owner can read their own journey/ folder; nobody else can.
  insert into storage.objects (bucket_id, name, owner) values ('space-files', ua || '/journey/photo.png', ua);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name = ua || '/journey/photo.png';
  execute 'reset role';
  if n <> 1 then raise exception 'FAIL 5a: the owner must be able to read their Journey photo'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from storage.objects where bucket_id = 'space-files' and name = ua || '/journey/photo.png';
  execute 'reset role';
  if n <> 0 then raise exception 'FAIL 5b: another user must not read someone''s Journey photo'; end if;

  raise exception 'ALL FOCUS REF AND JOURNEY MEDIA TESTS PASSED (rolled back, nothing saved)';
end;
$$;
