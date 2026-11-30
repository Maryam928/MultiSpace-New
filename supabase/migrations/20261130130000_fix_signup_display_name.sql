-- =============================================================================
-- MultiSpace · Fix sign-up display name on the live project
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → New query → paste this whole file → Run.
--   Safe to run more than once. Only the trigger function is replaced; no user
--   data is touched.
--
-- WHAT WAS WRONG
--   The live handle_new_user() read full_name / name / e-mail prefix, while the
--   app calls supabase.auth.signUp({ data: { display_name } }). New users
--   therefore got their e-mail prefix instead of the name they typed.
--
-- WHAT THIS FIXES
--   Reads display_name first, then the older fallbacks, and keeps the live
--   behaviour of seeding 4 starter spaces when that helper function exists.
-- =============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := left(btrim(coalesce(
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), '')
  )), 80);

  if v_name is null or v_name = '' then
    v_name := 'New user';
  end if;

  insert into public.profiles (id, display_name)
  values (new.id, v_name)
  on conflict (id) do nothing;

  -- Preserve the live feature: seed starter spaces for new accounts.
  -- Guarded so the migration is safe on projects where the helper is absent.
  if to_regprocedure('public.create_default_workspaces(uuid)') is not null then
    perform public.create_default_workspaces(new.id);
  end if;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
