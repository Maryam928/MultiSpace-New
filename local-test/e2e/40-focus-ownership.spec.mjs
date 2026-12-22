// FOCUS: the running timer belongs to the account that started it.
import { test, expect, loggedInAs, login, logout, kind, settled, mainText, ids, adminClient } from './helpers.mjs';

const UI = 'real app UI (FocusContext) + real local Supabase (focus_sessions, owner-guard trigger)';

async function startOwnerFocus(page) {
  await login(page, 'owner');
  await page.goto('app/focus');
  await settled(page);
  await page.getByText('Study chapter 4', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Start focus' }).click();
  await expect.poll(async () => (await mainText(page)).includes('25:00 of 25:00'), { timeout: 8_000 }).toBe(false);
  await page.waitForTimeout(2500);
}

test('FOCUS-01 signing out stops the Owner\'s timer; the next account starts clean and nothing is saved for it', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  const admin = adminClient();
  const since = new Date().toISOString();
  await startOwnerFocus(page);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('ms-focus-session') || 'null'));
  expect(stored?.ownerUserId, 'the running state records its owner').toBe(F.uid.owner);

  await logout(page);
  const afterLogout = await page.evaluate(() => localStorage.getItem('ms-focus-session'));
  testInfo.annotations.push({ type: 'evidence', description: `timer state after sign-out: ${afterLogout ? 'still stored' : 'cleared'}` });

  await login(page, 'editor');
  await page.goto('app/focus');
  await settled(page);
  await expect(page.locator('main')).not.toHaveText(/^\s*Loading\s*$/, { timeout: 20_000 }); // the page's own code has arrived
  const text = await mainText(page);
  await page.waitForTimeout(3000);
  const rows = (await admin.from('focus_sessions').select('user_id, task_id').gte('created_at', since)).data || [];
  const editorRows = rows.filter((r) => r.user_id === F.uid.editor);
  const foreign = rows.filter((r) => r.task_id === F.task.t5 && r.user_id !== F.uid.owner);
  testInfo.annotations.push({ type: 'evidence', description: `new focus rows since start: ${rows.length} (editor: ${editorRows.length}, on Owner task by others: ${foreign.length})` });

  expect(afterLogout, 'signing out clears the timer').toBeNull();
  expect(text).toContain('25:00');
  expect(text).not.toContain('Study chapter 4');
  expect(editorRows).toEqual([]);
  expect(foreign).toEqual([]);
});

test('FOCUS-02 (negative) another account\'s stored running timer is never adopted or saved', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  const admin = adminClient();
  await startOwnerFocus(page);
  const ownerState = await page.evaluate(() => localStorage.getItem('ms-focus-session'));
  await logout(page);
  const since = new Date().toISOString();
  await login(page, 'editor');
  // Simulate a leftover/foreign state (e.g. from a stale tab): put the Owner's running state back.
  await page.evaluate((s) => localStorage.setItem('ms-focus-session', s), ownerState);
  await page.goto('app/focus');
  await settled(page);
  await page.waitForTimeout(3000);
  const text = await mainText(page);
  const rows = (await admin.from('focus_sessions').select('user_id, task_id').gte('created_at', since)).data || [];
  testInfo.annotations.push({ type: 'evidence', description: `focus rows written after injecting the Owner state: ${rows.length}` });
  expect(text).toContain('25:00');
  expect(text).not.toContain('Study chapter 4');
  expect(rows.filter((r) => r.user_id === F.uid.editor || (r.task_id === F.task.t5 && r.user_id !== F.uid.owner))).toEqual([]);
});

test('FOCUS-03 (negative) the database refuses a focus session saved for another user', async ({}, testInfo) => {
  kind(testInfo, 'real local Postgres + RLS');
  const F = ids();
  const { asUser } = await import('./helpers.mjs');
  const editor = await asUser('editor');
  const res = await editor.from('focus_sessions').insert({ user_id: F.uid.owner, task_id: F.task.t5, elapsed_seconds: 60, ended_reason: 'completed' }).select('id');
  testInfo.annotations.push({ type: 'evidence', description: `insert as the Owner: ${res.error?.code || 'accepted'}` });
  expect(res.error).not.toBeNull();
});

test('FOCUS-04 (negative, NEW) a user cannot log focus time on a task they cannot see', async ({}, testInfo) => {
  kind(testInfo, 'real local Postgres + RLS (policy focus_sessions_insert_own checks only user_id)');
  testInfo.annotations.push({ type: 'expected', description: 'Not an audit finding: new observation from this run. Expected = refused; product intent to be confirmed.' });
  const F = ids();
  const admin = adminClient();
  const { asUser } = await import('./helpers.mjs');
  const editor = await asUser('editor');
  const res = await editor.from('focus_sessions').insert({ user_id: F.uid.editor, task_id: F.task.t5, elapsed_seconds: 60, ended_reason: 'completed' }).select('id');
  testInfo.annotations.push({ type: 'evidence', description: `Editor's own row pointing at the Owner's private task "Study chapter 4": ${res.error?.code || 'ACCEPTED'}` });
  if (res.data?.[0]) await admin.from('focus_sessions').delete().eq('id', res.data[0].id);
  expect(res.error, 'cannot log focus time on a task of a Space the user cannot see').not.toBeNull();
});

test('FOCUS-05 (negative, NEW, security) logging focus on someone else\'s task must not reveal its title or Space name', async ({}, testInfo) => {
  kind(testInfo, 'real local Postgres: RLS policy focus_sessions_insert_own + SECURITY DEFINER trigger memory_capture_focus_session');
  testInfo.annotations.push({ type: 'expected', description: 'Not an audit finding: new observation from this run. The Editor knows only the UUIDs, never the names.' });
  const F = ids();
  const admin = adminClient();
  const { asUser } = await import('./helpers.mjs');
  const editor = await asUser('editor');
  // Precondition: the Editor really cannot read the Owner's private task or Space.
  const seeTask = await editor.from('tasks').select('id').eq('id', F.task.t5);
  const seeSpace = await editor.from('workspaces').select('id').eq('id', F.ws.ownerPrivate);
  expect(seeTask.data?.length ?? 0).toBe(0);
  expect(seeSpace.data?.length ?? 0).toBe(0);
  // The Editor turns on MIA memory the way the app does (memory.service.js enableMemory).
  const en = await editor.rpc('memory_enable', { p_consent_version: 'mia-personal-memory-v1' });
  expect(en.error, 'memory_enable').toBeNull();
  const now = new Date();
  const ins = await editor.from('focus_sessions').insert({
    user_id: F.uid.editor, task_id: F.task.t5, workspace_id: F.ws.ownerPrivate,
    elapsed_seconds: 60, planned_seconds: 60, ended_reason: 'completed',
    started_at: new Date(now - 60_000).toISOString(), ended_at: now.toISOString(),
  }).select('id');
  const mem = await editor.from('memory_events').select('workspace_label, snapshot').eq('entity_type', 'focus_session');
  const leakedTitle = (mem.data || []).some((m) => m.snapshot?.task_title === 'Study chapter 4');
  const leakedSpace = (mem.data || []).some((m) => m.workspace_label === 'Nour Private');
  testInfo.annotations.push({ type: 'evidence', description: `insert: ${ins.error?.code || 'ACCEPTED'}; Editor's own memory now shows task_title "Study chapter 4": ${leakedTitle}; Space name "Nour Private": ${leakedSpace}` });
  if (ins.data?.[0]) {
    await admin.from('memory_events').delete().eq('entity_id', ins.data[0].id);
    await admin.from('focus_sessions').delete().eq('id', ins.data[0].id);
  }
  await admin.from('memory_settings').delete().eq('user_id', F.uid.editor);
  expect(leakedTitle, 'another user\'s private task title must not be copied into the Editor\'s memory').toBe(false);
  expect(leakedSpace, 'another user\'s private Space name must not be copied into the Editor\'s memory').toBe(false);
});

for (const lang of ['en', 'ar']) {
  test(`the focus task list keeps its columns lined up (${lang})`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    kind(testInfo, 'real app UI (layout)');
    await loggedInAs(page, 'owner', lang, async () => {
      for (const width of [1400, 1100, 800, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('app/focus');
        await settled(page);
        await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${lang}`));
        const rows = page.locator('section ul.max-h-80 > li > button');
        await expect(rows.first()).toBeVisible();
        const starts = await rows.evaluateAll((list, rtl) => list.map((row) => [...row.children]
          .filter((c) => c.offsetParent)
          .map((c) => { const b = c.getBoundingClientRect(); return Math.round(rtl ? b.right : b.left); }).join(',')), lang === 'ar');
        expect(starts.length).toBeGreaterThan(1);
        expect(new Set(starts).size, `${width}px: ${starts.join(' | ')}`).toBe(1);
        if (width === 1400) {
          await rows.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await page.screenshot({ path: testInfo.outputPath(`focus-${lang}.png`) });
        }
      }
    });
  });
}
