-- File status is optional metadata; newly uploaded files still default to todo.
alter table public.files alter column status drop not null;
