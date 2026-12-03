-- =============================================================================
-- Related profile RPC authorization and input validation test
-- =============================================================================
-- SAFETY: Run ONLY on a disposable, isolated PostgreSQL test database.
-- NEVER run this file against the live/production Supabase project or in the
-- Supabase SQL Editor connected to the real project. Do not use a CLI linked to
-- a live project.
--
-- Requires migration 20261203120000_get_related_profiles.sql.
-- Run the entire file as the test database owner (normally postgres).
--
-- All fixtures are created inside one DO statement. The final intentional
-- RAISE EXCEPTION rolls back that statement and all fixtures; therefore the
-- success message appears as an SQL error by design. A message beginning
-- "RELATED PROFILE RPC TESTS FAILED:" means an assertion failed.
-- =============================================================================

do $$
declare
  v_a uuid := gen_random_uuid(); -- caller
  v_b uuid := gen_random_uuid(); -- accepted request
  v_c uuid := gen_random_uuid(); -- pending request, reverse direction
  v_d uuid := gen_random_uuid(); -- rejected request only
  v_e uuid := gen_random_uuid(); -- canceled request, retained conversation
  v_f uuid := gen_random_uuid(); -- unrelated but existing profile
  v_g uuid := gen_random_uuid(); -- canceled request only
  v_h uuid := gen_random_uuid(); -- outgoing accepted request
  v_i uuid := gen_random_uuid(); -- outgoing pending request
  v_missing uuid := gen_random_uuid();

  v_count integer;
  v_distinct_count integer;
  v_public_execute boolean;
  v_failures text := '';
begin
  -- Inspect the ACL itself so an explicit or default PUBLIC EXECUTE grant is
  -- detected, then check effective privileges for anon and authenticated.
  select exists (
    select 1
    from pg_catalog.pg_proc as proc
    cross join lateral pg_catalog.aclexplode(
      coalesce(proc.proacl, pg_catalog.acldefault('f', proc.proowner))
    ) as acl
    where proc.oid = 'public.get_related_profiles(uuid[])'::regprocedure
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  )
  into v_public_execute;

  if v_public_execute then
    v_failures := v_failures || '[PUBLIC has function execution] ';
  end if;

  if pg_catalog.has_function_privilege(
       'anon', 'public.get_related_profiles(uuid[])', 'EXECUTE'
     ) then
    v_failures := v_failures || '[anon has function execution] ';
  end if;

  if not pg_catalog.has_function_privilege(
       'authenticated', 'public.get_related_profiles(uuid[])', 'EXECUTE'
     ) then
    v_failures := v_failures || '[authenticated lacks function execution] ';
  end if;

  -- Create auth and profile fixtures as the test database owner.
  insert into auth.users (id, instance_id, aud, role, email)
  values
    (v_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-a-' || v_a || '@test.invalid'),
    (v_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-b-' || v_b || '@test.invalid'),
    (v_c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-c-' || v_c || '@test.invalid'),
    (v_d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-d-' || v_d || '@test.invalid'),
    (v_e, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-e-' || v_e || '@test.invalid'),
    (v_f, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-f-' || v_f || '@test.invalid'),
    (v_g, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-g-' || v_g || '@test.invalid'),
    (v_h, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-h-' || v_h || '@test.invalid'),
    (v_i, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'related-i-' || v_i || '@test.invalid');

  insert into public.profiles (id, display_name, avatar_url)
  values
    (v_a, 'Related Alpha', null),
    (v_b, 'Related Bravo', 'https://example.invalid/b.png'),
    (v_c, 'Related Charlie', null),
    (v_d, 'Related Delta', null),
    (v_e, 'Related Echo', null),
    (v_f, 'Related Foxtrot', null),
    (v_g, 'Related Golf', null),
    (v_h, 'Related Hotel', null),
    (v_i, 'Related India', null)
  on conflict (id) do update
    set display_name = excluded.display_name,
        avatar_url = excluded.avatar_url;

  -- Accepted and pending requests are represented in both directions from A.
  insert into public.contact_requests (from_user, to_user, status)
  values
    (v_b, v_a, 'accepted'),
    (v_c, v_a, 'pending'),
    (v_a, v_h, 'accepted'),
    (v_a, v_i, 'pending'),
    (v_d, v_a, 'rejected'),
    (v_e, v_a, 'canceled'),
    (v_g, v_a, 'canceled');

  -- E's canceled request represents an accepted contact relationship later
  -- removed. The conversation is retained from that relationship, and must
  -- independently authorize profile lookup despite the canceled request.
  -- This test intentionally does not delete conversations or messages.
  insert into public.conversations (participant_a, participant_b, created_by)
  values (least(v_a, v_e), greatest(v_a, v_e), v_a);

  -- The authenticated role can execute the RPC, but missing auth.uid() fails.
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  begin
    perform public.get_related_profiles(array[v_b]::uuid[]);
    v_failures := v_failures || '[unauthenticated RPC call was accepted] ';
  exception when sqlstate '42501' then null;
  when others then raise;
  end;
  execute 'reset role';

  -- Authenticate as A for input validation and authorization assertions.
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', v_a, 'role', 'authenticated')::text,
    true
  );
  execute 'set local role authenticated';

  begin
    perform public.get_related_profiles(null::uuid[]);
    v_failures := v_failures || '[NULL array was accepted] ';
  exception when sqlstate '22023' then null;
  when others then raise;
  end;

  begin
    perform public.get_related_profiles(array[]::uuid[]);
    v_failures := v_failures || '[empty array was accepted] ';
  exception when sqlstate '22023' then null;
  when others then raise;
  end;

  begin
    perform public.get_related_profiles(
      pg_catalog.array_fill(gen_random_uuid(), array[51])
    );
    v_failures := v_failures || '[more than 50 IDs were accepted] ';
  exception when sqlstate '22023' then null;
  when others then raise;
  end;

  -- NULL array elements are ignored, duplicate IDs yield one row, self is
  -- excluded, and only accepted/pending/contact-conversation relationships
  -- return safe profile fields. F exists but is unrelated; v_missing does not
  -- exist. Neither should be distinguishable from the RPC results.
  select pg_catalog.count(*), pg_catalog.count(distinct related.id)
    into v_count, v_distinct_count
  from public.get_related_profiles(
    array[v_b, v_c, v_h, v_i, v_d, v_e, v_f, v_g, v_a, null, v_b, v_missing]::uuid[]
  ) as related;

  if v_count <> 5 or v_distinct_count <> 5 then
    v_failures := v_failures || pg_catalog.format(
      '[expected 5 unique authorized rows, received %s rows/%s IDs] ',
      v_count, v_distinct_count
    );
  end if;

  select pg_catalog.count(*) into v_count
  from public.get_related_profiles(array[v_b, v_c, v_h, v_i]::uuid[]) as related
  where related.id in (v_b, v_c, v_h, v_i);
  if v_count <> 4 then
    v_failures := v_failures || '[incoming or outgoing accepted/pending relationship was omitted] ';
  end if;

  select pg_catalog.count(*) into v_count
  from public.get_related_profiles(array[v_e]::uuid[]) as related
  where related.id = v_e;
  if v_count <> 1 then
    v_failures := v_failures || '[retained conversation did not independently authorize lookup after removal] ';
  end if;

  select pg_catalog.count(*) into v_count
  from public.get_related_profiles(array[v_a]::uuid[]) as related;
  if v_count <> 0 then
    v_failures := v_failures || '[caller own profile was returned] ';
  end if;

  select pg_catalog.count(*) into v_count
  from public.get_related_profiles(array[v_d, v_f, v_g, v_missing]::uuid[]) as related;
  if v_count <> 0 then
    v_failures := v_failures || '[rejected/canceled-only or unrelated ID returned data] ';
  end if;

  execute 'reset role';

  if v_failures <> '' then
    raise exception 'RELATED PROFILE RPC TESTS FAILED: %', v_failures;
  end if;

  raise exception 'RELATED PROFILE RPC TESTS PASSED (fixtures rolled back)';
end;
$$;
