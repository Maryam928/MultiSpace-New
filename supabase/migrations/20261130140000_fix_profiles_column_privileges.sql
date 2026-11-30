-- =============================================================================
-- MultiSpace · Restrict public.profiles UPDATE to editable columns only
-- =============================================================================
-- The live project had a table-wide UPDATE grant for `authenticated`, which let
-- a user rewrite protected columns such as `id` and `created_at` if an RLS
-- policy ever allowed it. RLS already limits users to their own row; this
-- migration adds column-level defence in depth. No data is changed.
--
-- Older deployments use `preferred_language` / `preferred_theme`; the live
-- project uses `language` / `theme`. Grant whichever editable columns exist.
-- =============================================================================

-- Remove Supabase's broad table grant (SELECT/INSERT/UPDATE) from browser roles.
revoke all on public.profiles from anon, authenticated;

-- Users can read their own row (RLS decides which row).
grant select on public.profiles to authenticated;

-- Users can change only these fields of their own row. `id`, `created_at` and
-- `updated_at` stay protected; `updated_at` is maintained by the trigger.
do $$
declare
  editable_columns text;
begin
  select string_agg(format('%I', column_name), ', ' order by ordinal_position)
    into editable_columns
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'profiles'
     and column_name in (
       'display_name', 'avatar_url',
       'preferred_language', 'preferred_theme',
       'language', 'theme'
     );

  if editable_columns is null then
    raise exception 'No editable profile columns found on public.profiles';
  end if;

  execute format('grant update (%s) on public.profiles to authenticated', editable_columns);
end $$;
