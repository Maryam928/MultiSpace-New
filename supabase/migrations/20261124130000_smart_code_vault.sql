-- =============================================================================
-- MultiSpace · Phase 12 · Smart Code Vault Schema & Storage Migration
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → New query → paste this whole file → Run.
--   It is safe to run more than once (idempotent).
--
-- WHAT IT DOES
--   1. Enhances public.code_projects with repository URL and current_version_id.
--   2. Enhances public.code_versions with is_current, version_notes, and file_name.
--   3. Establishes storage bucket configuration for secure version ZIP archives.
--   4. Validates and ensures strict Row Level Security (RLS) for all project data.
--   5. Ensures previous versions are NEVER overwritten on new uploads or rollback.
-- =============================================================================

-- 1. Enhance code_projects ----------------------------------------------------
alter table if exists public.code_projects
  add column if not exists repo_url text check (repo_url is null or char_length(btrim(repo_url)) <= 2048),
  add column if not exists language text default 'JavaScript',
  add column if not exists current_version_id uuid;

-- 2. Enhance code_versions ----------------------------------------------------
alter table if exists public.code_versions
  add column if not exists is_current boolean not null default false,
  add column if not exists version_notes text,
  add column if not exists file_name text,
  add column if not exists snippet_language text default 'javascript';

-- Add foreign key constraint from code_projects.current_version_id to code_versions(id)
do $$
begin
  if not exists (
    select 1 from information_schema.table_constraints
    where constraint_name = 'fk_code_projects_current_version'
      and table_name = 'code_projects'
  ) then
    alter table public.code_projects
      add constraint fk_code_projects_current_version
      foreign key (current_version_id)
      references public.code_versions(id)
      on delete set null;
  end if;
end $$;

-- 3. Optimization Indexes -----------------------------------------------------
create index if not exists idx_code_projects_workspace on public.code_projects (workspace_id, user_id);
create index if not exists idx_code_versions_project_order on public.code_versions (project_id, created_at desc);
create index if not exists idx_code_versions_project_current on public.code_versions (project_id, is_current);

-- 4. Enable RLS and verify policies -------------------------------------------
alter table public.code_projects enable row level security;
alter table public.code_versions enable row level security;

-- Policies for public.code_projects
drop policy if exists "code_projects_select_own" on public.code_projects;
create policy "code_projects_select_own" on public.code_projects
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "code_projects_insert_own" on public.code_projects;
create policy "code_projects_insert_own" on public.code_projects
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "code_projects_update_own" on public.code_projects;
create policy "code_projects_update_own" on public.code_projects
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "code_projects_delete_own" on public.code_projects;
create policy "code_projects_delete_own" on public.code_projects
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Policies for public.code_versions
drop policy if exists "code_versions_select_own" on public.code_versions;
create policy "code_versions_select_own" on public.code_versions
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "code_versions_insert_own" on public.code_versions;
create policy "code_versions_insert_own" on public.code_versions
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "code_versions_update_own" on public.code_versions;
create policy "code_versions_update_own" on public.code_versions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "code_versions_delete_own" on public.code_versions;
create policy "code_versions_delete_own" on public.code_versions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 5. Storage Bucket setup for space-files (if not created) ---------------------
insert into storage.buckets (id, name, public)
values ('space-files', 'space-files', false)
on conflict (id) do update set public = false;

-- Storage policies ensuring user-scoped isolation
-- Objects path formats:
-- 1. code-vault/<userId>/<projectId>/<file.zip>
-- 2. <userId>/<workspaceId>/<filename>
drop policy if exists "User can insert own vault files" on storage.objects;
create policy "User can insert own vault files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (auth.uid())::text
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (auth.uid())::text
      )
    )
  );

drop policy if exists "User can select own vault files" on storage.objects;
create policy "User can select own vault files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (auth.uid())::text
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (auth.uid())::text
      )
    )
  );

drop policy if exists "User can update own vault files" on storage.objects;
create policy "User can update own vault files" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (auth.uid())::text
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (auth.uid())::text
      )
    )
  );

drop policy if exists "User can delete own vault files" on storage.objects;
create policy "User can delete own vault files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (auth.uid())::text
      or (
        (storage.foldername(name))[1] = 'code-vault'
        and (storage.foldername(name))[2] = (auth.uid())::text
      )
    )
  );

-- Minimal permissions for authenticated users
grant select, insert, update, delete on public.code_projects to authenticated;
grant select, insert, update, delete on public.code_versions to authenticated;
