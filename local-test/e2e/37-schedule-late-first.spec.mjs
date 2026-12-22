// The life of a schedule session in the real page: started, paused, finished, missed, moved.
// Time is saved through the real database; only the browser's clock is moved by the test.
// Runs as its own fictional accounts, created here and removed at the end.
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { TEST_PASSWORD } from '../fixtures/fixtures.mjs';
import { LT_DIR, readLocalEnv } from '../lib/safety.mjs';
import { adminClient, expect, settled, test } from './helpers.mjs';

const TZ = 'Africa/Cairo';
const SHOTS = path.join(LT_DIR, 'results', 'schedule');
const db = adminClient();
const env = readLocalEnv();
const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(Date.now() + n * 864e5);
const at = (n, h, m = 0) => {
  const guess = Date.parse(`${day(n)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
  const shown = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(guess);
  return new Date(guess - ((Number(shown) - h + 24) % 24) * 36e5).toISOString();
};
const people = [];

async function person(name) {
  const email = `${name}.${Date.now()}.${process.pid}@multispace.test`;
  const made = await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: name, full_name: name } });
  if (made.error) throw made.error;
  const client = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const session = ok(await client.auth.signInWithPassword({ email, password: TEST_PASSWORD })).session;
  const uid = made.data.user.id;
  const ws = ok(await db.from('workspaces').insert({ user_id: uid, name: `${name} Lab`, type: 'study', color: 'sky' }).select('id').single()).id;
  // The tests move the browser's clock by days; the sign-in itself stays valid.
  people.push({ uid, session: { ...session, expires_at: session.expires_at + 30 * 86400 }, ws });
  return people.at(-1);
}

async function seed(who, tasks, { deps = [], hours = ['09:00', '17:00'] } = {}) {
  for (const table of ['focus_sessions', 'planning_pinned_blocks', 'important_events', 'tasks']) ok(await db.from(table).delete().eq('user_id', who.uid));
  ok(await db.from('profiles').update({ ui_preferences: {} }).eq('id', who.uid));
  const everyDay = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ start: hours[0], end: hours[1] }]]));
  ok(await db.from('planning_availability').upsert({ user_id: who.uid, time_zone: TZ, days: everyDay, breaks: [], unavailable: [] }));
  const id = {};
  for (const t of tasks) {
    const row = ok(await db.from('tasks').insert({ user_id: who.uid, workspace_id: who.ws, title: t.title, status: 'todo', priority: t.priority ?? 3, estimated_minutes: t.minutes, original_estimated_minutes: t.minutes, deadline: t.deadline === undefined ? at(9, 17) : t.deadline, arrival_at: at(0, 0) }).select('id').single());
    id[t.title] = row.id;
    const has = ok(await db.from('task_assignees').select('task_id').eq('task_id', row.id));
    if (!has.length) ok(await db.from('task_assignees').insert({ task_id: row.id, workspace_id: who.ws, user_id: who.uid, status: 'todo', estimated_minutes: t.minutes }));
  }
  for (const [task, before] of deps) ok(await db.from('task_dependencies').insert({ task_id: id[task], depends_on_task_id: id[before], workspace_id: who.ws }));
  return id;
}

const authKey = `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`;
async function open(page, who, { lang = 'en', dark = false, when = at(0, 9) } = {}) {
  ok(await db.from('profiles').update({ preferred_language: lang }).eq('id', who.uid));
  await page.clock.install({ time: new Date(when) });
  await page.addInitScript(([l, th, u, key, value]) => {
    localStorage.setItem('ms-lang', l);
    localStorage.setItem('ms-theme', th);
    localStorage.setItem(`ms-schedule-guide-seen:${u}`, '1');
    if (!localStorage.getItem(`ms-schedule-view:${u}`)) localStorage.setItem(`ms-schedule-view:${u}`, 'week');
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, [lang, dark ? 'dark' : 'light', who.uid, authKey, JSON.stringify(who.session)]);
  await page.goto('app/schedule');
  await ready(page);
}
async function ready(page) {
  await settled(page);
  await expect(page.locator('[data-date]').first()).toBeVisible({ timeout: 20_000 });
  await settled(page);
}
const stored = (page, who) => page.evaluate((u) => JSON.parse(localStorage.getItem(`ms-planning-sessions:${u}`) || 'null')?.sessions || [], who.uid);
const card = (page, title, n = 0) => page.locator(`[data-date="${day(n)}"] [data-session]`, { hasText: title });
const taskRow = async (id) => ok(await db.from('tasks').select('estimated_minutes, focus_seconds, status').eq('id', id).single());
const workOf = async (id) => ok(await db.from('focus_sessions').select('preset, elapsed_seconds, client_session_key').eq('task_id', id).order('created_at'));
const button = (page, name) => page.getByRole('dialog').getByRole('button', { name, exact: true });
/** Accepts the plan, and waits until its sessions are remembered. */
async function accept(page, who) {
  await page.getByRole('button', { name: /^(Update plan|حدّث الخطة)$/ }).first().click();
  await expect.poll(async () => (await stored(page, who)).length).toBeGreaterThan(0);
  await settled(page);
}

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await person('sessa');
  await person('sessb');
});
test.afterAll(async () => { for (const p of people) await db.auth.admin.deleteUser(p.uid); });

test('work due tonight added after working hours: it takes the first times tomorrow, in a plan accepted before it', async ({ page }) => {
  const [me] = people;
  const others = [{ title: 'Reply', minutes: 60, deadline: at(1, 16) }, { title: 'Sheet', minutes: 60, deadline: at(1, 23) }, { title: 'Report', minutes: 45, deadline: at(2, 16) }, { title: 'Slides', minutes: 60, deadline: at(5, 12) }];
  await seed(me, others);
  await open(page, me, { when: at(0, 18) });
  await accept(page, me);
  const row = ok(await db.from('tasks').insert({ user_id: me.uid, workspace_id: me.ws, title: 'Design', status: 'todo', priority: 2, estimated_minutes: 120, original_estimated_minutes: 120, deadline: at(0, 23, 23), arrival_at: at(0, 0) }).select('id').single());
  if (!ok(await db.from('task_assignees').select('task_id').eq('task_id', row.id)).length) ok(await db.from('task_assignees').insert({ task_id: row.id, workspace_id: me.ws, user_id: me.uid, status: 'todo', estimated_minutes: 120 }));
  await page.reload();
  await ready(page);
  await expect(card(page, 'Design', 1).first()).toBeVisible();
  const order = () => page.evaluate((d) => [...document.querySelectorAll(`[data-date="${d}"] [data-session]`)].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((x) => x.textContent.match(/Design|Reply|Sheet|Report|Slides/)?.[0]), day(1));
  await expect.poll(order).toEqual(['Design', 'Design', 'Reply', 'Sheet']);
  await page.screenshot({ path: path.join(SHOTS, 'late-work-first.png') });
  await page.reload();
  await ready(page);
  await expect.poll(order).toEqual(['Design', 'Design', 'Reply', 'Sheet']);
});
