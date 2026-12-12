-- =============================================================================
-- MultiSpace · MIA Memory ↔ Personal Trash: "also delete from MIA memory"
-- -----------------------------------------------------------------------------
-- DEPENDS ON (apply and test these first, in this order):
--   20261211120000_personal_trash_and_storage_cleanup.sql   (defines purge_entity)
--   20261211130000_personal_trash_followups.sql
--   20261212120000_mia_personal_memory.sql                  (memory_forget_entity)
-- Do NOT apply this file until supabase/tests/personal_trash.test.sql passed.
--
-- Change: purge_entity(..., p_forget_memory => true) no longer raises 0A000.
-- After the shared deletion succeeds it removes the CALLER's memory events about
-- that item, in the same transaction. Default stays false (unchecked in the UI).
-- Without the flag, history is kept: deleting a source never deletes events.
-- =============================================================================

begin;

create or replace function public.purge_entity(
  p_entity_type   text,
  p_entity_id     uuid,
  p_forget_memory boolean default false
)
returns jsonb
language plpgsql
security invoker            -- the existing RLS decides who may delete what
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_visible boolean;
  v_count   int;
  v_forgot  int := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;


  if p_entity_type = 'task' then
    select exists (select 1 from public.tasks t where t.id = p_entity_id) into v_visible;
    if not v_visible then
      raise exception 'Item not found' using errcode = 'P0002';
    end if;
    delete from public.tasks t where t.id = p_entity_id;
  elsif p_entity_type = 'file' then
    select exists (select 1 from public.files f where f.id = p_entity_id) into v_visible;
    if not v_visible then
      raise exception 'Item not found' using errcode = 'P0002';
    end if;
    delete from public.files f where f.id = p_entity_id;
  elsif p_entity_type = 'space' then
    select exists (select 1 from public.workspaces w where w.id = p_entity_id) into v_visible;
    if not v_visible then
      raise exception 'Item not found' using errcode = 'P0002';
    end if;
    delete from public.workspaces w where w.id = p_entity_id;
  else
    raise exception 'Unsupported item type' using errcode = '22023';
  end if;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    -- Visible but RLS refused the delete (viewer, not the uploader, not the owner…).
    raise exception 'You do not have permission to delete this item permanently'
      using errcode = '42501';
  end if;

  -- Same transaction: if forgetting fails, the deletion is rolled back too.
  -- Only the caller's own memory is touched; other members' memories are private
  -- and stay as they are (their events have no FK to the deleted row).
  if coalesce(p_forget_memory, false) then
    v_forgot := public.memory_forget_entity(p_entity_type, p_entity_id);
  end if;

  return jsonb_build_object('entity_type', p_entity_type, 'entity_id', p_entity_id, 'deleted', true,
                            'memory_forgotten', coalesce(p_forget_memory, false), 'memory_events_removed', v_forgot);
end;
$$;

revoke all on function public.purge_entity(text, uuid, boolean) from public, anon;
grant execute on function public.purge_entity(text, uuid, boolean) to authenticated;

commit;
