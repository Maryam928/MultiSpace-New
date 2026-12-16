// FILES / FOLDERS / CHAT / INVITES in the real UI.
import { test, expect, login, kind, settled, mainText, ids, adminClient } from './helpers.mjs';

const UI = 'real app UI + real local Supabase (Storage + RLS)';

test('FILE-01 upload a file into a Space; it is stored under the uploader\'s folder and survives a reload', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  const admin = adminClient();
  const name = `ui-upload-${Date.now()}.txt`;
  await login(page, 'owner');
  await page.goto(`app/w/${F.ws.labShared}/files`);
  await settled(page);
  await page.getByRole('button', { name: 'Upload file' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type="file"]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('fictional upload') });
  await dialog.locator('button[type="submit"][form="file-upload-form"]').click();
  await expect(page.locator('main').getByText(name).first()).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await settled(page);
  await expect(page.locator('main').getByText(name).first()).toBeVisible();
  const row = (await admin.from('files').select('storage_path, user_id, priority').eq('file_name', name).single()).data;
  testInfo.annotations.push({ type: 'evidence', description: `stored at <owner uid>/<space id>/…: ${row?.storage_path?.startsWith(`${F.uid.owner}/${F.ws.labShared}/`)}; priority=${row?.priority}` });
  expect(row?.user_id).toBe(F.uid.owner);
  expect(row?.storage_path?.startsWith(`${F.uid.owner}/${F.ws.labShared}/`)).toBe(true);
});

test('FILE-02 create a folder; it persists after reload', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  const folder = `Folder ${Date.now() % 100000}`;
  await login(page, 'owner');
  await page.goto(`app/w/${F.ws.labShared}/files`);
  await settled(page);
  await page.getByRole('button', { name: 'New folder' }).click();
  const input = page.getByRole('dialog').getByRole('textbox').first().or(page.locator('main input[type="text"]').last());
  await input.first().fill(folder);
  await page.keyboard.press('Enter');
  await expect(page.locator('main').getByText(folder)).toBeVisible();
  await page.reload();
  await settled(page);
  await expect(page.locator('main').getByText(folder)).toBeVisible();
});

test('FILE-03 (negative) a Viewer cannot upload into the shared Space', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  await login(page, 'viewer');
  await page.goto(`app/w/${F.ws.labShared}/files`);
  await settled(page);
  const upload = page.getByRole('button', { name: 'Upload file' });
  const enabled = await upload.evaluateAll((els) => els.filter((e) => !e.disabled && e.getAttribute('aria-disabled') !== 'true').length);
  const inputs = await page.locator('input[type="file"]:not([disabled])').count();
  testInfo.annotations.push({ type: 'evidence', description: `enabled Upload buttons=${enabled}; enabled file inputs=${inputs}` });
  expect(enabled).toBe(0);
  expect(inputs).toBe(0);
});

test('FILE-04 the Owner\'s trashed file is in the Owner\'s Trash, not in the file list', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  await login(page, 'owner');
  await page.goto(`app/w/${F.ws.ownerPrivate}/files`);
  await settled(page);
  const list = await mainText(page);
  expect(list).not.toContain('old-draft.txt');
  await page.getByRole('button', { name: 'Trash' }).first().click();
  await expect(page.getByText('old-draft.txt').first()).toBeVisible();
});

test('CHAT-UI-01 the Editor reads the conversation and replies; the reply is stored for both', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  const F = ids();
  const admin = adminClient();
  const reply = `Reply from UI ${Date.now()}`;
  await login(page, 'editor');
  await page.goto(`app/chat/${F.conversation}`);
  await settled(page);
  await expect(page.locator('main').getByText('Hi Omar, the lab demo is tomorrow.')).toBeVisible();
  const box = page.locator('main textarea, main input[type="text"]').last();
  await box.fill(reply);
  await page.keyboard.press('Enter');
  // The reply also shows as the conversation's preview in the list: check the message history itself.
  await expect(page.getByRole('region', { name: 'Message history' }).getByText(reply)).toBeVisible();
  await expect.poll(async () => (await admin.from('messages').select('id').eq('body', reply)).data?.length, { timeout: 10_000 }).toBe(1);
});

test('INV-UI-01 the invited person sees the pending invitation', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  await login(page, 'outsider');
  await page.getByRole('button', { name: 'Notifications' }).first().click();
  await page.waitForTimeout(800);
  const body = await page.locator('body').innerText();
  testInfo.annotations.push({ type: 'evidence', description: `invite visible in Notifications: ${body.includes('Nour Private')}` });
  expect(body).toContain('Nour Private');
});
