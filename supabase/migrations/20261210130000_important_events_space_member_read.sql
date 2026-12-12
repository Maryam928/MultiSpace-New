-- Allow authenticated Space members to read shared Important Events so they
-- participate in global and Space-scoped scheduling reviews. Writes remain owner-only.
begin;

drop policy if exists important_events_workspace_member_read on public.important_events;
create policy important_events_workspace_member_read
  on public.important_events
  for select to authenticated
  using (workspace_id is not null and public.is_space_member(workspace_id));

commit;
