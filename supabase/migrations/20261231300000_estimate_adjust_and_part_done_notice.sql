-- =============================================================================
-- MultiSpace · adjust my estimate by an amount, and tell the others when I finish my part
-- -----------------------------------------------------------------------------
-- Requires 20261219120000_task_assignees.sql (task_assignees, app_notifications use).
--
-- 1. adjust_my_task_estimate(task, delta): the person adds time to their part, or takes
--    time off it. Taking off can never go below what is left: taking off all of it
--    finishes the part. Before any work, the first estimate moves with it.
--    The total shown in the app is time spent + time left, so it moves by the same amount.
-- 2. When a person finishes their part of a shared task, every other person on the task
--    gets an in-app notification ("<name> finished their part of <task>").
-- =============================================================================

create or replace function public.adjust_my_task_estimate(p_task_id uuid, p_delta_minutes int)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
  v_mine public.task_assignees%rowtype;
  v_next int;
begin
  if p_delta_minutes is null or p_delta_minutes = 0 then
    raise exception 'Choose how many minutes to add or take off' using errcode = '22023', hint = 'estimate_delta_empty';
  end if;
  if abs(p_delta_minutes) > 100000 then
    raise exception 'That is too many minutes' using errcode = '22023', hint = 'estimate_delta_too_big';
  end if;

  -- Same lock order as every other writer (task, then assignment).
  select * into v_task from public.tasks t where t.id = p_task_id for update;
  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  select * into v_mine from public.task_assignees a
  where a.task_id = p_task_id and a.user_id = (select auth.uid())
  for update;
  if not found then
    raise exception 'You are not assigned to this task' using errcode = '42501', hint = 'task_not_assignee';
  end if;
  if v_task.status in ('cancelled', 'canceled') then
    raise exception 'This task is cancelled' using errcode = '23514', hint = 'task_cancelled';
  end if;

  if p_delta_minutes < 0 and -p_delta_minutes > v_mine.estimated_minutes then
    raise exception 'You can take off at most the time that is left (% min)', v_mine.estimated_minutes
      using errcode = '23514', hint = 'estimate_delta_over_left';
  end if;
  v_next := least(100000, v_mine.estimated_minutes + p_delta_minutes);

  update public.task_assignees a
  set estimated_minutes = v_next,
      original_estimated_minutes = case when a.focus_seconds = 0 then v_next
                                        else coalesce(a.original_estimated_minutes, a.estimated_minutes) end,
      -- Nothing left: my part is finished. Time added to a finished part opens it again.
      -- (completed_at follows the status in task_assignees_before_write.)
      status = case when v_next = 0 then 'done'
                    when a.status = 'done' then 'todo'
                    else a.status end
  where a.id = v_mine.id
  returning * into v_mine;

  return to_jsonb(v_mine);
end;
$$;
revoke all on function public.adjust_my_task_estimate(uuid, int) from public, anon;
grant execute on function public.adjust_my_task_estimate(uuid, int) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. "<name> finished their part": to every other person on the task
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.task_assignees_notify_part_done()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.tasks%rowtype;
  v_name text;
begin
  select * into v_task from public.tasks t where t.id = new.task_id;
  if not found or v_task.status in ('cancelled', 'canceled') then
    return null;
  end if;
  select p.display_name into v_name from public.profiles p where p.id = new.user_id;

  insert into public.app_notifications (user_id, workspace_id, app_id, title, body, source_notification_id, source_metadata)
  select a.user_id, v_task.workspace_id, 'multispace', left(coalesce(v_task.title, 'Task'), 300), null,
         'task_part_done:' || new.task_id::text || ':' || new.user_id::text || ':'
           || floor(extract(epoch from coalesce(new.completed_at, now())))::text,
         jsonb_build_object('kind', 'task_part_done', 'task_id', new.task_id,
                            'task_title', left(v_task.title, 200), 'workspace_id', v_task.workspace_id,
                            'person_id', new.user_id, 'person_name', left(coalesce(v_name, ''), 80))
  from public.task_assignees a
  where a.task_id = new.task_id and a.user_id <> new.user_id
  on conflict (user_id, app_id, source_notification_id) do nothing;
  return null;
end;
$$;
revoke all on function public.task_assignees_notify_part_done() from public, anon, authenticated;

drop trigger if exists task_assignees_notify_part_done on public.task_assignees;
create trigger task_assignees_notify_part_done
  after update of status on public.task_assignees
  for each row
  when (new.status = 'done' and old.status is distinct from 'done')
  execute function public.task_assignees_notify_part_done();
