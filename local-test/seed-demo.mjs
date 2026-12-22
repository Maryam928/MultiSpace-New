/**
 * Demo accounts for the landing-page product shots (LOCAL test stack only).
 * Two fictional people: one with English data, one with Arabic data.
 *   node local-test/seed-demo.mjs
 * Re-running deletes and recreates them.
 */
import { createClient } from '@supabase/supabase-js';
import { readLocalEnv, redact } from './lib/safety.mjs';
import { TEST_PASSWORD } from './fixtures/fixtures.mjs';
import { DEMO } from './seed-demo-data.mjs';

const env = readLocalEnv(); // throws unless the URL is the local test API
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.url, env.serviceKey, opts);
const must = (res, label) => {
  if (res?.error) throw new Error(`${label}: ${redact(res.error.message || JSON.stringify(res.error))}`);
  return res?.data;
};
const dayMs = 86_400_000;
const at = (days, hour = 18) => { const d = new Date(); d.setHours(hour, 0, 0, 0); return new Date(d.getTime() + days * dayMs).toISOString(); };

async function seed(d) {
  const all = must(await admin.auth.admin.listUsers({ page: 1, perPage: 500 }), 'list users');
  const old = all.users.find((u) => u.email === d.email);
  if (old) must(await admin.auth.admin.deleteUser(old.id), 'delete old demo');
  const uid = must(await admin.auth.admin.createUser({
    email: d.email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: d.name },
  }), 'create demo').user.id;
  const c = createClient(env.url, env.anonKey, opts);
  must(await c.auth.signInWithPassword({ email: d.email, password: TEST_PASSWORD }), 'sign in demo');
  must(await c.from('profiles').update({ display_name: d.name, preferred_language: d.lang }).eq('id', uid), 'profile');
  // Remove any starter spaces a signup trigger may have added.
  must(await admin.from('workspaces').delete().eq('user_id', uid), 'clear starter spaces');

  const ws = {};
  for (const s of d.spaces) {
    ws[s.key] = must(await c.from('workspaces')
      .insert({ user_id: uid, name: s.name, type: s.type, color: s.color, description: s.description })
      .select('id').single(), `space ${s.key}`).id;
  }
  const prepIds = [];
  for (const [space, title, status, priority, due] of d.tasks) {
    const prepares = space === d.event.space;
    const task = must(await c.from('tasks').insert({
      user_id: uid, workspace_id: ws[space], title, status, priority,
      ...(prepares && { estimated_minutes: 60 }), // preparation progress is counted in minutes
      deadline: at(due), completed_at: status === 'done' ? at(Math.min(due, 0), 11) : null,
    }).select('id').single(), `task ${title}`);
    if (prepares) prepIds.push(task.id);
  }
  const ev = d.event;
  const eventId = must(await c.from('important_events').insert({
    user_id: uid, workspace_id: ws[ev.space], title: ev.title, event_type: ev.type, location: ev.location,
    starts_at: at(ev.days, ev.hour), duration_minutes: ev.minutes, impact: 'high', status: 'scheduled',
  }).select('id').single(), 'event').id;
  must(await c.from('important_event_tasks').insert(prepIds.map((id) => ({ event_id: eventId, task_id: id }))), 'event preparation');
  // A few focus sessions so the streak and focus time are not empty.
  for (const days of [-2, -1, 0]) {
    must(await admin.from('focus_sessions').insert({
      user_id: uid, workspace_id: ws.thesis, planned_seconds: 1500, elapsed_seconds: 1500,
      ended_reason: 'completed', started_at: at(days, 9), ended_at: at(days, 10),
    }), 'focus');
  }
  // Files, a journey and a conversation, so the promo film's scenes are not empty.
  const extra = d.extra;
  if (extra) {
    for (const [space, name, mime, kb, category] of extra.files) {
      must(await admin.from('files').insert({
        user_id: uid, workspace_id: ws[space], file_name: name, title: name, mime_type: mime,
        file_size: kb * 1024, category, priority: 3,
      }), `file ${name}`);
    }
    const j = extra.journey;
    const journeyId = must(await c.from('journeys').insert({
      user_id: uid, workspace_id: ws[j.space], title: j.title, description: j.description,
      target_date: at(j.days).slice(0, 10), progress_mode: 'equal',
    }).select('id').single(), 'journey').id;
    for (const [i, [title, status, progress, days]] of j.milestones.entries()) {
      must(await c.from('journey_milestones').insert({
        journey_id: journeyId, title, status, progress, weight: 1, position: i, target_date: at(days).slice(0, 10),
      }), `milestone ${title}`);
    }
    // A coding project with a few versions (no archive files) and some connected apps.
    if (extra.vault) {
      const v = extra.vault;
      const projectId = must(await c.from('code_projects').insert({
        user_id: uid, workspace_id: ws[v.space], project_name: v.name, description: v.description, language: v.language,
      }).select('id').single(), 'code project').id;
      for (const [k, [version_name, notes]] of v.versions.entries()) {
        must(await c.from('code_versions').insert({
          user_id: uid, project_id: projectId, version_name, changelog: notes, version_notes: notes,
          is_current: k === v.versions.length - 1, file_size: (k + 2) * 180 * 1024,
        }), `version ${version_name}`);
        await new Promise((r) => setTimeout(r, 30)); // keep the order of created_at
      }
    }
    for (const [space, app_name, app_url, color] of extra.apps || []) {
      must(await c.from('connected_apps').insert({ user_id: uid, workspace_id: ws[space], app_name, app_url, icon: 'globe', color }), `app ${app_name}`);
    }
    // A second fictional person to chat with (the contact must be accepted first).
    const f = extra.friend;
    const oldFriend = all.users.find((u) => u.email === f.email);
    if (oldFriend) must(await admin.auth.admin.deleteUser(oldFriend.id), 'delete old friend');
    const fid = must(await admin.auth.admin.createUser({
      email: f.email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: f.name },
    }), 'create friend').user.id;
    const fc = createClient(env.url, env.anonKey, opts);
    must(await fc.auth.signInWithPassword({ email: f.email, password: TEST_PASSWORD }), 'sign in friend');
    must(await fc.from('profiles').update({ display_name: f.name, preferred_language: d.lang }).eq('id', fid), 'friend profile');
    must(await c.rpc('send_contact_request', { p_to_user_id: fid, p_message: null }), 'contact request');
    const req = must(await fc.from('contact_requests').select('id').eq('from_user', uid).eq('to_user', fid).single(), 'find request');
    must(await fc.rpc('respond_contact_request', { p_request_id: req.id, p_accept: true }), 'accept contact');
    const conv = must(await c.rpc('start_direct_conversation', { p_other_user_id: fid }), 'conversation');
    const convId = typeof conv === 'string' ? conv : (conv?.id || conv?.[0]?.id || conv?.conversation_id);
    for (const [fromFriend, body] of f.messages) {
      must(await (fromFriend ? fc : c).from('messages').insert({ conversation_id: convId, sender_id: fromFriend ? fid : uid, body }), 'message');
      await new Promise((r) => setTimeout(r, 30)); // keep the order of created_at
    }
  }
  console.log('✔ demo', d.lang);
}

for (const d of Object.values(DEMO)) await seed(d);
