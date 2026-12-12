-- =============================================================================
-- MultiSpace · MIA memory_work_patterns regression test
-- -----------------------------------------------------------------------------
-- Requires 20261212120000_mia_personal_memory.sql and
--          20261214120000_mia_memory_work_patterns.sql.
-- Synthetic events, fixed "now" = 2026-06-15 12:00 UTC. Always ends with an
-- exception → rolled back. DEVELOPMENT project only.
-- Success: "ALL WORK PATTERN TESTS PASSED (rolled back, nothing saved)".
-- =============================================================================

do $$
declare
  a  uuid := gen_random_uuid();
  b  uuid := gen_random_uuid();
  d  uuid := gen_random_uuid();
  ws uuid := gen_random_uuid();
  now_ts timestamptz := '2026-06-15 12:00:00+00';
  r jsonb;
  failures text := '';
  snap jsonb := jsonb_build_object('title', 'Write chapter', 'original_estimate', 30, 'created_at', '2026-05-01T00:00:00Z');
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wp-' || u || '@test.invalid', '{}'::jsonb, now(), now()
  from unnest(array[a, b, d]) u;
  insert into public.memory_settings (user_id, status, consent_version)
  values (a, 'active', 'mia-personal-memory-v1'), (b, 'active', 'mia-personal-memory-v1');

  insert into public.memory_events (owner_user_id, event_type, source, occurred_at, workspace_id, workspace_label,
                                    entity_type, entity_id, actor_kind, actor_user_id, about_self, import_key, snapshot)
  values
    -- Completed by A (Monday 2026-05-04, 01:00/01:30/02:00 UTC = 10:00/10:30/11:00 Tokyo).
    (a, 'task.completed', 'captured', '2026-05-04 01:00+00', ws, 'Thesis', 'task', gen_random_uuid(), 'user', a, true, null, snap),
    (a, 'task.completed', 'captured', '2026-05-04 01:30+00', ws, 'Thesis', 'task', gen_random_uuid(), 'user', a, true, null, snap),
    (a, 'task.completed', 'captured', '2026-05-04 02:00+00', ws, 'Thesis', 'task', gen_random_uuid(), 'user', a, true, null, snap),
    -- A's task completed by B: not A's working time.
    (a, 'task.completed', 'captured', '2026-05-04 05:00+00', ws, 'Thesis', 'task', gen_random_uuid(), 'user', b, true, null,
       jsonb_build_object('title', 'Done by a teammate', 'original_estimate', 90, 'created_at', '2026-05-01T00:00:00Z')),
    -- Imported: no exact time → excluded from hours, kept for sizes/titles.
    (a, 'task.completion_observed', 'imported', '2026-05-06 03:00+00', ws, 'Thesis', 'task', gen_random_uuid(), 'system', null, true,
       'task.completion_observed:wp1', jsonb_build_object('title', 'Imported plan', 'estimate', 200, 'created_at', '2026-04-01T00:00:00Z')),
    -- Outside the 3-month window.
    (a, 'task.completed', 'captured', '2025-12-01 01:00+00', ws, 'Thesis', 'task', gen_random_uuid(), 'user', a, true, null, snap),
    -- Focus: Tuesday 2026-05-05 12:00 UTC = 21:00 Tokyo.
    (a, 'focus.session_recorded', 'captured', '2026-05-05 13:00+00', ws, 'Thesis', 'focus_session', gen_random_uuid(), 'user', a, true, null,
       jsonb_build_object('started_at', '2026-05-05T12:00:00Z', 'elapsed_seconds', 1500, 'ended_reason', 'completed')),
    (a, 'focus.session_recorded', 'captured', '2026-05-05 13:00+00', ws, 'Thesis', 'focus_session', gen_random_uuid(), 'user', a, true, null,
       jsonb_build_object('started_at', '2026-05-05T12:10:00Z', 'elapsed_seconds', 600, 'ended_reason', 'stopped')),
    (a, 'focus.session_recorded', 'captured', '2026-05-05 13:00+00', ws, 'Thesis', 'focus_session', gen_random_uuid(), 'user', a, true, null,
       jsonb_build_object('started_at', '2026-05-05T12:20:00Z', 'elapsed_seconds', 3600, 'ended_reason', 'completed')),
    -- B's own memory: must never appear in A.
    (b, 'task.completed', 'captured', '2026-05-04 01:00+00', ws, 'Thesis', 'task', gen_random_uuid(), 'user', b, true, null,
       jsonb_build_object('title', 'B secret', 'original_estimate', 30));

  -- Not authenticated → refused.
  perform set_config('request.jwt.claims', '', true);
  begin
    r := public.memory_work_patterns(3, 'UTC', now_ts);
    failures := failures || '[ran without a user] ';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_work_patterns(3, 'Asia/Tokyo', now_ts);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);

  if (r -> 'totals' ->> 'completions_by_me')::int <> 3 then
    failures := failures || format('[completions_by_me=%s, expected 3] ', r -> 'totals' ->> 'completions_by_me');
  end if;
  if (r -> 'by_hour' -> 10 ->> 'completions')::int <> 2 or (r -> 'by_hour' -> 11 ->> 'completions')::int <> 1 then
    failures := failures || '[hours not in the user''s time zone] ';
  end if;
  if (r -> 'by_hour' -> 21 ->> 'focus_minutes')::int <> 95 then
    failures := failures || format('[focus at 21h=%s, expected 95] ', r -> 'by_hour' -> 21 ->> 'focus_minutes');
  end if;
  if (r -> 'by_weekday' -> 0 ->> 'completions')::int <> 3 or (r -> 'by_weekday' -> 1 ->> 'focus_minutes')::int <> 95 then
    failures := failures || '[weekday buckets wrong] ';
  end if;
  if r -> 'sessions' <> '[{"bucket":"<15","sessions":1,"finished":0},{"bucket":"15-29","sessions":1,"finished":1},{"bucket":"50+","sessions":1,"finished":1}]'::jsonb then
    failures := failures || format('[session buckets wrong: %s] ', r -> 'sessions');
  end if;
  if (select (x ->> 'tasks')::int from jsonb_array_elements(r -> 'sizes') x where x ->> 'bucket' = 's<=30') <> 3
     or (select (x ->> 'tasks')::int from jsonb_array_elements(r -> 'sizes') x where x ->> 'bucket' = 'xl>120') <> 1 then
    failures := failures || format('[size buckets wrong: %s] ', r -> 'sizes');
  end if;
  if not (r -> 'recent_titles' ? 'Imported plan') or r::text like '%B secret%' then
    failures := failures || '[titles wrong or another user''s memory leaked] ';
  end if;
  if jsonb_array_length(r -> 'by_hour') <> 24 or jsonb_array_length(r -> 'by_weekday') <> 7 then
    failures := failures || '[buckets not fixed-size] ';
  end if;

  -- Same data in UTC: hours shift back by 9.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_work_patterns(3, 'UTC', now_ts);
  execute 'reset role';
  if (r -> 'by_hour' -> 1 ->> 'completions')::int <> 2 then failures := failures || '[UTC hours wrong] '; end if;

  -- Never consented → disabled.
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.memory_work_patterns(3, 'UTC', now_ts);
  execute 'reset role';
  if (r ->> 'enabled')::boolean is not false then failures := failures || '[patterns for a user without consent] '; end if;

  if failures <> '' then
    raise exception 'WORK PATTERN TESTS FAILED: %', failures;
  end if;
  raise exception 'ALL WORK PATTERN TESTS PASSED (rolled back, nothing saved)';
end;
$$;
