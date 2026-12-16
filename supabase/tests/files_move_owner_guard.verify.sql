-- =============================================================================
-- MultiSpace · SEC-01 post-migration check (READ ONLY: SELECT on catalogs only)
-- Shows whether 20261231190000_files_move_owner_guard.sql is really active and
-- that the file/storage policies around it are the expected ones.
--   Supabase Dashboard (DEV) -> SQL Editor -> paste -> Run.
-- Every row should have ok = true. Changes nothing.
-- =============================================================================
with fn as (
  select p.oid, p.prosrc, p.prosecdef, p.proconfig
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'files_validate_storage_path'
),
trg as (
  select t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid) as def
  from pg_catalog.pg_trigger t
  where t.tgrelid = 'public.files'::regclass
    and t.tgname = 'trg_files_validate_storage_path'
    and not t.tgisinternal
),
pol as (
  select policyname, cmd, qual, with_check
  from pg_catalog.pg_policies
  where schemaname = 'public' and tablename = 'files'
)
select '1 function has the uploader guard' as check_name,
       coalesce(bool_and(prosrc like '%The uploader of a file cannot be changed%'), false) as ok,
       null::text as detail
from fn
union all
select '2 function has the move guard',
       coalesce(bool_and(prosrc like '%Only the person who uploaded a file can move it%'), false), null
from fn
union all
select '3 old unconditional move exit is gone',
       coalesce(bool_and(prosrc not like '%Moving an existing own file between Spaces keeps its path%'), false), null
from fn
union all
select '4 function is SECURITY INVOKER with search_path set',
       coalesce(bool_and(not prosecdef and array_to_string(proconfig, ',') like '%search_path=%'), false),
       (select array_to_string(proconfig, ',') from fn)
from fn
union all
select '5 clients cannot execute the trigger function',
       not pg_catalog.has_function_privilege('authenticated', (select oid from fn), 'execute')
       and not pg_catalog.has_function_privilege('anon', (select oid from fn), 'execute'),
       null
union all
select '6 trigger exists, is enabled, and watches user_id',
       coalesce(bool_and(tgenabled = 'O' and def like '%BEFORE INSERT OR UPDATE OF storage_path, workspace_id, user_id%'), false),
       (select def from trg)
from trg
union all
select '7 exactly one validate trigger on files',
       (select count(*) from trg) = 1, (select count(*)::text from trg)
union all
select '8 RLS enabled on public.files',
       (select relrowsecurity from pg_catalog.pg_class where oid = 'public.files'::regclass), null
union all
select '9 files_update_member unchanged (can_write_space both sides)',
       coalesce(bool_and(cmd = 'UPDATE' and qual like '%can_write_space(workspace_id)%'
                         and with_check like '%can_write_space(workspace_id)%'), false),
       (select qual || ' | ' || with_check from pol where policyname = 'files_update_member')
from pol where policyname = 'files_update_member'
union all
select '10 storage read policy for shared files still present',
       exists (select 1 from pg_catalog.pg_policies
               where schemaname = 'storage' and tablename = 'objects'
                 and policyname = 'Members can read shared space files'),
       null
union all
select '11 files policies (for the report)', true,
       (select string_agg(policyname || ':' || cmd, ', ' order by policyname) from pol)
order by 1;
