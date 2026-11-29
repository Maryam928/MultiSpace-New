-- =============================================================================
-- MultiSpace · MIA — remember which space files were attached to a message
-- =============================================================================
-- Additive only: one nullable column. Stores [{ id, name, mimeType }] (names only, never contents).
-- Safe to run more than once.

alter table public.mia_messages
  add column if not exists attachments jsonb;

alter table public.mia_messages drop constraint if exists mia_messages_attachments_check;
alter table public.mia_messages
  add constraint mia_messages_attachments_check
  check (attachments is null or (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 3));
