-- =============================================================================
-- MultiSpace · RLS isolation test for public.workspaces
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → paste this file → Run (as postgres role).
--   Everything happens inside a transaction that is ROLLED BACK, so it leaves
--   no test data behind.
--
-- HOW TO READ THE RESULT
--   * Success: the last result shows "ALL WORKSPACE RLS TESTS PASSED".
--   * Failure: stops with an error starting with "FAIL:".
-- =============================================================================

begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'ws-test-a@example.invalid', '{"display_name":"User A"}', now(), now()),
  ('22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'ws-test-b@example.invalid', '{"display_name":"User B"}', now(), now());

-- 1. Signed out (anon) cannot read or write workspaces -------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  begin
    perform 1 from public.workspaces limit 1;
    raise exception 'FAIL: anon was able to query public.workspaces';
  exception when insufficient_privilege then
    null; -- expected
  end;
end $$;
reset role;

-- 2. User A creates a space ---------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

insert into public.workspaces (id, user_id, name, type, color, icon, description)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'User A Space', 'study', 'sky', 'book-open', 'Space for user A');

-- 2b. INSERT ... RETURNING (the shape used by createWorkspace) must work -------
insert into public.workspaces (id, user_id, name, type, color, icon)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111', 'User A Returning Space', 'work', 'mint', 'briefcase')
returning id;

do $$
declare
  n int;
begin
  select count(*) into n from public.workspaces
  where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  if n <> 1 then
    raise exception 'FAIL: user A could not read back a newly inserted workspace (INSERT ... RETURNING)';
  end if;
end $$;

-- 3. User B tests isolation ----------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  -- 3a. User B sees 0 of User A's workspaces.
  -- Count only A's rows: the signup trigger gives every new user 4 default
  -- workspaces of their own, which B is legitimately allowed to see.
  select count(*) into n from public.workspaces
  where user_id = '11111111-1111-1111-1111-111111111111';
  if n <> 0 then
    raise exception 'FAIL: user B can see user A workspaces (count = %)', n;
  end if;

  -- 3b. User B cannot update User A's space
  update public.workspaces set name = 'HACKED' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FAIL: user B was able to update user A space';
  end if;

  -- 3c. User B cannot delete User A's space
  delete from public.workspaces where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FAIL: user B was able to delete user A space';
  end if;
end $$;

-- 4. User A can update and delete their own space ------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  update public.workspaces set name = 'User A Space (Updated)' where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL: user A could not update own workspace';
  end if;

  delete from public.workspaces where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL: user A could not delete own workspace';
  end if;
end $$;

reset role;
rollback;

select 'ALL WORKSPACE RLS TESTS PASSED' as result;
