begin;

-- Keep scheduling fields only on Tasks. Files retain the columns for compatibility,
-- but new uploads can leave them empty instead of inheriting task defaults.
alter table public.files alter column status drop not null;
alter table public.files alter column status drop default;
alter table public.files alter column priority drop default;

commit;
