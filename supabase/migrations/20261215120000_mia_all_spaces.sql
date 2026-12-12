-- =============================================================================
-- MIA "All spaces" mode
--
-- A MIA conversation can now belong to no single space (workspace_id IS NULL):
-- MIA then reads every space the user is a member of (the mia-chat function
-- reads them with the user's own client, so RLS still decides).
--
-- Only the policies that mention workspace_id change:
--   * a conversation with workspace_id NULL is visible / renamable by its owner;
--   * a conversation in a space stays visible only while the user is a member.
-- Rows are still created only by the mia-chat Edge Function (service role).
-- Safe to re-run.
-- =============================================================================
begin;

alter table public.mia_conversations
  alter column workspace_id drop not null;

comment on table public.mia_conversations is
  'MIA chat threads. One user; one space, or all of the user''s spaces when workspace_id is NULL. Rows are created by the mia-chat Edge Function.';

-- Fast list of a user's all-spaces conversations.
create index if not exists idx_mia_conversations_user_all
  on public.mia_conversations (user_id, last_message_at desc)
  where workspace_id is null;

drop policy if exists "mia_conversations_select_own" on public.mia_conversations;
create policy "mia_conversations_select_own"
  on public.mia_conversations
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and (workspace_id is null or public.is_space_member(workspace_id))
  );

drop policy if exists "mia_conversations_update_own" on public.mia_conversations;
create policy "mia_conversations_update_own"
  on public.mia_conversations
  for update
  to authenticated
  using (
    (select auth.uid()) = user_id
    and (workspace_id is null or public.is_space_member(workspace_id))
  )
  with check (
    (select auth.uid()) = user_id
    and (workspace_id is null or public.is_space_member(workspace_id))
  );

drop policy if exists "mia_messages_select_own" on public.mia_messages;
create policy "mia_messages_select_own"
  on public.mia_messages
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.mia_conversations c
      where c.id = conversation_id
        and c.user_id = (select auth.uid())
        and (c.workspace_id is null or public.is_space_member(c.workspace_id))
    )
  );

commit;
