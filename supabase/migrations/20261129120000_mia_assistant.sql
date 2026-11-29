-- =============================================================================
-- MultiSpace · MIA (MultiSpace Intelligent Assistant) — conversations & messages
-- =============================================================================
-- Additive only: creates two NEW tables. Does not alter or drop anything that exists.
-- Safe to run more than once.
--
-- Access model
--   * A conversation belongs to ONE user and ONE space.
--   * A user sees only their own conversations, and only while they can still open the space
--     (owner or member, via the existing public.is_space_member()).
--   * The browser may read, rename and delete its own conversations, and read messages.
--   * Conversations and messages are CREATED only by the `mia-chat` Edge Function
--     (service role), after it has verified the user and the space. This stops a browser
--     from inserting fake "assistant" messages.
-- =============================================================================

-- 1. Conversations ------------------------------------------------------------
create table if not exists public.mia_conversations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  title           text not null default 'New conversation'
                    check (char_length(btrim(title)) between 1 and 120),
  last_message_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.mia_conversations is
  'MIA chat threads. One user, one space. Rows are created by the mia-chat Edge Function.';

create index if not exists idx_mia_conversations_user_space
  on public.mia_conversations (user_id, workspace_id, last_message_at desc);

create index if not exists idx_mia_conversations_workspace
  on public.mia_conversations (workspace_id);

drop trigger if exists trg_mia_conversations_updated_at on public.mia_conversations;
create trigger trg_mia_conversations_updated_at
  before update on public.mia_conversations
  for each row execute function public.set_updated_at();

alter table public.mia_conversations enable row level security;

drop policy if exists "mia_conversations_select_own" on public.mia_conversations;
create policy "mia_conversations_select_own"
  on public.mia_conversations
  for select
  to authenticated
  using ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "mia_conversations_update_own" on public.mia_conversations;
create policy "mia_conversations_update_own"
  on public.mia_conversations
  for update
  to authenticated
  using ((select auth.uid()) = user_id and public.is_space_member(workspace_id))
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "mia_conversations_delete_own" on public.mia_conversations;
create policy "mia_conversations_delete_own"
  on public.mia_conversations
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.mia_conversations from anon, authenticated;
grant select, delete on public.mia_conversations to authenticated;
-- Only the title may be changed from the browser (rename).
grant update (title) on public.mia_conversations to authenticated;

-- 2. Messages -----------------------------------------------------------------
create table if not exists public.mia_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.mia_conversations (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null check (char_length(content) between 1 and 20000),
  created_at      timestamptz not null default now()
);

comment on table public.mia_messages is
  'Messages of a MIA conversation. Written only by the mia-chat Edge Function (service role).';

create index if not exists idx_mia_messages_conversation
  on public.mia_messages (conversation_id, created_at);

-- Used by the per-user rate limit (user messages in the last minute / day).
create index if not exists idx_mia_messages_user_role_time
  on public.mia_messages (user_id, role, created_at desc);

alter table public.mia_messages enable row level security;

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
        and public.is_space_member(c.workspace_id)
    )
  );

revoke all on public.mia_messages from anon, authenticated;
grant select on public.mia_messages to authenticated;
-- Deleting a conversation removes its messages through the foreign-key cascade.
