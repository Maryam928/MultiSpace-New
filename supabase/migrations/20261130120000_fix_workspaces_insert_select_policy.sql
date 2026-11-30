-- =============================================================================
-- MultiSpace · Fix workspace creation failing with an RLS error
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → New query → paste this whole file → Run.
--   Safe to run more than once. Only one SELECT policy is replaced; no data changes.
--
-- WHAT WAS WRONG
--   createWorkspace() runs:
--     supabase.from('workspaces').insert(row).select(...).single()
--   PostgREST executes that as INSERT ... RETURNING. PostgreSQL checks the new
--   row against the table's SELECT policies before returning it. The old policy
--   called is_space_member(id), which looks the row up in public.workspaces;
--   a row being inserted is not visible to that lookup, so the check returned
--   false and PostgreSQL raised:
--     new row violates row-level security policy for table "workspaces"
--   even though the INSERT WITH CHECK ((select auth.uid()) = user_id) passed.
--
-- WHAT THIS FIXES
--   Adds a direct check on the candidate row's own user_id, which is available
--   during RETURNING, while keeping is_space_member(id) so invited members can
--   still open shared spaces. RLS stays enabled and no unrestricted policy is
--   introduced.
-- =============================================================================

drop policy if exists "workspaces_select_member" on public.workspaces;
create policy "workspaces_select_member" on public.workspaces
  for select to authenticated
  using (
    ((select auth.uid()) = user_id)
    or public.is_space_member(id)
  );
