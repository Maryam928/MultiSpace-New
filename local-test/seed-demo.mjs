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
  console.log('✔ demo', d.lang);
}

for (const d of Object.values(DEMO)) await seed(d);
