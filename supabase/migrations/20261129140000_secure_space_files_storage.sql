-- =============================================================================
-- MultiSpace · SECURITY FIX: lock down the `space-files` storage bucket
-- =============================================================================
-- Problem (found 2026-11-29): four policies on storage.objects only checked
-- `bucket_id = 'space-files'`, so ANY signed-in user could list, download, overwrite
-- and delete EVERY user's files. Those policies were added outside the migration files.
--
-- Every object in this bucket is stored under the uploader's own id:
--   <uid>/<workspaceId>/<file>        space files       (files.service.js)
--   <uid>/vault/<projectId>/<file>    code vault        (codeVault.service.js)
--   <uid>/avatars/<file>              profile pictures  (profile.service.js, shared via signed URLs)
--
-- New rules
--   read    : your own folder, OR the existing "Members can read shared space files" policy
--             (kept unchanged: space members / project access)
--   upload  : only into your own folder
--   update  : only objects in your own folder
--   delete  : your own objects, OR files of a space you OWN
--             (matches the `files` table: uploader or space owner)
-- Safe to run more than once.
-- =============================================================================

drop policy if exists "Authenticated users can read space-files"   on storage.objects;
drop policy if exists "Authenticated users can upload to space-files" on storage.objects;
drop policy if exists "Authenticated users can update space-files" on storage.objects;
drop policy if exists "Authenticated users can delete space-files" on storage.objects;

drop policy if exists "space_files_select_own" on storage.objects;
create policy "space_files_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "space_files_insert_own" on storage.objects;
create policy "space_files_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "space_files_update_own" on storage.objects;
create policy "space_files_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "space_files_delete_own_or_member" on storage.objects;
drop policy if exists "space_files_delete_own_or_owner" on storage.objects;
create policy "space_files_delete_own_or_owner"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'space-files'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (
        (storage.foldername(name))[2] not in ('vault', 'avatars')
        and public.is_space_owner(public.safe_uuid((storage.foldername(name))[2]))
      )
    )
  );
