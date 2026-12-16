-- =============================================================================
-- SEC-01 (full application audit 2026-12-15): files moved between Spaces.
--
-- Problem: files_validate_storage_path() returned early for any UPDATE that kept
-- storage_path ("moving an existing own file between Spaces"), without checking
-- that the file really was the caller's own. files_update_member lets an Editor
-- update any file of a writable Space, so an Editor could set workspace_id of
-- the owner's file to the Editor's private Space:
--   * the file disappeared from the shared Space for everyone, and
--   * the Editor kept a visible files row pointing at the uploader's object, so
--     the storage read policy kept serving it after the Editor was removed.
-- An Editor could also rewrite files.user_id (the uploader) on any shared file.
--
-- Fix (same function, same trigger, now also watching user_id):
--   * an end user can never change files.user_id;
--   * an end user may move a file to another Space only when its storage
--     object is in their own folder (<uid>/...), i.e. they uploaded it;
--   * share-only/ objects keep their existing entitlement check;
--   * service role, migrations and SECURITY DEFINER functions are unaffected.
-- No policy is weakened. The app never changes files.workspace_id or user_id.
-- Idempotent: safe to run more than once.
-- =============================================================================
begin;

-- SECURITY INVOKER on purpose: current_user tells end users (authenticated/anon)
-- apart from the service role, migrations and definer functions.
create or replace function public.files_validate_storage_path()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_end_user boolean := (select auth.uid()) is not null
                        and current_user in ('authenticated', 'anon');
begin
  -- The uploader of a file is fixed once the row exists.
  if tg_op = 'UPDATE' and v_end_user
     and new.user_id is distinct from old.user_id then
    raise exception 'The uploader of a file cannot be changed' using errcode = '42501';
  end if;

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
  -- Service role / maintenance / definer functions (no end-user role or session).
  if not v_end_user then
    return new;
  end if;
  -- New rows, new paths and moves between Spaces: the object must be the
  -- caller's own. A move keeps the path, so only the uploader may move a file.
  if split_part(new.storage_path, '/', 1) = v_uid::text then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.storage_path is not distinct from old.storage_path then
    raise exception 'Only the person who uploaded a file can move it to another Space'
      using errcode = '42501';
  end if;
  raise exception 'Files must be stored in your own folder' using errcode = '42501';
end;
$$;
revoke all on function public.files_validate_storage_path() from public, anon, authenticated;

drop trigger if exists trg_files_validate_storage_path on public.files;
create trigger trg_files_validate_storage_path
  before insert or update of storage_path, workspace_id, user_id on public.files
  for each row execute function public.files_validate_storage_path();

commit;
