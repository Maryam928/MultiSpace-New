// A milestone can start only after every earlier milestone is completed.
import { test, expect, loggedInAs, login, kind, asUser, ids, settled } from './helpers.mjs';

test('JOURNEY-04 a milestone stays locked until all earlier ones are completed', async ({ page }, testInfo) => {
  test.setTimeout(120_000); // several reloads and saves: too close to the default minute on a busy machine
  kind(testInfo, 'real app UI + real local Supabase');
  const db = await asUser('editor');
  const { data: journey, error } = await db.from('journeys').insert({ user_id: ids().uid.editor, title: 'Order check journey' }).select('id').single();
  expect(error).toBeNull();
  try {
    const seeded = await db.from('journey_milestones').insert(['Alpha', 'Beta', 'Gamma'].map((title, position) => ({ journey_id: journey.id, title, position, status: 'not_started' })));
    expect(seeded.error).toBeNull();
    const setStatus = (title, status) => db.from('journey_milestones').update({ status }).eq('journey_id', journey.id).eq('title', title);
    const statuses = async () => (await db.from('journey_milestones').select('status').eq('journey_id', journey.id).order('position')).data.map((m) => m.status);
    const select = (title) => page.getByLabel(`Status for ${title}`);
    const start = (title) => select(title).locator('option[value="in_progress"]');
    const hint = page.getByText('Opens once all earlier milestones are completed.');

    await login(page, 'editor');
    await page.goto('app/journey');
    await expect(start('Alpha')).toBeEnabled({ timeout: 40_000 }); // first load compiles the page
    await expect(start('Beta')).toBeDisabled();
    await expect(start('Gamma')).toBeDisabled();
    await expect(hint).toHaveCount(2);
    await hint.first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(800); // let the card finish fading in
    await page.screenshot({ path: testInfo.outputPath('locked.png') });

    await select('Alpha').selectOption('in_progress');
    await expect.poll(statuses).toEqual(['in_progress', 'not_started', 'not_started']);
    await expect(start('Beta')).toBeDisabled();

    await setStatus('Alpha', 'completed');
    await page.reload();
    await expect(start('Beta')).toBeEnabled();
    await expect(start('Gamma')).toBeDisabled();
    await select('Beta').selectOption('in_progress');
    await expect.poll(statuses).toEqual(['completed', 'in_progress', 'not_started']);

    // Taking Alpha back pauses Beta.
    await select('Alpha').selectOption('in_progress');
    await expect.poll(statuses).toEqual(['in_progress', 'not_started', 'not_started']);
    await expect(start('Beta')).toBeDisabled();
  } finally {
    await db.from('journeys').delete().eq('id', journey.id);
  }
});

test('JOURNEY-05 a milestone without tasks can be marked as already done, in order', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  kind(testInfo, 'real app UI + real local Supabase');
  const db = await asUser('viewer');
  const { data: journey, error } = await db.from('journeys').insert({ user_id: ids().uid.viewer, title: 'Already done journey' }).select('id').single();
  expect(error).toBeNull();
  let trashed = null;
  try {
    // Alpha not started while Beta is in progress: the state people could reach before the ordering rule.
    const seeded = await db.from('journey_milestones').insert([['Alpha', 'not_started'], ['Beta', 'in_progress'], ['Gamma', 'not_started']].map(([title, status], position) => ({ journey_id: journey.id, title, position, status })));
    expect(seeded.error).toBeNull();
    // Alpha keeps a link to a task that is in this person's trash: the page must treat it as having no tasks.
    const { data: tasks } = await db.from('tasks').select('id, workspace_id, title').in('status', ['todo', 'in_progress']).limit(1);
    trashed = tasks[0];
    expect((await db.from('user_hidden_items').insert({ user_id: ids().uid.viewer, entity_type: 'task', entity_id: trashed.id, workspace_id: trashed.workspace_id })).error).toBeNull();
    const { data: alpha } = await db.from('journey_milestones').select('id').eq('journey_id', journey.id).eq('title', 'Alpha').single();
    expect((await db.from('journey_milestone_tasks').insert({ journey_id: journey.id, milestone_id: alpha.id, task_id: trashed.id })).error).toBeNull();
    const statuses = async () => (await db.from('journey_milestones').select('status').eq('journey_id', journey.id).order('position')).data.map((m) => m.status);
    const card = (title) => page.locator('.journey-step').filter({ has: page.getByLabel(`Status for ${title}`) });
    const done = (title) => card(title).getByRole('button', { name: 'Already done' });

    await login(page, 'viewer');
    await page.goto('app/journey');
    await expect(done('Alpha')).toBeEnabled({ timeout: 40_000 }); // first load compiles the page
    await expect(done('Gamma')).toHaveCount(0);
    await done('Alpha').scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await page.screenshot({ path: testInfo.outputPath('already-done.png') });
    await done('Alpha').click();
    await expect.poll(statuses).toEqual(['completed', 'in_progress', 'not_started']);
    await done('Beta').click();
    await expect.poll(statuses).toEqual(['completed', 'completed', 'in_progress']);
    await page.reload();
    await expect(page.getByLabel('Status for Beta')).toHaveValue('completed');
    await expect(done('Gamma')).toBeEnabled();

    // Restoring the unfinished task brings its link back, which reopens Alpha.
    await expect(card('Alpha').getByText(trashed.title)).toHaveCount(0);
    expect((await db.from('user_hidden_items').delete().eq('entity_type', 'task').eq('entity_id', trashed.id)).error).toBeNull();
    await page.reload();
    await expect(card('Alpha').getByText(trashed.title).first()).toBeVisible({ timeout: 40_000 });
    await expect(page.getByLabel('Status for Alpha')).toHaveValue('in_progress');
  } finally {
    if (trashed) await db.from('user_hidden_items').delete().eq('entity_type', 'task').eq('entity_id', trashed.id);
    await db.from('journeys').delete().eq('id', journey.id);
  }
});

for (const lang of ['en', 'ar']) {
  test(`opening the new journey form never slides the header sideways (${lang})`, async ({ page }) => {
    test.setTimeout(180_000); // four full page loads
    await loggedInAs(page, 'owner', lang, async () => {
      for (const width of [1400, 1100, 800, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('app/journey');
        await settled(page);
        await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${lang}`));
        const hero = page.locator('.journey-hero');
        const form = hero.locator('form');
        if (!(await form.count())) await hero.locator('button[aria-expanded]').click();
        await expect(form).toBeVisible();
        const slid = await hero.evaluate((el) => {
          for (const x of el.querySelectorAll('button, input, select')) x.scrollIntoView({ inline: 'center', block: 'center' });
          el.scrollLeft = 64;
          const right = el.scrollLeft;
          el.scrollLeft = -64;
          const [card, inner] = [el.getBoundingClientRect(), el.querySelector('form').getBoundingClientRect()];
          return { right, left: el.scrollLeft, fits: inner.left >= card.left && inner.right <= card.right };
        });
        expect(slid, `${width}px`).toEqual({ right: 0, left: 0, fits: true });
      }
    });
  });
}
