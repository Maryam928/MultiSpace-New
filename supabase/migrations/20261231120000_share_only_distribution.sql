-- =============================================================================
-- MultiSpace · Share Only (independent Space copies + optional published updates)
-- =============================================================================
-- Depends on every earlier migration (invites, roles, viewer permissions, files,
-- folders, notes, tasks/assignees/dependencies, personal trash, storage cleanup).
--
-- Model
--   * A Share Only invitation is a workspace_invites row with role 'share_only'.
--   * Accepting it NEVER creates workspace_members. It creates a brand new
--     workspaces row OWNED BY THE RECIPIENT (an "instance"), so every existing
--     RLS policy (is_space_owner / is_space_member / can_write_space) isolates it
--     exactly like any personal Space. The source owner is not a member of it.
--   * The source owner explicitly publishes content into immutable versions:
--       share_publications  1 per source Space (survives source deletion)
--       share_releases      one numbered publish action
--       share_resources     stable identity of one published folder/file/note/task
--       share_resource_versions  immutable snapshot of that resource per release
--   * Per recipient:
--       share_instances             the recipient's Space ↔ publication
--       share_instance_resources    which local row came from which resource,
--                                   at which version, plus a fingerprint used to
--                                   detect local edits (conflicts)
--       share_instance_updates      pending / accepted / rejected per release
--       share_update_history        what each accepted update did + the previous
--                                   local row (recovery information)
--   * Published file content is copied once to an immutable object under
--     share-only/<publication_id>/... . Nobody can update or delete those objects
--     through the API. Recipients read them only through their OWN files rows.
--
-- All new tables are closed to clients (RLS on, no policies, no grants). They are
-- read and written only by the SECURITY DEFINER functions below, which check
-- auth.uid() and ownership themselves.
--
-- Also closes a pre-existing gap: files.storage_path was not validated, so any
-- user could create a files row pointing at another user's object and read it
-- through "Members can read shared space files". New/changed paths must now be
-- in the caller's own folder, or a share-only object this Space is entitled to.
--
-- Safe to run more than once. Additive: no existing row is changed or removed.
-- =============================================================================

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Allow the 'share_only' role on invitations and chat share events
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare r record;
begin
  for r in
    select c.conname from pg_catalog.pg_constraint c
    where c.conrelid = 'public.workspace_invites'::regclass and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) ~* '\(role\s*=\s*any'
  loop
    execute format('alter table public.workspace_invites drop constraint %I', r.conname);
  end loop;
  for r in
    select c.conname from pg_catalog.pg_constraint c
    where c.conrelid = 'public.conversation_space_shares'::regclass and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) ~* '\(role\s*=\s*any'
  loop
    execute format('alter table public.conversation_space_shares drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.workspace_invites
  add constraint workspace_invites_role_check
  check (role in ('viewer', 'editor', 'share_only'));
alter table public.conversation_space_shares
  add constraint conversation_space_shares_role_check
  check (role in ('viewer', 'editor', 'share_only'));

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Tables
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.share_publications (
  id                  uuid primary key default gen_random_uuid(),
  -- SET NULL: deleting the source Space must not delete recipients' copies.
  source_workspace_id uuid unique references public.workspaces (id) on delete set null,
  owner_id            uuid references auth.users (id) on delete set null,
  source_name         text not null check (char_length(source_name) between 1 and 80),
  latest_release_no   int not null default 0 check (latest_release_no >= 0),
  status              text not null default 'active' check (status in ('active', 'source_deleted')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table if not exists public.share_releases (
  id             uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.share_publications (id) on delete cascade,
  release_no     int not null check (release_no >= 1),
  note           text check (note is null or char_length(note) <= 500),
  item_count     int not null default 0 check (item_count >= 0),
  published_by   uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint share_releases_unique_no unique (publication_id, release_no)
);

create table if not exists public.share_resources (
  id                uuid primary key default gen_random_uuid(),
  publication_id    uuid not null references public.share_publications (id) on delete cascade,
  kind              text not null check (kind in ('folder', 'file', 'note', 'task')),
  -- Source row id. Polymorphic, so no FK; the source row may be deleted later.
  source_entity_id  uuid not null,
  latest_version_no int not null default 0 check (latest_version_no >= 0),
  is_removed        boolean not null default false,
  created_at        timestamptz not null default now(),
  constraint share_resources_unique_source unique (publication_id, kind, source_entity_id)
);

create table if not exists public.share_resource_versions (
  id                  uuid primary key default gen_random_uuid(),
  resource_id         uuid not null references public.share_resources (id) on delete cascade,
  release_id          uuid not null references public.share_releases (id) on delete cascade,
  version_no          int not null check (version_no >= 1),
  is_removal          boolean not null default false,
  payload             jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  payload_hash        text not null,
  -- Immutable published object (files only). Never the owner's private path.
  storage_path        text check (storage_path is null or storage_path like 'share-only/%'),
  -- Owner's own path at publish time; used only to skip re-copying unchanged
  -- content. Never returned to recipients.
  source_storage_path text,
  created_at          timestamptz not null default now(),
  constraint share_resource_versions_unique_no unique (resource_id, version_no),
  constraint share_resource_versions_one_per_release unique (release_id, resource_id)
);
create index if not exists share_resource_versions_release_idx on public.share_resource_versions (release_id);
create index if not exists share_resource_versions_storage_idx on public.share_resource_versions (storage_path)
  where storage_path is not null;

create table if not exists public.share_instances (
  id              uuid primary key default gen_random_uuid(),
  publication_id  uuid not null references public.share_publications (id) on delete cascade,
  recipient_id    uuid not null references auth.users (id) on delete cascade,
  -- The recipient's own Space. Deleting it removes only this instance.
  workspace_id    uuid not null unique references public.workspaces (id) on delete cascade,
  invite_id       uuid references public.workspace_invites (id) on delete set null,
  base_release_no int not null check (base_release_no >= 0),
  created_at      timestamptz not null default now(),
  -- One active copy per source and recipient: resends and repeated accepts reuse it.
  constraint share_instances_one_per_recipient unique (publication_id, recipient_id)
);
create index if not exists share_instances_recipient_idx on public.share_instances (recipient_id);

create table if not exists public.share_instance_resources (
  instance_id        uuid not null references public.share_instances (id) on delete cascade,
  resource_id        uuid not null references public.share_resources (id) on delete cascade,
  applied_version_no int not null check (applied_version_no >= 0),
  local_fingerprint  text,
  local_task_id      uuid references public.tasks (id) on delete set null,
  local_file_id      uuid references public.files (id) on delete set null,
  local_note_id      uuid references public.space_notes (id) on delete set null,
  local_folder_id    uuid references public.file_folders (id) on delete set null,
  updated_at         timestamptz not null default now(),
  primary key (instance_id, resource_id),
  constraint share_instance_resources_one_local
    check (num_nonnulls(local_task_id, local_file_id, local_note_id, local_folder_id) <= 1)
);
create index if not exists share_instance_resources_resource_idx on public.share_instance_resources (resource_id);
create index if not exists share_instance_resources_task_idx on public.share_instance_resources (local_task_id) where local_task_id is not null;
create index if not exists share_instance_resources_file_idx on public.share_instance_resources (local_file_id) where local_file_id is not null;
create index if not exists share_instance_resources_note_idx on public.share_instance_resources (local_note_id) where local_note_id is not null;
create index if not exists share_instance_resources_folder_idx on public.share_instance_resources (local_folder_id) where local_folder_id is not null;

create table if not exists public.share_instance_updates (
  instance_id uuid not null references public.share_instances (id) on delete cascade,
  release_id  uuid not null references public.share_releases (id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  primary key (instance_id, release_id)
);
create index if not exists share_instance_updates_release_idx on public.share_instance_updates (release_id);

create table if not exists public.share_update_history (
  id             uuid primary key default gen_random_uuid(),
  instance_id    uuid not null references public.share_instances (id) on delete cascade,
  release_id     uuid references public.share_releases (id) on delete set null,
  resource_id    uuid references public.share_resources (id) on delete set null,
  action         text not null check (action in ('added', 'updated', 'copied', 'kept', 'removed', 'kept_not_empty')),
  previous_state jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists share_update_history_instance_idx on public.share_update_history (instance_id, created_at desc);

do $$
declare v_table text;
begin
  foreach v_table in array array[
    'share_publications', 'share_releases', 'share_resources', 'share_resource_versions',
    'share_instances', 'share_instance_resources', 'share_instance_updates', 'share_update_history'
  ] loop
    execute format('alter table public.%I enable row level security', v_table);
    execute format('revoke all on public.%I from public, anon, authenticated', v_table);
  end loop;
end $$;

drop trigger if exists share_publications_set_updated_at on public.share_publications;
create trigger share_publications_set_updated_at
  before update on public.share_publications
  for each row execute function public.set_updated_at();

-- When the source Space is deleted the FK sets source_workspace_id to NULL.
-- Mark the publication as disconnected; recipients keep everything they have.
create or replace function public.share_publications_source_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source_workspace_id is null and old.source_workspace_id is not null then
    new.status := 'source_deleted';
  end if;
  return new;
end;
$$;
revoke all on function public.share_publications_source_lifecycle() from public, anon, authenticated;

drop trigger if exists share_publications_source_lifecycle on public.share_publications;
create trigger share_publications_source_lifecycle
  before update of source_workspace_id on public.share_publications
  for each row execute function public.share_publications_source_lifecycle();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Internal helpers (not callable by clients)
-- ─────────────────────────────────────────────────────────────────────────────

-- Shareable content of one SOURCE row, or NULL if it is not in that Space.
-- Only these whitelisted fields are ever published: no creator, assignee,
-- progress, focus time, personal note, pin state or schedule data.
create or replace function public.share_source_payload(p_kind text, p_id uuid, p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if p_kind = 'task' then
    select jsonb_build_object(
      'title', t.title,
      'description', t.description,
      'priority', t.priority,
      'estimated_minutes', coalesce(t.original_estimated_minutes, t.estimated_minutes),
      'deadline', t.deadline,
      'depends_on', coalesce((
        select jsonb_agg(d.depends_on_task_id order by d.depends_on_task_id)
        from public.task_dependencies d where d.task_id = t.id
      ), '[]'::jsonb)
    ) into v
    from public.tasks t where t.id = p_id and t.workspace_id = p_workspace_id;
  elsif p_kind = 'note' then
    select jsonb_build_object('title', n.title, 'content', n.content, 'color', n.color, 'emoji', n.emoji)
    into v from public.space_notes n where n.id = p_id and n.workspace_id = p_workspace_id;
  elsif p_kind = 'file' then
    select jsonb_build_object(
      'file_name', f.file_name, 'title', f.title, 'category', f.category,
      'mime_type', f.mime_type, 'file_size', f.file_size, 'folder_source_id', f.folder_id,
      -- Carried only to satisfy deployments where files.priority is still NOT NULL.
      'priority', f.priority
    ) into v from public.files f where f.id = p_id and f.workspace_id = p_workspace_id;
  elsif p_kind = 'folder' then
    select jsonb_build_object('name', ff.name, 'color', ff.color, 'parent_source_id', ff.parent_id)
    into v from public.file_folders ff where ff.id = p_id and ff.workspace_id = p_workspace_id;
  end if;
  return v;
end;
$$;

create or replace function public.share_folder_depth(p_folder_id uuid)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cursor uuid := p_folder_id;
  v_depth int := -1;
begin
  while v_cursor is not null and v_depth < 20 loop
    v_depth := v_depth + 1;
    select ff.parent_id into v_cursor from public.file_folders ff where ff.id = v_cursor;
  end loop;
  return greatest(v_depth, 0);
end;
$$;

-- Fingerprint of the editable, shareable fields of a LOCAL (recipient) row.
-- Personal progress (status, assignees, focus, pin, folder placement) is not
-- part of it, so using the Space normally never counts as a modification.
create or replace function public.share_fingerprint(p_kind text, p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'task' then (select md5(jsonb_build_object('title', t.title, 'description', coalesce(t.description, ''),
                        'priority', t.priority, 'deadline', t.deadline)::text) from public.tasks t where t.id = p_id)
    when 'note' then (select md5(jsonb_build_object('title', n.title, 'content', n.content,
                        'color', n.color, 'emoji', n.emoji)::text) from public.space_notes n where n.id = p_id)
    when 'file' then (select md5(jsonb_build_object('storage_path', f.storage_path, 'file_name', f.file_name,
                        'title', f.title, 'category', f.category)::text) from public.files f where f.id = p_id)
    when 'folder' then (select md5(jsonb_build_object('name', ff.name)::text) from public.file_folders ff where ff.id = p_id)
  end;
$$;

-- Same fields as the fingerprint, for the side-by-side comparison in the review.
create or replace function public.share_local_summary(p_kind text, p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'task' then (select jsonb_build_object('title', t.title, 'description', t.description,
                        'priority', t.priority, 'deadline', t.deadline) from public.tasks t where t.id = p_id)
    when 'note' then (select jsonb_build_object('title', n.title, 'content', n.content,
                        'color', n.color, 'emoji', n.emoji) from public.space_notes n where n.id = p_id)
    when 'file' then (select jsonb_build_object('file_name', f.file_name, 'title', f.title,
                        'category', f.category, 'file_size', f.file_size) from public.files f where f.id = p_id)
    when 'folder' then (select jsonb_build_object('name', ff.name) from public.file_folders ff where ff.id = p_id)
  end;
$$;

create or replace function public.share_local_in_workspace(p_kind text, p_id uuid, p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_id is not null and case p_kind
    when 'task' then exists (select 1 from public.tasks t where t.id = p_id and t.workspace_id = p_workspace_id)
    when 'note' then exists (select 1 from public.space_notes n where n.id = p_id and n.workspace_id = p_workspace_id)
    when 'file' then exists (select 1 from public.files f where f.id = p_id and f.workspace_id = p_workspace_id)
    when 'folder' then exists (select 1 from public.file_folders ff where ff.id = p_id and ff.workspace_id = p_workspace_id)
    else false
  end;
$$;

create or replace function public.share_link_local_id(p_link public.share_instance_resources, p_kind text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'task' then p_link.local_task_id
    when 'file' then p_link.local_file_id
    when 'note' then p_link.local_note_id
    when 'folder' then p_link.local_folder_id
  end;
$$;

-- Local row in this instance that came from a given SOURCE row, if it still exists.
create or replace function public.share_local_for_source(
  p_instance_id uuid, p_publication_id uuid, p_kind text, p_source_id uuid, p_workspace_id uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_link public.share_instance_resources%rowtype;
  v_id uuid;
begin
  if p_source_id is null then return null; end if;
  select sir.* into v_link
  from public.share_resources r
  join public.share_instance_resources sir on sir.resource_id = r.id and sir.instance_id = p_instance_id
  where r.publication_id = p_publication_id and r.kind = p_kind and r.source_entity_id = p_source_id;
  if not found then return null; end if;
  v_id := public.share_link_local_id(v_link, p_kind);
  if public.share_local_in_workspace(p_kind, v_id, p_workspace_id) then return v_id; end if;
  return null;
end;
$$;

-- Is this share-only object path published to the publication behind this Space?
-- An end user only gets an answer for a Space they can write to (no probing).
create or replace function public.share_path_allowed_in_workspace(p_path text, p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select ((select auth.uid()) is null or public.can_write_space(p_workspace_id)) and exists (
    select 1
    from public.share_instances i
    join public.share_resources r on r.publication_id = i.publication_id
    join public.share_resource_versions v on v.resource_id = r.id
    where i.workspace_id = p_workspace_id and v.storage_path = p_path
  );
$$;

-- Storage helper: may the caller write this object? Only the active publisher,
-- only under share-only/<their publication id>/<...>, never with '..'.
create or replace function public.share_can_write_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (storage.foldername(p_name))[1] = 'share-only'
    and p_name not like '%..%'
    and coalesce(array_length(storage.foldername(p_name), 1), 0) >= 3
    and exists (
      select 1
      from public.share_publications p
      join public.workspaces w on w.id = p.source_workspace_id
      where p.id = public.safe_uuid((storage.foldername(p_name))[2])
        and p.status = 'active'
        and p.owner_id = (select auth.uid())
        and w.user_id = (select auth.uid())
    );
$$;

-- Classifies one published version against one recipient instance.
--   already | added | updated | conflict | missing_locally | removed | removed_modified
create or replace function public.share_classify(p_instance_id uuid, p_workspace_id uuid, p_version_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ver public.share_resource_versions%rowtype;
  v_kind text;
  v_link public.share_instance_resources%rowtype;
  v_local uuid;
begin
  select * into v_ver from public.share_resource_versions where id = p_version_id;
  select r.kind into v_kind from public.share_resources r where r.id = v_ver.resource_id;
  select * into v_link from public.share_instance_resources
  where instance_id = p_instance_id and resource_id = v_ver.resource_id;
  if not found then
    return case when v_ver.is_removal then 'already' else 'added' end;
  end if;
  if v_link.applied_version_no >= v_ver.version_no then return 'already'; end if;
  v_local := public.share_link_local_id(v_link, v_kind);
  if not public.share_local_in_workspace(v_kind, v_local, p_workspace_id) then v_local := null; end if;
  if v_ver.is_removal then
    if v_local is null then return 'already'; end if;
    return case when public.share_fingerprint(v_kind, v_local) is not distinct from v_link.local_fingerprint
                then 'removed' else 'removed_modified' end;
  end if;
  if v_local is null then return 'missing_locally'; end if;
  return case when public.share_fingerprint(v_kind, v_local) is not distinct from v_link.local_fingerprint
              then 'updated' else 'conflict' end;
end;
$$;

create or replace function public.share_default_decision(p_class text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_class
    when 'added' then 'apply'
    when 'updated' then 'apply'
    else 'keep'
  end;
$$;

create or replace function public.share_decision_allowed(p_class text, p_decision text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_class
    when 'added' then p_decision in ('apply', 'keep')
    when 'updated' then p_decision in ('apply', 'keep')
    when 'conflict' then p_decision in ('keep', 'apply', 'copy')
    when 'missing_locally' then p_decision in ('keep', 'apply')
    when 'removed' then p_decision in ('keep', 'remove')
    when 'removed_modified' then p_decision in ('keep', 'remove')
    else false
  end;
$$;

create or replace function public.share_insert_folder(
  p_workspace_id uuid, p_uid uuid, p_parent uuid, p_name text, p_color text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  begin
    insert into public.file_folders (workspace_id, user_id, parent_id, name, color)
    values (p_workspace_id, p_uid, p_parent, p_name, p_color)
    returning id into v_id;
  exception when unique_violation then
    -- A folder with that name already exists here: keep both.
    insert into public.file_folders (workspace_id, user_id, parent_id, name, color)
    values (p_workspace_id, p_uid, p_parent,
            left(p_name, 70) || ' (' || left(gen_random_uuid()::text, 4) || ')', p_color)
    returning id into v_id;
  end;
  return v_id;
end;
$$;

-- Applies ONE published version to ONE instance with ONE decision. Never called
-- directly by clients; callers validate ownership, classification and decision.
create or replace function public.share_apply_version(
  p_instance_id uuid, p_workspace_id uuid, p_uid uuid, p_version_id uuid,
  p_decision text, p_release_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ver public.share_resource_versions%rowtype;
  v_res public.share_resources%rowtype;
  v_link public.share_instance_resources%rowtype;
  v_has_link boolean;
  v_local uuid;
  v_new uuid;
  v_parent uuid;
  v_p jsonb;
  v_prev jsonb;
  v_action text;
  v_est int;
begin
  select * into v_ver from public.share_resource_versions where id = p_version_id;
  select * into v_res from public.share_resources where id = v_ver.resource_id;
  select * into v_link from public.share_instance_resources
  where instance_id = p_instance_id and resource_id = v_res.id
  for update;
  v_has_link := found;
  if v_has_link and v_link.applied_version_no >= v_ver.version_no then
    return 'already';
  end if;
  if v_has_link then
    v_local := public.share_link_local_id(v_link, v_res.kind);
    if not public.share_local_in_workspace(v_res.kind, v_local, p_workspace_id) then v_local := null; end if;
  end if;
  v_p := v_ver.payload;

  -- Keep: record that this version was reviewed; leave local content untouched.
  if p_decision = 'keep' or (v_ver.is_removal and p_decision <> 'remove') then
    insert into public.share_instance_resources (instance_id, resource_id, applied_version_no)
    values (p_instance_id, v_res.id, v_ver.version_no)
    on conflict (instance_id, resource_id) do update
      set applied_version_no = excluded.applied_version_no, updated_at = now();
    v_action := 'kept';

  elsif v_ver.is_removal then
    -- p_decision = 'remove'
    if v_local is null then
      v_action := 'kept';
    elsif v_res.kind = 'folder' and (
      exists (select 1 from public.file_folders c where c.parent_id = v_local)
      or exists (select 1 from public.files f where f.folder_id = v_local)
    ) then
      -- Never delete a folder that holds anything: its contents may be the recipient's.
      v_action := 'kept_not_empty';
    else
      v_prev := case v_res.kind
        when 'task' then (select to_jsonb(t) from public.tasks t where t.id = v_local)
        when 'file' then (select to_jsonb(f) from public.files f where f.id = v_local)
        when 'note' then (select to_jsonb(n) from public.space_notes n where n.id = v_local)
        when 'folder' then (select to_jsonb(ff) from public.file_folders ff where ff.id = v_local)
      end;
      if v_res.kind = 'task' then delete from public.tasks where id = v_local;
      elsif v_res.kind = 'file' then delete from public.files where id = v_local;
      elsif v_res.kind = 'note' then delete from public.space_notes where id = v_local;
      else delete from public.file_folders where id = v_local;
      end if;
      v_action := 'removed';
    end if;
    update public.share_instance_resources
    set applied_version_no = v_ver.version_no, updated_at = now()
    where instance_id = p_instance_id and resource_id = v_res.id;

  elsif p_decision = 'apply' and v_local is not null then
    -- Overwrite ONLY the published, shareable fields of the linked local row.
    if v_res.kind = 'task' then
      select to_jsonb(t) into v_prev from public.tasks t where t.id = v_local;
      update public.tasks
      set title = v_p ->> 'title',
          description = v_p ->> 'description',
          priority = coalesce((v_p ->> 'priority')::int, priority),
          deadline = (v_p ->> 'deadline')::timestamptz
      where id = v_local;
    elsif v_res.kind = 'note' then
      select to_jsonb(n) into v_prev from public.space_notes n where n.id = v_local;
      update public.space_notes
      set title = v_p ->> 'title',
          content = coalesce(v_p ->> 'content', ''),
          color = coalesce(v_p ->> 'color', color),
          emoji = v_p ->> 'emoji',
          updated_at = now()
      where id = v_local;
    elsif v_res.kind = 'file' then
      select to_jsonb(f) into v_prev from public.files f where f.id = v_local;
      update public.files
      set file_name = v_p ->> 'file_name',
          title = v_p ->> 'title',
          category = coalesce(v_p ->> 'category', category),
          mime_type = coalesce(v_p ->> 'mime_type', mime_type),
          file_size = coalesce((v_p ->> 'file_size')::bigint, file_size),
          storage_path = coalesce(v_ver.storage_path, storage_path),
          updated_at = now()
      where id = v_local;
    else
      select to_jsonb(ff) into v_prev from public.file_folders ff where ff.id = v_local;
      begin
        update public.file_folders set name = v_p ->> 'name', color = v_p ->> 'color' where id = v_local;
      exception when unique_violation then
        update public.file_folders set color = v_p ->> 'color' where id = v_local;
      end;
    end if;
    update public.share_instance_resources
    set applied_version_no = v_ver.version_no,
        local_fingerprint = public.share_fingerprint(v_res.kind, v_local),
        updated_at = now()
    where instance_id = p_instance_id and resource_id = v_res.id;
    v_action := 'updated';

  elsif p_decision in ('apply', 'copy') then
    -- Create a fresh, independent local row owned by the recipient.
    if v_res.kind = 'folder' then
      v_parent := public.share_local_for_source(p_instance_id, v_res.publication_id, 'folder',
                    public.safe_uuid(v_p ->> 'parent_source_id'), p_workspace_id);
      v_new := public.share_insert_folder(p_workspace_id, p_uid, v_parent, v_p ->> 'name', v_p ->> 'color');
    elsif v_res.kind = 'file' then
      v_parent := public.share_local_for_source(p_instance_id, v_res.publication_id, 'folder',
                    public.safe_uuid(v_p ->> 'folder_source_id'), p_workspace_id);
      insert into public.files (user_id, workspace_id, file_name, mime_type, file_size, storage_path, title, category, folder_id, priority)
      values (p_uid, p_workspace_id, v_p ->> 'file_name',
              coalesce(v_p ->> 'mime_type', 'application/octet-stream'),
              coalesce((v_p ->> 'file_size')::bigint, 0),
              v_ver.storage_path, v_p ->> 'title', coalesce(v_p ->> 'category', 'General'), v_parent,
              (v_p ->> 'priority')::int)
      returning id into v_new;
    elsif v_res.kind = 'note' then
      insert into public.space_notes (workspace_id, created_by, title, content, color, emoji)
      values (p_workspace_id, p_uid, coalesce(v_p ->> 'title', 'Untitled Note'), coalesce(v_p ->> 'content', ''),
              coalesce(v_p ->> 'color', 'lavender'), v_p ->> 'emoji')
      returning id into v_new;
    else
      -- Starter task: new record, recipient is creator (existing fallback then
      -- assigns it to the Space owner = recipient). No progress is copied.
      v_est := least(100000, greatest(1, coalesce((v_p ->> 'estimated_minutes')::int, 30)));
      insert into public.tasks (user_id, workspace_id, title, description, priority, estimated_minutes,
                                original_estimated_minutes, deadline, status)
      values (p_uid, p_workspace_id, v_p ->> 'title', v_p ->> 'description',
              coalesce((v_p ->> 'priority')::int, 3), v_est, v_est, (v_p ->> 'deadline')::timestamptz, 'todo')
      returning id into v_new;
    end if;

    insert into public.share_instance_resources (
      instance_id, resource_id, applied_version_no, local_fingerprint,
      local_task_id, local_file_id, local_note_id, local_folder_id
    ) values (
      p_instance_id, v_res.id, v_ver.version_no, public.share_fingerprint(v_res.kind, v_new),
      case when v_res.kind = 'task' then v_new end,
      case when v_res.kind = 'file' then v_new end,
      case when v_res.kind = 'note' then v_new end,
      case when v_res.kind = 'folder' then v_new end
    )
    on conflict (instance_id, resource_id) do update
      set applied_version_no = excluded.applied_version_no,
          local_fingerprint = excluded.local_fingerprint,
          local_task_id = excluded.local_task_id,
          local_file_id = excluded.local_file_id,
          local_note_id = excluded.local_note_id,
          local_folder_id = excluded.local_folder_id,
          updated_at = now();
    v_action := case when p_decision = 'copy' then 'copied' else 'added' end;
  else
    raise exception 'Invalid update choice' using errcode = '22023';
  end if;

  insert into public.share_update_history (instance_id, release_id, resource_id, action, previous_state)
  values (p_instance_id, p_release_id, v_res.id, v_action, v_prev);
  return v_action;
end;
$$;

-- Recreates published task dependencies for tasks that were just added/updated.
-- Edges the recipient removed between two older tasks are not recreated.
create or replace function public.share_link_dependencies(
  p_instance_id uuid, p_workspace_id uuid, p_publication_id uuid, p_touched uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_dep uuid;
  v_dep_resource uuid;
  v_dep_local uuid;
begin
  if p_touched is null or cardinality(p_touched) = 0 then return; end if;
  for r in
    select res.id as resource_id, sir.local_task_id, v.payload
    from public.share_instance_resources sir
    join public.share_resources res on res.id = sir.resource_id and res.kind = 'task'
    join public.share_resource_versions v on v.resource_id = res.id and v.version_no = sir.applied_version_no
    where sir.instance_id = p_instance_id and sir.local_task_id is not null and not v.is_removal
  loop
    if not public.share_local_in_workspace('task', r.local_task_id, p_workspace_id) then continue; end if;
    for v_dep in select public.safe_uuid(x) from jsonb_array_elements_text(coalesce(r.payload -> 'depends_on', '[]'::jsonb)) x loop
      select res2.id into v_dep_resource from public.share_resources res2
      where res2.publication_id = p_publication_id and res2.kind = 'task' and res2.source_entity_id = v_dep;
      if v_dep_resource is null then continue; end if;
      if not (r.resource_id = any(p_touched) or v_dep_resource = any(p_touched)) then continue; end if;
      v_dep_local := public.share_local_for_source(p_instance_id, p_publication_id, 'task', v_dep, p_workspace_id);
      if v_dep_local is null or v_dep_local = r.local_task_id then continue; end if;
      begin
        insert into public.task_dependencies (task_id, depends_on_task_id, workspace_id)
        values (r.local_task_id, v_dep_local, p_workspace_id)
        on conflict do nothing;
      exception when others then
        -- Cycle / limit rules of the recipient's own data win; skip this edge.
        null;
      end;
    end loop;
  end loop;
end;
$$;

-- Creates the recipient's independent Space exactly once per source + recipient.
create or replace function public.share_create_instance(p_invite_id uuid, p_uid uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.workspace_invites%rowtype;
  v_pub public.share_publications%rowtype;
  v_src public.workspaces%rowtype;
  v_ws uuid;
  v_inst uuid;
  v_touched uuid[] := '{}';
  r record;
begin
  select * into v_inv from public.workspace_invites where id = p_invite_id;
  if not found or v_inv.role <> 'share_only' then
    raise exception 'Invalid Share Only invitation' using errcode = '22023';
  end if;
  select * into v_pub from public.share_publications where source_workspace_id = v_inv.workspace_id;
  if not found or v_pub.status <> 'active' or v_pub.latest_release_no < 1 then
    raise exception 'This Space has no published content to share yet' using errcode = '22023';
  end if;

  -- Serialize concurrent accepts of different invitations for the same pair.
  perform pg_advisory_xact_lock(hashtextextended('share-instance:' || v_pub.id::text || ':' || p_uid::text, 0));

  select i.workspace_id into v_ws from public.share_instances i
  where i.publication_id = v_pub.id and i.recipient_id = p_uid;
  if found then
    return v_ws;
  end if;

  select * into v_src from public.workspaces where id = v_inv.workspace_id;
  insert into public.workspaces (user_id, name, description, icon, color, type)
  values (p_uid, v_src.name, v_src.description, v_src.icon, v_src.color, v_src.type)
  returning id into v_ws;

  insert into public.share_instances (publication_id, recipient_id, workspace_id, invite_id, base_release_no)
  values (v_pub.id, p_uid, v_ws, v_inv.id, v_pub.latest_release_no)
  returning id into v_inst;

  for r in
    select v.id as version_id, res.id as resource_id, res.kind
    from public.share_resources res
    join public.share_resource_versions v on v.resource_id = res.id and v.version_no = res.latest_version_no
    where res.publication_id = v_pub.id and not res.is_removed and not v.is_removal
    order by case res.kind when 'folder' then 0 when 'file' then 1 when 'note' then 2 else 3 end,
             coalesce((v.payload ->> 'depth')::int, 0), v.created_at
  loop
    perform public.share_apply_version(v_inst, v_ws, p_uid, r.version_id, 'apply', null);
    if r.kind = 'task' then v_touched := v_touched || r.resource_id; end if;
  end loop;
  perform public.share_link_dependencies(v_inst, v_ws, v_pub.id, v_touched);
  return v_ws;
end;
$$;

do $$
declare v_fn text;
begin
  foreach v_fn in array array[
    'public.share_source_payload(text, uuid, uuid)',
    'public.share_folder_depth(uuid)',
    'public.share_fingerprint(text, uuid)',
    'public.share_local_summary(text, uuid)',
    'public.share_local_in_workspace(text, uuid, uuid)',
    'public.share_link_local_id(public.share_instance_resources, text)',
    'public.share_local_for_source(uuid, uuid, text, uuid, uuid)',
    'public.share_classify(uuid, uuid, uuid)',
    'public.share_default_decision(text)',
    'public.share_decision_allowed(text, text)',
    'public.share_insert_folder(uuid, uuid, uuid, text, text)',
    'public.share_apply_version(uuid, uuid, uuid, uuid, text, uuid)',
    'public.share_link_dependencies(uuid, uuid, uuid, uuid[])',
    'public.share_create_instance(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end $$;

-- Used inside storage policies and the files trigger, which run as the caller.
revoke all on function public.share_can_write_object(text) from public, anon, authenticated;
grant execute on function public.share_can_write_object(text) to authenticated;
revoke all on function public.share_path_allowed_in_workspace(text, uuid) from public, anon, authenticated;
grant execute on function public.share_path_allowed_in_workspace(text, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. files.storage_path integrity + storage cleanup for published objects
-- ─────────────────────────────────────────────────────────────────────────────
-- SECURITY INVOKER on purpose: current_user tells end users (authenticated)
-- apart from the service role, migrations and SQL-editor maintenance.
create or replace function public.files_validate_storage_path()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if new.storage_path is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.storage_path is not distinct from old.storage_path
     and new.workspace_id is not distinct from old.workspace_id then
    return new;
  end if;
  if new.storage_path like 'share-only/%' then
    if public.share_path_allowed_in_workspace(new.storage_path, new.workspace_id) then
      return new;
    end if;
    raise exception 'This file is not available in this Space' using errcode = '42501';
  end if;
  -- Moving an existing own file between Spaces keeps its path.
  if tg_op = 'UPDATE' and new.storage_path is not distinct from old.storage_path then
    return new;
  end if;
  -- Service role / maintenance (no end-user role or session).
  if v_uid is null or current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if split_part(new.storage_path, '/', 1) = v_uid::text then
    return new;
  end if;
  raise exception 'Files must be stored in your own folder' using errcode = '42501';
end;
$$;
revoke all on function public.files_validate_storage_path() from public, anon, authenticated;

drop trigger if exists trg_files_validate_storage_path on public.files;
create trigger trg_files_validate_storage_path
  before insert or update of storage_path, workspace_id on public.files
  for each row execute function public.files_validate_storage_path();

-- Some deployments have an extra CHECK (added outside these migrations) that
-- keeps files.storage_path inside the uploader's own folder. Keep that rule
-- exactly as it is and add one exception: published share-only objects, which
-- trg_files_validate_storage_path above allows only for entitled Spaces.
do $$
declare
  v_def text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid) into v_def
  from pg_catalog.pg_constraint c
  where c.conrelid = 'public.files'::regclass and c.conname = 'files_storage_path_in_user_folder';
  if v_def is not null and v_def not like '%share-only/%' then
    execute 'alter table public.files drop constraint files_storage_path_in_user_folder';
    execute format(
      'alter table public.files add constraint files_storage_path_in_user_folder check ((%s) or storage_path like %L)',
      regexp_replace(v_def, '^CHECK\s*', ''),
      'share-only/%'
    );
  end if;
end $$;

-- Some deployments also have UNIQUE (storage_path) on files (added outside these
-- migrations). Every recipient's copy points at the same immutable published
-- object, so keep uniqueness for every ordinary path and exempt only share-only/.
do $$
begin
  if exists (
    select 1 from pg_catalog.pg_constraint c
    where c.conrelid = 'public.files'::regclass and c.conname = 'files_storage_path_key' and c.contype = 'u'
  ) then
    execute 'alter table public.files drop constraint files_storage_path_key';
  elsif exists (
    select 1 from pg_catalog.pg_indexes i
    where i.schemaname = 'public' and i.tablename = 'files' and i.indexname = 'files_storage_path_key'
  ) then
    execute 'drop index public.files_storage_path_key';
  else
    return;
  end if;
  execute $sql$create unique index if not exists files_storage_path_key
    on public.files (storage_path)
    where storage_path is not null and storage_path not like 'share-only/%'$sql$;
end $$;

-- Same function as 20261211120000, plus: published share-only objects are shared
-- by every recipient and are never queued for deletion when one copy is removed.
create or replace function public.files_enqueue_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.storage_path is null or pg_catalog.btrim(old.storage_path) = '' then
    return old;
  end if;
  if old.storage_path like 'share-only/%' then
    return old;
  end if;

  insert into public.storage_cleanup_jobs (
    bucket_id, object_path, workspace_id, source_file_id, file_name, requested_by, object_owner
  )
  values (
    'space-files',
    old.storage_path,
    old.workspace_id,
    old.id,
    pg_catalog.left(old.file_name, 255),
    (select auth.uid()),
    old.user_id
  )
  on conflict (bucket_id, object_path) do update
    set status = 'pending',
        next_attempt_at = pg_catalog.now(),
        updated_at = pg_catalog.now()
    where public.storage_cleanup_jobs.status <> 'done';

  return old;
end;
$$;

-- Storage: the publisher may add (never change or remove) objects under their
-- own publication folder. Recipients read them via the existing "Members can
-- read shared space files" policy, which requires a files row they can see.
drop policy if exists "share_only_insert_publisher" on storage.objects;
create policy "share_only_insert_publisher"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'space-files' and public.share_can_write_object(name));

drop policy if exists "share_only_select_publisher" on storage.objects;
create policy "share_only_select_publisher"
  on storage.objects for select to authenticated
  using (bucket_id = 'space-files' and public.share_can_write_object(name));

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Invitations: accept 'share_only' (bodies otherwise identical to the
--    versions in 20261224120000_viewer_space_content_permissions.sql)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.share_has_published_content(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.share_publications p
    where p.source_workspace_id = p_workspace_id and p.status = 'active' and p.latest_release_no >= 1
  );
$$;
revoke all on function public.share_has_published_content(uuid) from public, anon, authenticated;

create or replace function public.share_recipient_has_copy(p_workspace_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null and exists (
    select 1 from public.share_publications p
    join public.share_instances i on i.publication_id = p.id
    where p.source_workspace_id = p_workspace_id and i.recipient_id = p_user_id
  );
$$;
revoke all on function public.share_recipient_has_copy(uuid, uuid) from public, anon, authenticated;

create or replace function public.invite_to_workspace(
  p_workspace_id uuid,
  p_emails text[],
  p_role text,
  p_view_permissions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_self text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_email text;
  v_results jsonb := '[]'::jsonb;
  v_count int := 0;
  v_existing uuid;
  v_permissions jsonb;
  v_role text := coalesce(p_role, 'viewer');
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if not public.is_space_owner(p_workspace_id) then raise exception 'Only the space owner can send invites'; end if;
  if v_role not in ('viewer', 'editor', 'share_only') then raise exception 'Role must be viewer, editor or share_only'; end if;
  if v_role = 'share_only' and not public.share_has_published_content(p_workspace_id) then
    raise exception 'Publish content before sending a Share Only invitation' using errcode = '22023';
  end if;
  if p_emails is null then raise exception 'Add at least one email'; end if;
  if p_view_permissions is not null and jsonb_typeof(p_view_permissions) <> 'object' then
    raise exception 'Invalid Viewer access settings';
  end if;
  if p_view_permissions is not null and exists (
    select 1 from jsonb_each(p_view_permissions) permission
    where permission.key not in ('tasks', 'files', 'connected_apps', 'code_vault', 'smart_scheduling', 'notes')
      or jsonb_typeof(permission.value) is distinct from 'boolean'
  ) then raise exception 'Invalid Viewer access settings'; end if;
  v_permissions := public.normalize_space_view_permissions(p_view_permissions);

  foreach v_email in array p_emails loop
    v_count := v_count + 1;
    if v_count > 10 then exit; end if;
    v_email := lower(btrim(coalesce(v_email, '')));
    if v_email = '' then continue; end if;
    if v_email !~ '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invalid'));
      continue;
    end if;
    if v_email = v_self then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'self'));
      continue;
    end if;
    v_existing := null;
    select u.id into v_existing from auth.users u where lower(u.email) = v_email limit 1;
    if v_role = 'share_only' then
      if public.share_recipient_has_copy(p_workspace_id, v_existing) then
        v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_has_copy'));
        continue;
      end if;
    elsif v_existing is not null and exists (
      select 1 from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = v_existing
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_member'));
      continue;
    end if;
    if exists (
      select 1 from public.workspace_invites i
      where i.workspace_id = p_workspace_id and i.status = 'pending'
        and (i.email = v_email or (v_existing is not null and i.recipient_user_id = v_existing))
    ) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'already_pending'));
      continue;
    end if;
    insert into public.workspace_invites (workspace_id, email, invited_by, role, view_permissions)
    values (p_workspace_id, v_email, v_uid, v_role, v_permissions);
    v_results := v_results || jsonb_build_array(jsonb_build_object('email', v_email, 'status', 'invited', 'role', v_role));
  end loop;
  if v_results = '[]'::jsonb then raise exception 'Add at least one email'; end if;
  return v_results;
end;
$$;

create or replace function public.invite_contact_to_workspace(
  p_conversation_id uuid,
  p_workspace_id uuid,
  p_recipient_user_id uuid,
  p_role text,
  p_view_permissions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_contact_id uuid;
  v_conversation uuid;
  v_space_name text;
  v_recipient_email text;
  v_invite_id uuid;
  v_event_id uuid;
  v_existing_role text;
  v_permissions jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('viewer', 'editor', 'share_only') then
    raise exception 'Role must be viewer, editor or share_only' using errcode = '22023';
  end if;
  if p_recipient_user_id is null or p_recipient_user_id = v_uid then raise exception 'Invalid recipient' using errcode = '22023'; end if;
  if not public.is_space_owner(p_workspace_id) then raise exception 'Only the space owner can share this Space' using errcode = '42501'; end if;
  if p_role = 'share_only' and not public.share_has_published_content(p_workspace_id) then
    raise exception 'Publish content before sending a Share Only invitation' using errcode = '22023';
  end if;
  if p_view_permissions is not null and jsonb_typeof(p_view_permissions) <> 'object' then
    raise exception 'Invalid Viewer access settings' using errcode = '22023';
  end if;
  if p_view_permissions is not null and exists (
    select 1 from jsonb_each(p_view_permissions) permission
    where permission.key not in ('tasks', 'files', 'connected_apps', 'code_vault', 'smart_scheduling', 'notes')
      or jsonb_typeof(permission.value) is distinct from 'boolean'
  ) then raise exception 'Invalid Viewer access settings' using errcode = '22023'; end if;
  v_permissions := public.normalize_space_view_permissions(p_view_permissions);

  select cr.id into v_contact_id from public.contact_requests cr
  where cr.status = 'accepted'
    and ((cr.from_user = v_uid and cr.to_user = p_recipient_user_id)
      or (cr.from_user = p_recipient_user_id and cr.to_user = v_uid))
  for update;
  if v_contact_id is null or not exists (select 1 from auth.users u where u.id = p_recipient_user_id) then
    raise exception 'An accepted contact is required' using errcode = '42501';
  end if;
  select lower(u.email) into v_recipient_email from auth.users u where u.id = p_recipient_user_id;
  select c.id into v_conversation from public.conversations c
  where c.id = p_conversation_id
    and ((c.participant_a = v_uid and c.participant_b = p_recipient_user_id)
      or (c.participant_b = v_uid and c.participant_a = p_recipient_user_id))
  for update;
  if v_conversation is null then raise exception 'Conversation not found or not available' using errcode = '42501'; end if;
  select w.name into v_space_name from public.workspaces w where w.id = p_workspace_id and w.user_id = v_uid;
  if v_space_name is null then raise exception 'Only the space owner can share this Space' using errcode = '42501'; end if;
  if p_role = 'share_only' then
    if public.share_recipient_has_copy(p_workspace_id, p_recipient_user_id) then
      return jsonb_build_object('status', 'already_has_copy', 'role', p_role);
    end if;
  elsif exists (select 1 from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = p_recipient_user_id) then
    return jsonb_build_object('status', 'already_member', 'role', p_role);
  end if;

  select i.id, i.role into v_invite_id, v_existing_role from public.workspace_invites i
  where i.workspace_id = p_workspace_id and i.status = 'pending'
    and (i.recipient_user_id = p_recipient_user_id
      or (i.recipient_user_id is null and v_recipient_email is not null and lower(i.email) = v_recipient_email))
  limit 1 for update;
  if v_invite_id is null then
    if p_role <> 'share_only' and exists (
      select 1 from public.workspace_members m where m.workspace_id = p_workspace_id and m.user_id = p_recipient_user_id
    ) then
      return jsonb_build_object('status', 'already_member', 'role', p_role);
    end if;
    insert into public.workspace_invites (workspace_id, email, recipient_user_id, invited_by, role, view_permissions)
    values (p_workspace_id, null, p_recipient_user_id, v_uid, p_role, v_permissions)
    on conflict (workspace_id, recipient_user_id) where status = 'pending' and recipient_user_id is not null
    do nothing returning id into v_invite_id;
    if v_invite_id is null then
      select i.id, i.role into v_invite_id, v_existing_role from public.workspace_invites i
      where i.workspace_id = p_workspace_id and i.status = 'pending'
        and (i.recipient_user_id = p_recipient_user_id
          or (i.recipient_user_id is null and v_recipient_email is not null and lower(i.email) = v_recipient_email))
      limit 1 for update;
    end if;
  end if;
  if v_invite_id is null then raise exception 'Invitation could not be created'; end if;

  insert into public.conversation_space_shares (
    conversation_id, workspace_id, invite_id, shared_by, recipient_user_id, workspace_name, role, invite_status
  ) values (
    v_conversation, p_workspace_id, v_invite_id, v_uid, p_recipient_user_id, v_space_name,
    coalesce(v_existing_role, p_role), 'pending'
  ) on conflict (invite_id) do nothing returning id into v_event_id;
  if v_event_id is null then
    select e.id into v_event_id from public.conversation_space_shares e where e.invite_id = v_invite_id;
  end if;
  return jsonb_build_object(
    'status', case when v_existing_role is null then 'invited' else 'already_pending' end,
    'invite_id', v_invite_id, 'event_id', v_event_id, 'role', coalesce(v_existing_role, p_role)
  );
end;
$$;

-- Accepting a Share Only invitation creates (or reuses) the recipient's own
-- Space and NEVER adds a membership to the source Space.
create or replace function public.respond_to_invite(p_invite_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  v_row public.workspace_invites%rowtype;
  v_target uuid;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into v_row from public.workspace_invites where id = p_invite_id for update;
  if not found or v_row.status <> 'pending' then raise exception 'This invite is no longer available'; end if;
  if (v_row.recipient_user_id is not null and v_row.recipient_user_id <> v_uid)
     or (v_row.recipient_user_id is null and lower(v_row.email) <> v_email) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if coalesce(p_accept, false) then
    if v_row.role = 'share_only' then
      v_target := public.share_create_instance(v_row.id, v_uid);
      update public.workspace_invites set status = 'accepted', accepted_by = v_uid where id = v_row.id;
      return jsonb_build_object('ok', true, 'accepted', true, 'share_only', true, 'workspace_id', v_target);
    end if;
    insert into public.workspace_members (workspace_id, user_id, role, invited_by, view_permissions)
    values (v_row.workspace_id, v_uid, coalesce(v_row.role, 'viewer'), v_row.invited_by,
      public.normalize_space_view_permissions(v_row.view_permissions))
    on conflict (workspace_id, user_id) do update
      set role = excluded.role, view_permissions = excluded.view_permissions;
    update public.workspace_invites set status = 'accepted', accepted_by = v_uid where id = v_row.id;
  else
    update public.workspace_invites set status = 'declined' where id = v_row.id;
  end if;
  return jsonb_build_object('ok', true, 'accepted', coalesce(p_accept, false), 'workspace_id', v_row.workspace_id);
end;
$$;

revoke all on function public.invite_to_workspace(uuid, text[], text, jsonb) from public, anon, authenticated;
grant execute on function public.invite_to_workspace(uuid, text[], text, jsonb) to authenticated;
revoke all on function public.invite_contact_to_workspace(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.invite_contact_to_workspace(uuid, uuid, uuid, text, jsonb) to authenticated;
revoke all on function public.respond_to_invite(uuid, boolean) from public, anon, authenticated;
grant execute on function public.respond_to_invite(uuid, boolean) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Owner RPCs: publish content and see limited distribution status
-- ─────────────────────────────────────────────────────────────────────────────

-- What can be published from this Space, and what changed since the last release.
create or replace function public.share_publish_overview(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pub public.share_publications%rowtype;
  v_items jsonb;
  v_removable jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.user_id = v_uid) then
    raise exception 'Only the space owner can publish' using errcode = '42501';
  end if;
  select * into v_pub from public.share_publications where source_workspace_id = p_workspace_id;

  with candidates as (
    select 'folder'::text as kind, ff.id, ff.name as title, null::text as path, ff.created_at
    from public.file_folders ff where ff.workspace_id = p_workspace_id
    union all
    select 'file', f.id, coalesce(nullif(f.title, ''), f.file_name), f.storage_path, f.created_at
    from public.files f
    where f.workspace_id = p_workspace_id
      and (f.storage_path is null or f.storage_path not like 'share-only/%')
      and not exists (select 1 from public.workspace_item_visibility v where v.file_id = f.id and v.is_hidden)
      and not exists (select 1 from public.user_hidden_items h where h.user_id = v_uid and h.entity_type = 'file' and h.entity_id = f.id)
    union all
    select 'note', n.id, n.title, null, n.created_at
    from public.space_notes n where n.workspace_id = p_workspace_id
    union all
    select 'task', t.id, t.title, null, t.created_at
    from public.tasks t
    where t.workspace_id = p_workspace_id
      and not exists (select 1 from public.workspace_item_visibility v where v.task_id = t.id and v.is_hidden)
      and not exists (select 1 from public.user_hidden_items h where h.user_id = v_uid and h.entity_type = 'task' and h.entity_id = t.id)
  ),
  evaluated as (
    select c.*, res.id as resource_id, res.is_removed, lv.payload_hash as last_hash,
           lv.source_storage_path as last_source_path, lv.storage_path as last_storage_path,
           md5(public.share_source_payload(c.kind, c.id, p_workspace_id)::text || '|' || coalesce(c.path, '')) as current_hash,
           case when c.kind = 'task' then (select t.status from public.tasks t where t.id = c.id) end as task_status
    from candidates c
    left join public.share_resources res
      on v_pub.id is not null and res.publication_id = v_pub.id and res.kind = c.kind and res.source_entity_id = c.id
    left join public.share_resource_versions lv
      on lv.resource_id = res.id and lv.version_no = res.latest_version_no
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', e.kind,
    'id', e.id,
    'title', e.title,
    'task_status', e.task_status,
    'published', e.resource_id is not null and not e.is_removed,
    'changed', e.resource_id is not null and (e.is_removed or e.last_hash is distinct from e.current_hash),
    'storage_path', case when e.kind = 'file' then e.path end,
    'needs_copy', e.kind = 'file' and e.path is not null and (
      e.last_storage_path is null or e.last_source_path is distinct from e.path)
  ) order by case e.kind when 'folder' then 0 when 'file' then 1 when 'note' then 2 else 3 end, e.created_at), '[]'::jsonb)
  into v_items
  from evaluated e;

  -- Published resources whose source row is gone: offered as removals.
  select coalesce(jsonb_agg(jsonb_build_object(
    'resource_id', res.id, 'kind', res.kind,
    'title', coalesce(lv.payload ->> 'title', lv.payload ->> 'name', lv.payload ->> 'file_name')
  )), '[]'::jsonb)
  into v_removable
  from public.share_resources res
  join public.share_resource_versions lv on lv.resource_id = res.id and lv.version_no = res.latest_version_no
  where v_pub.id is not null and res.publication_id = v_pub.id and not res.is_removed
    and public.share_source_payload(res.kind, res.source_entity_id, p_workspace_id) is null;

  return jsonb_build_object(
    'publication', case when v_pub.id is null then null else jsonb_build_object(
      'id', v_pub.id, 'latest_release_no', v_pub.latest_release_no, 'status', v_pub.status) end,
    'items', v_items,
    'removable', v_removable
  );
end;
$$;

-- Creates the publication record (needed before file objects can be copied).
create or replace function public.share_ensure_publication(p_workspace_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select w.name into v_name from public.workspaces w where w.id = p_workspace_id and w.user_id = v_uid;
  if v_name is null then raise exception 'Only the space owner can publish' using errcode = '42501'; end if;
  insert into public.share_publications (source_workspace_id, owner_id, source_name)
  values (p_workspace_id, v_uid, v_name)
  on conflict (source_workspace_id) do nothing;
  select p.id into v_id from public.share_publications p where p.source_workspace_id = p_workspace_id;
  return v_id;
end;
$$;

-- Publishes the selected items as one release. Only new/changed items get a new
-- version. p_items: [{kind, id, object_path?}] ; p_remove: resource ids.
create or replace function public.share_publish(
  p_workspace_id uuid,
  p_items jsonb,
  p_remove uuid[] default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws public.workspaces%rowtype;
  v_pub public.share_publications%rowtype;
  v_release_id uuid;
  v_release_no int;
  v_item jsonb;
  v_kind text;
  v_id uuid;
  v_payload jsonb;
  v_src_path text;
  v_hash text;
  v_obj text;
  v_store text;
  v_res public.share_resources%rowtype;
  v_prev public.share_resource_versions%rowtype;
  v_has_prev boolean;
  v_rid uuid;
  v_count int := 0;
  v_delivered int := 0;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select * into v_ws from public.workspaces w where w.id = p_workspace_id and w.user_id = v_uid;
  if not found then raise exception 'Only the space owner can publish' using errcode = '42501'; end if;
  if p_items is null then p_items := '[]'::jsonb; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000
     or coalesce(cardinality(p_remove), 0) > 1000 then
    raise exception 'Invalid publish request' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 500 then
    raise exception 'The update note is too long' using errcode = '22023';
  end if;

  perform public.share_ensure_publication(p_workspace_id);
  select * into v_pub from public.share_publications where source_workspace_id = p_workspace_id for update;
  if v_pub.status <> 'active' then raise exception 'Publishing is not available' using errcode = '22023'; end if;

  v_release_no := v_pub.latest_release_no + 1;
  insert into public.share_releases (publication_id, release_no, note, published_by)
  values (v_pub.id, v_release_no, nullif(btrim(coalesce(p_note, '')), ''), v_uid)
  returning id into v_release_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_kind := v_item ->> 'kind';
    v_id := public.safe_uuid(v_item ->> 'id');
    if v_kind is null or v_kind not in ('folder', 'file', 'note', 'task') or v_id is null then
      raise exception 'Invalid publish item' using errcode = '22023';
    end if;
    v_payload := public.share_source_payload(v_kind, v_id, p_workspace_id);
    if v_payload is null then
      raise exception 'An item is no longer in this Space' using errcode = '22023';
    end if;
    if v_kind = 'folder' then
      v_payload := v_payload || jsonb_build_object('depth', public.share_folder_depth(v_id));
    end if;
    v_src_path := case when v_kind = 'file' then (select f.storage_path from public.files f where f.id = v_id) end;
    if v_src_path like 'share-only/%' then
      raise exception 'Received copies cannot be published again from here' using errcode = '22023';
    end if;
    v_hash := md5((v_payload - 'depth')::text || '|' || coalesce(v_src_path, ''));

    insert into public.share_resources (publication_id, kind, source_entity_id)
    values (v_pub.id, v_kind, v_id)
    on conflict (publication_id, kind, source_entity_id) do nothing;
    select * into v_res from public.share_resources r
    where r.publication_id = v_pub.id and r.kind = v_kind and r.source_entity_id = v_id
    for update;

    select * into v_prev from public.share_resource_versions
    where resource_id = v_res.id and version_no = v_res.latest_version_no;
    v_has_prev := found;
    if v_has_prev and not v_res.is_removed and v_prev.payload_hash = v_hash then
      continue; -- unchanged: no new version
    end if;

    v_store := null;
    if v_kind = 'file' and v_src_path is not null then
      if v_has_prev and v_prev.storage_path is not null and v_prev.source_storage_path = v_src_path then
        v_store := v_prev.storage_path; -- same content, metadata-only change
      else
        v_obj := v_item ->> 'object_path';
        if v_obj is null
           or v_obj not like 'share-only/' || v_pub.id::text || '/%'
           or v_obj like '%..%'
           or not exists (select 1 from storage.objects o where o.bucket_id = 'space-files' and o.name = v_obj)
           or exists (select 1 from public.share_resource_versions x where x.storage_path = v_obj and x.resource_id <> v_res.id)
        then
          raise exception 'A file copy is missing. Please try publishing again.' using errcode = '22023';
        end if;
        v_store := v_obj;
      end if;
    end if;

    insert into public.share_resource_versions (resource_id, release_id, version_no, payload, payload_hash, storage_path, source_storage_path)
    values (v_res.id, v_release_id, v_res.latest_version_no + 1, v_payload, v_hash, v_store, v_src_path);
    update public.share_resources set latest_version_no = latest_version_no + 1, is_removed = false where id = v_res.id;
    v_count := v_count + 1;
  end loop;

  if p_remove is not null then
    foreach v_rid in array p_remove loop
      select * into v_res from public.share_resources r
      where r.id = v_rid and r.publication_id = v_pub.id and not r.is_removed
      for update;
      if not found then continue; end if;
      if exists (select 1 from public.share_resource_versions x where x.release_id = v_release_id and x.resource_id = v_res.id) then
        continue;
      end if;
      select * into v_prev from public.share_resource_versions
      where resource_id = v_res.id and version_no = v_res.latest_version_no;
      insert into public.share_resource_versions (resource_id, release_id, version_no, is_removal, payload, payload_hash, storage_path, source_storage_path)
      values (v_res.id, v_release_id, v_res.latest_version_no + 1, true, coalesce(v_prev.payload, '{}'::jsonb), 'removed',
              v_prev.storage_path, v_prev.source_storage_path);
      update public.share_resources set latest_version_no = latest_version_no + 1, is_removed = true where id = v_res.id;
      v_count := v_count + 1;
    end loop;
  end if;

  if v_count = 0 then
    raise exception 'Nothing new to publish' using errcode = '22023';
  end if;

  update public.share_releases set item_count = v_count where id = v_release_id;
  update public.share_publications
  set latest_release_no = v_release_no, source_name = left(v_ws.name, 80)
  where id = v_pub.id;

  -- Deliver: one pending status per recipient instance + an in-app notification.
  insert into public.share_instance_updates (instance_id, release_id)
  select i.id, v_release_id from public.share_instances i where i.publication_id = v_pub.id
  on conflict do nothing;
  get diagnostics v_delivered = row_count;

  insert into public.app_notifications (user_id, workspace_id, app_id, title, body, source_notification_id, source_metadata)
  select i.recipient_id, i.workspace_id, 'multispace',
         left('Update available: ' || w.name, 300), null,
         'share-release:' || v_release_id::text || ':' || i.id::text,
         jsonb_build_object('kind', 'share_update', 'workspace_id', i.workspace_id,
                            'space_name', left(w.name, 200), 'release_no', v_release_no)
  from public.share_instances i
  join public.workspaces w on w.id = i.workspace_id
  where i.publication_id = v_pub.id
  on conflict (user_id, app_id, source_notification_id) do nothing;

  return jsonb_build_object('ok', true, 'release_no', v_release_no, 'items', v_count, 'delivered', v_delivered);
end;
$$;

-- Owner view: who received the Space and the status of the latest update.
-- No recipient content, activity or settings are returned.
create or replace function public.share_list_distribution(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pub public.share_publications%rowtype;
  v_recipients jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.workspaces w where w.id = p_workspace_id and w.user_id = v_uid) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v_pub from public.share_publications where source_workspace_id = p_workspace_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'invite_id', i.id,
    'name', case when i.recipient_user_id is null and i.accepted_by is null then i.email
                 else coalesce(pr.display_name, i.email, 'Recipient') end,
    'invite_status', i.status,
    'created_at', i.created_at,
    'update_status', case
      when inst.id is null then null
      when inst.base_release_no >= v_pub.latest_release_no then 'current'
      else coalesce((
        select u.status from public.share_instance_updates u
        join public.share_releases rl on rl.id = u.release_id
        where u.instance_id = inst.id order by rl.release_no desc limit 1
      ), 'current')
    end
  ) order by i.created_at desc), '[]'::jsonb)
  into v_recipients
  from public.workspace_invites i
  left join public.profiles pr on pr.id = coalesce(i.accepted_by, i.recipient_user_id)
  left join public.share_instances inst
    on v_pub.id is not null and inst.publication_id = v_pub.id and inst.recipient_id = i.accepted_by
  where i.workspace_id = p_workspace_id and i.role = 'share_only' and i.status in ('pending', 'accepted');

  return jsonb_build_object(
    'publication', case when v_pub.id is null then null else jsonb_build_object(
      'id', v_pub.id, 'latest_release_no', v_pub.latest_release_no, 'status', v_pub.status,
      'last_published_at', (select max(r.created_at) from public.share_releases r where r.publication_id = v_pub.id)) end,
    'recipients', v_recipients
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Recipient RPCs (only the instance owner, never members of the instance)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.share_list_my_instances()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'workspace_id', i.workspace_id,
    'source_name', p.source_name,
    'owner_name', pr.display_name,
    'source_available', p.status = 'active',
    'pending_count', (select count(*) from public.share_instance_updates u
                      where u.instance_id = i.id and u.status = 'pending')
  )), '[]'::jsonb)
  from public.share_instances i
  join public.share_publications p on p.id = i.publication_id
  join public.workspaces w on w.id = i.workspace_id and w.user_id = i.recipient_id
  left join public.profiles pr on pr.id = p.owner_id
  where (select auth.uid()) is not null and i.recipient_id = (select auth.uid());
$$;

create or replace function public.share_instance_overview(p_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_inst public.share_instances%rowtype;
  v_pub public.share_publications%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select i.* into v_inst from public.share_instances i
  join public.workspaces w on w.id = i.workspace_id and w.user_id = v_uid
  where i.workspace_id = p_workspace_id and i.recipient_id = v_uid;
  if not found then return null; end if;
  select * into v_pub from public.share_publications where id = v_inst.publication_id;
  return jsonb_build_object(
    'workspace_id', v_inst.workspace_id,
    'source_name', v_pub.source_name,
    'owner_name', (select pr.display_name from public.profiles pr where pr.id = v_pub.owner_id),
    'source_available', v_pub.status = 'active',
    'received_at', v_inst.created_at,
    'updates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'release_id', r.id, 'release_no', r.release_no, 'note', r.note,
        'item_count', r.item_count, 'published_at', r.created_at, 'status', u.status
      ) order by r.release_no)
      from public.share_instance_updates u
      join public.share_releases r on r.id = u.release_id
      where u.instance_id = v_inst.id and u.status in ('pending', 'rejected')
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.share_review_update(p_workspace_id uuid, p_release_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_inst public.share_instances%rowtype;
  v_status text;
  v_items jsonb := '[]'::jsonb;
  r record;
  v_class text;
  v_link public.share_instance_resources%rowtype;
  v_local uuid;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select i.* into v_inst from public.share_instances i
  join public.workspaces w on w.id = i.workspace_id and w.user_id = v_uid
  where i.workspace_id = p_workspace_id and i.recipient_id = v_uid;
  if not found then raise exception 'Not allowed' using errcode = '42501'; end if;
  select u.status into v_status from public.share_instance_updates u
  where u.instance_id = v_inst.id and u.release_id = p_release_id;
  if v_status is null then raise exception 'Update not found' using errcode = 'P0002'; end if;

  for r in
    select v.id, v.resource_id, v.is_removal, v.payload, res.kind
    from public.share_resource_versions v
    join public.share_resources res on res.id = v.resource_id
    where v.release_id = p_release_id
    order by case res.kind when 'folder' then 0 when 'file' then 1 when 'note' then 2 else 3 end, v.created_at
  loop
    v_class := public.share_classify(v_inst.id, p_workspace_id, r.id);
    v_local := null;
    if v_class in ('conflict', 'removed', 'removed_modified') then
      select * into v_link from public.share_instance_resources
      where instance_id = v_inst.id and resource_id = r.resource_id;
      v_local := public.share_link_local_id(v_link, r.kind);
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'resource_id', r.resource_id,
      'kind', r.kind,
      'change', v_class,
      'default_decision', public.share_default_decision(v_class),
      'title', coalesce(r.payload ->> 'title', r.payload ->> 'name', r.payload ->> 'file_name'),
      'source', case when r.is_removal then null else
        (r.payload - 'depends_on' - 'folder_source_id' - 'parent_source_id' - 'depth') end,
      'local', case when v_class = 'conflict' then public.share_local_summary(r.kind, v_local) end
    ));
  end loop;

  return jsonb_build_object('release_id', p_release_id, 'status', v_status, 'items', v_items);
end;
$$;

create or replace function public.share_apply_update(p_workspace_id uuid, p_release_id uuid, p_decisions jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_inst public.share_instances%rowtype;
  v_upd public.share_instance_updates%rowtype;
  r record;
  v_class text;
  v_decision text;
  v_action text;
  v_touched uuid[] := '{}';
  v_counts jsonb := '{}'::jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if p_decisions is not null and jsonb_typeof(p_decisions) <> 'object' then
    raise exception 'Invalid update choices' using errcode = '22023';
  end if;
  select i.* into v_inst from public.share_instances i
  join public.workspaces w on w.id = i.workspace_id and w.user_id = v_uid
  where i.workspace_id = p_workspace_id and i.recipient_id = v_uid
  for update of i;
  if not found then raise exception 'Not allowed' using errcode = '42501'; end if;

  select * into v_upd from public.share_instance_updates
  where instance_id = v_inst.id and release_id = p_release_id
  for update;
  if not found then raise exception 'Update not found' using errcode = 'P0002'; end if;
  if v_upd.status = 'accepted' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  for r in
    select v.id, v.resource_id, res.kind
    from public.share_resource_versions v
    join public.share_resources res on res.id = v.resource_id
    where v.release_id = p_release_id
    order by case res.kind when 'folder' then 0 when 'file' then 1 when 'note' then 2 else 3 end,
             coalesce((v.payload ->> 'depth')::int, 0), v.created_at
  loop
    v_class := public.share_classify(v_inst.id, p_workspace_id, r.id);
    if v_class = 'already' then continue; end if;
    v_decision := coalesce(p_decisions ->> r.resource_id::text, public.share_default_decision(v_class));
    if not public.share_decision_allowed(v_class, v_decision) then
      raise exception 'Invalid choice for an updated item' using errcode = '22023';
    end if;
    v_action := public.share_apply_version(v_inst.id, p_workspace_id, v_uid, r.id, v_decision, p_release_id);
    v_counts := jsonb_set(v_counts, array[v_action], to_jsonb(coalesce((v_counts ->> v_action)::int, 0) + 1));
    if r.kind = 'task' and v_action in ('added', 'copied', 'updated') then
      v_touched := v_touched || r.resource_id;
    end if;
  end loop;

  perform public.share_link_dependencies(v_inst.id, p_workspace_id, v_inst.publication_id, v_touched);

  update public.share_instance_updates
  set status = 'accepted', decided_at = now()
  where instance_id = v_inst.id and release_id = p_release_id;

  return jsonb_build_object('ok', true, 'already', false, 'result', v_counts);
end;
$$;

create or replace function public.share_reject_update(p_workspace_id uuid, p_release_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_inst uuid;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  select i.id into v_inst from public.share_instances i
  join public.workspaces w on w.id = i.workspace_id and w.user_id = v_uid
  where i.workspace_id = p_workspace_id and i.recipient_id = v_uid;
  if v_inst is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.share_instance_updates
  set status = 'rejected', decided_at = now()
  where instance_id = v_inst and release_id = p_release_id and status = 'pending';
  if not found and not exists (
    select 1 from public.share_instance_updates u where u.instance_id = v_inst and u.release_id = p_release_id
  ) then
    raise exception 'Update not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

do $$
declare v_fn text;
begin
  foreach v_fn in array array[
    'public.share_publish_overview(uuid)',
    'public.share_ensure_publication(uuid)',
    'public.share_publish(uuid, jsonb, uuid[], text)',
    'public.share_list_distribution(uuid)',
    'public.share_list_my_instances()',
    'public.share_instance_overview(uuid)',
    'public.share_review_update(uuid, uuid)',
    'public.share_apply_update(uuid, uuid, jsonb)',
    'public.share_reject_update(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
    execute format('grant execute on function %s to authenticated', v_fn);
  end loop;
end $$;

commit;

-- ROLLBACK NOTES (manual, only if this migration must be undone before any
-- Share Only data exists): drop the 9 RPCs and internal share_* functions,
-- drop trigger trg_files_validate_storage_path, re-run the function bodies of
-- invite_to_workspace / invite_contact_to_workspace / respond_to_invite and
-- files_enqueue_storage_cleanup from their earlier migrations, drop the two
-- share_only_* storage policies, drop the share_* tables, and restore the role
-- checks to ('viewer','editor'). Do NOT do this once recipients have copies:
-- their Spaces would remain but lose the update link.
