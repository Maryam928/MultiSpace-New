-- =============================================================================
-- Focus session owner guard test.
-- Requires 20261231180000_focus_session_owner_guard.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL FOCUS OWNER GUARD TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  ua uuid := gen_random_uuid();   -- session owner (A)
  ub uuid := gen_random_uuid();   -- next account on the same browser (B), editor in the Space
  ws uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid();
  k1 text := 'fs_test_' || gen_random_uuid();
  k2 text := 'fs_test_' || gen_random_uuid();
  k3 text := 'fs_test_' || gen_random_uuid();
  ok boolean;
  res jsonb;
  n int;
  secs int;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'focus-a-' || ua || '@test.invalid'),
    (ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'focus-b-' || ub || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, ua, 'Focus space', 'study');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, ub, 'editor', ua);
  insert into public.tasks (id, user_id, workspace_id, title, estimated_minutes) values (t1, ua, ws, 'Read', 60);

  -- 1. Signed in as B, a save meant for A is refused and writes nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  res := public.record_owned_task_focus_session(ua, t1, ws, 'pomodoro', 1500, 600, 600, 0, 'stopped', k1, now(), now());
  if res->>'reason' is distinct from 'owner_mismatch' then raise exception 'FAIL 1a: finalize for A while B is signed in must be refused: %', res; end if;
  res := public.save_owned_task_focus_checkpoint(ua, t1, k1, 600);
  if res->>'reason' is distinct from 'owner_mismatch' then raise exception 'FAIL 1b: checkpoint for A while B is signed in must be refused: %', res; end if;
  res := public.update_owned_task_assignment_status(ua, t1, 'in_progress');
  if res->>'reason' is distinct from 'owner_mismatch' then raise exception 'FAIL 1c: status for A while B is signed in must be refused: %', res; end if;
  execute 'reset role';
  select count(*) into n from public.focus_sessions where client_session_key = k1;
  if n <> 0 then raise exception 'FAIL 1d: no session row may exist'; end if;
  select focus_seconds into secs from public.task_assignees where task_id = t1 and user_id = ua;
  if secs <> 0 then raise exception 'FAIL 1e: A''s progress must be unchanged'; end if;

  -- 2. A's checkpoints are idempotent per session (two tabs reporting the same interval).
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  res := public.save_owned_task_focus_checkpoint(ua, t1, k1, 600);
  if (res->>'added_seconds')::int <> 600 then raise exception 'FAIL 2a: first checkpoint adds 600: %', res; end if;
  res := public.save_owned_task_focus_checkpoint(ua, t1, k1, 600);
  if (res->>'added_seconds')::int <> 0 then raise exception 'FAIL 2b: same interval again adds 0: %', res; end if;
  res := public.save_owned_task_focus_checkpoint(ua, t1, k1, 660);
  if (res->>'added_seconds')::int <> 60 then raise exception 'FAIL 2c: only the new 60 s are added: %', res; end if;
  res := public.save_owned_task_focus_checkpoint(ua, t1, k1, 300);
  if (res->>'added_seconds')::int <> 0 then raise exception 'FAIL 2d: an older (smaller) total adds nothing: %', res; end if;
  execute 'reset role';
  select focus_seconds into secs from public.task_assignees where task_id = t1 and user_id = ua;
  if secs <> 660 then raise exception 'FAIL 2e: A''s focus_seconds must be 660, got %', secs; end if;

  -- 3. A stale tab finalizes with checkpoint 0 / unsaved 720: the server total is used.
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  res := public.record_owned_task_focus_session(ua, t1, ws, 'pomodoro', 1500, 720, 720, 0, 'stopped', k1, now(), now());
  if (res->>'recorded')::boolean is not true then raise exception 'FAIL 3a: owner finalize must record: %', res; end if;
  res := public.record_owned_task_focus_session(ua, t1, ws, 'pomodoro', 1500, 720, 720, 0, 'stopped', k1, now(), now());
  if (res->>'duplicate')::boolean is not true then raise exception 'FAIL 3b: second finalize is a duplicate: %', res; end if;
  execute 'reset role';
  select focus_seconds into secs from public.task_assignees where task_id = t1 and user_id = ua;
  if secs <> 720 then raise exception 'FAIL 3c: 12 minutes counted once (720), got %', secs; end if;
  select count(*) into n from public.focus_sessions where client_session_key = k1 and user_id = ua;
  if n <> 1 then raise exception 'FAIL 3d: exactly one session row owned by A'; end if;
  select count(*) into n from public.focus_sessions where client_session_key = k1 and user_id = ub;
  if n <> 0 then raise exception 'FAIL 3e: no row owned by B'; end if;

  -- 4. B cannot add to A's session key, even claiming to be B.
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  res := public.save_owned_task_focus_checkpoint(ub, t1, k1, 900);
  if coalesce((res->>'saved')::boolean, false) then raise exception 'FAIL 4a: B must not add to A''s session: %', res; end if;
  execute 'reset role';
  select focus_seconds into secs from public.task_assignees where task_id = t1 and user_id = ua;
  if secs <> 720 then raise exception 'FAIL 4b: A''s progress unchanged by B'; end if;

  -- 5. Task-less sessions: the owner can save; nobody can save one for another user.
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.focus_sessions (user_id, task_id, preset, planned_seconds, elapsed_seconds, ended_reason, client_session_key)
  values (ua, null, 'pomodoro', 1500, 300, 'stopped', k2);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin
    insert into public.focus_sessions (user_id, task_id, preset, planned_seconds, elapsed_seconds, ended_reason, client_session_key)
    values (ua, null, 'pomodoro', 1500, 300, 'stopped', k3);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 5a: B must not insert a task-less session for A'; end if;
  select count(*) into n from public.focus_sessions where client_session_key = k2;
  if n <> 0 then raise exception 'FAIL 5b: B must not read A''s sessions'; end if;
  execute 'reset role';
  select count(*) into n from public.focus_sessions where client_session_key = k2 and user_id = ua;
  if n <> 1 then raise exception 'FAIL 5c: A''s own task-less session is saved'; end if;

  -- 6. The existing function still works for the signed-in owner (old clients).
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  res := public.record_task_focus_session(t1, ws, 'pomodoro', 1500, 120, 120, 0, 'stopped', k3, now(), now());
  if (res->>'recorded')::boolean is not true then raise exception 'FAIL 6a: old function must still record for the owner: %', res; end if;
  execute 'reset role';
  select count(*) into n from public.focus_sessions where client_session_key = k3 and user_id = ua;
  if n <> 1 then raise exception 'FAIL 6b: old-path session saved as A'; end if;

  -- 7. Not signed in at all: refused.
  perform set_config('request.jwt.claims', '', true);
  begin
    res := public.save_owned_task_focus_checkpoint(ua, t1, k1, 1000);
    raise exception 'FAIL 7a: anonymous call must fail';
  exception when insufficient_privilege then null;
  end;

  raise exception 'ALL FOCUS OWNER GUARD TESTS PASSED (rolled back, nothing saved)';
end;
$$;
