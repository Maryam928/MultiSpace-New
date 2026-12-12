-- =============================================================================
-- MultiSpace · let shared editors create their own content in a space
-- -----------------------------------------------------------------------------
-- The live database had composite foreign keys of the form
--   (workspace_id, user_id) -> workspaces(id, user_id)
-- on tasks/files/connected_apps/code_projects. That was safe for owner-only
-- content, but it also blocks a shared Editor from saving a row with their own
-- user_id into the owner's workspace.
--
-- Row-level security already enforces:
--   * auth.uid() = user_id (a member cannot impersonate another user), and
--   * public.can_write_space(workspace_id) (viewers are denied everywhere).
--
-- So we replace each composite FK with the two normal single-column FKs. This
-- preserves referential integrity without silently making shared spaces
-- owner-only. No rows are changed.
-- =============================================================================

begin;

alter table public.tasks
  drop constraint if exists tasks_workspace_user_fkey;
alter table public.tasks
  drop constraint if exists tasks_user_id_fkey;
alter table public.tasks
  drop constraint if exists tasks_workspace_id_fkey;
alter table public.tasks
  add constraint tasks_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.tasks
  add constraint tasks_workspace_id_fkey
    foreign key (workspace_id) references public.workspaces (id) on delete cascade;

alter table public.files
  drop constraint if exists files_workspace_user_fkey;
alter table public.files
  drop constraint if exists files_user_id_fkey;
alter table public.files
  drop constraint if exists files_workspace_id_fkey;
alter table public.files
  add constraint files_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.files
  add constraint files_workspace_id_fkey
    foreign key (workspace_id) references public.workspaces (id) on delete cascade;

alter table public.connected_apps
  drop constraint if exists connected_apps_workspace_user_fkey;
alter table public.connected_apps
  drop constraint if exists connected_apps_user_id_fkey;
alter table public.connected_apps
  drop constraint if exists connected_apps_workspace_id_fkey;
alter table public.connected_apps
  add constraint connected_apps_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.connected_apps
  add constraint connected_apps_workspace_id_fkey
    foreign key (workspace_id) references public.workspaces (id) on delete cascade;

alter table public.code_projects
  drop constraint if exists code_projects_workspace_user_fkey;
alter table public.code_projects
  drop constraint if exists code_projects_user_id_fkey;
alter table public.code_projects
  drop constraint if exists code_projects_workspace_id_fkey;
alter table public.code_projects
  add constraint code_projects_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.code_projects
  add constraint code_projects_workspace_id_fkey
    foreign key (workspace_id) references public.workspaces (id) on delete cascade;

commit;
