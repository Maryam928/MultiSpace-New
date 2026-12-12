-- =============================================================================
-- MultiSpace · "Also delete from MIA memory" (purge_entity integration) test
-- -----------------------------------------------------------------------------
-- Requires, in order: 20261211120000, 20261211130000 (Personal Trash),
-- 20261212120000 (memory), 20261212130000 (this integration).
-- Run personal_trash.test.sql and mia_personal_memory.test.sql first.
-- Always ends with an exception → rolled back. DEVELOPMENT project only.
-- Success: "ALL MEMORY PURGE TESTS PASSED (rolled back, nothing saved)".
-- =============================================================================

do $$
declare
  owner  uuid := gen_random_uuid();
  editor uuid := gen_random_uuid();
  ws     uuid := gen_random_uuid();
  t_keep uuid; t_forget uuid;
  n int;
  r jsonb;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  values
    (owner,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mp-owner-' || owner || '@test.invalid', '{}'::jsonb, now(), now()),
    (editor, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mp-editor-' || editor || '@test.invalid', '{}'::jsonb, now(), now());
  insert into public.workspaces (id, user_id, name, type) values (ws, owner, 'Purge memory space', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws, editor, 'editor', owner);

  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.memory_enable('mia-personal-memory-v1');
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.memory_enable('mia-personal-memory-v1');
  insert into public.tasks (workspace_id, user_id, title) values (ws, owner, 'Keep history') returning id into t_keep;
  insert into public.tasks (workspace_id, user_id, title) values (ws, owner, 'Forget history') returning id into t_forget;

  -- Default (unchecked): deletion keeps the history.
  r := public.purge_entity('task', t_keep, false);
  select count(*) into n from public.memory_events where entity_id = t_keep;
  if n = 0 then failures := failures || '[purge without forget removed history] '; end if;

  -- Checked: deletion + forgetting in one call.
  r := public.purge_entity('task', t_forget, true);
  if (r ->> 'memory_forgotten')::boolean is not true then failures := failures || '[purge did not report forgetting] '; end if;
  select count(*) into n from public.memory_events where entity_id = t_forget;
  if n <> 0 then failures := failures || '[owner memory still has the forgotten task] '; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  -- Another member''s private memory is untouched.
  select count(*) into n from public.memory_events where owner_user_id = editor and entity_id = t_forget;
  if n = 0 then failures := failures || '[purge+forget erased another member''s memory] '; end if;

  -- Failed permission → nothing deleted and nothing forgotten.
  insert into public.tasks (workspace_id, user_id, title) values (ws, owner, 'Viewer cannot') returning id into t_keep;
  update public.workspace_members set role = 'viewer' where workspace_id = ws and user_id = editor;
  perform set_config('request.jwt.claims', json_build_object('sub', editor, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    r := public.purge_entity('task', t_keep, true);
    failures := failures || '[viewer purge+forget succeeded] ';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.memory_events where entity_id = t_keep;
  if n = 0 then failures := failures || '[failed purge still forgot memory] '; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);  -- no user: auth.uid() is null

  if failures <> '' then
    raise exception 'MEMORY PURGE TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL MEMORY PURGE TESTS PASSED (rolled back, nothing saved)';
end;
$$;
