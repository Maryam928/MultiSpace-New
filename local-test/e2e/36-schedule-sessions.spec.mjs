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

test('timer on a session: its own length, stays on the board, pause, then Complete adds only the rest, once', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, [{ title: 'Thesis', minutes: 180 }]);
  await open(page, me);
  await accept(page, me);
  const ids = (await stored(page, me)).map((s) => s.id);
  await card(page, 'Thesis').first().click();
  const dialog = page.getByRole('dialog', { name: 'Thesis' }).locator('[data-session-status]');
  await expect(dialog.getByText('Scheduled', { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'session-scheduled.png') });
  await button(page, 'Start').click();
  await expect(dialog.getByText('In progress', { exact: true })).toBeVisible();
  const timer = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => /focus/i.test(k)).map(([, v]) => { try { return JSON.parse(v); } catch { return null; } }).find((v) => v?.sessionKey));
  expect(await timer()).toMatchObject({ durationSec: 3600, running: true });
  expect((await timer()).sessionKey).toContain(ids[0]);

  await page.clock.fastForward('25:00');
  await expect(dialog.getByText('25m', { exact: true })).toBeVisible();
  await expect(page.locator('[data-session="in_progress"]', { hasText: 'Thesis' })).toHaveCount(1);
  expect((await stored(page, me)).map((s) => s.id)).toEqual(ids);
  await page.screenshot({ path: path.join(SHOTS, 'session-running.png') });

  await button(page, 'Pause').click();
  await expect(dialog.getByText('Paused', { exact: true })).toBeVisible();
  await settled(page);
  expect((await taskRow(id.Thesis)).estimated_minutes).toBe(180); // a pause takes nothing off
  await page.clock.fastForward('10:00');
  await expect(dialog.getByText('25m', { exact: true })).toBeVisible();
  expect((await stored(page, me)).map((s) => s.id)).toEqual(ids);

  await button(page, 'Complete').click();
  await expect(dialog.getByText(/adds 35m as worked/)).toBeVisible();
  await button(page, 'Yes, complete it').dblclick();
  await expect(dialog.getByText('Completed', { exact: true })).toBeVisible();
  for (const name of ['Start', 'Continue', 'Complete', 'Log part']) await expect(button(page, name)).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'session-completed.png') });
  await expect.poll(async () => (await taskRow(id.Thesis)).estimated_minutes).toBe(120);
  const work = await workOf(id.Thesis);
  expect(work).toHaveLength(2);
  expect(work[0].preset).not.toBe('manual');
  expect(work[1].preset).toBe('manual');
  expect(work[0].elapsed_seconds).toBeGreaterThanOrEqual(1500);
  expect(work[0].elapsed_seconds + work[1].elapsed_seconds).toBe(3600);

  // Nothing moved, and the plan and the page agree after a refresh and an update.
  await page.reload();
  await ready(page);
  await expect(page.locator('[data-session="completed"]')).toHaveCount(0);
  await accept(page, me);
  await expect(page.locator('[data-session="completed"]')).toHaveCount(0);
  expect((await taskRow(id.Thesis)).estimated_minutes).toBe(120);
  const list = await stored(page, me);
  expect(list[0]).toMatchObject({ id: ids[0], done: 3600 });
  expect(list.slice(1).reduce((n, s) => n + s.minutes, 0)).toBe(120);
  // By hand is not focus time.
  await page.goto('app/focus');
  await settled(page);
  await expect(page.getByText('25m', { exact: true })).toBeVisible();
});

test('part of a session by hand, then a missed one: history stays and only what is left moves, once', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, [{ title: 'Report', minutes: 60 }, { title: 'Slides', minutes: 60 }]);
  await open(page, me);
  await accept(page, me);
  const first = (await stored(page, me)).slice(0, 1);
  expect(Date.parse(first[0].start) - Date.parse(at(0, 9))).toBeLessThan(15 * 6e4);
  const title = first[0].taskId === id.Report ? 'Report' : 'Slides';
  const other = title === 'Report' ? 'Slides' : 'Report';
  await card(page, title).first().click();
  const dialog = page.getByRole('dialog', { name: title }).locator('[data-session-status]');
  await button(page, 'Log part').click();
  await dialog.getByRole('spinbutton').fill('61');
  await button(page, 'Save time').click();
  await expect(dialog.getByRole('alert')).toContainText('between 1 and 60');
  await dialog.getByRole('spinbutton').fill('25');
  await button(page, 'Save time').click();
  await expect(dialog.getByText('35m', { exact: true })).toBeVisible();
  await expect.poll(async () => (await taskRow(id[title])).estimated_minutes).toBe(35);
  expect((await workOf(id[title])).map((w) => [w.preset, w.elapsed_seconds])).toEqual([['manual', 1500]]);

  await page.clock.fastForward('01:15:00');
  await expect(dialog.getByText('Rescheduled', { exact: true })).toBeVisible();
  await expect(dialog.getByText('What is left moved to')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'session-rescheduled.png') });
  await dialog.getByRole('button', { name: /What is left moved to/ }).click();
  await expect(dialog.getByText('Scheduled', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await settled(page);
  let mine = (await stored(page, me)).filter((s) => s.taskId === id[title]);
  expect(mine.map((s) => s.minutes)).toEqual([60, 35]);
  expect(mine[0]).toMatchObject({ id: first[0].id, start: first[0].start, next: mine[1].id });
  expect((await taskRow(id[title])).estimated_minutes).toBe(35);

  // A whole day away: the other task's session is missed, and nothing is taken off.
  for (let i = 0; i < 4; i += 1) await page.clock.fastForward('06:00:00');
  await page.reload();
  await ready(page);
  const missed = page.locator('[data-session="missed"]', { hasText: other }).first();
  await missed.click();
  const late = page.getByRole('dialog', { name: other }).locator('[data-session-status]');
  await expect(late.getByText('Missed', { exact: true })).toBeVisible();
  await expect(late.getByText(/nothing was taken off/)).toBeVisible();
  for (const name of ['Start', 'Complete']) await expect(button(page, name)).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'session-missed.png') });
  expect((await taskRow(id[other])).estimated_minutes).toBe(60);
  await page.keyboard.press('Escape');
  const before = (await stored(page, me)).map((s) => s.id);
  await page.reload();
  await ready(page);
  await accept(page, me);
  mine = await stored(page, me);
  expect(mine.map((s) => s.id).filter((x) => before.includes(x))).toEqual(before);
  for (const t of [title, other]) {
    const left = (await taskRow(id[t])).estimated_minutes;
    const now = await page.evaluate(() => Date.now());
    expect(mine.filter((s) => s.taskId === id[t] && Date.parse(s.end) > now).reduce((n, s) => n + s.minutes, 0)).toBe(left);
  }
});

test('a task cannot be started or finished before the one it waits for, from anywhere', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, [{ title: 'Collect data', minutes: 60 }, { title: 'Analyse data', minutes: 60 }], { deps: [['Analyse data', 'Collect data']] });
  const untouched = async () => {
    expect(await taskRow(id['Analyse data'])).toMatchObject({ status: 'todo', estimated_minutes: 60, focus_seconds: 0 });
    expect(await workOf(id['Analyse data'])).toHaveLength(0);
  };
  const running = () => page.evaluate(() => JSON.parse(localStorage.getItem('ms-focus-session') || 'null')?.running || false);
  const refused = () => expect(page.getByText(/Finish this first: “Collect data”/).first()).toBeVisible();
  await open(page, me);
  await accept(page, me);
  const plan = (await stored(page, me)).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  expect(plan.map((s) => s.taskId)).toEqual([id['Collect data'], id['Analyse data']]);

  // Its session on the schedule: the timer, the whole session by hand, part of it by hand.
  const session = page.locator('[data-session]', { hasText: 'Analyse data' }).first();
  await session.click();
  await button(page, 'Start').click();
  await refused();
  expect(await running()).toBe(false);
  await page.screenshot({ path: path.join(SHOTS, 'prerequisite-refused.png') });
  await button(page, 'Complete').click();
  await button(page, 'Yes, complete it').click();
  await refused();
  await untouched();
  await page.reload();
  await ready(page);
  await session.click();
  await button(page, 'Log part').click();
  await page.locator('[data-session-status]').getByRole('spinbutton').fill('20');
  await button(page, 'Save time').click();
  await refused();
  await untouched();

  // The focus page.
  await page.goto('app/focus');
  await settled(page);
  await page.getByRole('button', { name: /Analyse data/ }).first().click();
  await refused();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ms-focus-session') || 'null')?.activeTaskId || null)).toBeNull();

  // The tasks page, where only the database stands in the way.
  await page.goto('app/tasks');
  await settled(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('row', { name: /Analyse data/ }).getByTitle('Mark as done').click();
  await refused();
  await untouched();
  await page.screenshot({ path: path.join(SHOTS, 'prerequisite-tasks.png') });

  // Straight to the database, as this person: refused, and the earlier task is named.
  const client = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${me.session.access_token}` } } });
  for (const status of ['in_progress', 'done']) {
    const { error } = await client.rpc('update_my_task_assignment', { p_task_id: id['Analyse data'], p_status: status });
    expect(error?.hint).toBe('task_prerequisites_open');
    expect(error.details).toContain('Collect data');
  }
  await untouched();

  // Once the earlier task is finished, the next one works.
  ok(await client.rpc('update_my_task_assignment', { p_task_id: id['Collect data'], p_status: 'done' }));
  await page.goto('app/schedule');
  await ready(page);
  await session.click();
  await button(page, 'Start').click();
  await expect(page.locator('[data-session-status]').getByText('In progress', { exact: true })).toBeVisible();
  expect(await running()).toBe(true);
  await expect.poll(async () => (await taskRow(id['Analyse data'])).status).toBe('in_progress');
  await page.clock.fastForward('05:00');
  await button(page, 'Pause').click();
  await settled(page);
});

test('a stopped timer is not shown as work going on: paused, continued, then stopped', async ({ page }) => {
  const [me] = people;
  await seed(me, [{ title: 'Survey', minutes: 180 }]);
  await open(page, me);
  await accept(page, me);
  const panel = page.locator('[data-session-status]');
  const says = async (text) => {
    await expect(panel.getByText(text, { exact: true })).toBeVisible();
    // The card itself: its spoken name and its sign.
    const survey = page.locator('[data-session]', { hasText: 'Survey' }).first();
    await expect(survey).toHaveAttribute('aria-label', new RegExp(text));
    await expect(survey.locator('svg.lucide-play')).toHaveCount(text === 'In progress' ? 1 : 0);
    await expect(page.getByText('Happening now')).toHaveCount(text === 'In progress' ? 1 : 0);
    await expect(page.getByText('Planned for now')).toHaveCount(text === 'In progress' ? 0 : 1);
  };
  await card(page, 'Survey').first().click();
  await button(page, 'Start').click();
  await says('In progress');
  await page.clock.fastForward('20:00');
  await button(page, 'Pause').click();
  await says('Paused');
  await button(page, 'Continue').click();
  await says('In progress');
  await page.clock.fastForward('05:00');

  await page.goto('app/focus');
  await settled(page);
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await settled(page);
  await page.goto('app/schedule');
  await ready(page);
  await page.screenshot({ path: path.join(SHOTS, 'session-stopped.png') });
  await card(page, 'Survey').first().click();
  await says('Partly done');
  await expect(panel.getByText('25m', { exact: true })).toBeVisible();
  await expect(button(page, 'Continue')).toBeVisible();
  // Worked and stopped inside its own hour: the session is no longer than it was planned (a minute of rounding).
  const first = (await stored(page, me)).sort((a, b) => a.start.localeCompare(b.start))[0];
  expect((Date.parse(first.end) - Date.parse(first.start)) / 60_000).toBeLessThanOrEqual(61);
});

const timerNow = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('ms-focus-session') || 'null'));
/** Two tasks one after the other today, and the first of them on the timer, `minutes` in. */
async function workOnFirst(page, who, minutes, lang = 'en') {
  const id = await seed(who, [{ title: 'Draft', minutes: 60, priority: 1 }, { title: 'Review', minutes: 60, priority: 2 }]);
  await open(page, who, { lang });
  await accept(page, who);
  // Side by side today, whatever the plan chose: what is tested is what happens next to it.
  const start = Date.parse(at(0, 9));
  await page.evaluate(([u, list]) => {
    const key = `ms-planning-sessions:${u}`;
    const saved = JSON.parse(localStorage.getItem(key));
    const base = JSON.parse(localStorage.getItem(`ms-planning-baseline:${u}:all`));
    for (const [task, from] of list) {
      const time = { start: new Date(from).toISOString(), end: new Date(from + 36e5).toISOString() };
      Object.assign(saved.sessions.find((x) => x.taskId === task), time, { plannedStart: time.start, plannedEnd: time.end });
      Object.assign(base.blocks.find((x) => x.taskId === task), time);
    }
    localStorage.setItem(key, JSON.stringify(saved));
    localStorage.setItem(`ms-planning-baseline:${u}:all`, JSON.stringify(base));
  }, [who.uid, [[id.Draft, start], [id.Review, start + 36e5]]]);
  await page.goto('app/tasks');
  await settled(page);
  // The focus button lives in the task's details, not on its card.
  const focusName = lang === 'ar' ? 'تركيز' : 'Focus';
  await expect(page.getByRole('main').getByRole('button', { name: focusName, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /Draft/ }).first().click();
  await page.getByRole('dialog').screenshot({ path: path.join(SHOTS, `task-details-focus-${lang}.png`) });
  await page.getByRole('dialog').getByRole('button', { name: focusName, exact: true }).click();
  await expect(page).toHaveURL(/app\/focus/);
  await expect.poll(async () => (await timerNow(page))?.durationSec).toBe(3600);
  await page.getByRole('button', { name: lang === 'ar' ? 'بدء التركيز' : 'Start focus' }).click();
  await settled(page);
  await page.clock.fastForward(minutes * 6e4);
  await settled(page);
  const startOf = async (task) => (await stored(page, who)).filter((x) => x.taskId === id[task]).map((x) => (Date.parse(x.start) - start) / 6e4);
  return { id, startOf };
}

test('time added on the timer moves what comes next, and finishing early gives it back', async ({ page }) => {
  test.setTimeout(120_000); // many pages, one after the other
  const [me] = people;
  const { id, startOf } = await workOnFirst(page, me, 56);
  await expect(page.getByText('Add time to it?')).toBeVisible();
  await page.getByLabel('Minutes to add').fill('0');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('between 1 and 600');
  await page.getByLabel('Minutes to add').fill('17');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: /Keep working now/ })).toContainText('“Review” moves to');
  await page.screenshot({ path: path.join(SHOTS, 'add-time-choice.png') });
  await page.getByRole('button', { name: /Keep working now/ }).click();
  await expect.poll(async () => (await timerNow(page)).durationSec).toBe(77 * 60);
  await expect.poll(async () => (await taskRow(id.Draft)).estimated_minutes).toBe(77);
  // It waits as long as the timer needs (the page took a few seconds of its own to start).
  await expect.poll(async () => (await startOf('Review'))[0]).toBeGreaterThanOrEqual(77);
  expect((await startOf('Review'))[0]).toBeLessThanOrEqual(80);
  await expect(page.getByText(/Next: “Review” at/)).toBeVisible();
  await expect(page.getByText('Add time to it?')).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'add-time-done.png') });
  const moved = (await startOf('Review'))[0];

  // The schedule shows the same, and does not call it a change to the plan.
  await page.goto('app/schedule');
  await ready(page);
  await settled(page);
  expect((await startOf('Review'))[0]).toBe(moved);
  await page.goto('app/focus');
  await settled(page);

  await page.clock.fastForward('08:00');
  await settled(page);
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await expect(page.getByText('Is the task finished?')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'finished-question.png') });
  await expect.poll(async () => (await startOf('Review'))[0]).toBeLessThan(moved - 5);
  expect((await startOf('Review'))[0]).toBeGreaterThanOrEqual(60);
  await page.getByRole('button', { name: 'Yes, finished' }).click();
  await expect.poll(async () => (await taskRow(id.Draft)).status).toBe('done');
  const back = (await startOf('Review'))[0];
  await page.goto('app/schedule');
  await ready(page);
  await settled(page);
  await page.clock.runFor(1500);
  expect(await startOf('Review')).toEqual([back]);
});

test('time added for later leaves what comes next alone; unfinished work goes to the nearest gap', async ({ page }) => {
  test.setTimeout(120_000); // many pages, one after the other
  const [me] = people;
  const { id, startOf } = await workOnFirst(page, me, 56, 'ar');
  await page.getByRole('button', { name: /^\+15/ }).click();
  await page.screenshot({ path: path.join(SHOTS, 'add-time-choice-ar.png') });
  await page.getByRole('button', { name: /اللي بعدها تفضل في ميعادها/ }).click();
  await expect.poll(async () => (await taskRow(id.Draft)).estimated_minutes).toBe(75);
  expect((await timerNow(page)).durationSec).toBe(3600);
  await expect.poll(async () => (await startOf('Draft')).length).toBe(2);
  expect((await startOf('Draft'))[1]).toBeGreaterThanOrEqual(120);
  await page.getByRole('button', { name: 'إنهاء وحفظ' }).click();
  await expect(page.getByText('المهمة خلصت؟')).toBeVisible();
  await page.getByRole('button', { name: 'لسه', exact: true }).click();
  await expect(page.getByText('المهمة خلصت؟')).toHaveCount(0);
  expect((await taskRow(id.Draft)).status).toBe('todo');
  await page.goto('app/schedule');
  await ready(page);
  await settled(page);
  expect((await startOf('Review'))[0]).toBeLessThanOrEqual(63);
});

test('the timer says which session it is on, even where the schedule was never opened', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, [{ title: 'Long read', minutes: 150 }]);
  await open(page, me);
  await page.evaluate((u) => { for (const k of Object.keys(localStorage)) if (k.startsWith('ms-planning') && k.includes(u)) localStorage.removeItem(k); }, me.uid);
  await page.goto('app/focus');
  await settled(page);
  await page.evaluate((u) => { for (const k of Object.keys(localStorage)) if (k.startsWith('ms-planning') && k.includes(u)) localStorage.removeItem(k); }, me.uid);
  await page.reload();
  await settled(page);
  expect(await stored(page, me)).toEqual([]);
  await page.getByRole('button', { name: /Long read/ }).first().click();
  const part = page.locator('[data-focus-part]');
  await expect(part).toHaveText('Session 1 of 3 · 2h 30m left on the whole task');
  expect((await timerNow(page)).durationSec).toBe(3600);
  await page.screenshot({ path: path.join(SHOTS, 'timer-part.png') });
  await page.getByRole('button', { name: 'Start focus' }).click();
  await page.clock.fastForward('10:00');
  await expect(part).toContainText('Session 1 of 3');
  await page.reload();
  await settled(page);
  await expect(part).toContainText('Session 1 of 3');
  // A length picked by hand wins.
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await expect(page.getByText('Is the task finished?')).toBeInViewport();
  await page.getByRole('button', { name: 'Not yet' }).click();
  await page.getByRole('button', { name: 'Sprint', exact: true }).click();
  await settled(page);
  expect((await timerNow(page)).durationSec).toBe(900);
  expect((await taskRow(id['Long read'])).status).toBe('todo');
});

test('time without a place is counted over a fixed range, and accepting the plan never shrinks it', async ({ page }) => {
  const [me] = people;
  // 50 hours of work, 2 free hours a day: 14 days hold 28 at most.
  await seed(me, [{ title: 'Huge', minutes: 3000, deadline: null }], { hours: ['09:00', '11:00'] });
  await open(page, me);
  const side = page.locator('section[aria-labelledby="schedule-unscheduled-h"]').first();
  const last = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(at(13, 12)));
  await expect(side).toContainText(`14 days: today to ${last}`);
  const read = async () => (await side.innerText()).match(/(\S+(?: \d+m)?) has no free working time/)[1];
  const before = await read();
  expect(parseInt(before, 10)).toBeGreaterThanOrEqual(22);
  await accept(page, me);
  for (let i = 0; i < 4; i += 1) {
    await page.clock.runFor(3000);
    await page.waitForTimeout(500);
    expect(await read()).toBe(before);
  }
  await page.getByRole('button', { name: 'Next', exact: true }).last().click();
  await page.getByRole('button', { name: 'Next', exact: true }).last().click();
  await settled(page);
  expect(await read()).toBe(before);
  await page.getByRole('button', { name: /^(Update plan)$/ }).first().click();
  await settled(page);
  expect(await read()).toBe(before);
  for (const s of await stored(page, me)) expect(Date.parse(s.end)).toBeLessThanOrEqual(Date.parse(at(13, 24 - 1)));
  await side.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, 'unscheduled-range.png') });
});

test('what is finished leaves the board at once, with nothing in its place, and stays in the history', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, [{ title: 'Logo', minutes: 60, priority: 4 }, { title: 'Poster', minutes: 120, priority: 1 }]);
  await open(page, me);
  await accept(page, me);
  const on = (title) => page.locator('[data-session]', { hasText: title });
  const plan = await stored(page, me);
  const logo = plan.find((s) => s.taskId === id.Logo);
  const posters = plan.filter((s) => s.taskId === id.Poster).length;
  // A part of a task: only that part goes.
  await expect(on('Poster')).toHaveCount(posters);
  await on('Poster').first().click();
  await button(page, 'Complete').click();
  await button(page, 'Yes, complete it').click();
  await expect(page.locator('[data-session-status]').getByText('Completed', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(on('Poster')).toHaveCount(posters - 1);
  // A whole task.
  await on('Logo').first().click();
  await button(page, 'Complete').click();
  await button(page, 'Yes, complete it').click();
  await expect(page.locator('[data-session-status]').getByText('Completed', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(on('Logo')).toHaveCount(0);
  await page.reload();
  await ready(page);
  await expect(on('Logo')).toHaveCount(0);
  await expect(page.locator('[data-session="completed"]')).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'finished-gone.png') });
  expect((await stored(page, me)).find((s) => s.id === logo.id)).toMatchObject({ start: logo.start, done: 3600 });
  expect((await workOf(id.Logo)).reduce((n, w) => n + w.elapsed_seconds, 0)).toBe(3600);
});

test('an event keeps its place and its time until it ends', async ({ page }) => {
  const who = await person('Event');
  await seed(who, [{ title: 'Essay', minutes: 120 }]);
  for (const [title, h, minutes] of [['Interview', 10, 120], ['Call', 14, 60]]) {
    ok(await db.from('important_events').insert({ user_id: who.uid, title, starts_at: at(0, h), duration_minutes: minutes, status: 'scheduled' }));
  }
  const event = (title) => page.locator(`[data-date="${day(0)}"] button`, { hasText: title });
  const clashes = async () => (await stored(page, who)).filter((s) => {
    const [from, to] = [new Date(s.start).getTime(), new Date(s.end).getTime()];
    return [[10, 12], [14, 15]].some(([a, b]) => from < Date.parse(at(0, b)) && to > Date.parse(at(0, a)));
  });
  await open(page, who, { when: at(0, 9, 50) });
  await accept(page, who);
  const seen = [];
  for (const [label, forward] of [['before', null], ['just started', '11:00'], ['in the middle', '50:00'], ['almost over', '55:00'], ['over', '10:00'], ['next one started', '02:15:00']]) {
    if (forward) await page.clock.fastForward(forward);
    await page.clock.runFor(1500);
    await settled(page);
    seen.push([label, await event('Interview').count(), await event('Call').count(), (await clashes()).length]);
  }
  await page.reload();
  await ready(page);
  seen.push(['after a reload', await event('Interview').count(), await event('Call').count(), (await clashes()).length]);
  await page.screenshot({ path: path.join(SHOTS, 'event-running.png') });
  expect(seen).toEqual(seen.map(([label]) => [label, 1, 1, 0]));
});

test('the next account on the same browser sees none of these sessions', async ({ page }) => {
  const [me, other] = people;
  await seed(me, [{ title: 'Private plan', minutes: 120 }]);
  await seed(other, [{ title: 'Other work', minutes: 60 }]);
  await open(page, me);
  await accept(page, me);
  const mine = await stored(page, me);
  await page.addInitScript(([u, key, value]) => {
    localStorage.setItem(`ms-schedule-guide-seen:${u}`, '1');
    localStorage.setItem(key, value);
  }, [other.uid, authKey, JSON.stringify(other.session)]);
  await page.reload();
  await ready(page);
  await expect(page.locator('[data-session]', { hasText: 'Other work' }).first()).toBeVisible();
  await expect(page.getByText('Private plan')).toHaveCount(0);
  await expect.poll(async () => (await stored(page, other)).length).toBe(1);
  expect((await stored(page, other)).every((s) => s.id.startsWith(other.uid))).toBe(true);
  expect(await stored(page, me)).toEqual(mine);
});

test('Arabic, dark and on a phone', async ({ page }) => {
  const [me] = people;
  await seed(me, [{ title: 'مراجعة', minutes: 120 }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, me, { lang: 'ar', dark: true });
  await accept(page, me);
  await card(page, 'مراجعة').first().click();
  const dialog = page.getByRole('dialog', { name: 'مراجعة' }).locator('[data-session-status]');
  await expect(dialog.getByText('متخططة', { exact: true })).toBeVisible();
  await button(page, 'تسجيل جزء').click();
  await page.waitForTimeout(50);
  await page.clock.runFor(400);
  const wide = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  await page.screenshot({ path: path.join(SHOTS, 'session-ar-phone.png') });
});

for (const [lang, w] of [
  ['en', { settings: 'Schedule settings', work: 'How I work', single: 'One sitting', split: 'Split over days', early: 'Finish early', save: 'Save', old: /Planning style|By importance|By deadline|Daily limit/, show: /Needs attention/, clash: /needs 10h in one sitting/ }],
  ['ar', { settings: 'إعدادات الجدول', work: 'أسلوب العمل', single: 'جلسة واحدة', split: 'تقسيم على أيام', early: 'إنجاز بدري', save: 'حفظ', old: /طريقة التخطيط|ترتيب حسب الأهمية|حد يومي/, show: /محتاج انتباهك/, clash: /محتاجة 10.+ في جلسة واحدة/ }],
]) {
  test(`each person works their own way, saved in their account (${lang})`, async ({ page, browser }) => {
    test.setTimeout(120_000);
    const [me, other] = people;
    for (const who of people) await seed(who, [{ title: 'Essay', minutes: 240 }]);
    if (lang === 'ar') await page.setViewportSize({ width: 390, height: 844 });
    await open(page, me, { lang, dark: lang === 'ar' });
    const essay = (p) => p.locator('[data-session]', { hasText: 'Essay' });
    const choose = async (name, shot = null) => {
      await page.getByRole('button', { name: w.settings }).click();
      await expect(page.getByText(w.old)).toHaveCount(0);
      await page.getByText(w.work, { exact: true }).click();
      const dialog = page.getByRole('dialog', { name: w.work });
      await dialog.getByText(name, { exact: true }).click();
      await expect(dialog.getByText(name, { exact: true }).locator('xpath=ancestor::label').getByRole('radio')).toBeChecked();
      await page.clock.runFor(400);
      if (shot) {
        expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: path.join(SHOTS, shot) });
      }
      await button(page, w.save).click();
      await expect(dialog).toHaveCount(0);
    };
    await expect.poll(async () => (await stored(page, me)).length).toBe(4);
    await accept(page, me);
    // An accepted plan follows the new way of working at once.
    await choose(w.single, `work-style-${lang}.png`);
    await expect.poll(async () => (await stored(page, me)).map((s) => s.minutes)).toEqual([240]);
    const saved = ok(await db.from('profiles').select('ui_preferences').eq('id', me.uid).single()).ui_preferences.schedule;
    expect(saved).toEqual({ taskSessions: 'single', sessionMinutes: 60, balance: 'even', reservePercent: 20 });

    // Another device: no copy here, so the account's choice is what counts.
    const elsewhere = await browser.newContext({ timezoneId: TZ, baseURL: new URL('/', page.url()).href });
    const second = await elsewhere.newPage();
    const prefix = new URL(page.url()).pathname.replace(/app\/schedule.*/, '');
    const go = second.goto.bind(second);
    second.goto = (url) => go(new URL(prefix + url, page.url()).href);
    await open(second, me, { lang });
    await expect(essay(second)).toHaveCount(1);
    await elsewhere.close();

    // The other account keeps the usual way: four sessions.
    const theirs = await browser.newContext({ timezoneId: TZ });
    const third = await theirs.newPage();
    const go3 = third.goto.bind(third);
    third.goto = (url) => go3(new URL(prefix + url, page.url()).href);
    await open(third, other, { lang });
    await expect.poll(async () => (await stored(third, other)).length).toBe(4);
    await theirs.close();

    await choose(w.split);
    await expect.poll(async () => new Set((await stored(page, me)).map((s) => s.start.slice(0, 10))).size).toBe(4);

    // Ten hours can't be one sitting in an eight-hour day: it is said, and nothing is lost.
    ok(await db.from('tasks').update({ estimated_minutes: 600, original_estimated_minutes: 600 }).eq('user_id', me.uid));
    ok(await db.from('task_assignees').update({ estimated_minutes: 600 }).eq('user_id', me.uid));
    await page.reload();
    await ready(page);
    await choose(w.single);
    // A fifth of each day is kept free, so each day gives at most 384 minutes.
    await expect.poll(async () => (await stored(page, me)).map((s) => s.minutes).sort()).toEqual([216, 384]);
    const show = page.getByRole('button', { name: w.show });
    await show.first().click();
    await expect(page.getByText(w.clash).first()).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, `single-conflict-${lang}.png`) });
  });
}
