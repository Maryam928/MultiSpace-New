// Product shots for the public landing page (public/landing/*.jpg).
// Uses ONLY the isolated local test stack and its fictional account.
//   node local-test/shoot-landing.mjs
import path from 'node:path';
import { chromium } from '@playwright/test';
import { APP_URL, LT_DIR } from './lib/safety.mjs';
import { TEST_PASSWORD } from './fixtures/fixtures.mjs';
import { DEMO } from './seed-demo-data.mjs';

const OUT = path.join(path.dirname(LT_DIR), 'public', 'landing');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (const lang of ['en', 'ar']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, locale: lang === 'ar' ? 'ar-EG' : 'en-US', timezoneId: 'Africa/Cairo' });
  const page = await ctx.newPage();
  await page.goto(APP_URL + 'login');
  await page.evaluate((l) => { localStorage.setItem('ms-welcome-seen', '1'); localStorage.setItem('ms-lang', l); }, lang);
  await page.locator('#login-email').fill(DEMO[lang].email);
  await page.locator('#login-password').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 30000 });
  for (const mode of ['light', 'dark']) {
    await page.evaluate((m) => { localStorage.setItem('ms-theme-preset', 'lavender-haze'); localStorage.setItem('ms-accent', 'violet'); localStorage.setItem('ms-theme', m); localStorage.setItem('ms-sidebar-spaces-open', '1'); }, mode);
    await page.goto(APP_URL + 'app');
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation-delay:0s!important;animation-duration:0s!important}' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(2000);
    const suffix = lang === 'ar' ? '-ar' : '';
    await page.screenshot({ path: path.join(OUT, `dashboard${suffix}-${mode}.jpg`), type: 'jpeg', quality: 86 });
    console.log('✔', lang, mode);
  }
  await ctx.close();
}
await browser.close();
