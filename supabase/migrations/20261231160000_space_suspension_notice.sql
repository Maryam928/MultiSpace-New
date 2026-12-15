-- =====================================================================
-- MultiSpace · Tell members when a Space is suspended or resumed
-- =====================================================================
-- Requires 20261231150000_space_suspension_freeze.sql.
--
-- When workspaces.is_suspended changes, every member of the Space (not the
-- person who changed it) gets one MultiSpace notification:
--   kind 'space_suspended' or 'space_resumed', with the Space name and the
--   owner's display name. Nothing else changes.
--
-- Each change has its own source id (Space id + time of change), so
-- suspending twice notifies twice, and a retry never duplicates a row.
--
-- Safe to run more than once. Nothing existing is altered or deleted.
-- Rollback (only if needed):
--   drop trigger if exists trg_workspace_suspension_notice on public.workspaces;
--   drop function if exists public.notify_workspace_suspension();
-- =====================================================================

create or replace function public.notify_workspace_suspension()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce((select auth.uid()), new.suspended_by, new.user_id);
  v_owner_name text;
  v_kind text := case when new.is_suspended then 'space_suspended' else 'space_resumed' end;
  v_stamp text := to_char(clock_timestamp() at time zone 'utc', 'YYYYMMDDHH24MISSUS');
begin
  if new.is_suspended is not distinct from old.is_suspended then
    return new;
  end if;

  select coalesce(nullif(trim(p.display_name), ''), 'Space owner')
    into v_owner_name
    from public.profiles p
   where p.id = new.user_id;

  insert into public.app_notifications (user_id, workspace_id, app_id, title, body, source_notification_id, source_metadata)
  select m.user_id,
         new.id,
         'multispace',
         left(case when new.is_suspended then 'Space suspended: ' else 'Space resumed: ' end || coalesce(new.name, 'Space'), 300),
         null,
         v_kind || ':' || new.id::text || ':' || v_stamp,
         jsonb_build_object(
           'kind', v_kind,
           'workspace_id', new.id,
           'space_name', left(coalesce(new.name, ''), 200),
           'owner_name', left(coalesce(v_owner_name, ''), 200),
           'suspended_at', new.suspended_at
         )
    from public.workspace_members m
   where m.workspace_id = new.id
     and m.user_id is distinct from v_actor
  on conflict (user_id, app_id, source_notification_id) do nothing;

  -- The owner is told too when someone else (e.g. an admin script) changed it.
  if new.user_id is distinct from v_actor then
    insert into public.app_notifications (user_id, workspace_id, app_id, title, body, source_notification_id, source_metadata)
    values (
      new.user_id, new.id, 'multispace',
      left(case when new.is_suspended then 'Space suspended: ' else 'Space resumed: ' end || coalesce(new.name, 'Space'), 300),
      null,
      v_kind || ':' || new.id::text || ':' || v_stamp,
      jsonb_build_object('kind', v_kind, 'workspace_id', new.id,
                         'space_name', left(coalesce(new.name, ''), 200),
                         'owner_name', left(coalesce(v_owner_name, ''), 200),
                         'suspended_at', new.suspended_at)
    )
    on conflict (user_id, app_id, source_notification_id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.notify_workspace_suspension() from public, anon, authenticated;

drop trigger if exists trg_workspace_suspension_notice on public.workspaces;
create trigger trg_workspace_suspension_notice
  after update of is_suspended on public.workspaces
  for each row
  execute function public.notify_workspace_suspension();
