// SWITCH: data of the previous account never shows up after an account switch in the same browser.
import { test, expect, login, logout, kind, settled, mainText, ids, gate, requestUserId, userKeyOf } from './helpers.mjs';

test('SEC-03 (negative) a slow Spaces response of the Owner is not shown to the next account', async ({ page }, testInfo) => {
  kind(testInfo, 'real app (WorkspaceContext load guard) + real local Supabase; the Owner\'s response is HELD by the test');
  const hold = gate();
  let holding = false;
  let held = 0;
  await login(page, 'owner');
  await settled(page);
  await page.route('**/rest/v1/workspaces*', async (route) => {
    if (holding && userKeyOf(requestUserId(route.request())) === 'owner') {
      held += 1;
      await hold.wait();
    }
    return route.continue().catch(() => {});
  });
  holding = true;
  await page.goto('app/spaces');               // Owner's Spaces request starts and is held
  await expect.poll(() => held, { timeout: 10_000 }).toBeGreaterThan(0);
  await logout(page);
  await login(page, 'editor');
  await page.goto('app/spaces');
  await settled(page);
  hold.open();                                   // the Owner's old answer arrives now
  await page.waitForTimeout(3000);
  const text = await page.locator('body').innerText();
  const leaked = ['Nour Private', 'Course Source', 'Nour Suspended'].filter((n) => text.includes(n));
  testInfo.annotations.push({ type: 'evidence', description: `held Owner requests=${held}; Owner-only Spaces visible to Editor: ${leaked.join(', ') || 'none'}` });
  expect(leaked).toEqual([]);
  expect(text).toContain('Omar Private');
});

test('SEC-02 (negative) planning availability is stored per account and never shared', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  kind(testInfo, 'real app (planning availability storage) + real local Supabase');
  const F = ids();
  await login(page, 'owner');
  await page.goto('app/tasks');
  await settled(page);
  await page.locator('main').getByText('Smart Scheduling', { exact: true }).first().click();
  await settled(page);
  const keysOwner = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ms-planning-availability')));
  const ownerValue = await page.evaluate((k) => localStorage.getItem(k), `ms-planning-availability:${F.uid.owner}`);
  // Smart Scheduling opens a one-time "How to use your schedule" help dialog; close it before signing out.
  if (await page.getByRole('dialog', { name: 'How to use your schedule' }).count()) await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'How to use your schedule' })).toHaveCount(0);
  await logout(page);
  await login(page, 'editor');
  await page.goto('app/tasks');
  await settled(page);
  await page.locator('main').getByText('Smart Scheduling', { exact: true }).first().click();
  await settled(page);
  const keysEditor = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ms-planning-availability')));
  const ownerValueAfter = await page.evaluate((k) => localStorage.getItem(k), `ms-planning-availability:${F.uid.owner}`);
  const label = (keys) => keys.map((k) => k.replace(F.uid.owner, '<owner>').replace(F.uid.editor, '<editor>')).join(', ');
  testInfo.annotations.push({ type: 'evidence', description: `after Owner: [${label(keysOwner)}] ; after Editor: [${label(keysEditor)}]` });
  expect(keysOwner).not.toContain('ms-planning-availability');
  expect(keysEditor).not.toContain('ms-planning-availability');
  expect(ownerValueAfter, 'the Editor never overwrites the Owner\'s copy').toBe(ownerValue);
});

test('SWITCH-01 after switching accounts, the Dashboard shows only the new account\'s Spaces and tasks', async ({ page }, testInfo) => {
  kind(testInfo, 'real app + real local Supabase');
  await login(page, 'owner');
  await settled(page);
  await logout(page);
  await login(page, 'editor');
  await settled(page);
  const text = await mainText(page);
  const leaked = ['Nour Private', 'Study chapter 4', 'Course Source', 'Isolated secret task'].filter((s) => text.includes(s));
  testInfo.annotations.push({ type: 'evidence', description: `Owner-only items visible: ${leaked.join(', ') || 'none'}` });
  expect(leaked).toEqual([]);
  expect(text).toContain('Omar');
});
