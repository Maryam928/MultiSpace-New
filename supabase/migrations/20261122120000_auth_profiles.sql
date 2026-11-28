-- =============================================================================
-- MultiSpace · Phase 2 · Authentication: profiles + Row Level Security
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → New query → paste this whole file → Run.
--   (Or, with the Supabase CLI: `supabase db push`.)
--   It is safe to run more than once.
--
-- WHAT IT DOES
--   1. Creates public.profiles — one row per user (display name, preferences).
--   2. Turns on Row Level Security so a user can ONLY read / change their OWN row.
--   3. Gives the browser roles the minimum table privileges (defence in depth).
--   4. Creates the profile automatically when someone signs up (trigger).
--   5. Back-fills profiles for any users that already exist.
--
-- E-mail and password live in Supabase's own auth.users table, which the browser
-- can never read directly. This table only holds app-level profile data.
-- =============================================================================


-- 1. The table ---------------------------------------------------------------
create table if not exists public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  display_name       text not null
                       check (char_length(btrim(display_name)) between 1 and 80),
  avatar_url         text
                       check (avatar_url is null or char_length(avatar_url) <= 2048),
  preferred_language text not null default 'en'
                       check (preferred_language in ('en', 'ar')),
  preferred_theme    text not null default 'system'
                       check (preferred_theme in ('light', 'dark', 'system')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

comment on table public.profiles is
  'One row per user. Protected by Row Level Security: users can only see and edit their own row.';


-- 2. Row Level Security ------------------------------------------------------
alter table public.profiles enable row level security;

-- Policies are re-created so this file can be re-run.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- There is deliberately NO insert and NO delete policy:
--   * rows are created only by the trigger below (runs with elevated rights),
--   * rows are removed only when the auth user is deleted (ON DELETE CASCADE).
-- With RLS on and no policy, the browser is denied those operations.


-- 3. Table privileges (belt and braces on top of RLS) ------------------------
-- Supabase grants broad access to new tables by default. Take it all back, then
-- give only what the app needs.
revoke all on public.profiles from anon, authenticated;

grant select on public.profiles to authenticated;

-- Column-level UPDATE: users may change these fields and nothing else. They can
-- never rewrite `id` or `created_at`.
-- (`avatar_url` is intentionally NOT granted yet. It is added together with the
--  avatar-upload feature in the Files phase, which will validate the URL.)
grant update (display_name, preferred_language, preferred_theme)
  on public.profiles to authenticated;


-- 4a. Keep updated_at fresh --------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();


-- 4b. Create a profile on sign-up -------------------------------------------
-- SECURITY DEFINER: runs with the owner's rights so it can insert even though
-- the browser has no INSERT permission. `search_path = ''` stops anyone from
-- tricking it into using look-alike objects.
-- The name comes from the sign-up form (user metadata). That value is typed by
-- the user, so it is trimmed and length-limited here, with safe fallbacks.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 80);

  if v_name = '' then
    v_name := left(btrim(split_part(coalesce(new.email, ''), '@', 1)), 80);
  end if;

  if v_name = '' then
    v_name := 'New user';
  end if;

  insert into public.profiles (id, display_name)
  values (new.id, v_name)
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Not meant to be called by anyone directly (it would be exposed as an API
-- function otherwise). The trigger still fires normally.
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.set_updated_at()  from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- 5. Back-fill users that signed up before this migration ---------------------
insert into public.profiles (id, display_name)
select
  u.id,
  coalesce(
    nullif(left(btrim(coalesce(u.raw_user_meta_data ->> 'display_name', '')), 80), ''),
    nullif(left(btrim(split_part(coalesce(u.email, ''), '@', 1)), 80), ''),
    'New user'
  )
from auth.users u
on conflict (id) do nothing;
