// The schedule as its own page, and its Events section. Own fictional account, removed at the end.
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { TEST_PASSWORD } from '../fixtures/fixtures.mjs';
import { LT_DIR, readLocalEnv } from '../lib/safety.mjs';
import { adminClient, expect, settled, test } from './helpers.mjs';

const EMAIL = `events.${Date.now()}.${process.pid}@multispace.test`;
const SHOTS = path.join(LT_DIR, 'results', 'events');
const db = adminClient();
const env = readLocalEnv();
const newClient = () => createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
const at = (days, hour = 10) => { const d = new Date(Date.now() + days * 864e5); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
let uid;
let me; // signed in as the test account: events can only be written by their owner
let session;
let ws;

async function open(page, url, { lang = 'en', dark = false, as = session } = {}) {
  ok(await db.from('profiles').update({ preferred_language: lang }).eq('id', as.user.id));
  await page.addInitScript(([l, th, u, key, value]) => {
    localStorage.setItem('ms-lang', l);
    localStorage.setItem('ms-theme', th);
    localStorage.setItem(`ms-schedule-guide-seen:${u}`, '1');
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, [lang, dark ? 'dark' : 'light', as.user.id, `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(as)]);
  await page.goto(url);
  await settled(page);
}
const card = (page, title) => page.getByRole('listitem').getByRole('button', { name: title });

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  uid = ok(await db.auth.admin.createUser({ email: EMAIL, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: 'Events Tester', full_name: 'Events Tester' } })).user.id;
  me = newClient();
  session = ok(await me.auth.signInWithPassword({ email: EMAIL, password: TEST_PASSWORD })).session;
  ws = ok(await db.from('workspaces').insert({ user_id: uid, name: 'Events Lab', type: 'study', color: 'sky' }).select('id').single()).id;
  const add = async (row) => ok(await me.from('important_events').insert({ user_id: uid, duration_minutes: 60, status: 'scheduled', event_type: 'other', impact: 'medium', ...row }).select('id').single()).id;
  const exam = await add({ title: 'Physics final', workspace_id: ws, starts_at: at(5), event_type: 'competition', impact: 'critical', location: 'Hall B' });
  await add({ title: 'Company interview', starts_at: at(2), event_type: 'interview' });
  await add({ title: 'Graduation project', workspace_id: ws, starts_at: at(40), event_type: 'project_deadline', impact: 'high' });
  await add({ title: 'Design talk', starts_at: at(12), event_type: 'presentation', location: 'Main library' });
  await add({ title: 'Doctor', starts_at: at(20), event_type: 'appointment' });
  await add({ title: 'Old meeting', starts_at: at(-6) });
  for (const [title, status] of [['Review notes', 'done'], ['Solve past papers', 'todo']]) {
    const task = ok(await db.from('tasks').insert({ user_id: uid, workspace_id: ws, title, status, priority: 3, estimated_minutes: 60, original_estimated_minutes: 60, deadline: at(4) }).select('id').single()).id;
    const has = ok(await db.from('task_assignees').select('task_id').eq('task_id', task));
    if (!has.length) ok(await db.from('task_assignees').insert({ task_id: task, workspace_id: ws, user_id: uid, status, estimated_minutes: 60 }));
    else ok(await db.from('task_assignees').update({ status }).eq('task_id', task));
    ok(await db.from('important_event_tasks').insert({ event_id: exam, task_id: task }));
  }
});
test.afterAll(async () => { if (uid) await db.auth.admin.deleteUser(uid); });

test('the schedule is in the side menu, and old addresses still lead to it', async ({ page }) => {
  await open(page, 'app/tasks');
  await page.getByRole('complementary').getByRole('link', { name: 'Schedule', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/schedule$/);
  await expect(page.locator('[data-date]').first()).toBeVisible({ timeout: 30_000 }); // first load of the page's code
  await page.screenshot({ path: path.join(SHOTS, 'plan.png') });
  await page.getByRole('radio', { name: 'Events' }).click();
  await expect(page).toHaveURL(/\/app\/schedule\/events$/);
  await page.goBack();
  await expect(page.locator('[data-date]').first()).toBeVisible();

  await page.goto('app/tasks?view=schedule');
  await expect(page).toHaveURL(/\/app\/schedule$/);
  await page.goto(`app/w/${ws}/tasks?view=schedule`);
  await expect(page).toHaveURL(new RegExp(`/app/w/${ws}/scheduler$`));
  await page.goto('app/schedule/nonsense');
  await expect(page).toHaveURL(/\/app\/schedule$/);
});

test('events show as cards: order, filters, finished ones, details', async ({ page }) => {
  await open(page, 'app/schedule/events');
  const titles = () => page.getByRole('region', { name: 'Events', exact: true }).getByRole('listitem').getByRole('button').allInnerTexts();
  await expect(card(page, /Physics final/)).toBeVisible();
  expect((await titles()).map((x) => x.match(/Company interview|Physics final|Design talk|Doctor|Graduation project|Old meeting/)[0]))
    .toEqual(['Company interview', 'Physics final', 'Design talk', 'Doctor', 'Graduation project']);
  await expect(card(page, /Physics final/)).toContainText('1 of 2');
  await expect(card(page, /Physics final/)).toContainText('In 5 days');
  await page.screenshot({ path: path.join(SHOTS, 'events-en.png'), fullPage: true });

  await page.getByPlaceholder('Search by name or place…').fill('library');
  await expect(card(page, /Design talk/)).toBeVisible();
  await expect(card(page, /Physics final/)).toHaveCount(0);
  await page.getByPlaceholder('Search by name or place…').fill('');
  await page.getByRole('switch', { name: 'Important only' }).click();
  await expect(page.getByRole('listitem').getByRole('button', { name: /Physics final|Graduation project/ })).toHaveCount(2);
  await expect(card(page, /Doctor/)).toHaveCount(0);
  await page.getByRole('switch', { name: 'Needs preparation' }).click();
  await expect(card(page, /Graduation project/)).toHaveCount(0);
  await expect(card(page, /Physics final/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Type' }).selectOption('interview');
  await expect(page.getByText('No coming events match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Reset filters' }).click();

  await page.getByRole('button', { name: 'Finished and cancelled (1)' }).click();
  await expect(card(page, /Old meeting/)).toBeVisible();

  await card(page, /Physics final/).click();
  const dialog = page.getByRole('dialog', { name: 'Physics final' });
  await expect(dialog).toContainText('Solve past papers');
  await dialog.getByRole('combobox', { name: 'Status' }).selectOption('cancelled');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Finished and cancelled (2)' })).toBeVisible();
  ok(await me.from('important_events').update({ status: 'scheduled' }).eq('user_id', uid).eq('title', 'Physics final'));
});

test('the Dashboard shows the next event and leads to the Events section', async ({ page }) => {
  const nextCard = () => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Next event' }) });
  await open(page, 'app');
  await expect(nextCard()).toContainText('Company interview', { timeout: 20_000 });
  await expect(nextCard()).toContainText('In 2 days');
  await expect(nextCard()).not.toContainText('Physics final');
  await nextCard().scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'dashboard-en.png') });
  // With the interview cancelled, the exam is next, with its preparation.
  ok(await me.from('important_events').update({ status: 'cancelled' }).eq('user_id', uid).eq('title', 'Company interview'));
  try {
    await open(page, 'app', { lang: 'ar' });
    const ar = page.locator('section').filter({ has: page.getByRole('heading', { name: 'الحدث القادم' }) });
    await expect(ar).toContainText('Physics final', { timeout: 20_000 });
    await expect(ar).toContainText('خلص 1 من 2');
    await ar.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, 'dashboard-ar.png') });
    await ar.getByRole('link', { name: /Physics final/ }).click();
    await expect(page).toHaveURL(/\/app\/schedule\/events$/);
  } finally {
    ok(await me.from('important_events').update({ status: 'scheduled' }).eq('user_id', uid).eq('title', 'Company interview'));
  }
});

test('an event is added from the Events section', async ({ page }) => {
  await open(page, 'app/schedule/events');
  await page.getByRole('button', { name: 'Add event' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Final exam').fill('Robotics cup');
  await dialog.locator('input[type=datetime-local]').fill(`${at(8).slice(0, 10)}T11:00`);
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, /Robotics cup/)).toBeVisible();
  ok(await db.from('important_events').delete().eq('user_id', uid).eq('title', 'Robotics cup'));
});

test('an event is refused while another one has the same time, from any Space', async ({ page }) => {
  // "Design talk" is personal, 10:00–11:00 UTC; this form belongs to a Space that does not list it.
  const local = (iso) => page.evaluate((v) => { const d = new Date(v); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }, iso);
  await open(page, `app/w/${ws}/scheduler/events`);
  await page.getByRole('button', { name: 'Add event' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Final exam').fill('Clashing session');
  const when = dialog.locator('input[type=datetime-local]');
  await when.fill(await local(at(12)));
  await dialog.locator('button[type=submit]').click();
  await expect(dialog.getByRole('alert')).toContainText('"Design talk" is already at this time');
  await page.screenshot({ path: path.join(SHOTS, 'clash-en.png') });
  expect(ok(await db.from('important_events').select('id').eq('user_id', uid).eq('title', 'Clashing session'))).toHaveLength(0);
  await when.fill(await local(at(12, 11))); // starts as the other one ends
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, /Clashing session/)).toBeVisible();
  ok(await db.from('important_events').delete().eq('user_id', uid).eq('title', 'Clashing session'));
});

test("a Space shows only its own events, and a viewer can't add", async ({ page, browser }) => {
  await open(page, `app/w/${ws}/scheduler/events`);
  await expect(card(page, /Physics final/)).toBeVisible({ timeout: 20_000 });
  await expect(card(page, /Company interview/)).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'space-events.png'), fullPage: true });

  const email = `view.${EMAIL}`;
  const viewer = ok(await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true })).user;
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    ok(await db.from('workspace_members').insert({ workspace_id: ws, user_id: viewer.id, role: 'viewer' }));
    const as = ok(await newClient().auth.signInWithPassword({ email, password: TEST_PASSWORD })).session;
    const other = await ctx.newPage();
    await open(other, `app/w/${ws}/scheduler/events`, { as });
    await expect(card(other, /Physics final/)).toBeVisible();
    await expect(other.getByRole('button', { name: 'Add event' })).toHaveCount(0);
  } finally {
    await ctx.close();
    await db.auth.admin.deleteUser(viewer.id);
  }
});

test('Arabic, dark and phone layouts fit', async ({ page, isolation }) => {
  await open(page, 'app/schedule/events', { lang: 'ar' });
  await expect(card(page, /Physics final/)).toContainText('بعد 5 أيام');
  await page.screenshot({ path: path.join(SHOTS, 'events-ar.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: path.join(SHOTS, 'events-ar-phone.png'), fullPage: true });
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'events-ar-dark.png'), fullPage: true });
  expect(isolation.consoleErrors.filter((e) => /pageerror|Warning:|Invalid|same key/.test(e))).toEqual([]);
});
