/**
 * Loads the fictional fixtures into the LOCAL test stack only.
 *
 * Data is created the way the app creates it: each fictional user signs in with
 * the local publishable key and writes through RLS, RPCs and triggers. The local
 * service key is used only for what the app does server-side (creating Auth users
 * and the OAuth result rows in connected_accounts / app_notifications).
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { WORK_DIR, readLocalEnv, redact } from '../lib/safety.mjs';
import { normalizeSpaceViewPermissions } from '../../src/lib/spaceViewPermissions.js';
import { EVENTS, FILES, FOCUS, JOURNEY, SPACES, TASKS, TEST_PASSWORD, USERS } from './fixtures.mjs';

export const IDS_FILE = path.join(WORK_DIR, 'fixture-ids.json');
const env = readLocalEnv(); // throws unless the URL is the local test API
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.url, env.serviceKey, opts);

function must(res, label) {
  if (res?.error) throw new Error(`${label}: ${redact(res.error.message || JSON.stringify(res.error))}`);
  return res?.data;
}
const dayMs = 86_400_000;
function dayAt(offsetDays, hour = 18, minute = 0) {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return new Date(d.getTime() + offsetDays * dayMs);
}

async function main() {
  const existing = must(await admin.auth.admin.listUsers({ page: 1, perPage: 200 }), 'list users');
  if (existing.users.some((u) => u.email === USERS.owner.email)) {
    if (!process.argv.includes('--force')) {
      console.log('Fixtures are already loaded. To start from a clean copy run: npm run lt -- reset');
      return;
    }
  }

  // 1. Accounts (fictional, local only).
  const uid = {};
  const client = {};
  for (const u of Object.values(USERS)) {
    const created = must(await admin.auth.admin.createUser({
      email: u.email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: u.name },
    }), `create user ${u.key}`);
    uid[u.key] = created.user.id;
    const c = createClient(env.url, env.anonKey, opts);
    must(await c.auth.signInWithPassword({ email: u.email, password: TEST_PASSWORD }), `sign in ${u.key}`);
    client[u.key] = c;
  }

  // 2. Spaces.
  const ws = {};
  for (const [key, s] of Object.entries(SPACES)) {
    const row = must(await client[s.owner].from('workspaces')
      .insert({ user_id: uid[s.owner], name: s.name, type: s.type, description: s.description })
      .select('id').single(), `space ${key}`);
    ws[key] = row.id;
  }

  // 3. Memberships through the real invite flow.
  const perms = normalizeSpaceViewPermissions(null);
  for (const [who, role] of [['editor', 'editor'], ['viewer', 'viewer']]) {
    must(await client.owner.rpc('invite_to_workspace', {
      p_workspace_id: ws.labShared, p_emails: [USERS[who].email], p_role: role, p_view_permissions: perms,
    }), `invite ${who}`);
    const invites = must(await client[who].rpc('list_my_invites'), `list invites ${who}`) || [];
    const inv = invites.find((i) => (i.workspace_id || i.workspaceId) === ws.labShared) || invites[0];
    must(await client[who].rpc('respond_to_invite', { p_invite_id: inv.id || inv.invite_id, p_accept: true }), `accept ${who}`);
  }

  // 4. Notes.
  const notes = {};
  notes.lab = must(await client.owner.from('space_notes').insert({ workspace_id: ws.labShared, created_by: uid.owner, title: 'Lab rules', content: 'Wear goggles.' }).select('id').single(), 'note lab').id;
  notes.course = must(await client.owner.from('space_notes').insert({ workspace_id: ws.courseSource, created_by: uid.owner, title: 'Syllabus', content: 'Week 1: intro' }).select('id').single(), 'note course').id;

  // 5. Tasks (+ assignees + personal completion through the real triggers).
  const task = {};
  for (const [key, t] of Object.entries(TASKS)) {
    const row = must(await client[t.by].from('tasks').insert({
      user_id: uid[t.by], workspace_id: ws[t.space], title: t.title, priority: t.priority,
      estimated_minutes: t.minutes, original_estimated_minutes: t.minutes, focus_seconds: 0,
      deadline: dayAt(t.dueDays).toISOString(), status: t.status === 'cancelled' ? 'cancelled' : 'todo',
    }).select('id').single(), `task ${key}`);
    task[key] = row.id;
    if (t.assignees) {
      must(await client[t.by].rpc('set_task_assignees', { p_task_id: row.id, p_user_ids: t.assignees.map((k) => uid[k]) }), `assign ${key}`);
    }
    for (const who of t.doneBy || []) {
      must(await client[who].from('tasks').update({ status: 'done' }).eq('id', row.id), `done ${key} by ${who}`);
    }
    if (t.status === 'done') must(await client[t.by].from('tasks').update({ status: 'done' }).eq('id', row.id), `done ${key}`);
  }

  // 6. Important events + preparation links.
  const event = {};
  for (const [key, e] of Object.entries(EVENTS)) {
    const row = must(await client[e.by].from('important_events').insert({
      user_id: uid[e.by], workspace_id: e.space ? ws[e.space] : null, title: e.title,
      starts_at: dayAt(e.inDays, e.hour).toISOString(), duration_minutes: e.minutes,
    }).select('id').single(), `event ${key}`);
    event[key] = row.id;
    for (const tk of e.prepTasks || []) {
      must(await client[e.by].from('important_event_tasks').insert({ event_id: row.id, task_id: task[tk] }), `prep ${key}`);
    }
  }

  // 7. Focus sessions (linked and not linked to a task).
  for (const f of FOCUS) {
    const end = new Date(Date.now() - f.daysAgo * dayMs - 3_600_000);
    const start = new Date(end.getTime() - f.minutes * 60_000);
    must(await client[f.by].from('focus_sessions').insert({
      user_id: uid[f.by], task_id: f.task ? task[f.task] : null, workspace_id: f.task ? ws[TASKS[f.task].space] : null,
      planned_seconds: 25 * 60, elapsed_seconds: f.minutes * 60, ended_reason: f.reason,
      client_session_key: `fixture-${randomUUID()}`, started_at: start.toISOString(), ended_at: end.toISOString(),
    }), `focus ${f.by}`);
  }

  // 8. Folders, files (real Storage uploads), Trash.
  const folder = {};
  folder.reports = must(await client.owner.from('file_folders').insert({ workspace_id: ws.labShared, user_id: uid.owner, name: 'Reports' }).select('id').single(), 'folder').id;
  const file = {};
  for (const [key, f] of Object.entries(FILES)) {
    const p = `${uid[f.by]}/${ws[f.space]}/${Date.now()}-${f.name}`;
    must(await client[f.by].storage.from('space-files').upload(p, new Blob([f.text], { type: 'text/plain' }), { upsert: false }), `upload ${key}`);
    const row = must(await client[f.by].from('files').insert({
      user_id: uid[f.by], workspace_id: ws[f.space], file_name: f.name, title: f.name, mime_type: 'text/plain',
      file_size: Buffer.byteLength(f.text), storage_path: p, category: 'General', folder_id: f.folder ? folder.reports : null,
    }).select('id').single(), `file ${key}`);
    file[key] = row.id;
    if (f.trashed) {
      must(await client[f.by].from('user_hidden_items').insert({ user_id: uid[f.by], entity_type: 'file', entity_id: row.id, workspace_id: ws[f.space], label: f.name }), `trash ${key}`);
    }
  }

  // 9. Contacts, conversation, pending requests and invites.
  const req = must(await client.owner.rpc('send_contact_request', { p_to_user_id: uid.editor, p_message: null }), 'contact request');
  const reqId = req?.id || req;
  must(await client.editor.rpc('respond_contact_request', { p_request_id: reqId, p_accept: true }), 'accept contact');
  must(await client.outsider.rpc('send_contact_request', { p_to_user_id: uid.owner, p_message: null }), 'pending contact');
  const conv = must(await client.owner.rpc('start_direct_conversation', { p_other_user_id: uid.editor }), 'conversation');
  const convId = conv?.id || conv;
  must(await client.owner.from('messages').insert({ conversation_id: convId, sender_id: uid.owner, body: 'Hi Omar, the lab demo is tomorrow.', client_message_id: randomUUID() }), 'msg 1');
  must(await client.editor.from('messages').insert({ conversation_id: convId, sender_id: uid.editor, body: 'Great, I will prepare the dataset.', client_message_id: randomUUID() }), 'msg 2');
  must(await client.owner.rpc('invite_to_workspace', { p_workspace_id: ws.ownerPrivate, p_emails: [USERS.outsider.email], p_role: 'viewer', p_view_permissions: perms }), 'pending invite');

  // 10. Share Only: publish the course, Hana accepts her own copy.
  must(await client.owner.rpc('share_ensure_publication', { p_workspace_id: ws.courseSource }), 'share publication');
  must(await client.owner.rpc('share_publish', {
    p_workspace_id: ws.courseSource,
    p_items: [{ kind: 'task', id: task.t10 }, { kind: 'note', id: notes.course }],
    p_remove: null, p_note: 'Release 1',
  }), 'share publish');
  must(await client.owner.rpc('invite_to_workspace', { p_workspace_id: ws.courseSource, p_emails: [USERS.share.email], p_role: 'share_only', p_view_permissions: perms }), 'share invite');
  const shareInv = (must(await client.share.rpc('list_my_invites'), 'share list') || [])[0];
  const accepted = must(await client.share.rpc('respond_to_invite', { p_invite_id: shareInv.id || shareInv.invite_id, p_accept: true }), 'share accept');
  ws.shareCopy = accepted?.workspace_id || null;

  // 11. Journey with a completed milestone that has no tasks (E2E-10).
  const journey = must(await client.owner.from('journeys').insert({ user_id: uid.owner, workspace_id: ws[JOURNEY.space], title: JOURNEY.title, target_date: dayAt(40).toISOString().slice(0, 10) }).select('id').single(), 'journey');
  const milestone = [];
  for (const [i, m] of JOURNEY.milestones.entries()) {
    const row = must(await client.owner.from('journey_milestones').insert({ journey_id: journey.id, title: m.title, status: m.status, position: i }).select('id').single(), `milestone ${i}`);
    milestone.push(row.id);
    for (const tk of m.tasks) must(await client.owner.from('journey_milestone_tasks').insert({ journey_id: journey.id, milestone_id: row.id, task_id: task[tk] }), `link ${tk}`);
  }

  // 12. Connected Apps: simulated OAuth results (server-side rows) + per-Space links.
  for (const who of ['owner', 'editor']) {
    must(await admin.from('connected_accounts').insert({
      user_id: uid[who], app_id: 'gmail', provider: 'google', account_email: USERS[who].email,
      account_name: USERS[who].name, connection_status: 'active', notification_support: 'full',
    }), `connected account ${who}`);
  }
  must(await client.owner.from('connected_apps').insert({ user_id: uid.owner, workspace_id: ws.labShared, app_name: 'Gmail', app_url: 'https://mail.google.com' }), 'space app link');

  // 13. Isolate and suspend last (a suspended Space refuses writes).
  must(await client.owner.rpc('set_space_preference', { p_workspace_id: ws.ownerIsolated, p_is_isolated: true, p_is_suspended: null }), 'isolate');
  must(await client.owner.rpc('set_space_suspended', { p_workspace_id: ws.ownerSuspended, p_suspended: true }), 'suspend');

  fs.writeFileSync(IDS_FILE, JSON.stringify({ uid, ws, task, event, file, folder, notes, journey: journey.id, milestone, conversation: convId }, null, 2));
  console.log(`✔ Fictional fixtures loaded: ${Object.keys(USERS).length} users, ${Object.keys(ws).length} Spaces, ${Object.keys(task).length} tasks, ${Object.keys(file).length} files.`);
}

main().catch((err) => {
  console.error(`✖ Seeding failed: ${redact(err.message)}`);
  process.exit(1);
});
