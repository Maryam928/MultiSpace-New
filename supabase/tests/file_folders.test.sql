-- =============================================================================
-- Folder isolation & integrity test. Requires 20261129150000_file_folders.sql.
-- Fixtures are rolled back at the end of the test.
-- =============================================================================

begin;
select plan(17);

create temporary table file_folder_test_ids (
  a uuid, b uuid, m uuid, wa uuid, wb uuid,
  fa uuid, fsub uuid, fb uuid, fm uuid, file_a uuid
) on commit drop;
grant select on file_folder_test_ids to authenticated;
insert into pg_temp.file_folder_test_ids
values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
        gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid());

insert into auth.users (id, instance_id, aud, role, email)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email
from (
  select a as id, 'ff-a-' || a || '@test.invalid' as email from pg_temp.file_folder_test_ids
  union all
  select b, 'ff-b-' || b || '@test.invalid' from pg_temp.file_folder_test_ids
  union all
  select m, 'ff-m-' || m || '@test.invalid' from pg_temp.file_folder_test_ids
) users;

insert into public.workspaces (id, user_id, name, type)
select wa, a, 'A space', 'study' from pg_temp.file_folder_test_ids
union all
select wb, b, 'B space', 'work' from pg_temp.file_folder_test_ids;
insert into public.workspace_members (workspace_id, user_id, role)
select wa, m, 'editor' from pg_temp.file_folder_test_ids;
insert into public.file_folders (id, workspace_id, user_id, name)
select fa, wa, a, 'Lectures' from pg_temp.file_folder_test_ids
union all
select fb, wb, b, 'B docs' from pg_temp.file_folder_test_ids;
insert into public.file_folders (id, workspace_id, user_id, parent_id, name)
select fsub, wa, a, fa, 'Week 1' from pg_temp.file_folder_test_ids;
insert into public.files (id, workspace_id, user_id, file_name, storage_path, folder_id)
select file_a, wa, a, 'notes.pdf', a || '/' || wa || '/notes.pdf', fsub
from pg_temp.file_folder_test_ids;

-- Integrity checks.
select throws_ok(
  $$update public.files set folder_id = (select fb from pg_temp.file_folder_test_ids)
    where id = (select file_a from pg_temp.file_folder_test_ids)$$,
  '23514', null, 'file cannot be moved into a folder of another Space'
);
select throws_ok(
  $$update public.file_folders set parent_id = (select fsub from pg_temp.file_folder_test_ids)
    where id = (select fa from pg_temp.file_folder_test_ids)$$,
  '23514', null, 'folder cannot be moved inside its own child'
);
select throws_ok(
  $$insert into public.file_folders (workspace_id, user_id, parent_id, name)
    select wb, b, fa, 'cross' from pg_temp.file_folder_test_ids$$,
  '23514', null, 'sub-folder cannot be created under another Space folder'
);
select throws_ok(
  $$insert into public.file_folders (workspace_id, user_id, name)
    select wa, a, '  lectures ' from pg_temp.file_folder_test_ids$$,
  '23505', null, 'sibling folder names are unique ignoring case and whitespace'
);

-- Stranger B.
select set_config('request.jwt.claims',
  (select json_build_object('sub', b, 'role', 'authenticated')::text from pg_temp.file_folder_test_ids), true);
set local role authenticated;
select is(
  (select count(*)::int from public.file_folders where workspace_id = (select wa from pg_temp.file_folder_test_ids)),
  0, 'Stranger B cannot see A folders'
);
select throws_ok(
  $$insert into public.file_folders (workspace_id, user_id, name)
    select wa, b, 'intruder' from pg_temp.file_folder_test_ids$$,
  '42501', null, 'Stranger B cannot create a folder in A Space'
);
update public.file_folders set name = 'hacked' where id = (select fa from pg_temp.file_folder_test_ids);
reset role;
select set_config('request.jwt.claims',
  (select json_build_object('sub', a, 'role', 'authenticated')::text from pg_temp.file_folder_test_ids), true);
set local role authenticated;
select is(
  (select count(*)::int from public.file_folders
   where id = (select fa from pg_temp.file_folder_test_ids) and name = 'Lectures'),
  1, 'Stranger B cannot rename A folder'
);
reset role;
select set_config('request.jwt.claims',
  (select json_build_object('sub', b, 'role', 'authenticated')::text from pg_temp.file_folder_test_ids), true);
set local role authenticated;
delete from public.file_folders where id = (select fa from pg_temp.file_folder_test_ids);
reset role;
select set_config('request.jwt.claims',
  (select json_build_object('sub', a, 'role', 'authenticated')::text from pg_temp.file_folder_test_ids), true);
set local role authenticated;
select is(
  (select count(*)::int from public.file_folders where id = (select fa from pg_temp.file_folder_test_ids)),
  1, 'Stranger B cannot delete A folder'
);
reset role;

-- Member M (editor).
select set_config('request.jwt.claims',
  (select json_build_object('sub', m, 'role', 'authenticated')::text from pg_temp.file_folder_test_ids), true);
set local role authenticated;
select is(
  (select count(*)::int from public.file_folders where workspace_id = (select wa from pg_temp.file_folder_test_ids)),
  2, 'Member M sees both existing A folders'
);
insert into public.file_folders (id, workspace_id, user_id, name)
select fm, wa, m, 'Shared by M' from pg_temp.file_folder_test_ids;
select is(
  (select count(*)::int from public.file_folders where id = (select fm from pg_temp.file_folder_test_ids)),
  1, 'Member M can create and read own folder'
);
update public.file_folders set name = 'mine now' where id = (select fa from pg_temp.file_folder_test_ids);
select is(
  (select count(*)::int from public.file_folders
   where id = (select fa from pg_temp.file_folder_test_ids) and name = 'mine now'),
  1, 'Editor M can rename A folder: the content of a Space is shared (20261225130000)'
);
update public.file_folders set name = 'Lectures' where id = (select fa from pg_temp.file_folder_test_ids);
update public.file_folders set name = 'Renamed by M' where id = (select fm from pg_temp.file_folder_test_ids);
select is(
  (select count(*)::int from public.file_folders
   where id = (select fm from pg_temp.file_folder_test_ids) and name = 'Renamed by M'),
  1, 'Member M can rename own folder'
);
reset role;

-- Owner A.
select set_config('request.jwt.claims',
  (select json_build_object('sub', a, 'role', 'authenticated')::text from pg_temp.file_folder_test_ids), true);
set local role authenticated;
update public.file_folders set name = 'Owner tidied' where id = (select fm from pg_temp.file_folder_test_ids);
select is(
  (select count(*)::int from public.file_folders
   where id = (select fm from pg_temp.file_folder_test_ids) and name = 'Owner tidied'),
  1, 'Owner A can rename a member folder'
);
update public.files set folder_id = (select fa from pg_temp.file_folder_test_ids)
where id = (select file_a from pg_temp.file_folder_test_ids);
select is(
  (select count(*)::int from public.files
   where id = (select file_a from pg_temp.file_folder_test_ids)
     and folder_id = (select fa from pg_temp.file_folder_test_ids)),
  1, 'Owner A can move own file between folders'
);
-- Deleting a folder keeps its files (moved to the main files) and removes sub-folders.
update public.files set folder_id = (select fsub from pg_temp.file_folder_test_ids)
where id = (select file_a from pg_temp.file_folder_test_ids);
delete from public.file_folders where id = (select fa from pg_temp.file_folder_test_ids);
select is(
  (select count(*)::int from public.files
   where id = (select file_a from pg_temp.file_folder_test_ids) and folder_id is null),
  1, 'deleting a folder moves its file back to the main files'
);
select is(
  (select count(*)::int from public.file_folders where id = (select fsub from pg_temp.file_folder_test_ids)),
  0, 'deleting a folder removes its sub-folders'
);
reset role;

-- Anonymous.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$select count(*) from public.file_folders$$,
  '42501', null, 'Anonymous users cannot query folders');
reset role;

select * from finish();
rollback;
