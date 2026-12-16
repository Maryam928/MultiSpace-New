// TASK / E2E-08 / E2E-09: task CRUD in the real UI, and the numbers the pages show.
import { test, expect, login, kind, settled, mainText, waitForMain, readStable, ids, adminClient, localDateTime } from './helpers.mjs';

const UI = 'real app UI + real local Supabase';
const num = (re, text, label) => {
  const m = text.match(re);
  if (!m) throw new Error(`Could not read "${label}" from the page`);
  return Number(m[1]);
};

/** Name of the board column (region) that holds a card with this title. */
async function columnOf(page, title) {
  for (const col of ['To do', 'In progress', 'Done', 'Cancelled']) {
    const region = page.getByRole('region', { name: col, exact: true });
    if (await region.getByText(title, { exact: true }).count()) return col;
  }
  return null;
}

test('TASK-01 create a task in a Space, it survives a reload, goes to Trash and is restored', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  const title = `UI created task ${Date.now()}`;
  await login(page, 'owner');
  await page.goto(`app/w/${F.ws.ownerPrivate}/tasks`);
  await settled(page);
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Task Title').fill(title);
  await dialog.getByLabel(/Deadline/).fill(localDateTime(2));
  await dialog.getByRole('button', { name: 'Create Task' }).click();
  await expect(page.getByRole('region', { name: 'To do', exact: true }).getByText(title)).toBeVisible();

  await page.reload();
  await settled(page);
  await expect(page.getByRole('region', { name: 'To do', exact: true }).getByText(title)).toBeVisible();

  // Delete → Trash
  await page.getByText(title, { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Delete$/ }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: /delete|trash/i }).last().click();
  await expect(page.getByRole('region', { name: 'To do', exact: true }).getByText(title)).toHaveCount(0);

  // Restore from Trash
  await page.getByRole('button', { name: 'Trash' }).first().click();
  const trash = page.getByRole('dialog');
  await trash.getByRole('button', { name: /^Tasks \(\d+\)$/ }).click();
  await expect(trash.getByText(title)).toBeVisible();
  await trash.locator('li, tr, div').filter({ hasText: title }).getByRole('button', { name: /restore/i }).last().click();
  await expect(trash.getByText(title)).toHaveCount(0);   // left the Trash list
  await page.keyboard.press('Escape');
  await page.reload();
  await settled(page);
  await expect(page.getByRole('region', { name: 'To do', exact: true }).getByText(title)).toBeVisible();
});

test('TASK-02 (negative) a task without a title is not created', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  const admin = adminClient();
  const before = (await admin.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', F.ws.ownerPrivate)).count;
  await login(page, 'owner');
  await page.goto(`app/w/${F.ws.ownerPrivate}/tasks`);
  await settled(page);
  await page.getByRole('button', { name: 'Add task' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Deadline/).fill(localDateTime(2)); // only the title is missing
  await dialog.getByRole('button', { name: 'Create Task' }).click();
  await page.waitForTimeout(1500);
  await expect(dialog).toBeVisible();
  const after = (await admin.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', F.ws.ownerPrivate)).count;
  expect(after).toBe(before);
});

test('TASK-03 (negative) a Viewer gets no task-creation control in the shared Space', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  await login(page, 'viewer');
  await page.goto(`app/w/${F.ws.labShared}/tasks`);
  await settled(page);
  const add = page.getByRole('button', { name: 'Add task' });
  const enabled = await add.evaluateAll((els) => els.filter((e) => !e.disabled && e.getAttribute('aria-disabled') !== 'true').length);
  testInfo.annotations.push({ type: 'evidence', description: `enabled "Add task" buttons for the Viewer: ${enabled}` });
  expect(enabled).toBe(0);
});

test('E2E-09 the same task shows the same status for the same person on the global and Space boards', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  await login(page, 'owner');
  await page.goto('app/tasks');
  await waitForMain(page, /Prepare lab report/);
  const globalCol = await columnOf(page, 'Prepare lab report');
  await page.goto(`app/w/${F.ws.labShared}/tasks`);
  await waitForMain(page, /Prepare lab report/);
  const spaceCol = await columnOf(page, 'Prepare lab report');
  testInfo.annotations.push({ type: 'evidence', description: `"Prepare lab report" (2 assignees, Owner done, Editor not): global board="${globalCol}", Space board="${spaceCol}"` });
  expect(globalCol).not.toBeNull();
  expect(spaceCol, 'one task, one person, one status (or an explicit label)').toBe(globalCol);
});

test('E2E-08 open/done task counts agree across Tasks, Dashboard, Spaces and Resources', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  await login(page, 'owner');
  const dash = await waitForMain(page, [/\d+ open ·/, /Lab Shared/]);
  const dashboardOpen = num(/(\d+) open ·/, dash, 'Dashboard open');

  await page.goto('app/tasks');
  await waitForMain(page, [/Study chapter 4/]);
  // The summary numbers count up from 0: read them once they stop changing.
  const tasksRead = await readStable(page, async () => {
    const text = await mainText(page);
    return { open: num(/(\d+) To do/, text, 'Tasks to do') + num(/(\d+) In progress/, text, 'Tasks in progress'), done: num(/(\d+) Completed/, text, 'Tasks completed') };
  });
  const tasksOpen = tasksRead.open;
  const tasksDone = tasksRead.done;

  await page.goto('app/spaces');
  const spaces = await waitForMain(page, [/Nour Private/, /[1-9]\d* Files organized/]);
  const spacesOpen = num(/(\d+) Open tasks/, spaces, 'Spaces open');
  const spacesDone = num(/(\d+) Tasks completed/, spaces, 'Spaces done');

  await page.goto('app/resources');
  const res = await waitForMain(page, [/out of [1-9]\d* total tasks/]);
  const resOpen = num(/Pending Tasks (\d+)/, res, 'Resources pending');
  const resDone = num(/Tasks Completed (\d+)/, res, 'Resources done');

  const open = { dashboard: dashboardOpen, tasks: tasksOpen, spaces: spacesOpen, resources: resOpen };
  const done = { tasks: tasksDone, spaces: spacesDone, resources: resDone };
  testInfo.annotations.push({ type: 'evidence', description: `open=${JSON.stringify(open)} done=${JSON.stringify(done)}` });
  expect(new Set(Object.values(open)).size, `open counts differ: ${JSON.stringify(open)}`).toBe(1);
  expect(new Set(Object.values(done)).size, `done counts differ: ${JSON.stringify(done)}`).toBe(1);
});
