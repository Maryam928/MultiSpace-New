-- =============================================================================
-- MultiSpace · Actual Task Focus Time Tracking
-- =============================================================================
-- Adds `focus_seconds` to `public.tasks` so actual focus timer time is stored
-- separately from the user's original `estimated_minutes` without modifying
-- existing task rows, statuses, or Row Level Security policies.
-- Safe and idempotent to run multiple times in Supabase SQL Editor.
-- =============================================================================

begin;

alter table public.tasks
  add column if not exists focus_seconds int not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.tasks'::regclass
      and conname = 'tasks_focus_seconds_check'
  ) then
    alter table public.tasks
      add constraint tasks_focus_seconds_check check (focus_seconds >= 0);
  end if;
end $$;

commit;
