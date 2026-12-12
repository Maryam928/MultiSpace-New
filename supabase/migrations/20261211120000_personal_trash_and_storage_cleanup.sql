-- =============================================================================
-- MultiSpace · Personal Trash (Phase 1 of MIA Personal Memory)
-- -----------------------------------------------------------------------------
-- Moves the Trash out of each browser's localStorage into the database.
--
--   1. public.user_hidden_items
--        Personal hiding. "Move to trash" hides an item for the current user only;
--        other members of a shared Space keep seeing it. Restore = delete own row.
--        A hidden Space is stored as entity_type = 'space', entity_id = workspace_id.
--
--   2. public.purge_entity(type, id, forget_memory)
--        Permanent deletion from the shared Workspace, in ONE transaction, under the
--        caller's existing RLS (SECURITY INVOKER). Raises instead of silently doing
--        nothing when RLS refuses. `forget_memory` is reserved for Phase 2 and is
--        rejected until MIA Personal Memory exists.
--
--   3. public.storage_cleanup_jobs  (durable outbox)
--        Deleting a files row enqueues its Storage object in the same transaction.
--        The browser removes the object afterwards and reports back through
--        public.complete_storage_cleanup_job, which re-checks storage.objects itself
--        (the client's claim is never trusted). Failed jobs retry with back-off and
--        can be retried by hand.
--
-- Unchanged on purpose: workspaces.is_archived. Spaces archived before this change
-- stay archived and hidden from everyone (product decision).
-- =============================================================================

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Personal hidden items
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.user_hidden_items (
  user_id      uuid not null references auth.users (id) on delete cascade,
  entity_type  text not null check (entity_type in ('task', 'file', 'space')),
  entity_id    uuid not null,
  -- Always set. For a hidden Space it equals entity_id. The FK removes every hidden
  -- row of a Space (the Space itself and its tasks/files) when the Space is deleted.
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  hidden_at    timestamptz not null default now(),
  primary key (user_id, entity_type, entity_id),
  constraint user_hidden_items_space_references_itself
    check (entity_type <> 'space' or entity_id = workspace_id)
);

create index if not exists idx_user_hidden_items_entity
  on public.user_hidden_items (entity_type, entity_id);
create index if not exists idx_user_hidden_items_user_workspace
  on public.user_hidden_items (user_id, workspace_id);

alter table public.user_hidden_items enable row level security;

revoke all on table public.user_hidden_items from public, anon, authenticated;
grant select, insert, delete on table public.user_hidden_items to authenticated;

drop policy if exists "user_hidden_items_select_own" on public.user_hidden_items;
create policy "user_hidden_items_select_own"
  on public.user_hidden_items for select to authenticated
  using ((select auth.uid()) = user_id);

-- Any member (viewers included) may hide what they can see. Hiding is personal.
drop policy if exists "user_hidden_items_insert_own_member" on public.user_hidden_items;
create policy "user_hidden_items_insert_own_member"
  on public.user_hidden_items for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "user_hidden_items_delete_own" on public.user_hidden_items;
create policy "user_hidden_items_delete_own"
  on public.user_hidden_items for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Validates that the hidden item really exists in the given Space.
-- Explicit per type; a Space must reference itself.
create or replace function public.user_hidden_items_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.entity_type = 'space' then
    if new.entity_id is distinct from new.workspace_id then
      raise exception 'A hidden space must reference itself' using errcode = '23514';
    end if;
    if not exists (select 1 from public.workspaces w where w.id = new.entity_id) then
      raise exception 'Space not found' using errcode = '23503';
    end if;
  elsif new.entity_type = 'task' then
    if not exists (
      select 1 from public.tasks t where t.id = new.entity_id and t.workspace_id = new.workspace_id
    ) then
      raise exception 'Task not found in this space' using errcode = '23503';
    end if;
  elsif new.entity_type = 'file' then
    if not exists (
      select 1 from public.files f where f.id = new.entity_id and f.workspace_id = new.workspace_id
    ) then
      raise exception 'File not found in this space' using errcode = '23503';
    end if;
  else
    raise exception 'Unsupported item type' using errcode = '22023';
  end if;

  new.hidden_at := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists trg_user_hidden_items_validate on public.user_hidden_items;
create trigger trg_user_hidden_items_validate
  before insert on public.user_hidden_items
  for each row execute function public.user_hidden_items_validate();

-- Permanently deleted tasks/files disappear from every user's trash.
-- (Space deletion is covered by the workspace_id FK above.)
create or replace function public.user_hidden_items_cleanup_entity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.user_hidden_items h
  where h.entity_type = tg_argv[0]
    and h.entity_id = old.id;
  return old;
end;
$$;

drop trigger if exists trg_tasks_hidden_items_cleanup on public.tasks;
create trigger trg_tasks_hidden_items_cleanup
  after delete on public.tasks
  for each row execute function public.user_hidden_items_cleanup_entity('task');

drop trigger if exists trg_files_hidden_items_cleanup on public.files;
create trigger trg_files_hidden_items_cleanup
  after delete on public.files
  for each row execute function public.user_hidden_items_cleanup_entity('file');

-- Someone who leaves or is removed from a Space can no longer see its items,
-- so their personal hidden rows for that Space are removed too.
create or replace function public.user_hidden_items_cleanup_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.user_hidden_items h
  where h.user_id = old.user_id
    and h.workspace_id = old.workspace_id;
  return old;
end;
$$;

drop trigger if exists trg_workspace_members_hidden_items_cleanup on public.workspace_members;
create trigger trg_workspace_members_hidden_items_cleanup
  after delete on public.workspace_members
  for each row execute function public.user_hidden_items_cleanup_membership();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Storage cleanup outbox
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.storage_cleanup_jobs (
  id              uuid primary key default gen_random_uuid(),
  bucket_id       text not null default 'space-files',
  object_path     text not null,
  workspace_id    uuid,            -- no FK: the Space may already be gone
  source_file_id  uuid,            -- no FK: the files row is gone by design
  file_name       text,
  requested_by    uuid references auth.users (id) on delete set null,
  object_owner    uuid references auth.users (id) on delete set null,
  status          text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  attempts        int not null default 0 check (attempts >= 0),
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint storage_cleanup_jobs_unique_object unique (bucket_id, object_path)
);

create index if not exists idx_storage_cleanup_jobs_requested
  on public.storage_cleanup_jobs (requested_by, status, next_attempt_at);
create index if not exists idx_storage_cleanup_jobs_owner
  on public.storage_cleanup_jobs (object_owner, status, next_attempt_at);

alter table public.storage_cleanup_jobs enable row level security;

-- Read-only for clients; all writes go through the trigger and the RPCs below.
revoke all on table public.storage_cleanup_jobs from public, anon, authenticated;
grant select on table public.storage_cleanup_jobs to authenticated;

-- Visible to whoever deleted the row and to whoever uploaded the object.
-- The uploader can always delete their own object under the existing Storage
-- policy, even after the Space was deleted.
drop policy if exists "storage_cleanup_jobs_select_involved" on public.storage_cleanup_jobs;
create policy "storage_cleanup_jobs_select_involved"
  on public.storage_cleanup_jobs for select to authenticated
  using ((select auth.uid()) in (requested_by, object_owner));

-- Enqueue in the SAME transaction as the files row deletion (durable outbox).
-- Also covers files removed by a Space deletion cascade.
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

drop trigger if exists trg_files_enqueue_storage_cleanup on public.files;
create trigger trg_files_enqueue_storage_cleanup
  after delete on public.files
  for each row execute function public.files_enqueue_storage_cleanup();

-- Reports the outcome of a browser-side Storage removal. The server decides:
-- the job is done only when the object no longer exists in storage.objects.
create or replace function public.complete_storage_cleanup_job(
  p_job_id uuid,
  p_error  text default null
)
returns public.storage_cleanup_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_job    public.storage_cleanup_jobs%rowtype;
  v_exists boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select * into v_job
  from public.storage_cleanup_jobs j
  where j.id = p_job_id
  for update;

  if not found or (v_uid is distinct from v_job.requested_by and v_uid is distinct from v_job.object_owner) then
    raise exception 'Cleanup job not found' using errcode = 'P0002';
  end if;

  if v_job.status = 'done' then
    return v_job;
  end if;

  select exists (
    select 1 from storage.objects o
    where o.bucket_id = v_job.bucket_id and o.name = v_job.object_path
  ) into v_exists;

  if not v_exists then
    update public.storage_cleanup_jobs
    set status = 'done',
        attempts = attempts + 1,
        last_error = null,
        updated_at = pg_catalog.now()
    where id = v_job.id
    returning * into v_job;
  else
    update public.storage_cleanup_jobs
    set attempts = attempts + 1,
        status = case when attempts + 1 >= 5 then 'failed' else 'pending' end,
        last_error = pg_catalog.left(coalesce(nullif(p_error, ''), 'The file is still in storage.'), 300),
        next_attempt_at = pg_catalog.now()
          + pg_catalog.make_interval(mins => least(60, (2 ^ least(attempts, 6))::int)),
        updated_at = pg_catalog.now()
    where id = v_job.id
    returning * into v_job;
  end if;

  return v_job;
end;
$$;

-- Manual "Try again" for a failed job.
create or replace function public.retry_storage_cleanup_job(p_job_id uuid)
returns public.storage_cleanup_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.storage_cleanup_jobs%rowtype;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  update public.storage_cleanup_jobs j
  set status = 'pending',
      attempts = 0,
      next_attempt_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where j.id = p_job_id
    and j.status <> 'done'
    and v_uid in (j.requested_by, j.object_owner)
  returning * into v_job;

  if not found then
    raise exception 'Cleanup job not found' using errcode = 'P0002';
  end if;
  return v_job;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Permanent deletion (shared) in one transaction
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.purge_entity(
  p_entity_type   text,
  p_entity_id     uuid,
  p_forget_memory boolean default false
)
returns jsonb
language plpgsql
security invoker            -- the existing RLS decides who may delete what
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_visible boolean;
  v_count   int;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  -- Reserved for MIA Personal Memory (Phase 2). Refused until it exists, so a
  -- caller can never believe their history was erased when it was not.
  if coalesce(p_forget_memory, false) then
    raise exception 'Memory deletion is not available yet' using errcode = '0A000';
  end if;

  if p_entity_type = 'task' then
    select exists (select 1 from public.tasks t where t.id = p_entity_id) into v_visible;
    if not v_visible then
      raise exception 'Item not found' using errcode = 'P0002';
    end if;
    delete from public.tasks t where t.id = p_entity_id;
  elsif p_entity_type = 'file' then
    select exists (select 1 from public.files f where f.id = p_entity_id) into v_visible;
    if not v_visible then
      raise exception 'Item not found' using errcode = 'P0002';
    end if;
    delete from public.files f where f.id = p_entity_id;
  elsif p_entity_type = 'space' then
    select exists (select 1 from public.workspaces w where w.id = p_entity_id) into v_visible;
    if not v_visible then
      raise exception 'Item not found' using errcode = 'P0002';
    end if;
    delete from public.workspaces w where w.id = p_entity_id;
  else
    raise exception 'Unsupported item type' using errcode = '22023';
  end if;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    -- Visible but RLS refused the delete (viewer, not the uploader, not the owner…).
    raise exception 'You do not have permission to delete this item permanently'
      using errcode = '42501';
  end if;

  return jsonb_build_object('entity_type', p_entity_type, 'entity_id', p_entity_id, 'deleted', true);
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Function privileges (same pattern as space_invites.sql)
-- ─────────────────────────────────────────────────────────────────────────────
revoke all on function public.user_hidden_items_validate() from public, anon, authenticated;
revoke all on function public.user_hidden_items_cleanup_entity() from public, anon, authenticated;
revoke all on function public.user_hidden_items_cleanup_membership() from public, anon, authenticated;
revoke all on function public.files_enqueue_storage_cleanup() from public, anon, authenticated;

revoke all on function public.complete_storage_cleanup_job(uuid, text) from public, anon;
revoke all on function public.retry_storage_cleanup_job(uuid) from public, anon;
revoke all on function public.purge_entity(text, uuid, boolean) from public, anon;
grant execute on function public.complete_storage_cleanup_job(uuid, text) to authenticated;
grant execute on function public.retry_storage_cleanup_job(uuid) to authenticated;
grant execute on function public.purge_entity(text, uuid, boolean) to authenticated;

commit;
