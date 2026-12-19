-- =============================================================================
-- MultiSpace · Code Vault: columns missing on the hosted database (2026-12-19)
--
-- 20261124130000_smart_code_vault.sql never ran on the hosted database, so the
-- repository link, the language and the current version were not saved there.
--
-- DO NOT run that old file now: it would bring back its "own" policies next to the
-- stricter member policies, and a Viewer could then add and change projects.
-- This file adds only the missing columns. Policies, grants and existing rows are
-- not changed.
--
-- Safe to run more than once, and on a database that already has the columns.
-- Regression test: supabase/tests/code_vault_missing_columns.test.sql
-- =============================================================================
begin;

-- Give up instead of making the site wait if a table is busy; just run it again.
set local lock_timeout = '5s';

alter table public.code_projects
  add column if not exists repo_url text
    constraint code_projects_repo_url_check check (repo_url is null or char_length(btrim(repo_url)) <= 2048),
  add column if not exists language text default 'JavaScript',
  add column if not exists current_version_id uuid;

alter table public.code_versions
  add column if not exists is_current boolean not null default false,
  add column if not exists version_notes text,
  add column if not exists file_name text,
  add column if not exists snippet_language text default 'javascript';

-- Deleting the current version leaves the project without one; the app picks the next.
alter table public.code_projects drop constraint if exists fk_code_projects_current_version;
alter table public.code_projects
  add constraint fk_code_projects_current_version
  foreign key (current_version_id) references public.code_versions (id) on delete set null;

-- Members of the Space open this link, so script links are refused (same rule as
-- Connected Apps). NOT VALID: checked for new and edited rows only.
alter table public.code_projects drop constraint if exists code_projects_safe_repo_url_check;
alter table public.code_projects add constraint code_projects_safe_repo_url_check
  check (repo_url is null
         or regexp_replace(repo_url, '[[:space:][:cntrl:]]', '', 'g') !~* '^(javascript|data|vbscript|blob|file):') not valid;

notify pgrst, 'reload schema';

commit;
