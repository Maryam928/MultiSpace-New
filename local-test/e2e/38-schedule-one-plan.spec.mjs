// One schedule per account, in the real pages: the timer, the general schedule and every Space
// read the same sessions, and none of them moves or deletes an approved one by itself.
// Only the browser's clock is moved. Runs as its own fictional accounts, removed at the end.
import { createClient } from '@supabase/supabase-js';
import { TEST_PASSWORD } from '../fixtures/fixtures.mjs';
import { readLocalEnv } from '../lib/safety.mjs';
import { adminClient, expect, settled, test } from './helpers.mjs';

const TZ = 'Africa/Cairo';
const db = adminClient();
const env = readLocalEnv();
const ok = (res) => { if (res.error) throw new Error(res.error.message); return res.data; };
// Day 0 is the coming Sunday (never today), so a run gives the same week whatever the date is.
const SUNDAY = (() => { const d = new Date(Date.now() + 864e5); while (d.getUTCDay()) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
const at = (n, h, m = 0) => {
  const guess = Date.parse(`${SUNDAY}T00:00:00Z`) + n * 864e5 + h * 36e5 + m * 6e4;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(guess).map((x) => [x.type, Number(x.value)]));
  return new Date(2 * guess - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)).toISOString();
};
const people = [];

async function person(name) {
  const email = `one.${name}.${Date.now()}.${process.pid}@multispace.test`;
  const made = await db.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: name, full_name: name } });
  if (made.error) throw made.error;
  const client = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const session = ok(await client.auth.signInWithPassword({ email, password: TEST_PASSWORD })).session;
  const uid = made.data.user.id;
  const ws = {};
  for (const k of ['A', 'B']) ws[k] = ok(await db.from('workspaces').insert({ user_id: uid, name: `${name} ${k}`, type: 'study', color: 'sky' }).select('id').single()).id;
  people.push({ uid, ws, client, session: { ...session, expires_at: session.expires_at + 60 * 86400 } });
  return people.at(-1);
}

async function addTask(who, t, id) {
  const ws = who.ws[t.space || 'A'];
  const row = ok(await db.from('tasks').insert({ user_id: who.uid, workspace_id: ws, title: t.title, status: 'todo', priority: t.p ?? 3, estimated_minutes: t.min, original_estimated_minutes: t.min, deadline: t.due ?? null, arrival_at: at(0, 8) }).select('id').single());
  id[t.title] = row.id;
  const on = t.people || [{ uid: who.uid, min: t.min }];
  ok(await db.from('task_assignees').upsert(on.map((a) => ({ task_id: row.id, workspace_id: ws, user_id: a.uid, status: 'todo', estimated_minutes: a.min, original_estimated_minutes: a.min })), { onConflict: 'task_id,user_id' }));
  if (!on.some((a) => a.uid === who.uid)) ok(await db.from('task_assignees').delete().eq('task_id', row.id).eq('user_id', who.uid));
}
const wait = async (who, id, task, before) => ok(await db.from('task_dependencies').insert({ task_id: id[task], depends_on_task_id: id[before], workspace_id: who.ws.A }));
async function seed(who, tasks, deps = []) {
  for (const table of ['focus_sessions', 'planning_pinned_blocks', 'important_events', 'tasks']) ok(await db.from(table).delete().eq('user_id', who.uid));
  ok(await db.from('profiles').update({ ui_preferences: {}, preferred_language: 'en' }).eq('id', who.uid));
  const hours = [{ start: '09:00', end: '17:00' }];
  ok(await db.from('planning_availability').upsert({ user_id: who.uid, time_zone: TZ, days: { 0: hours, 1: hours, 2: hours, 3: hours, 4: hours, 5: [], 6: [] }, breaks: [], unavailable: [] }));
  const id = {};
  for (const t of tasks) await addTask(who, t, id);
  for (const [task, before] of deps) await wait(who, id, task, before);
  return id;
}

const authKey = `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`;
const GLOBAL = 'app/schedule';
const space = (who, k) => `app/w/${who.ws[k]}/scheduler`;
async function open(page, who, url = GLOBAL) {
  await page.clock.install({ time: new Date(at(0, 8, 50)) });
  await page.addInitScript(([u, key, value]) => {
    localStorage.setItem('ms-lang', 'en');
    localStorage.setItem(`ms-schedule-guide-seen:${u}`, '1');
    if (!localStorage.getItem(`ms-schedule-view:${u}`)) localStorage.setItem(`ms-schedule-view:${u}`, 'week');
    if (!localStorage.getItem(key)) localStorage.setItem(key, value);
  }, [who.uid, authKey, JSON.stringify(who.session)]);
  await go(page, who, url);
}
const stored = (page, who) => page.evaluate((u) => JSON.parse(localStorage.getItem(`ms-planning-sessions:${u}`) || 'null')?.sessions || [], who.uid);
/** Until the remembered sessions stop changing. */
async function steady(page, who) {
  let last = null;
  for (let i = 0, same = 0; i < 24 && same < 4; i += 1) {
    const now = JSON.stringify(await stored(page, who));
    same = now === last ? same + 1 : 0;
    last = now;
    await page.waitForTimeout(250);
  }
}
async function go(page, who, url) {
  await page.goto(url);
  await expect(page.locator('[data-date]').first()).toBeVisible({ timeout: 25_000 });
  await settled(page);
  await steady(page, who);
}
async function accept(page, who) {
  await page.getByRole('button', { name: /^Update plan$/ }).first().click();
  await expect.poll(async () => (await stored(page, who)).some((s) => s.accepted)).toBe(true);
  await steady(page, who);
}
const nowOf = (page) => page.evaluate(() => Date.now());
/** The approved sessions still ahead, as "id start end", without those of `but`. */
async function approved(page, who, but = []) {
  const now = await nowOf(page);
  return (await stored(page, who)).filter((s) => s.accepted && !s.cut && Date.parse(s.end) > now && !but.includes(s.taskId)).map((s) => `${s.id} ${s.start} ${s.end}`).sort();
}
/** Those of `before` that have not ended yet: what must still be there, untouched. */
const ahead = async (page, before) => { const now = await nowOf(page); return before.filter((x) => Date.parse(x.split(' ')[2]) > now); };
async function unmoved(page, who, before, but) {
  const list = await approved(page, who, but);
  expect(await ahead(page, before)).toEqual(list.filter((x) => before.includes(x)));
  expect((await ahead(page, before)).every((x) => list.includes(x))).toBe(true);
}
async function noOverlap(page, who) {
  const now = await nowOf(page);
  const list = (await stored(page, who)).filter((s) => Date.parse(s.end) > now && !s.cut).sort((a, b) => a.start.localeCompare(b.start));
  expect(list.filter((s, i) => i && s.start < list[i - 1].end).map((s) => s.id)).toEqual([]);
}
const times = async (page, who) => (await stored(page, who)).map((s) => `${s.taskId} ${s.start} ${s.end}`).sort();
const button = (page, name) => page.getByRole('dialog').getByRole('button', { name, exact: true });
const timerNow = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('ms-focus-session') || 'null'));
async function startFromFocus(page, title) {
  await page.goto('app/focus');
  await page.getByRole('button', { name: new RegExp(title) }).first().click();
  await expect.poll(async () => Boolean((await timerNow(page))?.activeTaskId)).toBe(true);
  await settled(page);
  await page.getByRole('button', { name: 'Start focus' }).click();
  await expect.poll(async () => (await timerNow(page)).running).toBe(true);
  await page.waitForTimeout(1200);
}
async function stopFromFocus(page, finished = false) {
  await page.goto('app/focus');
  await settled(page);
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('button', { name: finished ? 'Yes, finished' : 'Not yet' }).click();
  await settled(page);
  await page.waitForTimeout(800);
}

test.describe.configure({ timeout: 280_000 });
test.beforeAll(async () => { await person('Nour'); await person('Omar'); });
test.afterAll(async () => { for (const p of people) await db.auth.admin.deleteUser(p.uid); });

const WEEK = [{ title: 'Thesis', p: 1, min: 240, due: at(4, 17) }, { title: 'Essay', p: 2, min: 60, due: at(0, 17) }, { title: 'Mailing', p: 2, min: 120, due: at(2, 17) }, { title: 'Tidy', p: 3, min: 60 }];
for (const place of ['the schedule', 'the Focus page']) {
  test(`a timer started late from ${place} leaves the next approved session alone: start, pause, stop, finish`, async ({ page }) => {
    const [me] = people;
    const id = await seed(me, WEEK);
    await open(page, me);
    await accept(page, me);
    const before = await approved(page, me, [id.Essay]);
    expect(before.some((x) => x.includes(at(0, 10)))).toBe(true); // one is right after it
    await page.clock.fastForward('12:00');
    await settled(page);
    if (place === 'the schedule') {
      await page.locator('[data-session]', { hasText: 'Essay' }).first().click();
      await button(page, 'Start').click();
    } else await startFromFocus(page, 'Essay');
    await page.waitForTimeout(1500);
    await steady(page, me);
    await unmoved(page, me, before, [id.Essay]);
    await go(page, me, GLOBAL);
    await unmoved(page, me, before, [id.Essay]);
    await page.clock.fastForward('05:00');
    await steady(page, me);
    await page.locator('[data-session]', { hasText: 'Essay' }).first().click();
    await button(page, 'Pause').click();
    await page.waitForTimeout(1000);
    await steady(page, me);
    await unmoved(page, me, before, [id.Essay]);
    await stopFromFocus(page, place === 'the schedule');
    await go(page, me, GLOBAL);
    await unmoved(page, me, before, [id.Essay]);
    await go(page, me, space(me, 'A'));
    await unmoved(page, me, before, [id.Essay]);
    await noOverlap(page, me);
  });
}

test('a timer on a low task over a day full of important sessions moves none of them, before or after it', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, [{ title: 'Morning due', p: 1, min: 120, due: at(0, 12) }, { title: 'Afternoon due', p: 2, min: 120, due: at(0, 15) }, { title: 'Evening due', p: 2, min: 150, due: at(0, 17) }, { title: 'Side low', p: 3, min: 180, due: at(4, 17) }, { title: 'Tomorrow high', p: 1, min: 120, due: at(1, 17) }]);
  await open(page, me);
  await accept(page, me);
  const before = await approved(page, me, [id['Side low']]);
  await page.clock.fastForward('12:00');
  await startFromFocus(page, 'Side low');
  await unmoved(page, me, before, [id['Side low']]);
  await page.clock.fastForward('30:00');
  for (const url of [GLOBAL, space(me, 'A'), GLOBAL]) {
    await go(page, me, url);
    await unmoved(page, me, before, [id['Side low']]);
  }
  await page.clock.fastForward('29:00'); // over the end of the first important session
  await steady(page, me);
  await unmoved(page, me, before, [id['Side low']]);
  await stopFromFocus(page);
  await go(page, me, GLOBAL);
  await unmoved(page, me, before, [id['Side low']]);
  // The hour that passed without work is planned again, in a free time.
  const planned = (await stored(page, me)).filter((s) => s.taskId === id['Morning due'] && !s.cut && Date.parse(s.end) > Date.parse(at(0, 10, 2))).reduce((n, s) => n + s.minutes, 0);
  expect(planned).toBe(120);
  await noOverlap(page, me);
  await page.reload();
  await steady(page, me);
  await unmoved(page, me, before, [id['Side low']]);
});

const TWO = [{ title: 'Report', p: 1, min: 120, due: at(0, 17) }, { title: 'Budget', p: 2, min: 180, due: at(1, 17), space: 'B' }, { title: 'Slides', p: 2, min: 240, due: at(4, 17) }, { title: 'Emails', p: 3, min: 90, space: 'B' }, { title: 'Reading', p: 3, min: 180 }, { title: 'Course', p: 1, min: 120, due: at(2, 17), space: 'B' }];
test('one plan, whichever page is open: general, Space, Space, general, before and after approving', async ({ page }) => {
  const [me] = people;
  await seed(me, TWO);
  await open(page, me);
  const plan = await times(page, me);
  expect(plan.length).toBeGreaterThan(6);
  for (const url of [space(me, 'A'), space(me, 'B'), GLOBAL, space(me, 'B'), space(me, 'A'), GLOBAL]) {
    await go(page, me, url);
    await noOverlap(page, me);
    expect(await times(page, me)).toEqual(plan);
  }
  await accept(page, me);
  const saved = await stored(page, me);
  for (const url of [space(me, 'B'), space(me, 'A'), GLOBAL]) {
    await go(page, me, url);
    expect(await stored(page, me)).toEqual(saved);
    await page.reload();
    await steady(page, me);
    expect(await stored(page, me)).toEqual(saved);
  }
  // Closed and opened again: the same sessions.
  const again = await page.context().newPage();
  await page.close();
  await open(again, me, space(me, 'A'));
  expect(await stored(again, me)).toEqual(saved);
});

test('a Space shows its own part of that plan, and approving it approves only that part', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, TWO);
  const inB = [id.Budget, id.Emails, id.Course];
  await open(page, me, space(me, 'B'));
  await expect(page.locator('[data-session]', { hasText: /Budget/ }).first()).toBeVisible();
  await expect(page.locator('[data-session]', { hasText: /Report|Slides|Reading/ })).toHaveCount(0);
  await accept(page, me);
  const list = await stored(page, me);
  expect(list.filter((s) => s.accepted !== inB.includes(s.taskId)).map((s) => s.id)).toEqual([]);
  await noOverlap(page, me);
  const mine = await approved(page, me);
  await go(page, me, GLOBAL);
  await accept(page, me); // the general one plans the rest again; this is the button that may move sessions
  await go(page, me, space(me, 'A'));
  const all = await approved(page, me);
  await accept(page, me);
  const outside = (x) => inB.some((taskId) => x.includes(taskId));
  expect((await approved(page, me)).filter(outside)).toEqual(all.filter(outside));
  expect(mine.length).toBeGreaterThan(0);
  await noOverlap(page, me);
});

test('work that waits for another person is not planned anywhere until every part is finished', async ({ page }) => {
  const [me, mate] = people;
  await db.from('workspace_members').upsert({ workspace_id: me.ws.A, user_id: mate.uid, role: 'editor' });
  const id = await seed(me, [
    { title: 'Omar part', p: 1, min: 180, due: at(1, 17), people: [{ uid: mate.uid, min: 180 }] },
    { title: 'After Omar', p: 2, min: 120, due: at(2, 17) },
    { title: 'Joint', p: 1, min: 60, due: at(1, 17), people: [{ uid: me.uid, min: 60 }, { uid: mate.uid, min: 300 }] },
    { title: 'Review', p: 2, min: 60, due: at(3, 17) },
    { title: 'Mine', p: 2, min: 180, due: at(4, 17) },
  ], [['After Omar', 'Omar part'], ['Review', 'Joint']]);
  const planned = async (task) => (await stored(page, me)).filter((s) => s.taskId === id[task]).reduce((n, s) => n + s.minutes, 0);
  await open(page, me);
  for (const url of [GLOBAL, space(me, 'A'), GLOBAL]) {
    await go(page, me, url);
    expect([await planned('After Omar'), await planned('Review'), await planned('Joint'), await planned('Mine')]).toEqual([0, 0, 60, 180]);
    await expect(page.getByText(/Omar part/).first()).toBeVisible(); // says what it waits for
  }
  await accept(page, me);
  const before = await approved(page, me);
  // My own part done: the other person's five hours are still open.
  ok(await db.from('task_assignees').update({ status: 'done' }).eq('task_id', id.Joint).eq('user_id', me.uid));
  for (const url of [GLOBAL, space(me, 'A')]) {
    await go(page, me, url);
    expect(await planned('Review')).toBe(0);
  }
  // Omar finishes both: now they are planned, the same on every page, and nothing approved moved.
  ok(await db.from('task_assignees').update({ status: 'done' }).eq('user_id', mate.uid));
  await go(page, me, space(me, 'A'));
  expect([await planned('After Omar'), await planned('Review')]).toEqual([120, 60]);
  await unmoved(page, me, before.filter((x) => !x.includes(id.Joint)), [id.Joint]);
  const saved = await stored(page, me);
  await go(page, me, GLOBAL);
  expect(await stored(page, me)).toEqual(saved);
});

test('an approved session whose task starts waiting for someone stays where it is on every page', async ({ page }) => {
  const [me, mate] = people;
  await db.from('workspace_members').upsert({ workspace_id: me.ws.A, user_id: mate.uid, role: 'editor' });
  const id = await seed(me, [{ title: 'Omar part', p: 1, min: 180, due: at(1, 17), people: [{ uid: mate.uid, min: 180 }] }, { title: 'After Omar', p: 2, min: 120, due: at(2, 17) }, { title: 'Mine', p: 2, min: 180, due: at(4, 17) }]);
  await open(page, me);
  await accept(page, me);
  const saved = await approved(page, me);
  expect(saved.filter((x) => x.includes(id['After Omar'])).length).toBe(2);
  await wait(me, id, 'After Omar', 'Omar part');
  for (const url of [GLOBAL, space(me, 'A'), space(me, 'B'), GLOBAL]) {
    await go(page, me, url);
    expect(await approved(page, me)).toEqual(saved);
  }
});

test('an isolated Space keeps its own schedule, and neither one lands on the other', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, TWO);
  const inB = [id.Budget, id.Emails, id.Course];
  ok(await db.from('space_user_preferences').upsert({ user_id: me.uid, workspace_id: me.ws.B, is_isolated: true }, { onConflict: 'user_id,workspace_id' }));
  try {
    await open(page, me, space(me, 'B'));
    await accept(page, me);
    const own = await approved(page, me);
    expect(own.length).toBeGreaterThan(0);
    await go(page, me, GLOBAL);
    await expect(page.locator('[data-session]', { hasText: /Budget|Emails|Course/ })).toHaveCount(0);
    await accept(page, me);
    await noOverlap(page, me);
    const all = await approved(page, me);
    for (const url of [space(me, 'B'), space(me, 'A'), GLOBAL]) {
      await go(page, me, url);
      expect(await approved(page, me)).toEqual(all);
    }
    expect(all.filter((x) => inB.some((t) => x.includes(t)))).toEqual(own);
  } finally {
    await db.from('space_user_preferences').delete().eq('user_id', me.uid);
  }
});

test('a suspended Space keeps its approved sessions and moves nobody; after it is resumed nothing overlaps', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, TWO);
  const inB = [id.Budget, id.Emails, id.Course];
  const suspend = async (on) => ok(await me.client.rpc('set_space_suspended', { p_workspace_id: me.ws.B, p_suspended: on }));
  await open(page, me);
  await accept(page, me);
  const all = await approved(page, me);
  const frozen = all.filter((x) => inB.some((t) => x.includes(t)));
  expect(frozen.length).toBeGreaterThan(0);
  try {
    await suspend(true);
    await go(page, me, GLOBAL);
    await expect(page.locator('[data-session]', { hasText: /Budget|Emails|Course/ })).toHaveCount(0);
    expect(await approved(page, me)).toEqual(all);
    // Its time is free meanwhile: new work may use it.
    await addTask(me, { title: 'Urgent', p: 1, min: 120, due: at(0, 17) }, id);
    await go(page, me, GLOBAL);
    const during = await approved(page, me, [id.Urgent]);
    expect(frozen.every((x) => during.includes(x))).toBe(true);
    await go(page, me, space(me, 'A'));
    expect(await approved(page, me, [id.Urgent])).toEqual(during);
  } finally {
    await suspend(false);
  }
  await go(page, me, GLOBAL);
  await noOverlap(page, me);
  const after = await approved(page, me);
  for (const url of [space(me, 'B'), GLOBAL]) {
    await go(page, me, url);
    expect(await approved(page, me)).toEqual(after);
  }
});

test('urgent work added in one Space says so there, in the Space whose session moved, and on the general schedule', async ({ page }) => {
  const [me] = people;
  const id = await seed(me, [{ title: 'Report', p: 2, min: 240, due: at(0, 17) }, { title: 'Slides', p: 3, min: 480, due: at(1, 17) }, { title: 'Budget', p: 3, min: 120, due: at(3, 17), space: 'B' }]);
  await open(page, me);
  await accept(page, me);
  const before = await approved(page, me);
  const elsewhere = page.getByText('Approved sessions in your other Spaces moved to make room.');
  const named = page.getByText('Moved to make room: Slides.');
  await go(page, me, space(me, 'B'));
  await expect(elsewhere).toHaveCount(0);
  await addTask(me, { title: 'Urgent', p: 1, min: 180, due: at(0, 17), space: 'B' }, id);
  await go(page, me, space(me, 'B'));
  expect((await approved(page, me)).filter((x) => before.includes(x)).length).toBeLessThan(before.length);
  await expect(elsewhere).toBeVisible();
  await expect(page.locator('main').getByText(/Slides/)).toHaveCount(0); // not named in another Space
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.getByRole('button', { name: 'See the full schedule' }).click();
  await expect(named).toBeVisible();
  await go(page, me, space(me, 'A'));
  await expect(named).toBeVisible();
  await expect(elsewhere).toHaveCount(0);
  // Updating the plan where the urgent task is ends the note there; nothing else moves.
  await go(page, me, space(me, 'B'));
  const settledPlan = (await approved(page, me)).filter((x) => x.includes(id.Slides) || x.includes(id.Report));
  await accept(page, me);
  await expect(elsewhere).toHaveCount(0);
  expect((await approved(page, me)).filter((x) => x.includes(id.Slides) || x.includes(id.Report))).toEqual(settledPlan);
});
