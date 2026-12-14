-- MultiSpace: move completed tasks to the Space owner's Trash after 30 days.
-- This hides tasks for every Space member but keeps them restorable from Trash.

begin;

create schema if not exists private;

create table if not exists private.completed_task_retention (
  task_id uuid primary key references public.tasks(id) on delete cascade,
  trash_at timestamptz not null
);
alter table private.completed_task_retention enable row level security;
revoke all on table private.completed_task_retention from public, anon, authenticated;

create index if not exists idx_completed_task_retention_due
  on private.completed_task_retention (trash_at);

-- Preserve the completion date independently from Trash state. Restoring a task
-- starts a fresh 30-day visibility period without rewriting completed_at.
insert into private.completed_task_retention (task_id, trash_at)
select t.id,
       coalesce(t.completed_at, pg_catalog.now()) + interval '30 days'
from public.tasks t
join public.workspaces w on w.id = t.workspace_id and not w.is_archived
left join public.workspace_item_visibility v on v.task_id = t.id and v.workspace_id = t.workspace_id
where t.status = 'done'
  and not coalesce(v.is_hidden, false)
on conflict (task_id) do nothing;

create or replace function public.sync_completed_task_retention()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'done' then
      insert into private.completed_task_retention (task_id, trash_at)
      values (new.id, coalesce(new.completed_at, pg_catalog.now()) + interval '30 days')
      on conflict (task_id) do update set trash_at = excluded.trash_at;
    end if;
  elsif new.status = 'done' then
    if old.status is distinct from 'done' or old.completed_at is distinct from new.completed_at then
      insert into private.completed_task_retention (task_id, trash_at)
      values (new.id, coalesce(new.completed_at, pg_catalog.now()) + interval '30 days')
      on conflict (task_id) do update set trash_at = excluded.trash_at;
    end if;
  else
    delete from private.completed_task_retention where task_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_completed_task_retention() from public, anon, authenticated;

drop trigger if exists trg_tasks_completed_retention on public.tasks;
create trigger trg_tasks_completed_retention
  after insert or update of status, completed_at on public.tasks
  for each row execute function public.sync_completed_task_retention();

create or replace function public.reset_completed_task_retention_on_restore()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.task_id is null then
    return new;
  end if;

  if new.is_hidden then
    delete from private.completed_task_retention where task_id = new.task_id;
  elsif tg_op = 'UPDATE' then
    if old.is_hidden then
      insert into private.completed_task_retention (task_id, trash_at)
      select t.id, pg_catalog.now() + interval '30 days'
      from public.tasks t
      where t.id = new.task_id and t.status = 'done'
      on conflict (task_id) do update set trash_at = excluded.trash_at;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.reset_completed_task_retention_on_restore() from public, anon, authenticated;

drop trigger if exists trg_workspace_item_visibility_task_retention on public.workspace_item_visibility;
create trigger trg_workspace_item_visibility_task_retention
  after insert or update of is_hidden on public.workspace_item_visibility
  for each row execute function public.reset_completed_task_retention_on_restore();

create or replace function public.auto_trash_completed_tasks()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  moved_count integer := 0;
begin
  -- The owner is the Trash owner for a shared Space. The table trigger stores
  -- only the task title snapshot; the task itself remains in place for restore.
  insert into public.user_hidden_items (user_id, entity_type, entity_id, workspace_id)
  select w.user_id, 'task', t.id, t.workspace_id
  from private.completed_task_retention r
  join public.tasks t on t.id = r.task_id and t.status = 'done'
  join public.workspaces w on w.id = t.workspace_id and not w.is_archived
  where r.trash_at <= pg_catalog.now()
  on conflict (user_id, entity_type, entity_id) do nothing;
  get diagnostics moved_count = row_count;

  insert into public.workspace_item_visibility (workspace_id, task_id, is_hidden)
  select t.workspace_id, t.id, true
  from private.completed_task_retention r
  join public.tasks t on t.id = r.task_id and t.status = 'done'
  join public.workspaces w on w.id = t.workspace_id and not w.is_archived
  where r.trash_at <= pg_catalog.now()
  on conflict (task_id) do update
    set is_hidden = true, updated_at = pg_catalog.now();

  return moved_count;
end;
$$;

revoke all on function public.auto_trash_completed_tasks() from public, anon, authenticated;

-- Supabase's pg_cron runs this server-side hourly, even if no one has the app open.
create extension if not exists pg_cron with schema pg_catalog;

do $$
declare
  existing_job record;
begin
  for existing_job in select jobid from cron.job where jobname = 'multispace-auto-trash-completed-tasks' loop
    perform cron.unschedule(existing_job.jobid);
  end loop;

  perform cron.schedule(
    'multispace-auto-trash-completed-tasks',
    '0 * * * *',
    'select public.auto_trash_completed_tasks();'
  );
end;
$$;

commit;
