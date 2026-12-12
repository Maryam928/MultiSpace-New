-- =============================================================================
-- Smart planner working hours test. Requires 20261216120000_planning_availability.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- The whole block always ends with an exception, so NOTHING is saved.
-- Success looks like:  ERROR: P0001: ALL PLANNING AVAILABILITY TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  a  uuid := gen_random_uuid();
  b  uuid := gen_random_uuid();
  n  int;
  ok boolean;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'plan-a-' || a || '@test.invalid'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'plan-b-' || b || '@test.invalid');

  -- 1. As A: create and read own row.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.planning_availability (user_id, time_zone, days)
    values (a, 'Africa/Cairo', '{"0":[{"start":"09:00","end":"17:00"}],"5":[]}'::jsonb);
  select count(*) into n from public.planning_availability;
  if n <> 1 then raise exception 'FAIL 1a: A should see 1 row, saw %', n; end if;

  -- 1b. A can update own row.
  update public.planning_availability set time_zone = 'UTC' where user_id = a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 1b: A should update own row'; end if;

  -- 1c. A cannot create a row for B.
  ok := false;
  begin
    insert into public.planning_availability (user_id, days) values (b, '{}'::jsonb);
  exception when insufficient_privilege or check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 1c: A must not insert a row for B'; end if;

  -- 1d. A cannot move the row to B (update policy WITH CHECK).
  ok := false;
  begin
    update public.planning_availability set user_id = b where user_id = a;
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 1d: A must not move the row to B'; end if;

  -- 1e. created_at cannot be changed by the browser (column grants).
  ok := false;
  begin
    update public.planning_availability set created_at = now() - interval '1 year' where user_id = a;
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 1e: created_at must not be updatable'; end if;

  -- 1f. Saving again with an upsert (what the app does) works.
  insert into public.planning_availability (user_id, time_zone, days)
    values (a, 'Asia/Riyadh', '{"0":[]}'::jsonb)
    on conflict (user_id) do update set time_zone = excluded.time_zone, days = excluded.days, user_id = excluded.user_id;
  select count(*) into n from public.planning_availability where user_id = a and time_zone = 'Asia/Riyadh';
  if n <> 1 then raise exception 'FAIL 1f: upsert should update the existing row'; end if;

  -- 2. Shape checks.
  ok := false;
  begin
    update public.planning_availability set days = '[]'::jsonb where user_id = a;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 2a: days must be a JSON object'; end if;

  ok := false;
  begin
    update public.planning_availability set time_zone = 'x; drop table' where user_id = a;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 2b: bad time zone must be rejected'; end if;

  ok := false;
  begin
    update public.planning_availability set breaks = '{}'::jsonb where user_id = a;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'FAIL 2c: breaks must be a JSON array'; end if;

  -- 3. As B: cannot see, change or delete A's row.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.planning_availability;
  if n <> 0 then raise exception 'FAIL 3a: B should see 0 rows, saw %', n; end if;
  update public.planning_availability set time_zone = 'UTC' where user_id = a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 3b: B must not update A''s row'; end if;
  delete from public.planning_availability where user_id = a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 3c: B must not delete A''s row'; end if;

  -- 4. Anonymous users have no access at all.
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  ok := false;
  begin
    select count(*) into n from public.planning_availability;
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 4: anon must not read planning_availability'; end if;

  -- 5. Deleting the user removes the row.
  execute 'reset role';
  delete from auth.users where id = a;
  select count(*) into n from public.planning_availability where user_id = a;
  if n <> 0 then raise exception 'FAIL 5: row must be removed with the user'; end if;

  raise exception 'ALL PLANNING AVAILABILITY TESTS PASSED (rolled back, nothing saved)';
end;
$$;
