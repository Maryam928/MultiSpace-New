-- =============================================================================
-- MultiSpace · RLS isolation test for public.profiles
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → paste this file → Run (as the default
--   `postgres` role). Everything happens inside a transaction that is ROLLED BACK,
--   so it leaves no data behind.
--
-- HOW TO READ THE RESULT
--   * Success: the last result shows  "ALL RLS TESTS PASSED".
--   * Failure: the script stops with an error that starts with "FAIL:" and says
--     which rule is broken.
--
-- It creates two throwaway users (A and B), then pretends to be each one by
-- switching to the `authenticated` role with that user's id in the JWT claims —
-- the same thing Supabase does for real API requests.
-- =============================================================================

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'rls-test-a@example.invalid', '{"display_name":"Test A"}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'rls-test-b@example.invalid', '{"display_name":"Test B"}', now(), now());

-- 0. The sign-up trigger created a profile for each new user ------------------
do $$
begin
  if (select count(*) from public.profiles
       where id in ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222')) <> 2 then
    raise exception 'FAIL: the sign-up trigger did not create a profile for each new user';
  end if;
  if (select display_name from public.profiles where id = '11111111-1111-1111-1111-111111111111') <> 'Test A' then
    raise exception 'FAIL: the sign-up trigger did not copy display_name from the sign-up form';
  end if;
end $$;

-- 1. Signed out (anon) cannot read profiles at all ----------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  begin
    perform 1 from public.profiles limit 1;
    raise exception 'FAIL: a signed-out visitor (anon) was able to query public.profiles';
  exception when insufficient_privilege then
    null; -- expected: permission denied
  end;
end $$;
reset role;

-- 2. User A ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  -- 2a. A sees exactly one row: their own.
  select count(*) into n from public.profiles;
  if n <> 1 then
    raise exception 'FAIL: user A can see % profile rows (expected exactly 1, their own)', n;
  end if;

  -- 2b. A cannot see B's row.
  select count(*) into n from public.profiles where id = '22222222-2222-2222-2222-222222222222';
  if n <> 0 then
    raise exception 'FAIL: user A can read user B''s profile';
  end if;

  -- 2c. A cannot change B's row (it is invisible to A, so 0 rows are affected).
  update public.profiles set display_name = 'HACKED' where id = '22222222-2222-2222-2222-222222222222';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FAIL: user A changed user B''s profile (% rows affected)', n;
  end if;

  -- 2d. A CAN change their own display name.
  update public.profiles set display_name = 'Test A (edited)' where id = '11111111-1111-1111-1111-111111111111';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL: user A could not update their own profile (% rows affected)', n;
  end if;

  -- 2e. A cannot rewrite protected columns of their own row.
  begin
    update public.profiles set created_at = now() where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL: user A was able to change created_at';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.profiles set id = '33333333-3333-3333-3333-333333333333'
     where id = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL: user A was able to change their profile id (take over another identity)';
  exception when insufficient_privilege then
    null;
  end;

  -- 2f. A cannot create profiles (only the sign-up trigger can).
  begin
    insert into public.profiles (id, display_name)
    values ('44444444-4444-4444-4444-444444444444', 'Fake');
    raise exception 'FAIL: user A was able to insert a profile row';
  exception when insufficient_privilege then
    null;
  end;

  -- 2g. A cannot delete profiles.
  begin
    delete from public.profiles where id = '22222222-2222-2222-2222-222222222222';
    raise exception 'FAIL: user A was able to delete a profile row';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- 3. User B still has their data, untouched ----------------------------------
do $$
begin
  if (select display_name from public.profiles where id = '22222222-2222-2222-2222-222222222222') <> 'Test B' then
    raise exception 'FAIL: user B''s profile was modified by user A';
  end if;
end $$;

-- 4. User B is isolated from A in the same way -------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
do $$
declare
  n int;
begin
  select count(*) into n from public.profiles;
  if n <> 1 then
    raise exception 'FAIL: user B can see % profile rows (expected exactly 1)', n;
  end if;
  select count(*) into n from public.profiles where id = '11111111-1111-1111-1111-111111111111';
  if n <> 0 then
    raise exception 'FAIL: user B can read user A''s profile';
  end if;
end $$;
reset role;

rollback;   -- remove the throwaway users and profiles

select 'ALL RLS TESTS PASSED' as result;
