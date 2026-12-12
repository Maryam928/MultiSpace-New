-- =============================================================================
-- MultiSpace · MIA memory_summary regression test
-- -----------------------------------------------------------------------------
-- Requires 20261212120000_mia_personal_memory.sql and
--          20261213120000_mia_memory_summary.sql.
-- Uses synthetic events with fixed dates and a fixed "now" (2026-06-15 12:00 UTC),
-- inserted as postgres. Always ends with an exception → rolled back.
-- DEVELOPMENT project only.
-- Success: "ALL MEMORY SUMMARY TESTS PASSED (rolled back, nothing saved)".
-- =============================================================================

do $$
declare
  a   uuid := gen_random_uuid();   -- main user
  b   uuid := gen_random_uuid();   -- another user, same space
  c   uuid := gen_random_uuid();   -- very little history
  d   uuid := gen_random_uuid();   -- never consented
  ws1 uuid := gen_random_uuid();
  ws2 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); t2 uuid := gen_random_uuid(); t3 uuid := gen_random_uuid();
  t4 uuid := gen_random_uuid(); t5 uuid := gen_random_uuid(); t6 uuid := gen_random_uuid();
  now_ts timestamptz := '2026-06-15 12:00:00+00';
  r jsonb;
  m jsonb;
  failures text := '';
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ms-' || u || '@test.invalid', '{}'::jsonb, now(), now()
  from unnest(array[a, b, c, d]) u;

  insert into public.memory_settings (user_id, status, consent_version, consented_at)
  values (a, 'active', 'mia-personal-memory-v1', '2026-01-02'),
         (b, 'active', 'mia-personal-memory-v1', '2026-01-02'),
         (c, 'active', 'mia-personal-memory-v1', '2026-06-01');

  -- ── User A ────────────────────────────────────────────────────────────────
  insert into public.memory_events (owner_user_id, event_type, source, occurred_at, actor_kind, actor_user_id, about_self)
  values (a, 'memory.enabled', 'captured', '2026-01-02', 'user', a, true);

  -- Imported: one before the window (Dec 2025), one inside (Jan 2026).
  insert into public.memory_events (owner_user_id, event_type, source, occurred_at, workspace_id, workspace_label,
                                    entity_type, entity_id, actor_kind, actor_user_id, about_self, import_key, snapshot)
  values
    (a, 'task.completion_observed', 'imported', '2025-12-20', ws1, 'Alpha', 'task', t6, 'system', null, true,
     'task.completion_observed:' || t6, jsonb_build_object('title', 'Old win', 'priority', 1, 'created_at', '2025-12-01')),
    (a, 'task.completion_observed', 'imported', '2026-01-10', ws1, 'Alpha', 'task', gen_random_uuid(), 'system', null, true,
     'task.completion_observed:x1', jsonb_build_object('title', 'Imported Jan', 'priority', 2, 'created_at', '2026-01-05'));

  insert into public.memory_events (owner_user_id, event_type, occurred_at, workspace_id, workspace_label,
                                    entity_type, entity_id, actor_kind, actor_user_id, about_self, snapshot)
  values
    -- January: 2 created, t1 completed late (deadline before completion).
    (a, 'task.created',   '2026-01-03', ws1, 'Alpha', 'task', t1, 'user', a, true, jsonb_build_object('title', 'T1', 'priority', 2, 'status', 'todo')),
    (a, 'task.created',   '2026-01-04', ws1, 'Alpha', 'task', t2, 'user', a, true, jsonb_build_object('title', 'T2', 'priority', 3, 'status', 'todo')),
    (a, 'task.completed', '2026-01-20', ws1, 'Alpha', 'task', t1, 'user', a, true,
       jsonb_build_object('title', 'T1', 'priority', 2, 'status_from', 'in_progress', 'status_to', 'done',
                          'created_at', '2026-01-03', 'deadline', '2026-01-15')),
    (a, 'task.completed', '2026-01-25', ws1, 'Alpha', 'task', t2, 'user', a, true,
       jsonb_build_object('title', 'T2', 'priority', 3, 'status_from', 'todo', 'status_to', 'done', 'created_at', '2026-01-04')),
    (a, 'task.estimate_changed', '2026-01-06', ws1, 'Alpha', 'task', t1, 'user', a, true,
       jsonb_build_object('estimate_from', 60, 'estimate_to', 90, 'cause', 'edit')),
    -- March: two focus sessions (25 + 10 minutes), one interrupted.
    (a, 'focus.session_recorded', '2026-03-05', ws2, 'Beta', 'focus_session', gen_random_uuid(), 'user', a, true,
       jsonb_build_object('elapsed_seconds', 1500, 'ended_reason', 'completed')),
    (a, 'focus.session_recorded', '2026-03-06', ws2, 'Beta', 'focus_session', gen_random_uuid(), 'user', a, true,
       jsonb_build_object('elapsed_seconds', 600, 'ended_reason', 'stopped')),
    -- April: t3 never finished (own), t4 done, t5 someone else's (not "mine").
    (a, 'task.created',   '2026-04-01', ws2, 'Beta', 'task', t3, 'user', a, true, jsonb_build_object('title', 'Unfinished T3', 'status', 'todo')),
    (a, 'task.status_changed', '2026-04-02', ws2, 'Beta', 'task', t3, 'user', a, true,
       jsonb_build_object('title', 'Unfinished T3', 'status_from', 'todo', 'status_to', 'in_progress')),
    (a, 'task.created',   '2026-04-03', ws2, 'Beta', 'task', t4, 'user', a, true, jsonb_build_object('title', 'T4', 'priority', 1, 'status', 'todo')),
    (a, 'task.completed', '2026-04-05', ws2, 'Beta', 'task', t4, 'user', a, true,
       jsonb_build_object('title', 'T4', 'priority', 1, 'status_to', 'done', 'created_at', '2026-04-03')),
    (a, 'task.created',   '2026-04-04', ws2, 'Beta', 'task', t5, 'user', b, false, jsonb_build_object('title', 'Bs task', 'status', 'todo'));

  -- ── User B: activity in the same months must never leak into A ────────────
  insert into public.memory_events (owner_user_id, event_type, occurred_at, workspace_id, workspace_label,
                                    entity_type, entity_id, actor_kind, actor_user_id, about_self, snapshot)
  select b, 'task.created', '2026-01-03'::timestamptz + (g || ' hours')::interval, ws1, 'Alpha', 'task',
         gen_random_uuid(), 'user', b, true, jsonb_build_object('title', 'B secret ' || g)
  from generate_series(1, 5) g;

  -- ── User C: a single recent event ─────────────────────────────────────────
  insert into public.memory_events (owner_user_id, event_type, occurred_at, workspace_id, workspace_label,
                                    entity_type, entity_id, actor_kind, actor_user_id, about_self, snapshot)
  values (c, 'task.created', '2026-06-02', ws1, 'Alpha', 'task', gen_random_uuid(), 'user', c, true, '{"title":"C"}');

  -- ── Not authenticated → refused ───────────────────────────────────────────
  perform set_config('request.jwt.claims', '', true);
  begin
    r := public.memory_summary(6, 'UTC', now_ts);
    failures := failures || '[summary ran without a user] ';
  exception when insufficient_privilege then null;
  end;

  -- ── User A, 6 months ──────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_summary(6, 'UTC', now_ts);
  execute 'reset role';

  if jsonb_array_length(r -> 'monthly') <> 6 then failures := failures || '[6-month window must have 6 buckets] '; end if;
  select x into m from jsonb_array_elements(r -> 'monthly') x where x ->> 'month' = '2026-01';
  if (m ->> 'created')::int <> 2 then failures := failures || format('[Jan created=%s, expected 2 (isolation/accuracy)] ', m ->> 'created'); end if;
  if (m ->> 'completed')::int <> 2 then failures := failures || '[Jan completed expected 2] '; end if;
  if (m ->> 'observed')::int <> 1 then failures := failures || '[Jan imported completions expected 1] '; end if;
  if (select sum((x ->> 'observed')::int) from jsonb_array_elements(r -> 'monthly') x) <> 1 then
    failures := failures || '[imported event before the window was counted] ';
  end if;
  if (r -> 'coverage' ->> 'imported_events')::int <> 2 or (r -> 'coverage' ->> 'captured_events')::int <> 12 then
    failures := failures || format('[coverage wrong: %s] ', r -> 'coverage');
  end if;
  if (r -> 'focus' ->> 'sessions')::int <> 2 or (r -> 'focus' ->> 'minutes')::int <> 35 or (r -> 'focus' ->> 'interrupted')::int <> 1 then
    failures := failures || format('[focus summary wrong: %s] ', r -> 'focus');
  end if;
  if (r -> 'delays' ->> 'completed_with_deadline')::int <> 1 or (r -> 'delays' ->> 'completed_late')::int <> 1 then
    failures := failures || format('[late completions wrong: %s] ', r -> 'delays');
  end if;
  if (r -> 'delays' ->> 'estimate_increases')::int <> 1 or (r -> 'delays' ->> 'avg_increase_pct')::int <> 50 then
    failures := failures || '[estimate increase wrong] ';
  end if;
  if (r -> 'unfinished' ->> 'count')::int <> 1 or r -> 'unfinished' -> 'items' -> 0 ->> 'title' <> 'Unfinished T3' then
    failures := failures || format('[unfinished wrong: %s] ', r -> 'unfinished');
  end if;
  if jsonb_array_length(r -> 'spaces') <> 2 then failures := failures || '[expected 2 spaces] '; end if;
  if r::text like '%B secret%' then failures := failures || '[another user''s memory leaked into the summary] '; end if;
  if (r -> 'sufficiency' ->> 'enough_for_trends')::boolean then
    failures := failures || '[3 completions must not be enough for trends] ';
  end if;
  if octet_length(r::text) > 16000 then failures := failures || '[summary is not bounded] '; end if;

  -- ── Date range: 1 month = June only ───────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_summary(1, 'UTC', now_ts);
  execute 'reset role';
  if jsonb_array_length(r -> 'monthly') <> 1 or r -> 'monthly' -> 0 ->> 'month' <> '2026-06'
     or (r -> 'monthly' -> 0 ->> 'created')::int <> 0 then
    failures := failures || format('[1-month window wrong: %s] ', r -> 'monthly');
  end if;
  -- Unfinished uses the whole memory, not only the window.
  if (r -> 'unfinished' ->> 'count')::int <> 1 then failures := failures || '[unfinished must ignore the window] '; end if;

  -- Months are clamped to 24.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_summary(500, 'Not/AZone', now_ts);
  execute 'reset role';
  if jsonb_array_length(r -> 'monthly') <> 24 or r -> 'window' ->> 'time_zone' <> 'UTC' then
    failures := failures || '[months not clamped or bad time zone accepted] ';
  end if;

  -- ── User B sees only B ────────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_summary(6, 'UTC', now_ts);
  execute 'reset role';
  select x into m from jsonb_array_elements(r -> 'monthly') x where x ->> 'month' = '2026-01';
  if (m ->> 'created')::int <> 5 or r::text like '%Unfinished T3%' then
    failures := failures || '[user B summary wrong or contains A''s memory] ';
  end if;

  -- ── User C: insufficient history ──────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_summary(6, 'UTC', now_ts);
  execute 'reset role';
  if (r -> 'sufficiency' ->> 'enough_for_trends')::boolean or (r -> 'sufficiency' ->> 'months_with_activity')::int <> 1 then
    failures := failures || '[insufficient history not flagged] ';
  end if;

  -- ── User D: never consented ───────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_summary(6, 'UTC', now_ts);
  execute 'reset role';
  if (r ->> 'enabled')::boolean is not false then failures := failures || '[summary for a user without consent] '; end if;

  if failures <> '' then
    raise exception 'MEMORY SUMMARY TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL MEMORY SUMMARY TESTS PASSED (rolled back, nothing saved)';
end;
$$;
