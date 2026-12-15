-- =============================================================================
-- Invite suggestions + "invite accepted" notification test.
-- Requires 20261231130000_invite_suggestions_and_accept_notice.sql.
-- Paste into the SQL editor of the DEVELOPMENT project and run.
-- Always ends with an exception, so NOTHING is saved.
-- Success: ERROR: P0001: ALL INVITE SUGGESTION TESTS PASSED (rolled back, nothing saved)
-- =============================================================================
do $$
declare
  owner_u uuid := gen_random_uuid();
  chat_u  uuid := gen_random_uuid();   -- has a direct chat with owner
  mate_u  uuid := gen_random_uuid();   -- member of one of owner's Spaces
  stranger uuid := gen_random_uuid();  -- no relationship
  ws  uuid := gen_random_uuid();
  ws2 uuid := gen_random_uuid();
  res jsonb;
  n int;
  ok boolean;
  inv uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (owner_u,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'is-o-' || owner_u || '@test.invalid'),
    (chat_u,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'is-c-' || chat_u || '@test.invalid'),
    (mate_u,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'is-m-' || mate_u || '@test.invalid'),
    (stranger, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'is-s-' || stranger || '@test.invalid');
  insert into public.workspaces (id, user_id, name, type) values (ws, owner_u, 'Invite test', 'study'), (ws2, owner_u, 'Other', 'work');
  insert into public.workspace_members (workspace_id, user_id, role, invited_by) values (ws2, mate_u, 'viewer', owner_u);
  insert into public.conversations (participant_a, participant_b, created_by) values (owner_u, chat_u, owner_u);

  -- 1. Suggestions: chat partner + Space mate, never the stranger, never an email.
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'is-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.list_invite_suggestions() s where s.id in (chat_u, mate_u);
  if n <> 2 then raise exception 'FAIL S1: chat partner and Space mate expected, got %', n; end if;
  select count(*) into n from public.list_invite_suggestions() s where s.id = stranger or s.id = owner_u;
  if n <> 0 then raise exception 'FAIL S2: stranger or self must not be suggested'; end if;

  -- 2. Inviting a stranger by id is refused.
  ok := false;
  begin perform public.invite_user_to_workspace(ws, stranger, 'viewer', null);
  exception when others then ok := sqlerrm like '%Not allowed%'; end;
  if not ok then raise exception 'FAIL S3: inviting an unknown person must be refused'; end if;

  -- 3. Inviting a known person works and the result has no email.
  res := public.invite_user_to_workspace(ws, chat_u, 'editor', null);
  if res ->> 'status' <> 'invited' then raise exception 'FAIL S4: expected invited, got %', res; end if;
  if res::text like '%@%' then raise exception 'FAIL S5: result must not contain an email'; end if;
  res := public.invite_user_to_workspace(ws, chat_u, 'editor', null);
  if res ->> 'status' <> 'already_pending' then raise exception 'FAIL S6: second invite must be already_pending, got %', res; end if;
  res := public.invite_user_to_workspace(ws, mate_u, 'viewer', null);
  execute 'reset role';

  -- 4. Only the owner can invite (normal rules still apply).
  perform set_config('request.jwt.claims', json_build_object('sub', mate_u, 'role', 'authenticated', 'email', 'is-m-' || mate_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  ok := false;
  begin perform public.invite_user_to_workspace(ws2, owner_u, 'viewer', null);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL S7: a non-owner must not invite into the Space'; end if;
  -- mate declines: no notification for the owner.
  execute 'reset role';
  select id into inv from public.workspace_invites where workspace_id = ws and email = 'is-m-' || mate_u || '@test.invalid';
  execute 'set local role authenticated';
  perform public.respond_to_invite(inv, false);
  execute 'reset role';
  select count(*) into n from public.app_notifications where user_id = owner_u and source_metadata ->> 'kind' = 'invite_accepted';
  if n <> 0 then raise exception 'FAIL S8: declining must not notify'; end if;

  -- 5. chat_u accepts: the owner gets exactly one notification.
  perform set_config('request.jwt.claims', json_build_object('sub', chat_u, 'role', 'authenticated', 'email', 'is-c-' || chat_u || '@test.invalid')::text, true);
  select id into inv from public.workspace_invites where workspace_id = ws and email = 'is-c-' || chat_u || '@test.invalid';
  execute 'set local role authenticated';
  perform public.respond_to_invite(inv, true);
  select count(*) into n from public.app_notifications where source_metadata ->> 'kind' = 'invite_accepted';
  if n <> 0 then raise exception 'FAIL S9: the invitee must not see the inviter''s notification'; end if;
  execute 'reset role';
  select count(*) into n from public.app_notifications
  where user_id = owner_u and source_metadata ->> 'kind' = 'invite_accepted'
    and source_metadata ->> 'space_name' = 'Invite test' and source_metadata ->> 'role' = 'editor';
  if n <> 1 then raise exception 'FAIL S10: owner must get one accepted notification, got %', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', owner_u, 'role', 'authenticated', 'email', 'is-o-' || owner_u || '@test.invalid')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.app_notifications where source_metadata ->> 'kind' = 'invite_accepted';
  if n <> 1 then raise exception 'FAIL S11: owner must be able to read the notification, got %', n; end if;
  execute 'reset role';

  raise exception 'ALL INVITE SUGGESTION TESTS PASSED (rolled back, nothing saved)';
end;
$$;
