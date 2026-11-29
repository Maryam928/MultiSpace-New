-- =============================================================================
-- MultiSpace · Allow Google Calendar as a connected account
-- =============================================================================
-- Run after 20261128130000_youtube_integration.sql. Safe to run more than once.

alter table public.connected_accounts drop constraint if exists connected_accounts_app_id_check;
alter table public.connected_accounts
  add constraint connected_accounts_app_id_check
  check (app_id in ('gmail', 'google-drive', 'github', 'youtube', 'google-calendar'));

alter table public.oauth_states drop constraint if exists oauth_states_app_id_check;
alter table public.oauth_states
  add constraint oauth_states_app_id_check
  check (app_id in ('gmail', 'google-drive', 'github', 'youtube', 'google-calendar'));
