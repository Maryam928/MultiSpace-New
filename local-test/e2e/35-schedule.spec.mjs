// The schedule page, used the way a person would: real drags, dialogs and saves.
// Runs as its own fictional account, created here and removed at the end.
import fs from 'node:fs';
import path from 'node:path';
import { TEST_PASSWORD } from '../fixtures/fixtures.mjs';
import { LT_DIR, readLocalEnv } from '../lib/safety.mjs';
import { createClient } from '@supabase/supabase-js';
import { adminClient, expect, settled, test } from './helpers.mjs';

const EMAIL = `sched.${Date.now()}.${process.pid}@multispace.test`;
const HOUR = 36e5;
const TZ = 'Africa/Cairo';
const SHOTS = path.join(LT_DIR, 'results', 'schedule');
const db = adminClient();
const env = readLocalEnv();
const me = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
let uid;
let session;
let ws;

const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(Date.now() + n * 864e5);
/** Local wall clock in Cairo (UTC+2 or +3) as an instant. */
const at = (n, h, m = 0) => {
  const guess = Date.parse(`${day(n)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
  const shown = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(guess);
  return new Date(guess - ((Number(shown) - h + 24) % 24) * HOUR).toISOString();
};
const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };

async function seed({ tasks = [], events = [], pins = [], links = [], deps = [], hours = null } = {}) {
  for (const table of ['planning_pinned_blocks', 'important_events', 'tasks']) ok(await db.from(table).delete().eq('user_id', uid));
  ok(await db.from('profiles').update({ ui_preferences: {} }).eq('id', uid));
  const everyDay = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ start: '09:00', end: '17:00' }]]));
  ok(await db.from('planning_availability').upsert({ user_id: uid, time_zone: TZ, days: hours || everyDay, breaks: [], unavailable: [] }));
  const id = {};
  for (const t of tasks) {
    const row = ok(await db.from('tasks').insert({ user_id: uid, workspace_id: ws, title: t.title, status: 'todo', priority: 3, estimated_minutes: t.minutes ?? 60, original_estimated_minutes: t.minutes ?? 60, deadline: t.deadline || at(12, 17), arrival_at: t.from || new Date().toISOString() }).select('id').single());
    id[t.title] = row.id;
    const has = ok(await db.from('task_assignees').select('task_id').eq('task_id', row.id));
    if (!has.length) ok(await db.from('task_assignees').insert({ task_id: row.id, workspace_id: ws, user_id: uid, status: 'todo', estimated_minutes: t.minutes ?? 60 }));
  }
  for (const e of events) id[e.title] = ok(await me.from('important_events').insert({ user_id: uid, workspace_id: ws, title: e.title, starts_at: e.at, duration_minutes: e.minutes ?? 60, status: 'scheduled', event_type: 'other', impact: 'medium', prep_lead_minutes: e.lead ?? null }).select('id').single()).id;
  for (const p of pins) ok(await db.from('planning_pinned_blocks').insert({ user_id: uid, workspace_id: ws, task_id: id[p.task], starts_at: p.at, ends_at: new Date(Date.parse(p.at) + (p.minutes ?? 60) * 6e4).toISOString() }));
  for (const [event, task] of links) ok(await db.from('important_event_tasks').insert({ event_id: id[event], task_id: id[task] }));
  for (const [task, before] of deps) ok(await db.from('task_dependencies').insert({ task_id: id[task], depends_on_task_id: id[before], workspace_id: ws }));
  return id;
}
const pinsOf = async (taskId) => ok(await db.from('planning_pinned_blocks').select('starts_at,ends_at').eq('task_id', taskId).order('starts_at')).map((p) => new Date(p.starts_at).toISOString());

async function openSchedule(page, { view = 'week', lang = 'en', dark = false, url = 'app/tasks?view=schedule', as = session } = {}) {
  ok(await db.from('profiles').update({ preferred_language: lang }).eq('id', as.user.id));
  await page.addInitScript(([l, th]) => { localStorage.setItem('ms-lang', l); localStorage.setItem('ms-theme', th); }, [lang, dark ? 'dark' : 'light']);
  await page.addInitScript(([u, v]) => {
    localStorage.setItem(`ms-schedule-guide-seen:${u}`, '1');
    if (!localStorage.getItem(`ms-schedule-view:${u}`)) localStorage.setItem(`ms-schedule-view:${u}`, v);
  }, [as.user.id, view]);
  // Signed in once per run (the login screen has its own tests).
  await page.addInitScript(([key, value]) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, [`sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(as)]);
  await page.goto(url);
  await settled(page);
  await expect(page.locator('[data-date]').first()).toBeVisible({ timeout: 20_000 });
  await settled(page);
  await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${lang}`));
}
const card = (page, title) => page.locator('[data-date] [draggable] [role=button]', { hasText: title }).first();
/** Screen point of a time in the board, scrolled into view. */
async function pointAt(page, n, h, m = 0) {
  return page.locator(`[data-date="${day(n)}"]`).first().evaluate((el, minute) => {
    // Hours differ in height: data-axis lists "minute:top" for each stretch of the board.
    const rows = el.dataset.axis.split(' ').map((p) => p.split(':').map(Number));
    const i = Math.max(0, rows.findLastIndex(([m], n) => m <= minute && n < rows.length - 1));
    const [[m0, y0], [m1, y1]] = [rows[i], rows[i + 1]];
    const r = el.getBoundingClientRect();
    const y = y0 + ((minute - m0) / (m1 - m0)) * (y1 - y0);
    return { x: r.left + r.width / 2, y: r.top + (y / rows[rows.length - 1][1]) * r.height };
  }, h * 60 + m);
}
/** The board's own arrow (the month card has a "Next" too, before it). */
const nextDay = (page) => page.getByRole('button', { name: 'Next', exact: true }).last().click();
/** Opens the folded empty hours, like the button in the board's corner. */
async function unfold(page) {
  // Before the board is there nothing looks folded, and the click would be skipped.
  await expect(page.locator('[data-date]').first()).toBeVisible({ timeout: 20_000 });
  const all = page.getByRole('button', { name: 'Show all hours' });
  if (await all.count()) await all.first().click();
  await expect(page.locator('[data-fold]')).toHaveCount(0);
}
async function showHours(page, hour = 9) {
  await unfold(page);
  const region = page.getByRole('region', { name: /./ }).filter({ has: page.locator('[data-date]') }).first();
  await region.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await region.evaluate((el, h) => {
    const rows = el.querySelector('[data-date]').dataset.axis.split(' ').map((p) => p.split(':').map(Number));
    el.scrollTop = (rows.find(([m]) => m >= h * 60) || rows[0])[1];
  }, hour);
  await page.waitForTimeout(150);
}
/** Drags a card by its top edge, so its start lands on the target time. */
async function dragTo(page, title, target, { drop = true } = {}) {
  const box = await card(page, title).boundingBox();
  const grab = 4;
  await page.mouse.move(box.x + box.width / 2, box.y + grab);
  await page.mouse.down();
  const to = typeof target === 'string' ? await card(page, target).boundingBox().then((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })) : { x: target.x, y: target.y + grab };
  await page.mouse.move(box.x + box.width / 2 + 8, box.y + grab + 8, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.waitForTimeout(80);
  if (drop) await page.mouse.up();
}
/** A card opens its task's one window, with the session on top. */
async function openTask(page, title) {
  await card(page, title).click();
  await expect(page.getByRole('dialog', { name: title })).toBeVisible();
}
const toast = (page, text) => expect(page.getByText(text).first()).toBeVisible();

test.beforeAll(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const { data, error } = await db.auth.admin.createUser({ email: EMAIL, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: 'Schedule Tester', full_name: 'Schedule Tester' } });
  if (error) throw error;
  uid = data.user.id;
  session = ok(await me.auth.signInWithPassword({ email: EMAIL, password: TEST_PASSWORD })).session;
  // Some tests set the browser's clock to another hour of the day; the sign-in itself stays valid.
  session = { ...session, expires_at: session.expires_at + 30 * 86400 };
  ws = ok(await db.from('workspaces').insert({ user_id: uid, name: 'Schedule Lab', type: 'study', color: 'sky' }).select('id').single()).id;
});
test.afterAll(async () => { if (uid) await db.auth.admin.deleteUser(uid); });

const EXAM = { title: 'Final exam', at: at(3, 12) };

test('a preparation task can be moved before its event, never after or onto it', async ({ page }) => {
  const id = await seed({ tasks: [{ title: 'Review' }], events: [EXAM], links: [['Final exam', 'Review']], pins: [{ task: 'Review', at: at(1, 10) }] });
  await openSchedule(page);
  await showHours(page);
  await dragTo(page, 'Review', await pointAt(page, 4, 11));
  await toast(page, 'Not moved');
  await toast(page, /prepares for "Final exam"/);
  expect(await pinsOf(id.Review)).toEqual([at(1, 10)]);
  await dragTo(page, 'Review', await pointAt(page, 3, 11, 30)); // would still be running when it starts
  await page.waitForTimeout(400);
  expect(await pinsOf(id.Review)).toEqual([at(1, 10)]);
  await dragTo(page, 'Review', await pointAt(page, 3, 11));
  await toast(page, /^Moved\./);
  expect(await pinsOf(id.Review)).toEqual([at(3, 11)]);
  await page.reload();
  await settled(page);
  await expect(card(page, 'Review')).toHaveAttribute('aria-label', /11:00/);
});

test('a refused spot is shown in red while dragging', async ({ page }) => {
  await seed({ tasks: [{ title: 'Review' }], events: [EXAM], links: [['Final exam', 'Review']], pins: [{ task: 'Review', at: at(1, 10) }] });
  await openSchedule(page);
  await showHours(page);
  await dragTo(page, 'Review', await pointAt(page, 4, 11), { drop: false });
  await expect(page.locator('[data-date] .border-rose-500.border-dashed')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'drag-refused.png') });
  const good = await pointAt(page, 2, 11);
  await page.mouse.move(good.x, good.y, { steps: 5 });
  await expect(page.locator('[data-date] .border-brand-500.border-dashed')).toBeVisible();
  await page.mouse.up();
  await toast(page, /^Moved\./);
});

test('nothing lands on an event, and swapping respects events', async ({ page }) => {
  const id = await seed({
    tasks: [{ title: 'Review' }, { title: 'Notes' }, { title: 'Later' }], events: [EXAM], links: [['Final exam', 'Review']],
    pins: [{ task: 'Review', at: at(1, 10) }, { task: 'Notes', at: at(1, 13) }, { task: 'Later', at: at(5, 10) }],
  });
  await openSchedule(page);
  await showHours(page);
  await dragTo(page, 'Notes', await pointAt(page, 3, 12));
  await toast(page, '"Final exam" is fixed at that time.');
  expect(await pinsOf(id.Notes)).toEqual([at(1, 13)]);
  await dragTo(page, 'Review', 'Notes');
  await toast(page, /^Swapped\./);
  expect([await pinsOf(id.Review), await pinsOf(id.Notes)]).toEqual([[at(1, 13)], [at(1, 10)]]);
  await page.waitForTimeout(300);
  await dragTo(page, 'Review', 'Later');
  await toast(page, /prepares for "Final exam"/);
  expect([await pinsOf(id.Review), await pinsOf(id.Later)]).toEqual([[at(1, 13)], [at(5, 10)]]);
});

test('a task waits for the one before it and for "Available from"', async ({ page }) => {
  const id = await seed({
    tasks: [{ title: 'Draft' }, { title: 'Publish' }, { title: 'Waiting', from: at(4, 9) }], deps: [['Publish', 'Draft']],
    pins: [{ task: 'Draft', at: at(2, 10) }, { task: 'Publish', at: at(3, 10) }, { task: 'Waiting', at: at(5, 10) }],
  });
  await openSchedule(page);
  await showHours(page);
  await dragTo(page, 'Publish', await pointAt(page, 1, 10));
  await toast(page, /"Publish" waits for "Draft"/);
  await dragTo(page, 'Draft', await pointAt(page, 4, 13));
  await page.waitForTimeout(400);
  await dragTo(page, 'Waiting', await pointAt(page, 2, 14));
  await toast(page, /"Waiting" isn't available until/);
  expect([await pinsOf(id.Draft), await pinsOf(id.Publish), await pinsOf(id.Waiting)]).toEqual([[at(2, 10)], [at(3, 10)], [at(5, 10)]]);
});

test('linking a task due after the event moves its deadline; impossible links are refused', async ({ page }) => {
  const id = await seed({ tasks: [{ title: 'Essay', deadline: at(8, 12) }, { title: 'TooLate', from: at(6, 9) }, { title: 'Fine', deadline: at(2, 12) }], events: [EXAM] });
  await openSchedule(page);
  await page.getByRole('button', { name: /^Event: Final exam|Final exam/ }).first().click();
  const dialog = page.getByRole('dialog');
  const pick = dialog.getByLabel('Link an existing task').or(dialog.locator('select').last()).first();
  await pick.selectOption({ label: 'TooLate' });
  await expect(dialog.getByText(/only becomes available after/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Link/ })).toBeDisabled();
  await pick.selectOption({ label: 'Essay' });
  await expect(dialog.getByText(/deadline is after the event/)).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'link.png') });
  await dialog.getByRole('button', { name: 'Link and move deadline' }).click();
  await toast(page, /deadline is now before the event/);
  expect(new Date(ok(await db.from('tasks').select('deadline').eq('id', id.Essay).single()).deadline).toISOString()).toBe(EXAM.at);
  await pick.selectOption({ label: 'Fine' });
  await dialog.getByRole('button', { name: /^Link$/ }).click();
  await toast(page, 'Task linked to the event.');
  expect(ok(await db.from('important_event_tasks').select('task_id').eq('event_id', id['Final exam']))).toHaveLength(2);
});

test('older mistakes are listed with a one-click fix', async ({ page }) => {
  const id = await seed({ tasks: [{ title: 'Review', deadline: at(8, 12) }], events: [EXAM], links: [['Final exam', 'Review']], pins: [{ task: 'Review', at: at(5, 10) }] });
  await openSchedule(page);
  await page.getByRole('button', { name: /Needs attention/ }).click();
  await page.screenshot({ path: path.join(SHOTS, 'problems.png') });
  await page.getByRole('button', { name: 'Remove fixed time' }).click();
  await toast(page, /Fixed time removed/);
  expect(await pinsOf(id.Review)).toEqual([]);
  await page.getByRole('button', { name: 'Move deadline before it' }).click();
  await toast(page, /Deadline moved/);
  expect(new Date(ok(await db.from('tasks').select('deadline').eq('id', id.Review).single()).deadline).toISOString()).toBe(EXAM.at);
  await expect(page.getByRole('button', { name: /Needs attention/ })).toHaveCount(0);
});

test('typing a time follows the same rules and replaces the earlier one', async ({ page }) => {
  const id = await seed({ tasks: [{ title: 'Review' }], events: [EXAM], links: [['Final exam', 'Review']], pins: [{ task: 'Review', at: at(1, 10) }] });
  await openSchedule(page);
  await openTask(page, 'Review');
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type="datetime-local"]').fill(`${day(4)}T10:00`);
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('prepares for "Final exam"');
  await dialog.locator('input[type="datetime-local"]').fill(`${day(2)}T14:00`);
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  await toast(page, /Time saved/);
  expect(await pinsOf(id.Review)).toEqual([at(2, 14)]);
});

test('an event blocks its time and a calendar linked earlier does not; updating the plan keeps fixed times; urgent work moves only the rest', async ({ page }) => {
  const id = await seed({
    tasks: [{ title: 'Essay', minutes: 1500, from: at(0, 0) }, { title: 'Fixed job', minutes: 60, from: at(0, 0) }],
    events: [{ title: 'Team day', at: at(0, 9), minutes: 180 }],
    pins: [{ task: 'Fixed job', at: at(0, 14) }],
  });
  // Google Calendar is switched off for now: an account linked before is neither read nor shown.
  let asked = 0;
  ok(await db.from('connected_accounts').insert({ user_id: uid, app_id: 'google-calendar', provider: 'google', connection_status: 'active' }));
  await page.route('**/functions/v1/app-feed', (route) => { asked += 1; return route.fulfill({
    json: { view: { kind: 'google-calendar', timeZone: TZ, events: [{ id: 'g1', title: 'Dentist visit', start: at(0, 15), end: at(0, 16), allDay: false }] }, notifications: [] },
  }); });
  await page.clock.setFixedTime(new Date(at(0, 9)));
  await openSchedule(page);
  const today = page.locator(`[data-date="${day(0)}"]`);
  await expect(today.getByText('Team day')).toBeVisible();
  await expect(page.getByText('Dentist visit')).toHaveCount(0);
  await expect(today.locator('[draggable] [role=button]').first()).toContainText('12:00');
  await page.getByRole('button', { name: 'Update plan' }).click();
  await toast(page, /Plan updated/);
  const times = () => today.locator('[draggable] [role=button]', { hasText: 'Fixed job' }).innerText();
  const fixedAt = await times();
  expect(fixedAt).toContain('2:00');

  // Fills what is left of today: 12-2 and 3-5, with the fixed hour between.
  const urgent = ok(await db.from('tasks').insert({ user_id: uid, workspace_id: ws, title: 'Urgent fix', status: 'todo', priority: 1, estimated_minutes: 210, original_estimated_minutes: 210, deadline: at(0, 17), arrival_at: at(0, 0) }).select('id').single());
  const has = ok(await db.from('task_assignees').select('task_id').eq('task_id', urgent.id));
  if (!has.length) ok(await db.from('task_assignees').insert({ task_id: urgent.id, workspace_id: ws, user_id: uid, status: 'todo', estimated_minutes: 210 }));
  await page.reload();
  await settled(page);
  await expect(today.locator('[draggable] [role=button]', { hasText: 'Urgent fix' }).first()).toBeVisible();
  await expect(page.getByText(/Urgent tasks rearranged\. Moved to make room: Essay/)).toBeVisible();
  expect(await times()).toBe(fixedAt);
  expect(await pinsOf(id['Fixed job'])).toEqual([at(0, 14)]);
  await page.screenshot({ path: path.join(SHOTS, 'calendar-urgent.png') });
  await page.goto('app/apps');
  await settled(page);
  await expect(page.getByText(/Google Calendar/i)).toHaveCount(0);
  expect(asked).toBe(0);
  ok(await db.from('connected_accounts').delete().eq('user_id', uid));
});

for (const lang of ['en', 'ar']) {
  test(`ten tasks spread over the week, with a chosen session length (${lang})`, async ({ page }) => {
    const minutes = [300, 120, 45, 240, 180, 90, 30, 360, 60, 150];
    await seed({ tasks: minutes.map((m, i) => ({ title: `Job ${i + 1}`, minutes: m, from: at(0, 0), deadline: i % 2 ? at(4, 17) : at(6, 17) })) });
    await page.clock.setFixedTime(new Date(at(0, 9)));
    await openSchedule(page, { lang });
    const sessions = (n) => page.locator(`[data-date="${day(n)}"] [draggable] [role=button]`);
    for (let n = 0; n < 5; n += 1) expect(await sessions(n).count()).toBeGreaterThan(2);
    const jobOne = page.locator('[data-date] [draggable] [role=button]', { hasText: /Job 1(?!0)/ });
    await expect(jobOne).toHaveCount(5); // 300 minutes, an hour each
    await page.screenshot({ path: path.join(SHOTS, `week-ten-${lang}.png`) });
    const settings = page.getByRole('button', { name: lang === 'en' ? 'Schedule settings' : 'إعدادات الجدول' });
    await settings.click();
    await page.setViewportSize({ width: 1100, height: 650 }); // a small laptop, or a zoomed page
    const work = lang === 'en' ? 'How I work' : 'أسلوب العمل';
    await page.getByText(work, { exact: true }).click();
    const length = page.getByLabel(lang === 'en' ? 'Session length' : 'مدة جلسة العمل');
    await expect(length).toHaveValue('60');
    await expect(page.getByLabel(lang === 'en' ? 'Kept free each day' : 'وقت فاضي كل يوم للطوارئ')).toHaveValue('20');
    await length.selectOption('120');
    // The whole screen of choices is in view: nothing hides below a scrollbar.
    expect(await page.getByRole('dialog').evaluate((el) => [...el.querySelectorAll('.overflow-y-auto')].every((x) => x.scrollHeight <= x.clientHeight + 1))).toBe(true);
    await page.screenshot({ path: path.join(SHOTS, `plan-settings-${lang}.png`) });
    await page.getByRole('dialog').getByRole('button', { name: lang === 'en' ? 'Save' : 'حفظ', exact: true }).click();
    await expect(jobOne).toHaveCount(3); // 120, 120, 60
    await page.reload();
    await settled(page);
    await expect(jobOne).toHaveCount(3);
  });
}

for (const lang of ['en', 'ar']) {
  test(`working until 3 AM uses the rest of tonight and moves the rest to tomorrow (${lang})`, async ({ page }) => {
    await seed({ tasks: [{ title: 'OS questions', minutes: 600, from: at(0, 0) }] });
    await page.clock.setFixedTime(new Date(at(0, 20)));
    await openSchedule(page, { lang });
    await page.getByRole('button', { name: lang === 'en' ? 'Schedule settings' : 'إعدادات الجدول' }).click();
    await page.getByText(lang === 'en' ? 'Working hours' : 'ساعات الشغل', { exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    const weekday = new Date(`${day(0)}T12:00:00Z`).getUTCDay();
    const row = dialog.locator(`[data-day="${weekday}"]`);
    await expect(row.locator('[data-total="480"]')).toBeVisible(); // 9 AM to 5 PM
    await row.locator('input[type=time]').nth(1).fill('03:00');
    await expect(row.locator('[data-total="1080"]')).toContainText(lang === 'en' ? /ends \w+ morning/ : /لحد فجر/);
    await page.screenshot({ path: path.join(SHOTS, `late-hours-${lang}.png`) });
    await dialog.getByRole('button', { name: lang === 'en' ? 'Save' : 'حفظ', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const saved = ok(await db.from('planning_availability').select('days').eq('user_id', uid).single());
    expect(saved.days[weekday]).toEqual([{ start: '09:00', end: '27:00' }]);
    // Tonight 8 PM to 3 AM (7 h, across midnight), then 3 h in tomorrow's own hours.
    await expect(page.locator(`[data-date="${day(0)}"] [role=button]`, { hasText: 'OS questions' })).toHaveCount(1);
    await expect(page.locator(`[data-date="${day(1)}"] [role=button]`, { hasText: 'OS questions' })).toHaveCount(2);
    await page.screenshot({ path: path.join(SHOTS, `late-plan-${lang}.png`) });
    await page.reload();
    await settled(page);
    await page.getByRole('button', { name: lang === 'en' ? 'Schedule settings' : 'إعدادات الجدول' }).click();
    await page.getByText(lang === 'en' ? 'Working hours' : 'ساعات الشغل', { exact: true }).first().click();
    await expect(row.locator('input[type=time]').nth(1)).toHaveValue('03:00');
  });
}

test('each day keeps its own breaks', async ({ page }) => {
  await seed({ tasks: [{ title: 'Long work', minutes: 900 }] });
  await openSchedule(page);
  const open = async () => {
    await page.getByRole('button', { name: 'Schedule settings' }).click();
    await page.getByText('Working hours', { exact: true }).first().click();
    return page.getByRole('dialog');
  };
  let dialog = await open();
  await dialog.getByRole('button', { name: 'Add a break on Sunday' }).click();
  await dialog.getByRole('button', { name: 'Add a break on Sunday' }).click();
  await dialog.getByRole('button', { name: 'Add a break on Monday' }).click();
  await dialog.getByLabel('Monday Break 1 From').fill('08:00');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Breaks must be inside')).toBeVisible();
  await dialog.getByLabel('Monday Break 1 From').fill('15:00');
  await dialog.getByLabel('Monday Break 1 To').fill('15:20');
  await expect(dialog.locator('[data-day="1"] [data-total="460"]')).toBeVisible(); // the break isn't work
  await page.screenshot({ path: path.join(SHOTS, 'hours.png') });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await toast(page, /Working hours saved/);
  const saved = ok(await db.from('planning_availability').select('days,breaks').eq('user_id', uid).single());
  expect(saved.days['0']).toHaveLength(3);
  expect(saved.days['1']).toEqual([{ start: '09:00', end: '15:00' }, { start: '15:20', end: '17:00' }]);
  expect(saved.days['2']).toEqual([{ start: '09:00', end: '17:00' }]);
  // A slow connection: the page is there well before its board.
  await page.route('**/rest/v1/planning_availability*', async (route) => {
    await new Promise((done) => setTimeout(done, 8000));
    await route.continue();
  });
  await page.reload();
  await settled(page);
  await unfold(page);
  // Two breaks on Sunday, one on Monday, none on any other day.
  for (let n = 0; n < 7; n += 1) {
    const weekday = new Date(`${day(n)}T12:00:00Z`).getUTCDay();
    await expect(page.locator(`[data-date="${day(n)}"]`).getByText('Break', { exact: true })).toHaveCount([2, 1][weekday] ?? 0);
  }
  // A cancelled edit is forgotten.
  dialog = await open();
  await expect(dialog.getByLabel('Monday Break 1 From')).toHaveValue('15:00');
  await dialog.getByRole('button', { name: 'Remove break 1 on Monday' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  dialog = await open();
  await expect(dialog.getByLabel('Monday Break 1 From')).toHaveValue('15:00');
});

test('a task with no time is dragged onto the board', async ({ page }) => {
  const id = await seed({ tasks: [{ title: 'Huge', minutes: 9000, deadline: at(25, 12) }] });
  await openSchedule(page);
  await unfold(page);
  const item = page.locator('aside li[draggable=true]', { hasText: 'Huge' });
  await page.setViewportSize({ width: 1900, height: 1500 });
  await showHours(page, 9); // in the afternoon the board opens further down
  await expect(item).toBeVisible();
  const from = await item.boundingBox();
  const to = await pointAt(page, 2, 10);
  await page.mouse.move(from.x + 8, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.waitForTimeout(80);
  await page.mouse.up();
  await toast(page, /^Moved\./);
  expect(await pinsOf(id.Huge)).toEqual([at(2, 10)]);
});

test('menus and notifications open above the board', async ({ page }) => {
  await seed({ tasks: [{ title: 'Review' }], events: [EXAM] });
  await page.setViewportSize({ width: 1600, height: 800 });
  await openSchedule(page);
  await page.locator('[data-date]').first().evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 160));
  await page.getByRole('button', { name: 'Notifications' }).first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'notifications.png') });
  const covered = await page.getByRole('tabpanel').first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const bad = [];
    for (let y = r.top + 4; y < r.bottom - 4; y += 10) for (let x = r.left + 4; x < r.right - 4; x += 20) {
      if (document.elementFromPoint(x, y)?.closest('[data-date], [role=region]')) bad.push([x, y]);
    }
    return bad.length;
  });
  expect(covered).toBe(0);
});

test('day view, moving between days, filters, and no page errors', async ({ page, isolation }) => {
  const id = await seed({ tasks: [{ title: 'Review' }], events: [EXAM], pins: [{ task: 'Review', at: at(2, 10) }] });
  await openSchedule(page);
  await page.locator('button[title="Open this day"]').nth(2).click();
  await expect(page.locator('[data-date]')).toHaveCount(1);
  await showHours(page);
  await dragTo(page, 'Review', await pointAt(page, 2, 13));
  await toast(page, /^Moved\./);
  expect(await pinsOf(id.Review)).toEqual([at(2, 13)]);
  await page.getByRole('radio', { name: 'Week' }).click();
  await expect(page.locator(`[data-date="${day(2)}"]`)).toHaveCount(1);
  await page.getByLabel('Planned tasks').uncheck();
  await expect(card(page, 'Review')).toHaveCount(0);
  await page.getByLabel('Planned tasks').check();
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Next', exact: true }).first().click();
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(page.locator(`[data-date="${day(0)}"]`)).toHaveCount(1);
  expect(isolation.consoleErrors.filter((e) => /pageerror|Warning:|Invalid|same key/.test(e))).toEqual([]);
});

test('empty hours fold, a long task stays compact, and an empty day shows no Spaces', async ({ page }) => {
  await seed({ tasks: [{ title: 'UI design', minutes: 300 }], pins: [{ task: 'UI design', at: at(1, 9), minutes: 300 }] });
  await openSchedule(page, { view: 'day' });
  await expect(page.getByText('Nothing is planned in this period.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Schedule timeline' }).getByText('Schedule Lab')).toHaveCount(0);
  await page.screenshot({ path: path.join(SHOTS, 'day-empty.png') });
  await nextDay(page);
  const c = card(page, 'UI design');
  await expect(c).toBeVisible();
  expect((await c.boundingBox()).height).toBeLessThan(260);
  await expect(c.getByText(/5 ?h/)).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'day-long.png') });
  const fold = page.locator('[data-fold]');
  await expect(fold).toHaveCount(1);
  await fold.click();
  await expect(fold).toHaveCount(0);
  await page.getByRole('button', { name: 'Fold empty hours' }).click();
  await expect(fold).toHaveCount(1);
});

test('name and time never overlap while a long day scrolls', async ({ page }) => {
  await seed({
    tasks: [{ title: 'Long one', minutes: 240 }, ...[0, 1, 2, 3, 4, 5].map((i) => ({ title: `Small ${i}`, minutes: 30 }))],
    pins: [{ task: 'Long one', at: at(0, 9), minutes: 240 }].map((p) => ({ ...p, at: at(1, 9) })).concat([0, 1, 2, 3, 4, 5].map((i) => ({ task: `Small ${i}`, at: at(1, 13 + Math.floor(i / 2), (i % 2) * 30), minutes: 30 }))),
  });
  await page.setViewportSize({ width: 1366, height: 700 });
  await openSchedule(page, { view: 'day' });
  await nextDay(page);
  await expect(card(page, 'Long one')).toBeVisible();
  await page.getByRole('button', { name: /^Open the schedule|Enlarge/ }).click();
  const region = page.getByRole('dialog').getByRole('region', { name: 'Schedule timeline' });
  for (const top of [0, 30, 60, 90, 120, 160]) {
    await region.evaluate((el, y) => { el.scrollTop = y; }, top);
    const gap = await card(page, 'Long one').evaluate((el) => {
      const [name, time] = el.firstElementChild.children;
      return time.getBoundingClientRect().top - name.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  }
});

for (const view of ['week', 'day']) {
  test(`a one-minute task sits above the next one, not beside it (${view})`, async ({ page }) => {
    await seed({
      tasks: [{ title: 'Blink', minutes: 1 }, { title: 'Next up', minutes: 59 }],
      pins: [{ task: 'Blink', at: at(1, 9), minutes: 1 }, { task: 'Next up', at: at(1, 9, 1), minutes: 59 }],
    });
    await openSchedule(page, { view });
    if (view === 'day' || !(await card(page, 'Blink').count())) await nextDay(page);
    await expect(card(page, 'Blink')).toBeVisible();
    const [a, b] = [await card(page, 'Blink').boundingBox(), await card(page, 'Next up').boundingBox()];
    expect(Math.abs(a.x - b.x)).toBeLessThan(1);
    expect(Math.abs(a.width - b.width)).toBeLessThan(1);
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
    await page.locator(`[data-date="${day(1)}"]`).first().screenshot({ path: path.join(SHOTS, `one-minute-${view}.png`) });
  });
}

for (const width of [1600, 1000, 390]) {
  test(`day cards show whole rows only, never cut in half (${width}px)`, async ({ page }) => {
    const sizes = [60, 45, 30, 90, 120];
    await seed({
      tasks: sizes.map((minutes) => ({ title: `Job ${minutes}`, minutes, deadline: at(3, 21) })),
      pins: sizes.map((minutes, i) => ({ task: `Job ${minutes}`, at: at(1, 9 + i * 2), minutes })),
    });
    await page.setViewportSize({ width, height: 1250 });
    await openSchedule(page, { view: 'day' });
    await nextDay(page);
    await expect(card(page, 'Job 60')).toBeVisible();
    const cut = await page.locator('[data-date] [draggable] [role=button]').evaluateAll((els) => els.flatMap((el) => {
      const box = el.getBoundingClientRect();
      const details = el.querySelector('[data-details]');
      const rows = details ? [...details.children].map((c) => c.getBoundingClientRect()) : [];
      const limit = details?.getBoundingClientRect().bottom;
      const half = rows.some((r) => r.top < limit - 1 && r.bottom > limit + 1);
      return half || el.firstElementChild.getBoundingClientRect().bottom > box.bottom ? [el.textContent] : [];
    }));
    expect(cut).toEqual([]);
    if (width === 1600) await expect(card(page, 'Job 60').getByText('To do')).toBeInViewport();
    await page.locator('[data-date]').first().screenshot({ path: path.join(SHOTS, `day-cards-${width}.png`) });
  });
}

test('the one window of a scheduled task can edit and delete it', async ({ page }) => {
  const id = await seed({ tasks: [{ title: 'Editable', minutes: 60 }], pins: [{ task: 'Editable', at: at(1, 9) }] });
  await openSchedule(page);
  const details = async (title) => {
    await card(page, title).click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('dialog').getByText('Planned Time')).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Planned sessions')).toBeVisible();
  };
  await details('Editable');
  await page.getByRole('dialog').getByRole('button', { name: 'Edit', exact: true }).click();
  const title = page.getByRole('dialog').locator('input[type=text], input:not([type])').first();
  await expect(title).toHaveValue('Editable');
  await expect(page.getByRole('dialog', { name: 'Editable' })).toHaveCount(0); // it took the window's place
  await page.getByRole('dialog').getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Editable' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Editable' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await title.fill('Edited name');
  await page.getByRole('dialog').getByRole('button', { name: /save/i }).click();
  await expect(card(page, 'Edited name')).toBeVisible();
  expect(ok(await db.from('tasks').select('title').eq('id', id.Editable).single()).title).toBe('Edited name');
  await details('Edited name');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /trash|delete/i }).last().click();
  await expect(card(page, 'Edited name')).toHaveCount(0);
});

test('a deadline flag goes under the day headers while the week scrolls', async ({ page }) => {
  await seed({ tasks: [{ title: 'Flagged', minutes: 60, deadline: at(2, 10) }], pins: [{ task: 'Flagged', at: at(1, 9) }] });
  await page.setViewportSize({ width: 1366, height: 480 });
  await openSchedule(page);
  await page.getByRole('button', { name: /^Open the schedule|Enlarge/ }).click();
  const dialog = page.getByRole('dialog');
  await unfold(page);
  const flag = dialog.getByRole('button', { name: /Flagged/ }).filter({ hasNot: page.locator('[data-session]') }).and(dialog.locator('.bg-rose-50')).first();
  await expect(flag).toBeVisible();
  const onTop = await flag.evaluate((el) => {
    const region = el.closest('[role=region]');
    const head = region.querySelector('button[title="Open this day"]');
    region.scrollTop += el.getBoundingClientRect().top - head.getBoundingClientRect().top - 15;
    const r = el.getBoundingClientRect();
    const h = head.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
    return { under: r.top >= h.top && r.bottom <= h.bottom, header: Boolean(hit?.closest('button[title="Open this day"]')) };
  });
  await page.screenshot({ path: path.join(SHOTS, 'flag-under-header.png') });
  expect(onTop).toEqual({ under: true, header: true });
});

test('a task dragged over folded hours opens them and lands at an exact time', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 1000 }); // 3 PM stays on screen once the hours open
  const id = await seed({ tasks: [{ title: 'Review' }], pins: [{ task: 'Review', at: at(1, 9) }] });
  await openSchedule(page);
  const fold = page.locator('[data-fold]').first();
  const box = await card(page, 'Review').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 8, box.y + 14, { steps: 3 });
  const f = await fold.boundingBox();
  for (let i = 0; i < 8; i += 1) { await page.mouse.move(f.x + f.width / 2 + i, f.y + f.height / 2); await page.waitForTimeout(70); }
  await expect(page.locator('[data-fold]')).toHaveCount(0);
  const to = await pointAt(page, 2, 15);
  await page.mouse.move(to.x, to.y + 4, { steps: 6 });
  await page.waitForTimeout(80);
  await page.mouse.up();
  await toast(page, /^Moved\./);
  expect(await pinsOf(id.Review)).toEqual([at(2, 15)]);
});

test('shared tasks show who is on them, and can be shown alone', async ({ page }) => {
  const email = `mate.${EMAIL}`;
  const mate = ok(await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: 'Mona Ali', full_name: 'Mona Ali' } })).user;
  try {
    ok(await db.from('workspace_members').insert({ workspace_id: ws, user_id: mate.id, role: 'editor' }));
    const id = await seed({ tasks: [{ title: 'Together', minutes: 120 }, { title: 'Alone', minutes: 120 }], pins: [{ task: 'Together', at: at(1, 9), minutes: 120 }, { task: 'Alone', at: at(1, 12), minutes: 120 }] });
    ok(await db.from('task_assignees').insert({ task_id: id.Together, workspace_id: ws, user_id: mate.id, status: 'todo', estimated_minutes: 60 }));
    await openSchedule(page, { view: 'day' });
    await nextDay(page);
    await expect(card(page, 'Together').getByText('With Mona Ali')).toBeVisible();
    await expect(card(page, 'Alone').getByText(/With/)).toHaveCount(0);
    const cut = await card(page, 'Together').evaluate((el) => el.firstElementChild.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
    expect(cut).toBeLessThanOrEqual(0); // nothing is cut off at the bottom
    await page.screenshot({ path: path.join(SHOTS, 'shared.png') });
    await page.getByLabel('Shared tasks only').check();
    await expect(card(page, 'Alone')).toHaveCount(0);
    await expect(card(page, 'Together')).toBeVisible();
    await page.reload();
    await settled(page);
    await expect(page.getByLabel('Shared tasks only')).toBeChecked();
    await nextDay(page);
    await openTask(page, 'Together');
    await expect(page.getByRole('dialog').getByText('Mona Ali')).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, 'shared-details.png') });
  } finally {
    await db.auth.admin.deleteUser(mate.id);
  }
});

test('the large window works like the page: drag, details on top, full screen, Escape', async ({ page, isolation }) => {
  const id = await seed({ tasks: [{ title: 'Review' }], events: [EXAM], pins: [{ task: 'Review', at: at(1, 10) }] });
  await openSchedule(page);
  await page.getByRole('button', { name: /Enlarge/ }).click();
  const win = page.getByRole('dialog', { name: /schedule/i });
  await expect(win).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, 'window.png') });
  await unfold(page);
  await dragTo(page, 'Review', await pointAt(page, 2, 11));
  await toast(page, /^Moved\./);
  expect(await pinsOf(id.Review)).toEqual([at(2, 11)]);
  await card(page, 'Review').click();
  const details = page.getByRole('dialog', { name: 'Review' });
  await expect(details).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(win).toBeVisible();
  await win.getByRole('button', { name: 'Full screen' }).click();
  await expect(win.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
  await win.getByRole('button', { name: 'Hide the side panel' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, 'window-full.png') });
  await page.keyboard.press('Escape');
  await expect(win.getByRole('button', { name: 'Full screen', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(win).toHaveCount(0);
  await expect(card(page, 'Review')).toBeVisible();
  expect(isolation.consoleErrors.filter((e) => /pageerror|Warning:|Invalid|same key/.test(e))).toEqual([]);
});

test('the Space schedule follows the same rules, and a viewer can look but not move', async ({ page, browser }) => {
  const id = await seed({ tasks: [{ title: 'Review' }], events: [EXAM], links: [['Final exam', 'Review']], pins: [{ task: 'Review', at: at(1, 10) }] });
  const url = `app/w/${ws}/scheduler`;
  await openSchedule(page, { url });
  await showHours(page);
  await dragTo(page, 'Review', await pointAt(page, 4, 11));
  await toast(page, /prepares for "Final exam"/);
  expect(await pinsOf(id.Review)).toEqual([at(1, 10)]);

  const email = `view.${EMAIL}`;
  const viewer = ok(await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true })).user;
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, timezoneId: TZ });
  try {
    ok(await db.from('workspace_members').insert({ workspace_id: ws, user_id: viewer.id, role: 'viewer' }));
    const them = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const as = ok(await them.auth.signInWithPassword({ email, password: TEST_PASSWORD })).session;
    const other = await ctx.newPage();
    await openSchedule(other, { url, as });
    await expect(other.locator('[data-date]').getByText('Final exam')).toBeVisible();
    await expect(other.locator('[draggable=true]')).toHaveCount(0);
    await other.locator('button[title="Open this day"]').nth(1).click();
    await expect(other.locator(`[data-date="${day(1)}"]`).first()).toBeVisible();
    await expect(other.locator(`[data-date="${day(2)}"]`)).toHaveCount(0);
  } finally {
    await ctx.close();
    await db.auth.admin.deleteUser(viewer.id);
  }
});

for (const [name, o, size] of [
  ['week-en-light', {}, { width: 1600, height: 1250 }],
  ['week-ar-dark', { lang: 'ar', dark: true }, { width: 1600, height: 1250 }],
  ['laptop', {}, { width: 1366, height: 1250 }],
  ['phone-ar', { lang: 'ar' }, { width: 390, height: 1800 }],
]) {
  test(`looks right: ${name}`, async ({ page }) => {
    await page.setViewportSize(size);
    await seed({
      tasks: [{ title: 'Review chapter 5', minutes: 120 }, { title: 'Write the report', minutes: 240 }, { title: 'Quick check', minutes: 15, deadline: at(2, 15) }], events: [EXAM],
      links: [['Final exam', 'Review chapter 5']], pins: [{ task: 'Review chapter 5', at: at(1, 10), minutes: 120 }, { task: 'Write the report', at: at(2, 9), minutes: 240 }],
      hours: { 0: [{ start: '09:00', end: '13:00' }, { start: '13:30', end: '17:00' }], 1: [{ start: '09:00', end: '13:00' }, { start: '14:00', end: '16:00' }, { start: '16:15', end: '18:00' }], 2: [{ start: '09:00', end: '17:00' }], 3: [{ start: '10:00', end: '16:00' }], 4: [{ start: '09:00', end: '17:00' }], 5: [], 6: [] },
    });
    await openSchedule(page, o);
    await page.waitForTimeout(500);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.locator('[data-date]').first().evaluate((el) => window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 260));
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    expect(wide).toBeLessThanOrEqual(1);
    // Every planned task names its Space, and nothing in the card is cut off.
    const cards = await page.locator('[data-date] [draggable] [role=button]').evaluateAll((els) => els.map((el) => ({ space: el.querySelector('[data-task-space]')?.textContent || '', cut: el.firstElementChild.offsetHeight + 8 > el.clientHeight, text: el.textContent })));
    expect(cards.length).toBeGreaterThan(2);
    for (const c of cards) expect(c, c.text).toMatchObject({ space: 'Schedule Lab', cut: false });
  });
}
