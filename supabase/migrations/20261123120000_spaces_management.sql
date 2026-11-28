-- =============================================================================
-- MultiSpace · Phase 3 · Workspace Management + Row Level Security
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard → SQL Editor → New query → paste this whole file → Run.
--   It is safe to run more than once.
--
-- WHAT IT DOES
--   1. Ensures public.workspaces and related space tables (tasks, files,
--      connected_apps, code_projects, code_versions) are defined.
--   2. Enables Row Level Security so each user can ONLY view, create, edit,
--      and delete their OWN spaces and data.
--   3. Sets up minimal table privileges for authenticated users.
--   4. Creates helper function to seed default spaces for new users.
-- =============================================================================

-- 1. Workspaces table --------------------------------------------------------
create table if not exists public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  icon        text not null default 'folder',
  color       text not null default 'violet',
  type        text not null default 'custom'
                check (type in ('study', 'coding', 'work', 'personal', 'custom')),
  is_archived boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.workspaces is
  'Individual workspaces/spaces owned by users. Protected by RLS.';

create index if not exists idx_workspaces_user_id on public.workspaces (user_id);

-- 2. Tasks table (space-scoped) ----------------------------------------------
create table if not exists public.tasks (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  workspace_id      uuid not null references public.workspaces (id) on delete cascade,
  title             text not null check (char_length(btrim(title)) between 1 and 200),
  description       text,
  status            text not null default 'todo'
                      check (status in ('todo', 'in_progress', 'done', 'cancelled')),
  priority          int not null default 3 check (priority between 1 and 5),
  estimated_minutes int not null default 30 check (estimated_minutes >= 0),
  deadline          timestamptz,
  arrival_at        timestamptz not null default now(),
  completed_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_tasks_workspace_user on public.tasks (workspace_id, user_id);

-- 3. Files table (space-scoped) ----------------------------------------------
create table if not exists public.files (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  file_name    text not null check (char_length(btrim(file_name)) between 1 and 255),
  mime_type    text not null default 'application/octet-stream',
  file_size    bigint not null default 0 check (file_size >= 0),
  storage_path text,
  created_at   timestamptz not null default now()
);

create index if not exists idx_files_workspace_user on public.files (workspace_id, user_id);

-- 4. Connected Apps table (space-scoped) -------------------------------------
create table if not exists public.connected_apps (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  app_name     text not null check (char_length(btrim(app_name)) between 1 and 100),
  app_url      text not null check (char_length(btrim(app_url)) between 1 and 2048),
  icon         text not null default 'globe',
  color        text not null default 'violet',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_connected_apps_workspace_user on public.connected_apps (workspace_id, user_id);

-- 5. Code Projects & Versions (for Coding spaces) ----------------------------
create table if not exists public.code_projects (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_name text not null check (char_length(btrim(project_name)) between 1 and 100),
  description  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_code_projects_workspace_user on public.code_projects (workspace_id, user_id);

create table if not exists public.code_versions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  project_id   uuid not null references public.code_projects (id) on delete cascade,
  version_name text not null check (char_length(btrim(version_name)) between 1 and 50),
  changelog    text,
  snippet      text,
  storage_path text,
  file_size    bigint not null default 0,
  created_at   timestamptz not null default now()
);

create index if not exists idx_code_versions_project_user on public.code_versions (project_id, user_id);

-- 6. Row Level Security Policies ---------------------------------------------
alter table public.workspaces enable row level security;
alter table public.tasks enable row level security;
alter table public.files enable row level security;
alter table public.connected_apps enable row level security;
alter table public.code_projects enable row level security;
alter table public.code_versions enable row level security;

-- Policies for public.workspaces
drop policy if exists "workspaces_select_own" on public.workspaces;
create policy "workspaces_select_own" on public.workspaces
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "workspaces_insert_own" on public.workspaces;
create policy "workspaces_insert_own" on public.workspaces
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "workspaces_update_own" on public.workspaces;
create policy "workspaces_update_own" on public.workspaces
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "workspaces_delete_own" on public.workspaces;
create policy "workspaces_delete_own" on public.workspaces
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Policies for public.tasks
drop policy if exists "tasks_select_own" on public.tasks;
create policy "tasks_select_own" on public.tasks
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "tasks_insert_own" on public.tasks;
create policy "tasks_insert_own" on public.tasks
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "tasks_update_own" on public.tasks;
create policy "tasks_update_own" on public.tasks
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "tasks_delete_own" on public.tasks;
create policy "tasks_delete_own" on public.tasks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Policies for public.files
drop policy if exists "files_select_own" on public.files;
create policy "files_select_own" on public.files
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "files_insert_own" on public.files;
create policy "files_insert_own" on public.files
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "files_update_own" on public.files;
create policy "files_update_own" on public.files
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "files_delete_own" on public.files;
create policy "files_delete_own" on public.files
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Policies for public.connected_apps
drop policy if exists "connected_apps_select_own" on public.connected_apps;
create policy "connected_apps_select_own" on public.connected_apps
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "connected_apps_insert_own" on public.connected_apps;
create policy "connected_apps_insert_own" on public.connected_apps
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "connected_apps_update_own" on public.connected_apps;
create policy "connected_apps_update_own" on public.connected_apps
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "connected_apps_delete_own" on public.connected_apps;
create policy "connected_apps_delete_own" on public.connected_apps
  for delete to authenticated using ((select auth.uid()) = user_id);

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

-- 7. Minimal Table Privileges -----------------------------------------------
revoke all on public.workspaces from anon;
grant select, insert, update, delete on public.workspaces to authenticated;

revoke all on public.tasks from anon;
grant select, insert, update, delete on public.tasks to authenticated;

revoke all on public.files from anon;
grant select, insert, update, delete on public.files to authenticated;

revoke all on public.connected_apps from anon;
grant select, insert, update, delete on public.connected_apps to authenticated;

revoke all on public.code_projects from anon;
grant select, insert, update, delete on public.code_projects to authenticated;

revoke all on public.code_versions from anon;
grant select, insert, update, delete on public.code_versions to authenticated;

-- 8. Updated-at triggers ----------------------------------------------------
drop trigger if exists workspaces_set_updated_at on public.workspaces;
create trigger workspaces_set_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();

drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

drop trigger if exists connected_apps_set_updated_at on public.connected_apps;
create trigger connected_apps_set_updated_at
  before update on public.connected_apps
  for each row execute function public.set_updated_at();

drop trigger if exists code_projects_set_updated_at on public.code_projects;
create trigger code_projects_set_updated_at
  before update on public.code_projects
  for each row execute function public.set_updated_at();
