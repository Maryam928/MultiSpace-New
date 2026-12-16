// PERM / SEC / SHARE / INV / CHAT: authorization through the REAL local database
// (RLS policies, triggers and RPCs from supabase/migrations), signed in as each
// fictional user with the publishable key, exactly like the browser app.
// Ground truth is read with the LOCAL service key only.
import { test, expect, asUser, adminClient, ids, kind } from './helpers.mjs';

const API = 'real local Postgres + RLS + triggers (supabase-js as the user)';
let F;
let admin;
test.beforeAll(() => { F = ids(); admin = adminClient(); });

async function taskRow(id) {
  const { data } = await admin.from('tasks').select('id, workspace_id, status, user_id').eq('id', id).single();
  return data;
}

test('PERM-01 (negative) a Viewer cannot create a task in the shared Space', async ({}, testInfo) => {
  kind(testInfo, API);
  const viewer = await asUser('viewer');
  const res = await viewer.from('tasks').insert({ user_id: F.uid.viewer, workspace_id: F.ws.labShared, title: 'Viewer should not write' }).select('id');
  testInfo.annotations.push({ type: 'evidence', description: `error=${res.error?.code || 'none'} rows=${res.data?.length ?? 0}` });
  expect(res.error, 'insert must be refused').not.toBeNull();
});

test('PERM-02 an Editor can create, and the Owner then sees, a task in the shared Space', async ({}, testInfo) => {
  kind(testInfo, API);
  const editor = await asUser('editor');
  const res = await editor.from('tasks').insert({ user_id: F.uid.editor, workspace_id: F.ws.labShared, title: 'Editor created task' }).select('id').single();
  expect(res.error).toBeNull();
  const owner = await asUser('owner');
  const seen = await owner.from('tasks').select('id').eq('id', res.data.id);
  expect(seen.data).toHaveLength(1);
  await admin.from('tasks').delete().eq('id', res.data.id);
});

test('PERM-03 (negative) a Viewer cannot change the Owner\'s task', async ({}, testInfo) => {
  kind(testInfo, API);
  const viewer = await asUser('viewer');
  const before = await taskRow(F.task.t3);
  const res = await viewer.from('tasks').update({ title: 'hacked by viewer' }).eq('id', F.task.t3).select('id');
  const after = await taskRow(F.task.t3);
  testInfo.annotations.push({ type: 'evidence', description: `error=${res.error?.code || 'none'} rowsChanged=${res.data?.length ?? 0}` });
  expect(res.data?.length ?? 0).toBe(0);
  expect(after).toEqual(before);
});

test('PERM-04 (negative) a non-member sees nothing of the shared Space', async ({}, testInfo) => {
  kind(testInfo, API);
  const outsider = await asUser('outsider');
  const [ws, tasks, files, notes, members] = await Promise.all([
    outsider.from('workspaces').select('id').eq('id', F.ws.labShared),
    outsider.from('tasks').select('id').eq('workspace_id', F.ws.labShared),
    outsider.from('files').select('id').eq('workspace_id', F.ws.labShared),
    outsider.from('space_notes').select('id').eq('workspace_id', F.ws.labShared),
    outsider.from('workspace_members').select('user_id').eq('workspace_id', F.ws.labShared),
  ]);
  const counts = [ws, tasks, files, notes, members].map((r) => r.data?.length ?? 0);
  testInfo.annotations.push({ type: 'evidence', description: `visible rows (space,tasks,files,notes,members)=${counts.join(',')}` });
  expect(counts).toEqual([0, 0, 0, 0, 0]);
  const list = await outsider.storage.from('space-files').list(`${F.uid.owner}/${F.ws.labShared}`);
  expect(list.data?.length ?? 0).toBe(0);
});

// Product decision (2026-12-16): an Editor MAY move a shared task into another Space they can
// write to (their own included). What must still be refused: moving it into a Space where the
// Editor has no write access, and a Viewer moving it at all.
test('SEC-08 an Editor may move a shared task to a Space they can write to, never to one they cannot', async ({}, testInfo) => {
  kind(testInfo, API);
  testInfo.annotations.push({ type: 'expected', description: 'Owner decision 2026-12-16: allowed into a writable Space; refused into a non-writable Space and for a Viewer.' });
  const editor = await asUser('editor');
  const viewer = await asUser('viewer');
  const before = await taskRow(F.task.t2);
  try {
    const foreign = await editor.from('tasks').update({ workspace_id: F.ws.outsiderSpace }).eq('id', F.task.t2).select('id');
    const afterForeign = await taskRow(F.task.t2);
    const byViewer = await viewer.from('tasks').update({ workspace_id: F.ws.ownerPrivate }).eq('id', F.task.t2).select('id');
    const afterViewer = await taskRow(F.task.t2);
    const own = await editor.from('tasks').update({ workspace_id: F.ws.editorPrivate }).eq('id', F.task.t2).select('id, workspace_id');
    const afterOwn = await taskRow(F.task.t2);
    testInfo.annotations.push({ type: 'evidence', description: `into a non-member Space: error=${foreign.error?.code || 'none'}, rows=${foreign.data?.length ?? 0}, stayed=${afterForeign.workspace_id === before.workspace_id} | by Viewer: error=${byViewer.error?.code || 'none'}, rows=${byViewer.data?.length ?? 0}, stayed=${afterViewer.workspace_id === before.workspace_id} | into the Editor's own Space: error=${own.error?.code || 'none'}, moved=${afterOwn.workspace_id === F.ws.editorPrivate}` });
    expect(afterForeign.workspace_id, 'never into a Space the Editor cannot write to').toBe(before.workspace_id);
    expect(afterViewer.workspace_id, 'a Viewer cannot move a task').toBe(before.workspace_id);
    expect(own.error, 'the allowed move succeeds').toBeNull();
    expect(afterOwn.workspace_id, 'the task is now in the Editor\'s Space').toBe(F.ws.editorPrivate);
  } finally {
    await admin.from('tasks').update({ workspace_id: before.workspace_id }).eq('id', F.task.t2); // restore fixture
  }
});

test('SEC-01 (negative) an Editor cannot move the Owner\'s file, nor take over its uploader', async ({}, testInfo) => {
  kind(testInfo, API);
  const editor = await asUser('editor');
  const before = (await admin.from('files').select('workspace_id, user_id, storage_path').eq('id', F.file.labNotes).single()).data;
  const move = await editor.from('files').update({ workspace_id: F.ws.editorPrivate }).eq('id', F.file.labNotes).select('id');
  const take = await editor.from('files').update({ user_id: F.uid.editor }).eq('id', F.file.labNotes).select('id');
  const after = (await admin.from('files').select('workspace_id, user_id, storage_path').eq('id', F.file.labNotes).single()).data;
  testInfo.annotations.push({ type: 'evidence', description: `move error=${move.error?.message || 'none'} | uploader change error=${take.error?.message || 'none'}` });
  if (after.workspace_id !== before.workspace_id || after.user_id !== before.user_id) {
    await admin.from('files').update(before).eq('id', F.file.labNotes);
  }
  expect(after).toEqual(before);
  expect(move.error?.message || '').toMatch(/Only the person who uploaded a file can move it/);
  expect(take.error, 'changing the uploader must be refused').not.toBeNull();
});

test('SEC-01b the uploader (Editor) may move their own file between their Spaces', async ({}, testInfo) => {
  kind(testInfo, API);
  const editor = await asUser('editor');
  const res = await editor.from('files').update({ workspace_id: F.ws.editorPrivate }).eq('id', F.file.omarData).select('id, workspace_id');
  testInfo.annotations.push({ type: 'evidence', description: `error=${res.error?.message || 'none'}` });
  await admin.from('files').update({ workspace_id: F.ws.labShared }).eq('id', F.file.omarData);
  expect(res.error).toBeNull();
  expect(res.data?.[0]?.workspace_id).toBe(F.ws.editorPrivate);
});

test('SUSP-01 (negative) a Suspended Space refuses new tasks, even from its Owner', async ({}, testInfo) => {
  kind(testInfo, API);
  const owner = await asUser('owner');
  const res = await owner.from('tasks').insert({ user_id: F.uid.owner, workspace_id: F.ws.ownerSuspended, title: 'Should be frozen' }).select('id');
  testInfo.annotations.push({ type: 'evidence', description: `error=${res.error?.message || 'none'}` });
  if (res.data?.[0]) await admin.from('tasks').delete().eq('id', res.data[0].id);
  expect(res.error).not.toBeNull();
});

test('SUSP-02 (negative) only the Owner can suspend a Space', async ({}, testInfo) => {
  kind(testInfo, API);
  const editor = await asUser('editor');
  const res = await editor.rpc('set_space_suspended', { p_workspace_id: F.ws.labShared, p_suspended: true });
  const ws = (await admin.from('workspaces').select('is_suspended').eq('id', F.ws.labShared).single()).data;
  if (ws.is_suspended) await admin.from('workspaces').update({ is_suspended: false, suspended_at: null, suspended_by: null }).eq('id', F.ws.labShared);
  testInfo.annotations.push({ type: 'evidence', description: `error=${res.error?.message || 'none'}` });
  expect(res.error).not.toBeNull();
  expect(ws.is_suspended).toBe(false);
});

test('ISOL-01 isolation is personal: the Owner\'s isolate flag is not visible as isolated to others', async ({}, testInfo) => {
  kind(testInfo, API);
  const { data } = await admin.from('space_user_preferences').select('user_id, is_isolated').eq('workspace_id', F.ws.ownerIsolated);
  expect(data).toEqual([{ user_id: F.uid.owner, is_isolated: true }]);
  const editor = await asUser('editor');
  const peek = await editor.from('space_user_preferences').select('user_id').eq('user_id', F.uid.owner);
  expect(peek.data?.length ?? 0).toBe(0);
});

test('ASSIGN-01 personal status: the Owner finished their part, the Editor has not', async ({}, testInfo) => {
  kind(testInfo, API);
  const { data } = await admin.from('task_assignees').select('user_id, status').eq('task_id', F.task.t1);
  const byUser = Object.fromEntries(data.map((r) => [r.user_id, r.status]));
  testInfo.annotations.push({ type: 'evidence', description: `assignees=${data.length}; owner=${byUser[F.uid.owner]}; editor=${byUser[F.uid.editor]}` });
  expect(data).toHaveLength(2);
  expect(byUser[F.uid.owner]).toBe('done');
  expect(byUser[F.uid.editor]).not.toBe('done');
  const shared = await taskRow(F.task.t1);
  expect(shared.status, 'the shared task is not done until every assignee is').not.toBe('done');
});

test('ASSIGN-02 (negative) a Viewer cannot be assigned work, and cannot assign', async ({}, testInfo) => {
  kind(testInfo, API);
  const viewer = await asUser('viewer');
  const res = await viewer.rpc('set_task_assignees', { p_task_id: F.task.t3, p_user_ids: [F.uid.viewer] });
  testInfo.annotations.push({ type: 'evidence', description: `error=${res.error?.message || 'none'}` });
  expect(res.error).not.toBeNull();
});

test('SHARE-01 Share Only: the recipient gets an own copy and never reads the source Space', async ({}, testInfo) => {
  kind(testInfo, API);
  const share = await asUser('share');
  const source = await share.from('tasks').select('id').eq('workspace_id', F.ws.courseSource);
  const copy = await share.from('tasks').select('title').eq('workspace_id', F.ws.shareCopy);
  testInfo.annotations.push({ type: 'evidence', description: `source rows=${source.data?.length ?? 0}; copy titles=${(copy.data || []).map((t) => t.title).join('|')}` });
  expect(F.ws.shareCopy, 'accepting the Share Only invite created a copy').toBeTruthy();
  expect(source.data?.length ?? 0).toBe(0);
  expect((copy.data || []).map((t) => t.title)).toContain('Read course intro');
});

test('INV-01 a pending invite is visible to the invitee, and grants nothing before acceptance', async ({}, testInfo) => {
  kind(testInfo, API);
  const outsider = await asUser('outsider');
  const invites = await outsider.rpc('list_my_invites');
  const pending = (invites.data || []).filter((i) => (i.workspace_id || i.workspaceId) === F.ws.ownerPrivate);
  const tasks = await outsider.from('tasks').select('id').eq('workspace_id', F.ws.ownerPrivate);
  testInfo.annotations.push({ type: 'evidence', description: `pending invites to Nour Private=${pending.length}; visible tasks=${tasks.data?.length ?? 0}` });
  expect(pending).toHaveLength(1);
  expect(tasks.data?.length ?? 0).toBe(0);
});

test('CHAT-01 conversation members read messages; others cannot read or post', async ({}, testInfo) => {
  kind(testInfo, API);
  const editor = await asUser('editor');
  const outsider = await asUser('outsider');
  const mine = await editor.from('messages').select('body').eq('conversation_id', F.conversation);
  const theirs = await outsider.from('messages').select('body').eq('conversation_id', F.conversation);
  const post = await outsider.from('messages').insert({ conversation_id: F.conversation, sender_id: F.uid.outsider, body: 'intrusion' }).select('id');
  testInfo.annotations.push({ type: 'evidence', description: `editor reads=${mine.data?.length}; outsider reads=${theirs.data?.length ?? 0}; outsider post error=${post.error?.code || 'none'}` });
  expect(mine.data).toHaveLength(2);
  expect(theirs.data?.length ?? 0).toBe(0);
  expect(post.error).not.toBeNull();
});

test('NOTIF-01 app notifications are private to their owner', async ({}, testInfo) => {
  kind(testInfo, API);
  await admin.from('app_notifications').insert({ user_id: F.uid.owner, app_id: 'gmail', title: 'Owner only notification', source_notification_id: `fx-${Date.now()}` });
  const editor = await asUser('editor');
  const peek = await editor.from('app_notifications').select('id').eq('user_id', F.uid.owner);
  expect(peek.data?.length ?? 0).toBe(0);
});

test('TRASH-01 Trash is per person: the Owner\'s trashed file is hidden only for the Owner', async ({}, testInfo) => {
  kind(testInfo, API);
  const owner = await asUser('owner');
  const hidden = await owner.from('user_hidden_items').select('entity_id').eq('entity_type', 'file');
  expect((hidden.data || []).map((h) => h.entity_id)).toContain(F.file.oldDraft);
  const editor = await asUser('editor');
  const peek = await editor.from('user_hidden_items').select('entity_id').eq('user_id', F.uid.owner);
  expect(peek.data?.length ?? 0).toBe(0);
});
