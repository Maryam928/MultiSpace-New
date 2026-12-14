-- Store the optional note header emoji separately from its title and content.
begin;

alter table public.space_notes
  add column if not exists emoji text;

commit;
