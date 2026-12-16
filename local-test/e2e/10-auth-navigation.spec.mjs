// AUTH / NAV: sign-in forms, validation and every main page.
import { test, expect, login, kind, settled, mainText, visit, waitForMain, USERS } from './helpers.mjs';

test.describe('sign-in', () => {
  test('AUTH-01 (negative) wrong password is refused and stays on the login page', async ({ page }, testInfo) => {
    kind(testInfo, 'real app + real local Auth');
    await page.goto('login');
    await page.locator('#login-email').fill(USERS.owner.email);
    await page.locator('#login-password').fill('wrong-password-123');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole('alert').or(page.locator('[role="status"], .text-red-600, .text-danger-600')).first()).toBeVisible();
    await page.waitForTimeout(1500);
    expect(page.url()).toMatch(/\/login/);
  });

  test('AUTH-02 (negative) empty and malformed fields show validation messages', async ({ page }, testInfo) => {
    kind(testInfo, 'real app (client validation)');
    await page.goto('login');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await expect(page.getByText('Enter your password.')).toBeVisible();
    await page.locator('#login-email').fill('not-an-email');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText('That doesn’t look like a valid email address.')).toBeVisible();
  });

  test('AUTH-03 (negative) a signed-out visitor cannot open an app page', async ({ page }, testInfo) => {
    kind(testInfo, 'real app routing + real local Auth');
    await page.goto('app/tasks');
    await page.waitForURL(/\/login/, { timeout: 15_000 });
    expect(page.url()).toMatch(/\/login/);
  });

  test('AUTH-04 valid sign-in reaches the Dashboard with the fictional name', async ({ page }, testInfo) => {
    kind(testInfo, 'real app + real local Auth');
    await login(page, 'owner');
    await expect(page.locator('main')).toContainText('Nour');
  });
});

const PAGES = [
  ['app', /Your spaces/],
  ['app/spaces', /Your spaces/],
  ['app/tasks', /Tasks/],
  ['app/journey', /Thesis journey/, /Pick a topic/],
  ['app/focus', /Focus Timer/],
  ['app/files', /lab-notes\.txt|Files/],
  ['app/vault', /Vault|Code/],
  ['app/apps', /Gmail|apps/i],
  ['app/resources', /Resources/],
  ['app/settings', /Settings/],
  ['app/mia', /MIA/],
  ['app/chat', /Omar Editor|Chat|Messages/],
  ['app/contacts', /Contacts|Omar Editor/],
];

test('NAV-01 every main page renders for the owner without a page crash', async ({ page, isolation }, testInfo) => {
  test.setTimeout(240_000);
  kind(testInfo, 'real app + real local Supabase');
  await login(page, 'owner');
  const problems = [];
  for (const [path, re] of PAGES) {
    await visit(page, path);
    const text = await waitForMain(page, re, 30_000).catch(async () => mainText(page).catch(() => ''));
    if (!re.test(text)) problems.push(`${path}: expected ${re}`);
    if (/Something went wrong|Unexpected Application Error/i.test(text)) problems.push(`${path}: error screen`);
  }
  const crashes = isolation.consoleErrors.filter((e) => e.startsWith('pageerror'));
  testInfo.annotations.push({ type: 'evidence', description: `pages visited: ${PAGES.length}; page errors: ${crashes.length}` });
  expect(problems).toEqual([]);
  expect(crashes).toEqual([]);
});

test('NAV-02 (negative) a Space the user is not a member of is not shown', async ({ page }, testInfo) => {
  kind(testInfo, 'real app + real local RLS');
  const { ws } = (await import('./helpers.mjs')).ids();
  await login(page, 'viewer');
  await page.goto(`app/w/${ws.outsiderSpace}`);
  await settled(page);
  const text = await mainText(page);
  expect(text).not.toContain('Sami Space');
  expect(text).not.toContain('Sami private task');
});
