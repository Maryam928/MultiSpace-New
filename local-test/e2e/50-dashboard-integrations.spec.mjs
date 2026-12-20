// E2E-03 / E2E-12 / E2E-14: Dashboard, Connected Apps and the two daily goals.
import { adminClient, asUser, ids, test, expect, loggedInAs, login, logout, kind, settled, mainText, gate, requestUserId, userKeyOf, simulatedFeed, appNotificationsText, CORS, FEEDS } from './helpers.mjs';

test('E2E-03 (negative) a Connected-App feed still loading for the Owner never reaches the next account', async ({ page }, testInfo) => {
  kind(testInfo, 'real client logic (IntegrationsContext) + SIMULATED app-feed provider response (held in flight)');
  const hold = gate();
  let ownerHeld = false;
  let released = false;
  const calls = [];
  await page.route('**/functions/v1/app-feed', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const who = userKeyOf(requestUserId(route.request()));
    calls.push(`${who}${released ? '(after release)' : '(before release)'}`);
    if (who === 'owner' && !ownerHeld) { ownerHeld = true; await hold.wait(); }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(simulatedFeed(who)) }).catch(() => {});
  });

  await login(page, 'owner');
  await expect.poll(() => ownerHeld, { timeout: 15_000, message: 'the Owner\'s Gmail feed request started' }).toBe(true);
  await logout(page);
  await login(page, 'editor');
  await settled(page);
  await appNotificationsText(page);                 // keep the Apps tab of the bell menu open
  released = true;
  hold.open();                                      // the Owner's slow provider answer arrives now
  let leakAt = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {                  // watch continuously: a leak may be short-lived
    const text = await page.locator('body').innerText().catch(() => '');
    if (text.includes(FEEDS.owner.marker)) { leakAt = Date.now() - t0; break; }
    await page.waitForTimeout(100);
  }
  const editorBefore = calls.filter((c) => c === 'editor(before release)').length;
  testInfo.annotations.push({ type: 'evidence', description: `feed requests: ${calls.join(' → ')}; Editor requests before release: ${editorBefore}; Owner marker seen by Editor: ${leakAt === null ? 'never (8 s watched)' : `yes, ${leakAt} ms after release`}` });
  expect(leakAt, 'the Owner\'s private mail subject must never be shown to the Editor').toBeNull();
  expect(calls.some((c) => c.startsWith('editor')), 'the Editor gets their own feed').toBe(true);
});

test('E2E-12 one Dashboard load does not repeat the same request', async ({ page }, testInfo) => {
  kind(testInfo, 'real app + real local Supabase (request log)');
  await login(page, 'owner');
  await settled(page);
  const seen = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.port !== '55321' || r.method() === 'OPTIONS') return;
    const m = u.pathname.match(/\/(rest\/v1\/rpc|rest\/v1|functions\/v1|storage\/v1\/object\/list)\/([^/?]+)/);
    if (m) seen.push(`${m[1].replace('rest/v1', 'rest')}/${m[2]}`);
  });
  await page.reload();
  await settled(page);
  await page.waitForTimeout(3000);
  const counts = seen.reduce((acc, k) => ({ ...acc, [k]: (acc[k] || 0) + 1 }), {});
  const repeated = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 1));
  testInfo.annotations.push({ type: 'evidence', description: `total=${seen.length}; repeated=${JSON.stringify(repeated)}` });
  expect(repeated, 'each resource is requested once per load').toEqual({});
});

// Product decision (2026-12-16): two separate goals. The Dashboard goal counts tasks completed
// today; the Focus page goal counts focus sessions. Each must say what it counts, keep its own
// number, and move only with its own unit.
test('E2E-14 the Dashboard tasks goal and the Focus sessions goal are separate and clearly named', async ({ page }, testInfo) => {
  kind(testInfo, 'real app UI + real local Supabase');
  test.setTimeout(150_000);
  const { asUser, ids, waitForMain, readStable, mainText } = await import('./helpers.mjs');
  const read = async () => {
    await page.goto('app');
    await waitForMain(page, [/Today's tasks goal \d+\/\d+/, /Lab Shared/]);
    const d = await readStable(page, async () => (await mainText(page)).match(/Today's tasks goal (\d+)\/(\d+)/).slice(1, 3));
    await page.goto('app/focus');
    await waitForMain(page, [/Focus sessions goal\s*−?\s*\d+\/\d+/]);
    // Focus history loads after the page: read once it stops changing.
    const f = await readStable(page, async () => (await mainText(page)).match(/Focus sessions goal\s*−?\s*(\d+)\/(\d+)/).slice(1, 3));
    return { dash: Number(d[0]), dashGoal: Number(d[1]), focus: Number(f[0]), focusGoal: Number(f[1]) };
  };
  await login(page, 'owner');
  const first = await read();
  // Raise only the Focus goal: the Dashboard goal must not follow.
  await page.getByRole('button', { name: 'Raise the sessions goal' }).click();
  // One more completed focus session (no task): only the Focus count may move.
  const owner = await asUser('owner');
  const now = Date.now();
  const ins = await owner.from('focus_sessions').insert({ user_id: ids().uid.owner, elapsed_seconds: 1500, planned_seconds: 1500, ended_reason: 'completed', client_session_key: `e2e14-${now}`, started_at: new Date(now - 1_500_000).toISOString(), ended_at: new Date(now).toISOString() });
  expect(ins.error, 'the test focus session is saved').toBeNull();
  const second = await read();
  testInfo.annotations.push({ type: 'evidence', description: `before: tasks ${first.dash}/${first.dashGoal}, sessions ${first.focus}/${first.focusGoal} ; after raising the Focus goal and +1 focus session: tasks ${second.dash}/${second.dashGoal}, sessions ${second.focus}/${second.focusGoal}` });
  expect(second.focusGoal, 'the Focus goal changed').toBe(first.focusGoal + 1);
  expect(second.dashGoal, 'the Dashboard goal is not changed by the Focus goal').toBe(first.dashGoal);
  expect(second.focus, 'a focus session counts toward the sessions goal').toBe(first.focus + 1);
  expect(second.dash, 'a focus session is not a completed task').toBe(first.dash);
});

test('APPS-01 the Connected Apps page shows the account\'s own simulated feed only', async ({ page, isolation }, testInfo) => {
  kind(testInfo, 'real client logic + SIMULATED provider response');
  await login(page, 'editor');
  await page.goto('app/apps');
  await settled(page);
  const body = await appNotificationsText(page);
  testInfo.annotations.push({ type: 'evidence', description: `feed calls: ${isolation.feedCalls.join(',')}` });
  expect(body).toContain(FEEDS.editor.marker);
  expect(body).not.toContain(FEEDS.owner.marker);
});

test('NOTIF-02 app notifications live in the top bar only, with their source, even behind many newer site ones', async ({ page }, testInfo) => {
  kind(testInfo, 'real app + real local Supabase');
  const admin = adminClient();
  const user = ids().uid.owner;
  const tag = `notif02-${Date.now()}`;
  const row = (n, over) => ({ user_id: user, app_id: 'multispace', title: 'Newer', source_notification_id: `${tag}-${n}`, source_metadata: { kind: 'task_assigned', task_title: `Newer ${n}` }, created_at: new Date(Date.now() - n * 1000).toISOString(), ...over });
  const { error } = await admin.from('app_notifications').insert([
    ...Array.from({ length: 25 }, (_, n) => row(n)),
    row(99, { app_id: 'youtube', title: 'Older video', body: 'New video from Test Channel', source_metadata: {}, created_at: new Date(Date.now() - 3_600_000).toISOString() }),
  ]);
  expect(error).toBeNull();
  try {
    await login(page, 'owner');
    await settled(page);
    await expect(page.locator('main').getByRole('heading', { name: 'Quick launch' })).toBeVisible();
    await expect(page.locator('main').getByRole('button', { name: /notifications/i })).toHaveCount(0);
    const text = await appNotificationsText(page);
    expect(text).toContain('Older video');
    expect(text).toContain('New video from Test Channel');
    await page.screenshot({ path: testInfo.outputPath('apps-tab.png') });
  } finally {
    await admin.from('app_notifications').delete().like('source_notification_id', `${tag}-%`);
  }
});

for (const lang of ['en', 'ar']) {
  test(`today's plan lists up to six tasks and leaves no gap below them (${lang})`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    kind(testInfo, 'real app UI (layout)');
    const db = await asUser('owner');
    const { data: space } = await db.from('tasks').select('workspace_id').eq('id', ids().task.t5).single();
    const due = (n) => new Date(Date.now() + (n + 2) * 86_400_000).toISOString();
    const added = await db.from('tasks').insert([1, 2, 3, 4, 5, 6].map((n) => ({
      user_id: ids().uid.owner, workspace_id: space.workspace_id, title: `Plan row ${n}`, status: 'todo', priority: 3, estimated_minutes: 30, deadline: due(n),
    }))).select('id');
    expect(added.error).toBeNull();
    try {
      await loggedInAs(page, 'owner', lang, async () => {
        for (const width of [1440, 1000, 390]) {
          await page.setViewportSize({ width, height: 1400 });
          await page.goto('app');
          await settled(page);
          await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${lang}`));
          const rows = page.locator('#focus ul > li');
          await expect(rows, `${width}px`).toHaveCount(5); // and the large "up next" card
          const { gap, wide } = await page.locator('#focus').evaluate((card) => {
            const list = card.querySelector('ul');
            return {
              gap: Math.round(list.parentElement.getBoundingClientRect().bottom - list.lastElementChild.getBoundingClientRect().bottom),
              wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            };
          });
          expect(gap, `${width}px`).toBeLessThanOrEqual(1);
          expect(wide, `${width}px`).toBe(false);
          await page.screenshot({ path: testInfo.outputPath(`plan-${lang}-${width}.png`) });
        }
      });
    } finally {
      await db.from('tasks').delete().in('id', (added.data || []).map((t) => t.id));
    }
  });
}
