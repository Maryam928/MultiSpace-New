-- =============================================================================
-- MultiSpace · Personal Trash follow-ups (still Phase 1)
-- -----------------------------------------------------------------------------
-- Requires 20261211120000_personal_trash_and_storage_cleanup.sql.
--
-- 1. Storage cleanup reaches the file's uploader, even after the Space is gone.
--    Only the uploader can always remove their object: the Storage policy
--    "space_files_delete_own_or_owner" allows (storage.foldername(name))[1] = auth.uid(),
--    and storage_path_writable() is true once the Space no longer exists
--    (is_space_readonly() finds no membership row). The space-owner branch needs
--    is_space_owner(), which is false after the Space was deleted.
--    So:
--      - Attempts and the 'failed' state count ONLY the uploader's attempts.
--      - When someone else (the requester) cannot remove the object, the job is
--        handed to the uploader (awaiting_uploader = true) and stays 'pending'.
--      - If the uploader's account no longer exists, the job is marked
--        'needs_admin' instead of failing silently.
--
-- 2. Hidden items are kept when the user loses access to their Space.
--    The automatic cleanup on leave/removal is dropped. A small display snapshot
--    (item label and file size; never content) is stored at hide time so the Trash can still show
--    the item after access is lost. Space deletion still removes its rows (FK).
-- =============================================================================

begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Storage cleanup: hand-off to the uploader
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.storage_cleanup_jobs
  add column if not exists awaiting_uploader boolean not null default false;

alter table public.storage_cleanup_jobs
  drop constraint if exists storage_cleanup_jobs_status_check;
alter table public.storage_cleanup_jobs
  add constraint storage_cleanup_jobs_status_check
  check (status in ('pending', 'done', 'failed', 'needs_admin'));

create index if not exists idx_storage_cleanup_jobs_awaiting
  on public.storage_cleanup_jobs (object_owner, awaiting_uploader, status);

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
  v_uid         uuid := (select auth.uid());
  v_job         public.storage_cleanup_jobs%rowtype;
  v_exists      boolean;
  v_is_uploader boolean;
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

  -- The server decides: done only when the object is really gone.
  select exists (
    select 1 from storage.objects o
    where o.bucket_id = v_job.bucket_id and o.name = v_job.object_path
  ) into v_exists;

  if not v_exists then
    update public.storage_cleanup_jobs
    set status = 'done',
        awaiting_uploader = false,
        last_error = null,
        updated_at = pg_catalog.now()
    where id = v_job.id
    returning * into v_job;
    return v_job;
  end if;

  v_is_uploader := v_job.object_owner is not null and v_uid = v_job.object_owner;

  if v_is_uploader then
    -- Only the uploader's attempts count towards 'failed'.
    update public.storage_cleanup_jobs
    set attempts = attempts + 1,
        awaiting_uploader = false,
        status = case when attempts + 1 >= 5 then 'failed' else 'pending' end,
        last_error = pg_catalog.left(coalesce(nullif(p_error, ''), 'The file is still in storage.'), 300),
        next_attempt_at = pg_catalog.now()
          + pg_catalog.make_interval(mins => least(60, (2 ^ least(attempts, 6))::int)),
        updated_at = pg_catalog.now()
    where id = v_job.id
    returning * into v_job;
  elsif v_job.object_owner is null then
    -- Nobody in the app can remove it any more (uploader account deleted).
    update public.storage_cleanup_jobs
    set status = 'needs_admin',
        awaiting_uploader = false,
        last_error = 'The uploader''s account no longer exists. An administrator must remove this file.',
        updated_at = pg_catalog.now()
    where id = v_job.id
    returning * into v_job;
  else
    -- The requester could not remove it (e.g. the Space is gone). Hand it to the
    -- uploader without counting an attempt; the job stays pending.
    update public.storage_cleanup_jobs
    set awaiting_uploader = true,
        last_error = 'Waiting for the person who uploaded this file to open MultiSpace.',
        updated_at = pg_catalog.now()
    where id = v_job.id
    returning * into v_job;
  end if;

  return v_job;
end;
$$;

-- Manual "Try again": resets the uploader's attempts; a requester retry clears
-- the hand-off so they can try once more themselves.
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
      attempts = case when v_uid = j.object_owner then 0 else j.attempts end,
      awaiting_uploader = false,
      next_attempt_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where j.id = p_job_id
    and j.status in ('pending', 'failed', 'needs_admin')
    and v_uid in (j.requested_by, j.object_owner)
  returning * into v_job;

  if not found then
    raise exception 'Cleanup job not found' using errcode = 'P0002';
  end if;
  return v_job;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Keep hidden items after losing access; store a display snapshot
-- ─────────────────────────────────────────────────────────────────────────────
drop trigger if exists trg_workspace_members_hidden_items_cleanup on public.workspace_members;
drop function if exists public.user_hidden_items_cleanup_membership();

alter table public.user_hidden_items
  add column if not exists label      text,
  add column if not exists size_bytes bigint;

create or replace function public.user_hidden_items_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_size  bigint;
  v_space text;  -- used for validation and the label of a hidden Space only
begin
  select w.name into v_space from public.workspaces w where w.id = new.workspace_id;

  if new.entity_type = 'space' then
    if new.entity_id is distinct from new.workspace_id then
      raise exception 'A hidden space must reference itself' using errcode = '23514';
    end if;
    if v_space is null then
      raise exception 'Space not found' using errcode = '23503';
    end if;
    v_label := v_space;
  elsif new.entity_type = 'task' then
    select t.title into v_label
    from public.tasks t
    where t.id = new.entity_id and t.workspace_id = new.workspace_id;
    if not found then
      raise exception 'Task not found in this space' using errcode = '23503';
    end if;
  elsif new.entity_type = 'file' then
    select f.file_name, f.file_size into v_label, v_size
    from public.files f
    where f.id = new.entity_id and f.workspace_id = new.workspace_id;
    if not found then
      raise exception 'File not found in this space' using errcode = '23503';
    end if;
  else
    raise exception 'Unsupported item type' using errcode = '22023';
  end if;

  -- Display snapshot only (never content). Kept so the Trash can still show the
  -- item if the user later loses access. The Space itself is then shown as
  -- "Shared space" (approved decision), so its name is not copied here.
  new.label      := pg_catalog.left(v_label, 255);
  new.size_bytes := v_size;
  new.hidden_at  := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.user_hidden_items_validate() from public, anon, authenticated;
revoke all on function public.complete_storage_cleanup_job(uuid, text) from public, anon;
revoke all on function public.retry_storage_cleanup_job(uuid) from public, anon;
grant execute on function public.complete_storage_cleanup_job(uuid, text) to authenticated;
grant execute on function public.retry_storage_cleanup_job(uuid) to authenticated;

commit;
