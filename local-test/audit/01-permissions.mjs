import { admin, anon, user, space, member, task, must, check, res, e, sql, summary } from './lib.mjs';
const [O, E, V, X] = await Promise.all([user('own'), user('edi'), user('vie'), user('out')]);
const ws = await space(O, 'Audit Shared'); const priv = await space(O, 'Audit Private'); const ews = await space(E, 'Audit Editor');
await member(ws, E, 'editor'); await member(ws, V, 'viewer', { tasks: true, files: true, notes: true, smart_scheduling: true, connected_apps: true, code_vault: true });
const t1 = await task(O, ws, 'Shared task'); const tp = await task(O, priv, 'Private task');
const n = (r) => r.data?.length ?? 0;
for (const tb of ['workspaces', 'tasks', 'files', 'file_folders', 'space_notes', 'workspace_members', 'task_assignees', 'important_events', 'journeys', 'focus_sessions', 'messages', 'conversations', 'profiles', 'connected_accounts', 'app_notifications', 'mia_conversations', 'memory_events', 'planning_availability'])
  await check(`P-ANON-${tb}`, `anonymous reads nothing from ${tb}`, async () => { const r = await anon().from(tb).select('*').limit(5); return res(!n(r), e(r)); });
for (const tb of ['tasks', 'files', 'space_notes', 'task_assignees', 'workspace_item_visibility', 'connected_apps'])
  await check(`P-OUT-${tb}`, `outsider reads nothing of the shared Space (${tb})`, async () => { const r = await X.c.from(tb).select('*').eq('workspace_id', ws.id); return res(!n(r), e(r)); });
await check('P-01', 'Viewer: insert/update/delete task refused', async () => {
  const a = await V.c.from('tasks').insert({ user_id: V.id, workspace_id: ws.id, title: 'x', estimated_minutes: 5 }).select();
  const b = await V.c.from('tasks').update({ title: 'hacked' }).eq('id', t1.id).select(); const c = await V.c.from('tasks').delete().eq('id', t1.id).select();
  return res(!n(a) && !n(b) && !n(c), [a, b, c].map(e).join(' | ')); });
await check('P-02', 'Viewer: cannot add notes/files/folders/apps/dependencies', async () => {
  const rs = await Promise.all([V.c.from('space_notes').insert({ workspace_id: ws.id, created_by: V.id, title: 'x', content: '' }).select(), V.c.from('file_folders').insert({ workspace_id: ws.id, user_id: V.id, name: 'x' }).select(), V.c.from('connected_apps').insert({ workspace_id: ws.id, user_id: V.id, app_name: 'x', app_url: 'https://x.test' }).select()]);
  return res(rs.every((r) => r.error), rs.map(e).join(' | ')); });
await check('P-03', 'Viewer (read-only): cannot put an Important Event on the shared Space schedule', async () => {
  const r = await V.c.from('important_events').insert({ user_id: V.id, workspace_id: ws.id, title: 'Viewer event', starts_at: new Date(Date.now() + 864e5).toISOString(), duration_minutes: 60 }).select();
  const seen = await O.c.from('important_events').select('id,title').eq('workspace_id', ws.id);
  return res(r.error, `insert: ${e(r)}; Owner sees ${n(seen)} event(s) in the Space: ${JSON.stringify(seen.data?.map((x) => x.title))}`); });
await check('P-04', 'Editor creates, edits a shared task; Owner sees it', async () => {
  const t = await task(E, ws, 'By editor'); const u = await E.c.from('tasks').update({ title: 'By editor 2' }).eq('id', t.id).select(); const s = await O.c.from('tasks').select('title').eq('id', t.id);
  return res(s.data?.[0]?.title === 'By editor 2', e(u)); });
await check('P-05', 'Member cannot raise own role or view permissions', async () => {
  const a = await V.c.from('workspace_members').update({ role: 'editor' }).eq('workspace_id', ws.id).eq('user_id', V.id).select(); const b = await V.c.rpc('update_space_member_access', { p_workspace_id: ws.id, p_user_id: V.id, p_role: 'editor', p_view_permissions: null });
  const c = await X.c.from('workspace_members').insert({ workspace_id: ws.id, user_id: X.id, role: 'editor' }).select();
  return res(!n(a) && b.error && c.error, [a, b, c].map(e).join(' | ')); });
await check('P-06', 'Editor cannot take ownership, archive, rename or delete the Space', async () => {
  const a = await E.c.from('workspaces').update({ user_id: E.id }).eq('id', ws.id).select(); const b = await E.c.from('workspaces').update({ name: 'Z' }).eq('id', ws.id).select(); const c = await E.c.from('workspaces').delete().eq('id', ws.id).select();
  return res(!n(a) && !n(b) && !n(c), [a, b, c].map(e).join(' | ')); });
// Hidden items
const th = await task(O, ws, 'Secret trashed task');
must(await O.c.rpc('set_owner_shared_item_visibility', { p_entity_type: 'task', p_entity_id: th.id, p_is_hidden: true }));
await check('P-07', 'A shared task the Owner moved to Trash is not readable by a Viewer', async () => { const r = await V.c.from('tasks').select('id,title').eq('id', th.id); return res(!n(r), e(r)); });
await check('P-08', 'Viewer cannot bypass that by adding their own "hidden" row', async () => {
  const ids = await V.c.from('workspace_item_visibility').select('task_id').eq('workspace_id', ws.id).eq('is_hidden', true);
  const h = await V.c.from('user_hidden_items').insert({ user_id: V.id, entity_type: 'task', entity_id: ids.data?.[0]?.task_id ?? th.id, workspace_id: ws.id }).select();
  const r = await V.c.from('tasks').select('title').eq('id', th.id);
  return res(!n(r), `ids readable=${n(ids)}; insert=${e(h)} label=${h.data?.[0]?.label}; Viewer now reads: ${JSON.stringify(r.data)}`); });
const V2 = await user('v2'); await member(ws, V2, 'viewer', { tasks: false, files: false, notes: true, smart_scheduling: false, connected_apps: false, code_vault: false });
await check('P-09', 'Viewer without "tasks" access learns nothing about a task, even from a known id', async () => {
  const r = await V2.c.from('tasks').select('title').eq('id', t1.id); const h = await V2.c.from('user_hidden_items').insert({ user_id: V2.id, entity_type: 'task', entity_id: t1.id, workspace_id: ws.id }).select();
  return res(!n(r) && !h.data?.[0]?.label, `direct read=${n(r)}; hidden row label returned="${h.data?.[0]?.label ?? ''}" ${e(h)}`); });
await check('P-10', 'Viewer areas respected (tasks/files off, notes on)', async () => {
  must(await O.c.from('space_notes').insert({ workspace_id: ws.id, created_by: O.id, title: 'N', content: 'c' }).select());
  const a = await V2.c.from('tasks').select('id').eq('workspace_id', ws.id); const b = await V2.c.from('space_notes').select('id').eq('workspace_id', ws.id); const c = await V2.c.from('important_events').select('id').eq('workspace_id', ws.id); const d = await V2.c.from('task_assignees').select('id').eq('workspace_id', ws.id);
  return res(!n(a) && n(b) === 1 && !n(c) && !n(d), `tasks=${n(a)} notes=${n(b)} events=${n(c)} assignees=${n(d)}`); });
await check('P-11', 'Editor permanently deletes an item created by the Owner (bypassing Trash)', async () => {
  const t = await task(O, ws, 'Owner work'); const r = await E.c.rpc('purge_entity', { p_entity_type: 'task', p_entity_id: t.id }); const left = must(await admin.from('tasks').select('id').eq('id', t.id));
  return res(left.length === 1, `purge by Editor: ${e(r)}; rows left=${left.length}`); });
// Trash shared restore
await check('P-12', 'Editor trashes, Owner restores → visible again for everyone', async () => {
  const t = await task(O, ws, 'Trash round trip'); must(await E.c.rpc('set_owner_shared_item_visibility', { p_entity_type: 'task', p_entity_id: t.id, p_is_hidden: true }));
  must(await O.c.rpc('set_owner_shared_item_visibility', { p_entity_type: 'task', p_entity_id: t.id, p_is_hidden: false }));
  const left = must(await admin.from('user_hidden_items').select('user_id').eq('entity_id', t.id)); return res(!left.length, `hidden rows still kept after restore: ${left.length} (belongs to ${left[0]?.user_id === E.id ? 'Editor' : 'other'})`); });
// Storage after removal
const path = `${E.id}/${ws.id}/${crypto.randomUUID()}-a.txt`;
must(await E.c.storage.from('space-files').upload(path, new Blob(['v1'], { type: 'text/plain' })));
const f = must(await E.c.from('files').insert({ user_id: E.id, workspace_id: ws.id, file_name: 'a.txt', storage_path: path, file_size: 2, mime_type: 'text/plain' }).select().single());
must(await E.c.from('important_events').insert({ user_id: E.id, workspace_id: ws.id, title: 'Editor event', starts_at: new Date(Date.now() + 9e7).toISOString(), duration_minutes: 30 }).select());
const tA = await task(O, ws, 'Two people'); must(await O.c.rpc('set_task_assignees', { p_task_id: tA.id, p_user_ids: [O.id, E.id] }));
must(await E.c.from('planning_pinned_blocks').insert({ workspace_id: ws.id, task_id: tA.id, starts_at: new Date(Date.now() + 9e7).toISOString(), ends_at: new Date(Date.now() + 9.2e7).toISOString() }));
must(await O.c.rpc('remove_space_member', { p_workspace_id: ws.id, p_user_id: E.id }));
await check('P-13', 'Removed Editor reads nothing of the Space', async () => {
  const c = []; for (const tb of ['tasks', 'files', 'space_notes', 'task_assignees', 'workspace_members', 'workspace_item_visibility']) c.push(`${tb}=${n(await E.c.from(tb).select('*').eq('workspace_id', ws.id))}`); const w = await E.c.from('workspaces').select('id').eq('id', ws.id); c.push(`space=${n(w)}`);
  return res(c.every((x) => x.endsWith('=0')), c.join(' ')); });
await check('P-14', 'Removed Editor cannot open the file they uploaded, replace or delete it', async () => {
  const s = await E.c.storage.from('space-files').createSignedUrl(path, 60); const up = await E.c.storage.from('space-files').update(path, new Blob(['HACK'], { type: 'text/plain' }));
  const d = await E.c.storage.from('space-files').remove([path]); const now = await O.c.storage.from('space-files').download(path); const txt = now.data ? await now.data.text() : null;
  const row = must(await admin.from('files').select('id').eq('id', f.id));
  return res(txt === 'v1', `sign=${s.error ? 'refused' : 'ok'} overwrite=${up.error ? 'refused ' + up.error.message : 'ACCEPTED'} delete returned ${d.data?.length ?? 0}; Owner now reads: ${txt === null ? 'ERROR ' + now.error?.message : txt}; file row still listed=${row.length}`); });
await check('P-15', 'Assignment removed with the member; task remains with the Owner', async () => { const r = must(await admin.from('task_assignees').select('user_id').eq('task_id', tA.id)); return res(r.length === 1 && r[0].user_id === O.id, `assignees=${r.length}`); });
await check('P-16', 'Events of a removed member leave the Space schedule, or stay manageable', async () => {
  const ev = must(await admin.from('important_events').select('id,title').eq('workspace_id', ws.id).eq('user_id', E.id)); const own = await O.c.from('important_events').delete().eq('id', ev[0].id).select(); const eu = await E.c.from('important_events').update({ title: 'renamed' }).eq('id', ev[0].id).select();
  const still = await O.c.from('important_events').select('id').eq('id', ev[0].id);
  return res(!n(still), `still shown to Owner=${n(still)}; Owner delete: ${e(own)}; creator edit: ${e(eu)}`); });
await check('P-17', 'Suspended Space: writes frozen for everyone; resume restores', async () => {
  must(await O.c.rpc('set_space_suspended', { p_workspace_id: priv.id, p_suspended: true })); const a = await O.c.from('tasks').update({ title: 'q' }).eq('id', tp.id).select(); const b = await O.c.from('important_events').insert({ user_id: O.id, workspace_id: priv.id, title: 'q', starts_at: new Date().toISOString() }).select(); const jr = await O.c.from('journeys').insert({ user_id: O.id, workspace_id: priv.id, title: 'J' }).select();
  must(await O.c.rpc('set_space_suspended', { p_workspace_id: priv.id, p_suspended: false })); const c = await O.c.from('tasks').update({ title: 'Private task' }).eq('id', tp.id).select();
  return res(a.error && b.error && !c.error, `task: ${e(a)} | event: ${e(b)} | journey: ${e(jr)} | after resume: ${e(c)}`); });
await check('P-18', 'Non-member cannot use a Space through RPCs', async () => {
  const rs = []; for (const [fn, a] of [['list_space_people', { p_workspace_id: ws.id }], ['share_publish_overview', { p_workspace_id: ws.id }], ['set_space_suspended', { p_workspace_id: ws.id, p_suspended: true }], ['set_space_preference', { p_workspace_id: ws.id, p_is_isolated: true, p_is_suspended: null }], ['set_task_assignees', { p_task_id: t1.id, p_user_ids: [X.id] }], ['remove_space_member', { p_workspace_id: ws.id, p_user_id: V.id }], ['invite_to_workspace', { p_workspace_id: ws.id, p_emails: ['x@multispace.test'], p_role: 'editor', p_view_permissions: null }], ['purge_entity', { p_entity_type: 'task', p_entity_id: t1.id }]]) { const r = await X.c.rpc(fn, a); rs.push([fn, r]); }
  return res(rs.every(([, r]) => r.error), rs.map(([f2, r]) => `${f2}:${r.error ? 'refused' : 'ACCEPTED ' + JSON.stringify(r.data).slice(0, 60)}`).join(' ')); });
await check('P-19', 'Internal SECURITY DEFINER helpers are not callable by users', async () => {
  const r = sql("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and prosecdef and proname in ('task_notify','memory_emit_space_event','auto_trash_completed_tasks','share_create_instance','share_apply_version','task_recompute_from_assignees') and (has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute'))"); return res(r === '0', `callable=${r}`); });
await check('P-20', 'RLS is on for every public table', async () => { const r = sql("select string_agg(relname,',') from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' and not relrowsecurity"); return res(!r, `without RLS: ${r || 'none'}`); });
summary();
