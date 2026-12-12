-- Add task-backed Equal / Weighted progress to My Journey.
begin;

alter table public.journeys
  add column if not exists progress_mode text not null default 'equal'
  check (progress_mode in ('equal', 'weighted'));

-- The composite key guarantees every link points to a milestone in the same journey.
create unique index if not exists journey_milestones_journey_id_id_uidx
  on public.journey_milestones (journey_id, id);

create table if not exists public.journey_milestone_tasks (
  journey_id uuid not null,
  milestone_id uuid not null,
  task_id uuid not null references public.tasks (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (journey_id, task_id),
  foreign key (journey_id, milestone_id)
    references public.journey_milestones (journey_id, id) on delete cascade
);

create index if not exists journey_milestone_tasks_task_idx
  on public.journey_milestone_tasks (task_id);

alter table public.journey_milestone_tasks enable row level security;
revoke all on public.journey_milestone_tasks from public, anon, authenticated;
grant select, insert, delete on public.journey_milestone_tasks to authenticated;

drop policy if exists journey_milestone_tasks_owner on public.journey_milestone_tasks;
create policy journey_milestone_tasks_owner
  on public.journey_milestone_tasks for all to authenticated
  using (
    exists (
      select 1 from public.journeys j
      where j.id = journey_id and j.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.tasks t where t.id = task_id
    )
  )
  with check (
    exists (
      select 1 from public.journeys j
      where j.id = journey_id and j.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.tasks t where t.id = task_id
    )
  );

commit;
