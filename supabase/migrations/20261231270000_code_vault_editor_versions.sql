-- =============================================================================
-- MultiSpace · Code Vault: an Editor can add versions to a shared project
--
-- On the hosted database a version had to belong to the same person as its project
-- (foreign key on project_id + user_id), so an Editor's upload to a project created
-- by somebody else was refused. Who may add a version is already decided by the
-- policies: the Space owner and Editors, never a Viewer.
--
-- A version now points to its project only, and to the account that uploaded it.
-- Policies and existing rows are not changed.
-- Safe to run more than once, and on a database that already has these keys.
-- Regression test: supabase/tests/code_vault_editor_versions.test.sql
-- =============================================================================
begin;

-- Give up instead of making the site wait if a table is busy; just run it again.
set local lock_timeout = '5s';

alter table public.code_versions drop constraint if exists code_versions_project_user_fkey;

alter table public.code_versions drop constraint if exists code_versions_project_id_fkey;
alter table public.code_versions add constraint code_versions_project_id_fkey
  foreign key (project_id) references public.code_projects (id) on delete cascade;

-- The old key also removed a person's versions together with their account.
alter table public.code_versions drop constraint if exists code_versions_user_id_fkey;
alter table public.code_versions add constraint code_versions_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete cascade;

notify pgrst, 'reload schema';

commit;
