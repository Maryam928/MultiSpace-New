-- Share the visible scheduling algorithm and timeline view with Space members.
begin;

create table if not exists public.workspace_schedule_preferences (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  plan_style text not null default 'balanced'
    check (plan_style in ('balanced', 'priority', 'deadline', 'spread')),
  view_mode text not null default 'week'
    check (view_mode in ('day', 'week')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.workspace_schedule_preferences enable row level security;
revoke all on public.workspace_schedule_preferences from public, anon, authenticated;
grant select, insert, update on public.workspace_schedule_preferences to authenticated;

drop policy if exists workspace_schedule_preferences_select_members on public.workspace_schedule_preferences;
create policy workspace_schedule_preferences_select_members
  on public.workspace_schedule_preferences for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists workspace_schedule_preferences_insert_writers on public.workspace_schedule_preferences;
create policy workspace_schedule_preferences_insert_writers
  on public.workspace_schedule_preferences for insert to authenticated
  with check (
    updated_by = (select auth.uid())
    and public.can_write_space(workspace_id)
  );

drop policy if exists workspace_schedule_preferences_update_writers on public.workspace_schedule_preferences;
create policy workspace_schedule_preferences_update_writers
  on public.workspace_schedule_preferences for update to authenticated
  using (public.can_write_space(workspace_id))
  with check (
    updated_by = (select auth.uid())
    and public.can_write_space(workspace_id)
  );

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'workspace_schedule_preferences'
     ) then
    alter publication supabase_realtime add table public.workspace_schedule_preferences;
  end if;
end;
$$;

commit;
