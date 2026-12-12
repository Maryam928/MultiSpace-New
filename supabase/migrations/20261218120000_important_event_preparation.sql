-- =============================================================================
-- Schedule · Important Event preparation
-- -----------------------------------------------------------------------------
-- 1. important_events gets two optional columns:
--      location            where the event happens (free text, ≤ 200 chars)
--      prep_lead_minutes   finish preparing this long before the event starts
--    Existing rows keep NULL, which means "no location" and "prepare until start".
-- 2. important_event_tasks: links an existing task to the event it prepares for.
--    A task prepares for at most one event (primary key on task_id).
--    • Only the event's owner can link tasks to it, and only tasks they can
--      write (can_write_space on the task's Space).
--    • A Space event only accepts tasks from the same Space.
--    • Anyone who can see BOTH the event and the task can see the link.
--    • The event owner, or someone who can write the task's Space, can unlink.
--    • Moving a task or an event to another Space removes links that no longer match.
-- Nothing here changes tasks, their dates, estimates or time records.
-- =============================================================================
begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. New optional event columns
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.important_events
  add column if not exists location text,
  add column if not exists prep_lead_minutes integer;

alter table public.important_events
  drop constraint if exists important_events_location_len_chk,
  add constraint important_events_location_len_chk
    check (location is null or char_length(location) <= 200),
  drop constraint if exists important_events_prep_lead_chk,
  add constraint important_events_prep_lead_chk
    check (prep_lead_minutes is null or prep_lead_minutes between 0 and 20160);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Preparation links
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.important_event_tasks (
  task_id    uuid primary key references public.tasks (id) on delete cascade,
  event_id   uuid not null references public.important_events (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists important_event_tasks_event_idx on public.important_event_tasks (event_id);

-- Validates a new link: Space events only take tasks from the same Space,
-- at most 100 preparation tasks per event. Reads only.
create or replace function public.important_event_tasks_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_ws uuid;
  v_task_ws  uuid;
  v_count    int;
begin
  new.created_by := (select auth.uid());

  select e.workspace_id into v_event_ws from public.important_events e where e.id = new.event_id;
  select t.workspace_id into v_task_ws from public.tasks t where t.id = new.task_id;

  if v_event_ws is not null and v_event_ws is distinct from v_task_ws then
    raise exception 'A space event can only use tasks from the same space'
      using errcode = '23514';
  end if;

  select count(*) into v_count from public.important_event_tasks l where l.event_id = new.event_id;
  if v_count >= 100 then
    raise exception 'An event can have at most 100 preparation tasks'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.important_event_tasks_before_insert() from public, anon, authenticated;

drop trigger if exists important_event_tasks_validate on public.important_event_tasks;
create trigger important_event_tasks_validate
  before insert on public.important_event_tasks
  for each row execute function public.important_event_tasks_before_insert();

alter table public.important_event_tasks enable row level security;

-- Sub-selects run with the caller's rights, so the existing RLS on
-- important_events and tasks decides what is visible.
drop policy if exists "important_event_tasks_select_visible" on public.important_event_tasks;
create policy "important_event_tasks_select_visible"
  on public.important_event_tasks for select to authenticated
  using (
    exists (select 1 from public.important_events e where e.id = event_id)
    and exists (select 1 from public.tasks t where t.id = task_id)
  );

drop policy if exists "important_event_tasks_insert_owner" on public.important_event_tasks;
create policy "important_event_tasks_insert_owner"
  on public.important_event_tasks for insert to authenticated
  with check (
    exists (select 1 from public.important_events e where e.id = event_id and e.user_id = (select auth.uid()))
    and exists (select 1 from public.tasks t where t.id = task_id and public.can_write_space(t.workspace_id))
  );

drop policy if exists "important_event_tasks_delete_owner_or_writer" on public.important_event_tasks;
create policy "important_event_tasks_delete_owner_or_writer"
  on public.important_event_tasks for delete to authenticated
  using (
    exists (select 1 from public.important_events e where e.id = event_id and e.user_id = (select auth.uid()))
    or exists (select 1 from public.tasks t where t.id = task_id and public.can_write_space(t.workspace_id))
  );

revoke all on public.important_event_tasks from public, anon, authenticated;
grant select, delete on public.important_event_tasks to authenticated;
grant insert (task_id, event_id) on public.important_event_tasks to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Keep links consistent when a task or an event changes Space
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.event_prep_task_space_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.important_event_tasks l
  using public.important_events e
  where l.task_id = new.id
    and e.id = l.event_id
    and e.workspace_id is not null
    and e.workspace_id is distinct from new.workspace_id;
  return null;
end;
$$;

revoke all on function public.event_prep_task_space_changed() from public, anon, authenticated;

drop trigger if exists tasks_space_change_event_prep on public.tasks;
create trigger tasks_space_change_event_prep
  after update of workspace_id on public.tasks
  for each row
  when (old.workspace_id is distinct from new.workspace_id)
  execute function public.event_prep_task_space_changed();

create or replace function public.event_prep_event_space_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.workspace_id is not null then
    delete from public.important_event_tasks l
    using public.tasks t
    where l.event_id = new.id
      and t.id = l.task_id
      and t.workspace_id is distinct from new.workspace_id;
  end if;
  return null;
end;
$$;

revoke all on function public.event_prep_event_space_changed() from public, anon, authenticated;

drop trigger if exists important_events_space_change_prep on public.important_events;
create trigger important_events_space_change_prep
  after update of workspace_id on public.important_events
  for each row
  when (old.workspace_id is distinct from new.workspace_id)
  execute function public.event_prep_event_space_changed();

commit;
