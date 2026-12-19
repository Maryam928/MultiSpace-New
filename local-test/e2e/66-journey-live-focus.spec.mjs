// The focus timer moves the linked task's Journey numbers every second, and a save keeps them.
import { test, expect, login, kind, asUser, ids } from './helpers.mjs';

test('JOURNEY-06 a running focus timer moves the Journey progress live', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  kind(testInfo, 'real app UI + real local Supabase');
  const db = await asUser('owner');
  const uid = ids().uid.owner;
  let journeyId; let taskId;
  try {
    const { data: space } = await db.from('workspaces').select('id').eq('name', 'Nour Private').single();
    const task = await db.from('tasks').insert({ user_id: uid, workspace_id: space.id, title: 'Live focus task', status: 'todo', estimated_minutes: 10, original_estimated_minutes: 10 }).select('id').single();
    expect(task.error).toBeNull(); taskId = task.data.id;
    const journey = await db.from('journeys').insert({ user_id: uid, title: 'Live focus journey', progress_mode: 'weighted' }).select('id').single();
    expect(journey.error).toBeNull(); journeyId = journey.data.id;
    const stone = await db.from('journey_milestones').insert({ journey_id: journeyId, title: 'Live stone', position: 0, status: 'not_started' }).select('id').single();
    expect(stone.error).toBeNull();
    expect((await db.from('journey_milestone_tasks').insert({ journey_id: journeyId, milestone_id: stone.data.id, task_id: taskId })).error).toBeNull();

    await login(page, 'owner');
    await page.goto('app/focus');
    await page.getByRole('button', { name: /Live focus task/ }).first().click({ timeout: 40_000 });
    await page.getByRole('button', { name: /^Start/ }).first().click();
    await page.getByRole('link', { name: 'My Journey' }).first().click();
    await page.getByRole('button', { name: 'Live focus journey' }).click({ timeout: 40_000 });
    const line = page.locator('.journey-page').getByText(/\d+s \/ 10m done · [\d.]+%/);
    const left = page.getByText(/^9m \d+s left of 10m$/);
    const read = async () => [(await line.innerText()).match(/(\d+)s \//)[1], (await left.innerText()).match(/9m (\d+)s/)[1]].map(Number);
    await expect(left).toBeVisible();
    const first = await read();
    await page.waitForTimeout(5000);
    const second = await read();
    await page.screenshot({ path: testInfo.outputPath('live.png') });
    testInfo.annotations.push({ type: 'evidence', description: JSON.stringify({ first, second }) });
    expect(second[0] - first[0]).toBeGreaterThanOrEqual(4);
    expect(first[1] - second[1]).toBeGreaterThanOrEqual(4);

    // Pausing saves the time; the numbers must not jump back or count it twice.
    await page.getByRole('link', { name: 'Focus Timer' }).first().click();
    await page.getByRole('button', { name: /^Pause session/ }).click();
    await expect.poll(async () => (await db.from('tasks').select('focus_seconds').eq('id', taskId).single()).data.focus_seconds, { timeout: 15_000 }).toBeGreaterThan(0);
    const { data: saved } = await db.from('tasks').select('focus_seconds').eq('id', taskId).single();
    await page.getByRole('link', { name: 'My Journey' }).first().click();
    await page.getByRole('button', { name: 'Live focus journey' }).click();
    await expect(line).toBeVisible();
    const paused = await read();
    expect(Math.abs(paused[0] - saved.focus_seconds)).toBeLessThanOrEqual(1);
    expect(paused[0] + paused[1]).toBe(60);
    await page.getByRole('link', { name: 'Focus Timer' }).first().click();
    await page.getByRole('button', { name: /stop/i }).first().click();
  } finally {
    if (journeyId) await db.from('journeys').delete().eq('id', journeyId);
    if (taskId) await db.from('tasks').delete().eq('id', taskId);
  }
});
