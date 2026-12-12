-- =============================================================================
-- Smart planner · Phase 5: task dependencies and pinned (locked) time blocks
-- -----------------------------------------------------------------------------
-- 1. task_dependencies: "task X can only start after task Y is finished".
--    Space-scoped: both tasks must be in the same Space. Members can read them;
--    members who can write in the Space can add/remove them. Cycles are refused.
-- 2. planning_pinned_blocks: a user's own fixed time for a task ("I'll do this
--    Tuesday 10:00–11:00"). Personal: only the owner sees and changes them.
-- Neither table changes tasks, their dates, estimates or time records.
-- If a task moves to another Space, its dependencies and pins are removed.
-- =============================================================================
begin;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Dependencies
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.task_dependencies (
  task_id            uuid not null references public.tasks (id) on delete cascade,
  depends_on_task_id uuid not null references public.tasks (id) on delete cascade,
  workspace_id       uuid not null references public.workspaces (id) on delete cascade,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  primary key (task_id, depends_on_task_id),
  constraint task_dependencies_not_self check (task_id <> depends_on_task_id)
);

create index if not exists task_dependencies_depends_on_idx on public.task_dependencies (depends_on_task_id);
create index if not exists task_dependencies_workspace_idx on public.task_dependencies (workspace_id);

-- Validates a new dependency: same Space for both tasks, no cycle, at most 20 per task.
-- SECURITY DEFINER so the cycle check sees every link in the Space; it reads only.
create or replace function public.task_dependencies_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  new.created_by := (select auth.uid());

  if not exists (select 1 from public.tasks t where t.id = new.task_id and t.workspace_id = new.workspace_id)
     or not exists (select 1 from public.tasks t where t.id = new.depends_on_task_id and t.workspace_id = new.workspace_id) then
    raise exception 'Both tasks must belong to the same space'
      using errcode = '23514';
  end if;

  select count(*) into v_count from public.task_dependencies d where d.task_id = new.task_id;
  if v_count >= 20 then
    raise exception 'A task can depend on at most 20 tasks'
      using errcode = '23514';
  end if;

  -- Would new.task_id become reachable from itself? Walk what depends_on_task_id waits for.
  if exists (
    with recursive chain (id, depth) as (
      select new.depends_on_task_id, 1
      union
      select d.depends_on_task_id, c.depth + 1
      from public.task_dependencies d
      join chain c on d.task_id = c.id
      where c.depth < 200
    )
    select 1 from chain where id = new.task_id
  ) then
    raise exception 'This dependency would create a loop'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.task_dependencies_before_insert() from public, anon, authenticated;

drop trigger if exists task_dependencies_validate on public.task_dependencies;
create trigger task_dependencies_validate
  before insert on public.task_dependencies
  for each row execute function public.task_dependencies_before_insert();

alter table public.task_dependencies enable row level security;

drop policy if exists "task_dependencies_select_member" on public.task_dependencies;
create policy "task_dependencies_select_member"
  on public.task_dependencies for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists "task_dependencies_insert_writer" on public.task_dependencies;
create policy "task_dependencies_insert_writer"
  on public.task_dependencies for insert to authenticated
  with check (public.can_write_space(workspace_id));

drop policy if exists "task_dependencies_delete_writer" on public.task_dependencies;
create policy "task_dependencies_delete_writer"
  on public.task_dependencies for delete to authenticated
  using (public.can_write_space(workspace_id));

revoke all on public.task_dependencies from public, anon, authenticated;
grant select, delete on public.task_dependencies to authenticated;
grant insert (task_id, depends_on_task_id, workspace_id) on public.task_dependencies to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Pinned blocks (personal)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.planning_pinned_blocks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id      uuid not null references public.tasks (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  created_at   timestamptz not null default now(),
  constraint planning_pinned_blocks_range_chk
    check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours'),
  constraint planning_pinned_blocks_unique unique (user_id, task_id, starts_at)
);

create index if not exists planning_pinned_blocks_user_idx on public.planning_pinned_blocks (user_id, starts_at);
create index if not exists planning_pinned_blocks_task_idx on public.planning_pinned_blocks (task_id);

-- The task must be in the given Space; at most 500 upcoming pins per user.
create or replace function public.planning_pinned_blocks_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not exists (select 1 from public.tasks t where t.id = new.task_id and t.workspace_id = new.workspace_id) then
    raise exception 'The task does not belong to this space'
      using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    select count(*) into v_count
    from public.planning_pinned_blocks p
    where p.user_id = new.user_id and p.ends_at > now();
    if v_count >= 500 then
      raise exception 'Too many pinned blocks'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.planning_pinned_blocks_before_write() from public, anon, authenticated;

drop trigger if exists planning_pinned_blocks_validate on public.planning_pinned_blocks;
create trigger planning_pinned_blocks_validate
  before insert or update on public.planning_pinned_blocks
  for each row execute function public.planning_pinned_blocks_before_write();

alter table public.planning_pinned_blocks enable row level security;

drop policy if exists "planning_pinned_blocks_select_own" on public.planning_pinned_blocks;
create policy "planning_pinned_blocks_select_own"
  on public.planning_pinned_blocks for select to authenticated
  using ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "planning_pinned_blocks_insert_own" on public.planning_pinned_blocks;
create policy "planning_pinned_blocks_insert_own"
  on public.planning_pinned_blocks for insert to authenticated
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "planning_pinned_blocks_update_own" on public.planning_pinned_blocks;
create policy "planning_pinned_blocks_update_own"
  on public.planning_pinned_blocks for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.is_space_member(workspace_id));

drop policy if exists "planning_pinned_blocks_delete_own" on public.planning_pinned_blocks;
create policy "planning_pinned_blocks_delete_own"
  on public.planning_pinned_blocks for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.planning_pinned_blocks from public, anon, authenticated;
grant select, delete on public.planning_pinned_blocks to authenticated;
grant insert (task_id, workspace_id, starts_at, ends_at) on public.planning_pinned_blocks to authenticated;
grant update (starts_at, ends_at) on public.planning_pinned_blocks to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. A task moved to another Space: drop links that no longer match.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.tasks_after_space_change_planning()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.task_dependencies d
  where (d.task_id = new.id or d.depends_on_task_id = new.id)
    and d.workspace_id <> new.workspace_id;
  delete from public.planning_pinned_blocks p
  where p.task_id = new.id and p.workspace_id <> new.workspace_id;
  return null;
end;
$$;

revoke all on function public.tasks_after_space_change_planning() from public, anon, authenticated;

drop trigger if exists tasks_space_change_planning on public.tasks;
create trigger tasks_space_change_planning
  after update of workspace_id on public.tasks
  for each row
  when (old.workspace_id is distinct from new.workspace_id)
  execute function public.tasks_after_space_change_planning();

commit;
