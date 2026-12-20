-- =============================================================================
-- MultiSpace · MIA Personal Memory regression test
-- -----------------------------------------------------------------------------
-- Requires 20261201190000_focus_task_lifecycle.sql and
--          20261212120000_mia_personal_memory.sql.
-- Does NOT require the Personal Trash migrations (see mia_memory_trash_forget.test.sql).
-- One transaction that ALWAYS ends with an exception → everything is rolled back.
--
-- HOW TO RUN: Supabase Dashboard → SQL Editor (postgres role) on a DEVELOPMENT
-- project. Never on Production.
-- Success: "ALL MIA MEMORY TESTS PASSED (rolled back, nothing saved)".
-- Failure: an error starting with "MIA MEMORY TESTS FAILED:".
-- =============================================================================

do $$
declare
  owner    uuid := gen_random_uuid();
  editor   uuid := gen_random_uuid();
  viewer   uuid := gen_random_uuid();   -- never enables memory
  outsider uuid := gen_random_uuid();
  ws       uuid := gen_random_uuid();
  other_ws uuid := gen_random_uuid();
  t1 uuid; t2 uuid; t_old uuid; t_other uuid; t_fail uuid := gen_random_uuid();
  n int;
  r jsonb;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values
    (owner,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mm-owner-' || owner || '@test.invalid', '{}'::jsonb, now(), now()),
    (editor,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mm-editor-' || editor || '@test.invalid', '{}'::jsonb, now(), now()),
    (viewer,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mm-viewer-' || viewer || '@test.invalid', '{}'::jsonb, now(), now()),
    (outsider, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mm-out-' || outsider || '@test.invalid', '{}'::jsonb, now(), now());

  insert into public.workspaces (id, user_id, name, type)
  values (ws, owner, 'Memory test space', 'work'), (other_ws, outsider, 'Outsider space', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by)
  values (ws, editor, 'editor', owner), (ws, viewer, 'viewer', owner);

  -- Old completed tasks BEFORE anyone consented → nothing captured.
  insert into public.tasks (workspace_id, user_id, title, status, completed_at)
  values (ws, editor, 'Old finished task', 'done', now() - interval '90 days') returning id into t_old;
  insert into public.tasks (workspace_id, user_id, title, status, completed_at)
  values (other_ws, outsider, 'Not my space', 'done', now() - interval '10 days') returning id into t_other;

  select count(*) into n from public.memory_events where owner_user_id in (owner, editor, viewer, outsider);
  if n <> 0 then failures := failures || '[events recorded before any consent] '; end if;

  -- ── Consent enforcement ───────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.memory_enable('v0');
    failures := failures || '[memory_enable accepted a wrong consent version] ';
  exception when invalid_parameter_value then null;
  end;
  perform public.memory_enable('mia-personal-memory-v1');

  -- Clients cannot write events directly.
  begin
    insert into public.memory_events (owner_user_id, event_type, actor_kind, actor_user_id)
    values (owner, 'task.created', 'user', owner);
    failures := failures || '[authenticated could insert a memory event] ';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.memory_events set workspace_label = 'x' where owner_user_id = owner;
    failures := failures || '[authenticated could update memory events] ';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.memory_events where owner_user_id = owner;
    failures := failures || '[authenticated could delete memory events] ';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.memory_settings (user_id, status, consent_version) values (owner, 'active', 'x');
    failures := failures || '[authenticated could write memory_settings directly] ';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.memory_enable('mia-personal-memory-v1');
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  -- ── Capture: owner creates a task ─────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.tasks (workspace_id, user_id, title, estimated_minutes)
  values (ws, owner, 'Write report', 60) returning id into t1;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  select count(*) into n from public.memory_events
  where owner_user_id = owner and event_type = 'task.created' and entity_id = t1
    and actor_kind = 'user' and actor_user_id = owner and about_self and snapshot ->> 'title' = 'Write report';
  if n <> 1 then failures := failures || '[owner create not captured for owner] '; end if;

  select count(*) into n from public.memory_events
  where owner_user_id = editor and event_type = 'task.created' and entity_id = t1 and not about_self;
  if n <> 1 then failures := failures || '[member with active memory did not get the shared-space event] '; end if;

  select count(*) into n from public.memory_events where owner_user_id = viewer;
  if n <> 0 then failures := failures || '[viewer without consent got events] '; end if;

  -- ── Capture: editor completes and re-estimates the owner''s task ──────────
  -- Progress belongs to the people on a task (20261219120000), so the editor is put on it first.
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_task_assignees(t1, array[editor]);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.tasks set estimated_minutes = 90 where id = t1;
  update public.tasks set status = 'done', completed_at = now() where id = t1;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  select count(*) into n from public.memory_events
  where owner_user_id = owner and event_type = 'task.completed' and entity_id = t1 and actor_user_id = editor;
  if n <> 1 then failures := failures || '[completion actor not recorded as the editor] '; end if;

  select count(*) into n from public.memory_events
  where owner_user_id = owner and event_type = 'task.estimate_changed' and entity_id = t1
    and (snapshot ->> 'estimate_from')::int = 60 and (snapshot ->> 'estimate_to')::int = 90 and snapshot ->> 'cause' = 'edit';
  if n <> 1 then failures := failures || '[estimate change not captured with from/to] '; end if;

  -- Change made without a user (service/admin): actor must be unknown, never guessed.
  update public.task_assignees set status = 'in_progress' where task_id = t1 and user_id = editor;
  select count(*) into n from public.memory_events
  where owner_user_id = owner and event_type = 'task.status_changed' and entity_id = t1
    and actor_kind = 'unknown' and actor_user_id is null;
  if n <> 1 then failures := failures || '[actor was guessed for a change without auth.uid()] '; end if;

  -- ── RLS isolation ─────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.memory_events where owner_user_id <> editor;
  if n <> 0 then failures := failures || '[editor can read another user''s memory] '; end if;
  select count(*) into n from public.memory_settings where user_id <> editor;
  if n <> 0 then failures := failures || '[editor can read another user''s memory settings] '; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.memory_events;
  if n <> 0 then failures := failures || '[viewer can read memory events] '; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  -- ── Focus session: only the session owner''s memory ──────────────────────
  insert into public.focus_sessions (user_id, task_id, workspace_id, planned_seconds, elapsed_seconds, ended_reason)
  values (owner, t1, ws, 1500, 1500, 'completed');
  select count(*) into n from public.memory_events where event_type = 'focus.session_recorded' and owner_user_id = owner
    and (snapshot ->> 'elapsed_seconds')::int = 1500;
  if n <> 1 then failures := failures || '[focus session not captured] '; end if;
  select count(*) into n from public.memory_events where event_type = 'focus.session_recorded' and owner_user_id <> owner;
  if n <> 0 then failures := failures || '[focus session leaked to another member''s memory] '; end if;

  -- ── Pause / resume ────────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.memory_pause();
  insert into public.tasks (workspace_id, user_id, title) values (ws, owner, 'While paused') returning id into t2;
  select count(*) into n from public.memory_events where entity_id = t2;
  if n <> 0 then failures := failures || '[event recorded for the owner while paused] '; end if;
  perform public.memory_resume();
  update public.tasks set status = 'in_progress' where id = t2;
  select count(*) into n from public.memory_events where entity_id = t2 and event_type = 'task.status_changed';
  if n <> 1 then failures := failures || '[capture did not resume] '; end if;
  select count(*) into n from public.memory_events where event_type in ('memory.paused', 'memory.resumed');
  if n <> 2 then failures := failures || '[pause/resume gap markers missing] '; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  -- Editor (active) still got the event created while the owner was paused.
  select count(*) into n from public.memory_events where owner_user_id = editor and entity_id = t2 and event_type = 'task.created';
  if n <> 1 then failures := failures || '[one user''s pause affected another user''s memory] '; end if;

  -- ── Transaction rollback: if the event cannot be written, the action fails ─
  alter table public.memory_events add constraint tmp_force_fail check (event_type <> 'task.created') not valid;
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.tasks (id, workspace_id, user_id, title) values (t_fail, ws, owner, 'Must roll back');
    failures := failures || '[task insert succeeded although the memory event failed] ';
  exception when check_violation then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null
  alter table public.memory_events drop constraint tmp_force_fail;
  select count(*) into n from public.tasks where id = t_fail;
  if n <> 0 then failures := failures || '[task survived a failed memory write] '; end if;

  -- And the opposite: a rolled-back action leaves no event behind.
  begin
    insert into public.tasks (id, workspace_id, user_id, title) values (t_fail, ws, owner, 'Rolled back');
    raise exception 'rollback-probe';
  exception when raise_exception then null;
  end;
  select count(*) into n from public.memory_events where entity_id = t_fail;
  if n <> 0 then failures := failures || '[event survived a rolled-back action] '; end if;

  -- ── Historical import (idempotent, honest about the actor) ────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_import_history();
  r := public.memory_import_history();
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  select count(*) into n from public.memory_events
  where owner_user_id = owner and event_type = 'task.completion_observed' and entity_id = t_old
    and source = 'imported' and actor_kind = 'system' and actor_user_id is null and not about_self;
  if n <> 1 then failures := failures || format('[import missing or duplicated: %s rows] ', n); end if;

  select count(*) into n from public.memory_events where owner_user_id = owner and entity_id = t_other;
  if n <> 0 then failures := failures || '[imported a task from a space the user cannot access] '; end if;

  select count(*) into n from public.memory_events
  where owner_user_id = owner and event_type = 'task.completion_observed' and entity_id = t1;
  if n <> 0 then failures := failures || '[imported a completion that was already captured] '; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', viewer, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.memory_import_history();
    failures := failures || '[import ran without consent] ';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  -- ── Access loss: editor removed from the space ───────────────────────────
  delete from public.workspace_members where workspace_id = ws and user_id = editor;

  select count(*) into n from public.memory_events
  where owner_user_id = editor and workspace_id = ws and workspace_label is distinct from 'Shared space';
  if n <> 0 then failures := failures || '[space name kept after access loss] '; end if;

  select count(*) into n from public.memory_events
  where owner_user_id = editor and workspace_id = ws and not about_self
    and (snapshot ? 'title' or actor_user_id is not null);
  if n <> 0 then failures := failures || '[other members'' details kept after access loss] '; end if;

  -- The editor''s own actions keep their details.
  select count(*) into n from public.memory_events
  where owner_user_id = editor and entity_id = t1 and event_type = 'task.completed'
    and about_self and actor_user_id = editor and snapshot ? 'title';
  if n <> 1 then failures := failures || '[the user''s own history was lost on access loss] '; end if;

  select count(*) into n from public.memory_events
  where owner_user_id = editor and event_type = 'space.access_lost' and actor_user_id is null;
  if n <> 1 then failures := failures || '[space.access_lost not recorded without actor] '; end if;

  -- The owner''s memory is unaffected.
  select count(*) into n from public.memory_events
  where owner_user_id = owner and workspace_label = 'Memory test space';
  if n = 0 then failures := failures || '[access loss of one user redacted another user''s memory] '; end if;

  -- ── Source deletion keeps history ─────────────────────────────────────────
  delete from public.tasks where id = t2;
  select count(*) into n from public.memory_events where owner_user_id = owner and entity_id = t2;
  if n = 0 then failures := failures || '[deleting a task silently deleted its history] '; end if;

  -- ── Forgetting (own memory only) ──────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  n := public.memory_forget_entity('task', t1);
  if n = 0 then failures := failures || '[forget_entity removed nothing] '; end if;
  select count(*) into n from public.memory_events
  where entity_id = t1 or (entity_type = 'focus_session' and snapshot ->> 'task_id' = t1::text);
  if n <> 0 then failures := failures || '[owner still has events about a forgotten task] '; end if;
  n := public.memory_forget(now() - interval '1 year', null, ws);
  select count(*) into n from public.memory_events where workspace_id = ws;
  if n <> 0 then failures := failures || '[forget by space and period left events] '; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  select count(*) into n from public.memory_events where owner_user_id = editor and entity_id = t1;
  if n = 0 then failures := failures || '[forgetting touched another user''s memory] '; end if;

  if failures <> '' then
    raise exception 'MIA MEMORY TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL MIA MEMORY TESTS PASSED (rolled back, nothing saved)';
end;
$$;
