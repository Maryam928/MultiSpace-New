-- =============================================================================
-- MultiSpace · MIA memory: time worked on the timer is not an estimate edit
-- -----------------------------------------------------------------------------
-- Requires 20261212120000_mia_personal_memory.sql and 20261231240000_focus_time_fixes.sql.
--
-- The problem: while the timer runs, checkpoints already add the focus seconds to the
-- task. When the session is finished, only the remaining estimate goes down, so that
-- update moves the estimate without moving focus_seconds, and memory_capture_task
-- recorded it as cause 'edit'. MIA's summary reads 'edit' as the person re-estimating
-- by hand, so every timer session looked like a manual cut of the estimate.
--
-- The fix: the estimate change is also focus progress when a focus session of this
-- task was saved in the same transaction (record_task_focus_session inserts the
-- focus_sessions row before it lowers the estimate; created_at defaults to now(),
-- which is the transaction's start time).
--
-- Events already recorded are not rewritten: memory events are append-only.
-- =============================================================================

create or replace function public.memory_capture_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base jsonb;
  v_focus_progress boolean;
begin
  v_base := jsonb_build_object(
    'title', left(new.title, 120),
    'priority', new.priority,
    'estimate', new.estimated_minutes,
    'original_estimate', new.original_estimated_minutes,
    'focus_seconds', new.focus_seconds
  );

  if tg_op = 'INSERT' then
    perform public.memory_emit_space_event(new.workspace_id, 'task.created', 'task', new.id, new.user_id,
      v_base || jsonb_build_object('status', new.status));
    return null;
  end if;

  if new.status is distinct from old.status then
    perform public.memory_emit_space_event(
      new.workspace_id,
      case when new.status = 'done' then 'task.completed' else 'task.status_changed' end,
      'task', new.id, new.user_id,
      v_base || jsonb_build_object(
        'status_from', old.status,
        'status_to', new.status,
        'created_at', new.created_at,
        'deadline', new.deadline
      ));
  end if;

  if new.estimated_minutes is distinct from old.estimated_minutes then
    -- Focus time moved in the same update, or a focus session of this task was
    -- saved in this same transaction (its seconds came earlier, by checkpoints).
    v_focus_progress := new.focus_seconds is distinct from old.focus_seconds
      or exists (
        select 1 from public.focus_sessions s
        where s.user_id = (select auth.uid()) and s.task_id = new.id and s.created_at = now()
      );
    perform public.memory_emit_space_event(new.workspace_id, 'task.estimate_changed', 'task', new.id, new.user_id,
      v_base || jsonb_build_object(
        'estimate_from', old.estimated_minutes,
        'estimate_to', new.estimated_minutes,
        'cause', case when v_focus_progress then 'focus_progress' else 'edit' end
      ));
  end if;

  return null;
end;
$$;
