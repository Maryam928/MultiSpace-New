-- Self-service account deletion (Settings › Privacy & data › Delete account).
--
-- The app first removes the person's stored files through the Storage API (Supabase
-- does not allow deleting storage objects with SQL), then calls this function.
-- Deleting the auth user cascades to every row that belongs to it: profile, Spaces
-- they own (with everything inside), memberships, tasks, notes, focus sessions,
-- journeys, chat, MIA memory, connected apps... Columns declared
-- `on delete set null` keep the row and drop the link.
--
-- p_check_only = true only confirms the function exists and the caller is signed in,
-- so the app can check BEFORE it starts removing files.

-- The suspension freeze (20261231150000) blocks changes inside a suspended Space.
-- Deleting an account must still be able to remove that person's rows there, so
-- both guards step aside while `ms.account_deletion` is 'on'. Only
-- delete_my_account() sets it, for its own transaction (set_config(..., true));
-- the API cannot set it. The bodies are otherwise unchanged.
create or replace function public.guard_suspended_space()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new uuid;
  v_old uuid;
begin
  if coalesce(current_setting('ms.account_deletion', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    v_new := nullif(to_jsonb(new) ->> 'workspace_id', '')::uuid;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := nullif(to_jsonb(old) ->> 'workspace_id', '')::uuid;
  end if;

  if (v_new is not null and public.is_space_frozen(v_new))
     or (v_old is not null and v_old is distinct from v_new and public.is_space_frozen(v_old)) then
    raise exception 'space_suspended'
      using errcode = '42501',
            hint = 'This Space is suspended. Resume it to make changes.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.guard_suspended_code_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
begin
  if coalesce(current_setting('ms.account_deletion', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if exists (
    select 1 from public.code_projects p
    where p.id = v_project and public.is_space_frozen(p.workspace_id)
  ) then
    raise exception 'space_suspended'
      using errcode = '42501',
            hint = 'This Space is suspended. Resume it to make changes.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_suspended_space() from public, anon, authenticated;
revoke all on function public.guard_suspended_code_version() from public, anon, authenticated;

create or replace function public.delete_my_account(p_check_only boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
begin
  if v_uid is null then
    raise exception 'You need to be signed in to delete your account' using errcode = '42501';
  end if;

  if p_check_only then
    return true;
  end if;

  -- From here on, run as a system action (auth.uid() = null) for the rest of this
  -- transaction. Guard triggers and activity logs written during the cascade would
  -- otherwise act "as" a user that is being deleted (e.g. a log row referencing it,
  -- or "only the assignee can update their own progress").
  perform pg_catalog.set_config('request.jwt.claims', '', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
  -- Let the suspension freeze guards step aside for this transaction only.
  perform pg_catalog.set_config('ms.account_deletion', 'on', true);

  -- Remove file rows first, while the account still exists: deleting a files row
  -- enqueues a storage_cleanup_jobs row whose object_owner references the uploader,
  -- and that insert would fail during the auth.users cascade.
  -- (Own files everywhere, plus every file in Spaces this person owns.)
  delete from public.files f
  where f.user_id = v_uid
     or f.workspace_id in (select w.id from public.workspaces w where w.user_id = v_uid);

  -- Same for task assignments: removing one logs an event about the assignee.
  delete from public.task_assignees ta where ta.user_id = v_uid;

  -- Delete the Spaces this person owns explicitly, before the account. Otherwise
  -- one statement both deletes a Space's member rows (workspace cascade) and sets
  -- their invited_by to null (auth.users "on delete set null"); depending on the
  -- order Postgres runs those actions, the update can hit a member row whose Space
  -- is already gone and fail with workspace_members_workspace_id_fkey.
  delete from public.workspaces w where w.user_id = v_uid;

  -- Only ever the caller's own account (captured above, before the reset).
  delete from auth.users where id = v_uid;

  -- The app removed the stored objects before calling this function, so cleanup
  -- jobs whose object no longer exists have nothing left to do.
  delete from public.storage_cleanup_jobs j
  where not exists (
    select 1 from storage.objects o
    where o.bucket_id = j.bucket_id and o.name = j.object_path
  )
  and j.status <> 'done'
  and (j.object_owner is null or j.requested_by is null);

  -- Back to normal for anything else that runs in this transaction.
  perform pg_catalog.set_config('ms.account_deletion', '', true);
  perform pg_catalog.set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform pg_catalog.set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);

  return true;
end;
$$;

revoke all on function public.delete_my_account(boolean) from public;
revoke all on function public.delete_my_account(boolean) from anon;
grant execute on function public.delete_my_account(boolean) to authenticated;

comment on function public.delete_my_account(boolean) is
  'Deletes the signed-in user''s own account and (by cascade) all of their data. p_check_only=true is a no-op availability check.';
