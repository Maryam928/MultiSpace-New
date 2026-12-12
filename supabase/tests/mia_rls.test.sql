-- =============================================================================
-- MIA RLS isolation test. Requires 20261129120000_mia_assistant.sql.
-- All fixtures are rolled back at the end of the test.
-- =============================================================================

begin;
select plan(21);

create temporary table mia_test_ids (
  a uuid, b uuid, m uuid, wa uuid, wb uuid, ca uuid, cm uuid, cb uuid
) on commit drop;
grant select on mia_test_ids to authenticated;
insert into pg_temp.mia_test_ids
values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(),
        gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid());

-- Fixtures (as the migration owner).
insert into auth.users (id, instance_id, aud, role, email)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email
from (
  select a as id, 'mia-a-' || a || '@test.invalid' as email from pg_temp.mia_test_ids
  union all
  select b, 'mia-b-' || b || '@test.invalid' from pg_temp.mia_test_ids
  union all
  select m, 'mia-m-' || m || '@test.invalid' from pg_temp.mia_test_ids
) users;
insert into public.workspaces (id, user_id, name, type)
select wa, a, 'A space', 'study' from pg_temp.mia_test_ids
union all
select wb, b, 'B space', 'work' from pg_temp.mia_test_ids;
insert into public.workspace_members (workspace_id, user_id)
select wa, m from pg_temp.mia_test_ids;
insert into public.mia_conversations (id, user_id, workspace_id, title)
select ca, a, wa, 'A chat' from pg_temp.mia_test_ids
union all
select cm, m, wa, 'M chat' from pg_temp.mia_test_ids;
insert into public.mia_messages (conversation_id, user_id, role, content)
select ca, a, 'user', 'hello from A' from pg_temp.mia_test_ids
union all
select ca, a, 'assistant', 'hi A' from pg_temp.mia_test_ids
union all
select cm, m, 'user', 'hello from M' from pg_temp.mia_test_ids;

-- As A (owner).
select set_config('request.jwt.claims',
  (select json_build_object('sub', a, 'role', 'authenticated')::text from pg_temp.mia_test_ids), true);
set local role authenticated;
select is((select count(*)::int from public.mia_conversations), 1, 'A sees only own conversation');
select is((select count(*)::int from public.mia_messages), 2, 'A sees only own messages');
select throws_ok(
  $$insert into public.mia_messages (conversation_id, user_id, role, content)
    select ca, a, 'assistant', 'forged' from pg_temp.mia_test_ids$$,
  '42501', null, 'A cannot insert messages from the browser'
);
select throws_ok(
  $$insert into public.mia_conversations (user_id, workspace_id)
    select a, wa from pg_temp.mia_test_ids$$,
  '42501', null, 'A cannot insert conversations from the browser'
);
update public.mia_conversations set title = 'Renamed' where id = (select ca from pg_temp.mia_test_ids);
select is(
  (select count(*)::int from public.mia_conversations
   where id = (select ca from pg_temp.mia_test_ids) and title = 'Renamed'),
  1, 'A can rename own conversation'
);
select throws_ok(
  $$update public.mia_conversations set workspace_id = (select wb from pg_temp.mia_test_ids)
    where id = (select ca from pg_temp.mia_test_ids)$$,
  '42501', null, 'A cannot move own conversation to another Space'
);
update public.mia_conversations set title = 'Hacked' where id = (select cm from pg_temp.mia_test_ids);
reset role;
select is(
  (select count(*)::int from public.mia_conversations
   where id = (select cm from pg_temp.mia_test_ids) and title = 'M chat'),
  1, 'A cannot rename M conversation in the same Space'
);
select set_config('request.jwt.claims',
  (select json_build_object('sub', a, 'role', 'authenticated')::text from pg_temp.mia_test_ids), true);
set local role authenticated;
delete from public.mia_conversations where id = (select cm from pg_temp.mia_test_ids);
reset role;
select is(
  (select count(*)::int from public.mia_conversations where id = (select cm from pg_temp.mia_test_ids)),
  1, 'A cannot delete M conversation in the same Space'
);

-- As B (stranger).
select set_config('request.jwt.claims',
  (select json_build_object('sub', b, 'role', 'authenticated')::text from pg_temp.mia_test_ids), true);
set local role authenticated;
select is((select count(*)::int from public.mia_conversations), 0, 'B cannot see conversations');
select is((select count(*)::int from public.mia_messages), 0, 'B cannot see messages');
update public.mia_conversations set title = 'x' where id = (select ca from pg_temp.mia_test_ids);
reset role;
select is(
  (select count(*)::int from public.mia_conversations
   where id = (select ca from pg_temp.mia_test_ids) and title = 'Renamed'),
  1, 'B cannot rename A conversation'
);
select set_config('request.jwt.claims',
  (select json_build_object('sub', b, 'role', 'authenticated')::text from pg_temp.mia_test_ids), true);
set local role authenticated;
delete from public.mia_conversations where id = (select ca from pg_temp.mia_test_ids);
reset role;
select is(
  (select count(*)::int from public.mia_conversations where id = (select ca from pg_temp.mia_test_ids)),
  1, 'B cannot delete A conversation'
);

-- As M (member of A Space).
select set_config('request.jwt.claims',
  (select json_build_object('sub', m, 'role', 'authenticated')::text from pg_temp.mia_test_ids), true);
set local role authenticated;
select is((select count(*)::int from public.mia_conversations), 1, 'M sees only own conversation');
select is((select count(*)::int from public.mia_messages), 1, 'M sees only own message');
reset role;

-- M removed from the Space loses access to own conversation in it.
delete from public.workspace_members
where workspace_id = (select wa from pg_temp.mia_test_ids)
  and user_id = (select m from pg_temp.mia_test_ids);
select set_config('request.jwt.claims',
  (select json_build_object('sub', m, 'role', 'authenticated')::text from pg_temp.mia_test_ids), true);
set local role authenticated;
select is((select count(*)::int from public.mia_conversations), 0, 'removed M cannot see own conversation in Space');
select is((select count(*)::int from public.mia_messages), 0, 'removed M cannot see messages in Space');
reset role;

-- Anonymous.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$select count(*) from public.mia_conversations$$,
  '42501', null, 'anonymous users cannot query conversations');
reset role;

-- Cascades.
delete from public.mia_conversations where id = (select ca from pg_temp.mia_test_ids);
select is(
  (select count(*)::int from public.mia_messages where conversation_id = (select ca from pg_temp.mia_test_ids)),
  0, 'messages cascade when their conversation is deleted'
);
delete from public.workspaces where id = (select wa from pg_temp.mia_test_ids);
select is(
  (select count(*)::int from public.mia_conversations where workspace_id = (select wa from pg_temp.mia_test_ids)),
  0, 'conversations cascade when their Space is deleted'
);

-- Constraints.
insert into public.mia_conversations (id, user_id, workspace_id)
select cb, b, wb from pg_temp.mia_test_ids;
select throws_ok(
  $$insert into public.mia_messages (conversation_id, user_id, role, content)
    select cb, b, 'system', 'x' from pg_temp.mia_test_ids$$,
  '23514', null, 'message role must be user or assistant'
);
select throws_ok(
  $$insert into public.mia_messages (conversation_id, user_id, role, content)
    select cb, b, 'user', '' from pg_temp.mia_test_ids$$,
  '23514', null, 'message content cannot be empty'
);

select * from finish();
rollback;
