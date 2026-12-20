-- =============================================================================
-- MultiSpace · A task cannot be started or finished before the tasks it waits for
-- -----------------------------------------------------------------------------
-- Until now task_dependencies only ordered the plan. The rule is now enforced where
-- progress is stored (task_assignees), so it holds for every page, device and direct call:
--   * my part -> 'in_progress' or 'done' is refused while a prerequisite is open
--     (hint 'task_prerequisites_open', detail = JSON list of the open tasks' titles);
--   * time already worked is never lost: a save that adds focus time is accepted, it just
--     cannot start or finish the task. This matters for work done offline.
-- A prerequisite is open until it is done by everyone assigned to it, or cancelled. One in
-- the Trash is ignored, exactly like in the plan.
-- Nothing is rewritten: tasks already started or finished stay as they are.
-- =============================================================================
begin;

-- Titles of the tasks p_task_id still waits for, or null.
create or replace function public.task_open_prerequisites(p_task_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(b.title order by b.created_at, b.id)
  from public.task_dependencies d
  join public.tasks b on b.id = d.depends_on_task_id
  where d.task_id = p_task_id
    and b.status not in ('done', 'cancelled', 'canceled')
    and not exists (
      select 1 from public.workspace_item_visibility v where v.task_id = b.id and v.is_hidden
    )
    and not exists (
      select 1 from public.user_hidden_items h
      where h.user_id = (select auth.uid()) and h.entity_type = 'task' and h.entity_id = b.id
    );
$$;
-- Used by the trigger only: it reads past RLS, so nobody may call it directly.
revoke all on function public.task_open_prerequisites(uuid) from public, anon, authenticated;

create or replace function public.task_assignees_prerequisites_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open jsonb;
begin
  if new.status not in ('in_progress', 'done') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  v_open := public.task_open_prerequisites(new.task_id);
  if v_open is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.status := 'todo';
  elsif new.focus_seconds > old.focus_seconds
     or (new.status = 'done' and new.estimated_minutes = 0 and old.estimated_minutes > 0) then
    -- Worked time is being saved (the second case: its last part was already counted by a
    -- checkpoint and only uses up the estimate). Keep the time, not the start or the finish.
    new.status := case when new.status = 'done' then 'todo' else old.status end;
  else
    raise exception 'Finish the tasks this one waits for first.'
      using errcode = 'P0001', hint = 'task_prerequisites_open', detail = v_open::text;
  end if;
  return new;
end;
$$;
revoke all on function public.task_assignees_prerequisites_guard() from public, anon, authenticated;

-- Triggers of one kind run in name order: this one must run before
-- task_assignees_before_write, which derives completed_at from the status.
drop trigger if exists task_assignees_a_prerequisites on public.task_assignees;
create trigger task_assignees_a_prerequisites
  before insert or update on public.task_assignees
  for each row execute function public.task_assignees_prerequisites_guard();

commit;
