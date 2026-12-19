// Product shots for the public landing page (public/landing/*.jpg):
// one per language x theme x light/dark, named dashboard-<lang>-<theme>-<mode>.jpg.
// Uses ONLY the isolated local test stack and its fictional account.
//   node local-test/shoot-landing.mjs
import path from 'node:path';
import { chromium } from '@playwright/test';
import { APP_URL, LT_DIR } from './lib/safety.mjs';
import { TEST_PASSWORD } from './fixtures/fixtures.mjs';
import { DEMO } from './seed-demo-data.mjs';

// SHOOT_PORT: shoot a frozen local build on another port while the dev server is in use.
const BASE = process.env.SHOOT_PORT ? APP_URL.replace(/:\d+\//, `:${Number(process.env.SHOOT_PORT)}/`) : APP_URL;
const OUT = path.join(path.dirname(LT_DIR), 'public', 'landing');
// The themes offered in the picker (THEME_GALLERY_IDS) and their accents (THEME_PRESETS).
const THEMES = {
  'lavender-haze': 'violet', plum: 'violet', burgundy: 'coral', navy: 'indigo',
  petrol: 'teal', 'graphite-mint': 'emerald', 'monochrome-luxury': 'slate', black: 'slate',
};
const browser = await chromium.launch({ channel: 'msedge', headless: true });
// Both languages at once: separate contexts, so nothing is shared between them.
await Promise.all(['en', 'ar'].map(async (lang) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5, locale: lang === 'ar' ? 'ar-EG' : 'en-US', timezoneId: 'Africa/Cairo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(BASE + 'login');
  await page.evaluate((l) => { localStorage.setItem('ms-welcome-seen', '1'); localStorage.setItem('ms-lang', l); }, lang);
  await page.locator('#login-email').fill(DEMO[lang].email);
  await page.locator('#login-password').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 30000 });
  for (const [theme, accent] of Object.entries(THEMES)) for (const mode of ['light', 'dark']) {
    await page.evaluate(([t, a, m]) => { localStorage.setItem('ms-theme-preset', t); localStorage.setItem('ms-accent', a); localStorage.setItem('ms-theme', m); localStorage.setItem('ms-sidebar-spaces-open', '1'); }, [theme, accent, mode]);
    await page.goto(BASE + 'app');
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.locator('.dashboard-hero').waitFor({ timeout: 30000 }); // never shoot the loading skeleton
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation-delay:0s!important;animation-duration:0s!important}' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT, `dashboard-${lang}-${theme}-${mode}.jpg`), type: 'jpeg', quality: 82 });
    console.log('✔', lang, theme, mode);
  }
  await ctx.close();
}));
await browser.close();
