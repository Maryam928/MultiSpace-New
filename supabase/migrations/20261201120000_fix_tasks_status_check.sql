-- =============================================================================
-- MultiSpace · Ensure public.tasks status constraint allows 'cancelled'
-- =============================================================================
-- Safe, idempotent migration for live projects where public.tasks existed
-- before 20261123120000_spaces_management.sql (or had an older status check).
-- =============================================================================

do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'tasks'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '\mstatus\M'
  loop
    execute format('alter table public.tasks drop constraint if exists %I', r.conname);
  end loop;
end $$;

update public.tasks
set status = 'cancelled'
where status = 'canceled';

alter table public.tasks
  add constraint tasks_status_check
  check (status in ('todo', 'in_progress', 'done', 'cancelled'));
