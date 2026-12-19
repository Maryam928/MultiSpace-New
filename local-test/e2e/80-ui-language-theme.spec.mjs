// UI: Arabic / RTL, dark mode, responsive layout.
import { test, expect, login, kind, settled, visit, adminClient, ids } from './helpers.mjs';

// These tests change account-level preferences (profiles.preferred_language / preferred_theme).
// Put them back afterwards so later tests start from the same state.
let saved;
test.beforeEach(async () => {
  const { uid } = ids();
  saved = (await adminClient().from('profiles').select('preferred_language, preferred_theme').eq('id', uid.owner).single()).data;
});
test.afterEach(async () => {
  const { uid } = ids();
  await adminClient().from('profiles').update(saved).eq('id', uid.owner);
});

const UI = 'real app UI';

test('UI-01 Arabic switches the page to RTL and Arabic text', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  await login(page, 'owner');
  await page.getByRole('button', { name: 'Switch to Arabic' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', /^ar/);
  await page.goto('app/tasks');
  await settled(page);
  const text = await page.locator('main').innerText();
  const arabic = (text.match(/[؀-ۿ]/g) || []).length;
  testInfo.annotations.push({ type: 'evidence', description: `Arabic letters on Tasks page: ${arabic}` });
  expect(arabic).toBeGreaterThan(50);
});

test('UI-02 dark mode is applied and survives a reload', async ({ page }, testInfo) => {
  kind(testInfo, UI);
  await login(page, 'owner');
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await settled(page);
  await expect(page.locator('html')).toHaveClass(/dark/);
});

for (const lang of ['en', 'ar']) {
  test(`UI-03-${lang} phone width (375 px): main pages have no sideways overflow`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    kind(testInfo, UI);
    await login(page, 'owner');
    // The language switch is in the top bar on wide screens only, so switch before narrowing.
    if (lang === 'ar') {
      await page.getByRole('button', { name: 'Switch to Arabic' }).click();
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    }
    await page.setViewportSize({ width: 375, height: 812 });
    const bad = [];
    for (const p of ['app', 'app/tasks', 'app/focus', 'app/files', 'app/journey', 'app/chat', 'app/spaces', 'app/mia']) {
      await visit(page, p);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) bad.push(`${p}: +${over}px`);
    }
    testInfo.annotations.push({ type: 'evidence', description: bad.length ? bad.join(', ') : 'no overflow' });
    expect(bad).toEqual([]);
  });
}
