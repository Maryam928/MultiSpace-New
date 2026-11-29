-- =============================================================================
-- MultiSpace · Real Connected Accounts, OAuth State, & Notification Engine
-- =============================================================================
-- HOW TO RUN
--   Supabase Dashboard -> SQL Editor -> New query -> paste this whole file -> Run.
--   (Or, with Supabase CLI: `supabase db push`.)
--   Safe to run more than once (idempotent).
--
-- WHAT IT DOES
--   1. public.connected_accounts        (user-owned OAuth account metadata; no secrets)
--   2. public.connected_account_secrets (encrypted tokens; server-side / service_role ONLY)
--   3. public.oauth_states              (short-lived CSRF/PKCE state; service_role ONLY)
--   4. public.app_notifications         (real external app notifications with deduplication)
--   5. Enables strict Row Level Security + revokes excessive default privileges.
--   6. Enables Supabase Realtime on app_notifications and connected_accounts.
-- =============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Connected Accounts (safe metadata visible to owner only) -----------------
create table if not exists public.connected_accounts (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references auth.users (id) on delete cascade,
  app_id               text not null check (app_id in ('gmail', 'google-drive', 'github')),
  provider             text not null check (provider in ('google', 'github')),
  external_account_id  text,
  account_email        text,
  account_name         text,
  account_avatar_url   text,
  scopes               text[] not null default '{}',
  connection_status    text not null default 'active'
                         check (connection_status in ('active', 'expired', 'revoked', 'error')),
  notification_support text not null default 'partial'
                         check (notification_support in ('full', 'partial', 'none', 'unsupported')),
  last_sync_at         timestamptz,
  last_error           text,
  metadata             jsonb not null default '{}'::jsonb,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (user_id, app_id)
);

comment on table public.connected_accounts is
  'OAuth 2.0 connected external account metadata. Never stores raw access/refresh tokens.';

create index if not exists idx_connected_accounts_user
  on public.connected_accounts (user_id, app_id);

drop trigger if exists trg_connected_accounts_updated_at on public.connected_accounts;
create trigger trg_connected_accounts_updated_at
  before update on public.connected_accounts
  for each row execute function public.set_updated_at();

alter table public.connected_accounts enable row level security;

drop policy if exists "connected_accounts_select_own" on public.connected_accounts;
create policy "connected_accounts_select_own"
  on public.connected_accounts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "connected_accounts_delete_own" on public.connected_accounts;
create policy "connected_accounts_delete_own"
  on public.connected_accounts
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Writes happen strictly through Supabase Edge Functions using service_role
revoke all on public.connected_accounts from anon, authenticated;
grant select, delete on public.connected_accounts to authenticated;

-- 2. Connected Account Secrets (encrypted OAuth tokens; service_role ONLY) ---
create table if not exists public.connected_account_secrets (
  account_id              uuid primary key references public.connected_accounts (id) on delete cascade,
  user_id                 uuid not null references auth.users (id) on delete cascade,
  access_token_encrypted  text not null,
  refresh_token_encrypted text,
  token_type              text not null default 'Bearer',
  token_expires_at        timestamptz,
  updated_at              timestamptz not null default now()
);

comment on table public.connected_account_secrets is
  'Encrypted OAuth tokens. Zero authenticated/anon privileges; accessed only by Edge Functions via service_role.';

drop trigger if exists trg_connected_account_secrets_updated_at on public.connected_account_secrets;
create trigger trg_connected_account_secrets_updated_at
  before update on public.connected_account_secrets
  for each row execute function public.set_updated_at();

alter table public.connected_account_secrets enable row level security;
-- Deliberately NO policies and ZERO grants to anon or authenticated.
revoke all on public.connected_account_secrets from anon, authenticated;

-- 3. Short-lived OAuth States (service_role ONLY) ----------------------------
create table if not exists public.oauth_states (
  state       text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  provider    text not null check (provider in ('google', 'github')),
  app_id      text not null check (app_id in ('gmail', 'google-drive', 'github')),
  redirect_to text not null,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);

create index if not exists idx_oauth_states_expires_at on public.oauth_states (expires_at);

alter table public.oauth_states enable row level security;
revoke all on public.oauth_states from anon, authenticated;

-- 4. Centralized App Notifications -------------------------------------------
create table if not exists public.app_notifications (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users (id) on delete cascade,
  connected_account_id   uuid references public.connected_accounts (id) on delete cascade,
  workspace_id           uuid references public.workspaces (id) on delete set null,
  app_id                 text not null,
  title                  text not null check (char_length(btrim(title)) between 1 and 300),
  body                   text,
  source_notification_id text not null,
  destination_url        text,
  is_read                boolean not null default false,
  source_metadata        jsonb not null default '{}'::jsonb,
  created_at             timestamptz not null default now(),
  unique (user_id, app_id, source_notification_id)
);

comment on table public.app_notifications is
  'Real external notifications fetched or pushed from verified integrations. Deduplicated by (user_id, app_id, source_notification_id).';

create index if not exists idx_app_notifications_user_unread
  on public.app_notifications (user_id, is_read, created_at desc);

create index if not exists idx_app_notifications_user_app
  on public.app_notifications (user_id, app_id, created_at desc);

alter table public.app_notifications enable row level security;

drop policy if exists "app_notifications_select_own" on public.app_notifications;
create policy "app_notifications_select_own"
  on public.app_notifications
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "app_notifications_update_own" on public.app_notifications;
create policy "app_notifications_update_own"
  on public.app_notifications
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "app_notifications_delete_own" on public.app_notifications;
create policy "app_notifications_delete_own"
  on public.app_notifications
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Only backend Edge Functions (service_role) insert notifications from external APIs/webhooks
revoke all on public.app_notifications from anon, authenticated;
grant select, delete on public.app_notifications to authenticated;
grant update (is_read) on public.app_notifications to authenticated;

-- 5. Enable Supabase Realtime ------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_notifications'
  ) then
    alter publication supabase_realtime add table public.app_notifications;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'connected_accounts'
  ) then
    alter publication supabase_realtime add table public.connected_accounts;
  end if;
end $$;
