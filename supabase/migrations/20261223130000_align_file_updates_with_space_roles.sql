begin;

-- Editors and owners may update files in writable Spaces; viewers remain read-only.
-- Remove the older owner-row policy so it cannot independently allow viewer updates.
drop policy if exists "files_update_own" on public.files;
drop policy if exists "files_update_member" on public.files;

create policy "files_update_member" on public.files
  for update to authenticated
  using (public.can_write_space(workspace_id))
  with check (public.can_write_space(workspace_id));

commit;
