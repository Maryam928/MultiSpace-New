-- =====================================================================
-- MultiSpace · Per-user Space preferences: Suspend + Isolate
-- =====================================================================
-- What existed before this migration:
--   * "Suspend Space" was stored ONLY in the browser (localStorage key
--     ms-suspended-spaces). The button is shown to the Space owner, the
--     card text says "You suspended this space", and other members never
--     saw it. So the established scope is PERSONAL (the owner's own
--     workflow), not a global state for every member.
--   * There was no database column for suspension and no isolation.
--
-- This migration keeps that scope and makes it durable:
--   * One row per (user, Space) in public.space_user_preferences holding
--     two independent flags: is_suspended and is_isolated.
--   * Nothing is stored on the shared workspaces row, so one member's
--     setting never changes another member's experience.
--   * Neither flag grants or revokes access: Space RLS is untouched.
--   * Share Only copies are separate Spaces owned by the recipient, so
--     every copy has its own row; publishing never touches this table.
--
-- Writes go through set_space_preference() only:
--   * the caller must be the owner or a member of the Space;
--   * isolation: any owner/member (personal organisation);
--   * suspension: the Space owner only (same rule as the existing button);
--   * a NULL argument leaves that flag unchanged, so changing one flag can
--     never reset the other.
--
-- Safe to run more than once. Nothing existing is altered or deleted.
-- Rollback (only if needed):
--   drop function if exists public.set_space_preference(uuid, boolean, boolean);
--   drop table if exists public.space_user_preferences;
-- =====================================================================

create table if not exists public.space_user_preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  is_isolated boolean not null default false,
  is_suspended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint space_user_preferences_pkey primary key (user_id, workspace_id)
);

create index if not exists space_user_preferences_workspace_idx
  on public.space_user_preferences (workspace_id);

alter table public.space_user_preferences enable row level security;

-- Each person reads only their own rows. No insert/update/delete policies:
-- clients write through the RPC below, which checks Space access.
drop policy if exists space_user_preferences_select_own on public.space_user_preferences;
create policy space_user_preferences_select_own
  on public.space_user_preferences
  for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.space_user_preferences from anon;
revoke all on public.space_user_preferences from authenticated;
grant select on public.space_user_preferences to authenticated;

create or replace function public.set_space_preference(
  p_workspace_id uuid,
  p_is_isolated boolean default null,
  p_is_suspended boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_row public.space_user_preferences%rowtype;
begin
  if v_me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_workspace_id is null or not public.is_space_member(p_workspace_id) then
    raise exception 'space_not_found' using errcode = '42501';
  end if;
  if p_is_suspended is not null and not public.is_space_owner(p_workspace_id) then
    raise exception 'only_owner_can_suspend' using errcode = '42501';
  end if;

  insert into public.space_user_preferences as p (user_id, workspace_id, is_isolated, is_suspended)
  values (v_me, p_workspace_id, coalesce(p_is_isolated, false), coalesce(p_is_suspended, false))
  on conflict (user_id, workspace_id) do update
    set is_isolated = coalesce(p_is_isolated, p.is_isolated),
        is_suspended = coalesce(p_is_suspended, p.is_suspended),
        updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'workspace_id', v_row.workspace_id,
    'is_isolated', v_row.is_isolated,
    'is_suspended', v_row.is_suspended
  );
end;
$$;

revoke all on function public.set_space_preference(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_space_preference(uuid, boolean, boolean) to authenticated;
