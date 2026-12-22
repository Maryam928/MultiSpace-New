// Feature shots for the landing page's promo film (public/landing/promo/*.webp):
// one per feature x language x light/dark, in the violet theme the public pages always use,
// named <feature>-<lang>-<mode>.webp.
// Uses ONLY the isolated local test stack and its fictional account.
//   node local-test/shoot-promo.mjs            (all)
//   PROMO_ONLY=tasks,focus node local-test/shoot-promo.mjs
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { APP_URL, LT_DIR } from './lib/safety.mjs';
import { TEST_PASSWORD } from './fixtures/fixtures.mjs';
import { DEMO } from './seed-demo-data.mjs';

const BASE = process.env.SHOOT_PORT ? APP_URL.replace(/:\d+\//, `:${Number(process.env.SHOOT_PORT)}/`) : APP_URL;
const OUT = path.join(path.dirname(LT_DIR), 'public', 'landing', 'promo');
fs.mkdirSync(OUT, { recursive: true });

// The scenes of the film, in order. `ready` is a selector that proves the page has its data.
const FEATURES = {
  spaces: 'app/spaces',
  tasks: 'app/tasks',
  schedule: 'app/schedule',
  focus: 'app/focus',
  journey: 'app/journey',
  files: 'app/files',
  mia: 'app/mia',
  chat: 'app/chat',
  vault: 'app/vault',
  apps: 'app/apps',
  resources: 'app/resources',
};
const only = (process.env.PROMO_ONLY || '').split(',').filter(Boolean);
const LANGS = (process.env.PROMO_LANGS || 'en,ar').split(',');
const MODES = (process.env.PROMO_MODES || 'light,dark').split(',');
// The public pages are always violet, so the shots are too.
const THEMES = { 'lavender-haze': 'violet' };
// Saved smaller than the 2x capture and as WebP, about a third of the old JPEG size.
const OUT_W = 1600, OUT_H = 999;

// One job per language, side by side. Shots already on disk are kept
// (PROMO_FORCE=1 takes them again).
const JOBS = LANGS.flatMap((lang) => Object.entries(THEMES)
  .map(([theme, accent]) => ({ lang, theme, accent })));
const WORKERS = Number(process.env.PROMO_JOBS || 6);
const force = process.env.PROMO_FORCE === '1';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
await Promise.all(Array.from({ length: WORKERS }, async () => { for (let job; (job = JOBS.shift());) await shoot(job); }));
await browser.close();

async function shoot({ lang, theme, accent }) {
  const todo = Object.entries(FEATURES).filter(([name]) => (!only.length || only.includes(name)));
  const file = (name, mode) => path.join(OUT, `${name}-${lang}-${mode}.webp`);
  if (!force && MODES.every((mode) => todo.every(([name]) => fs.existsSync(file(name, mode))))) return;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: lang === 'ar' ? 'ar-EG' : 'en-US', timezoneId: 'Africa/Cairo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  // A blank page that turns each PNG capture into a smaller WebP with the browser's own encoder.
  const converter = await ctx.newPage();
  const toWebp = async (png) => Buffer.from(await converter.evaluate(async ({ b64, w, h }) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }, { b64: png.toString('base64'), w: OUT_W, h: OUT_H }), 'base64');
  await page.goto(BASE + 'login');
  await page.evaluate((l) => { localStorage.setItem('ms-welcome-seen', '1'); localStorage.setItem('ms-lang', l); }, lang);
  await page.locator('#login-email').fill(DEMO[lang].email);
  await page.locator('#login-password').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 30000 });
  for (const mode of MODES) for (const [name, route] of todo) {
    if (!force && fs.existsSync(file(name, mode))) continue;
    await page.evaluate(([t, a, m]) => { localStorage.setItem('ms-theme-preset', t); localStorage.setItem('ms-accent', a); localStorage.setItem('ms-theme', m); localStorage.setItem('ms-sidebar-spaces-open', '1'); }, [theme, accent, mode]);
    await page.goto(BASE + route);
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    // Never shoot a loading page: the page heading is drawn, no loader or placeholder bar is left.
    await page.waitForFunction(() => {
      const main = document.querySelector('main');
      return main && main.querySelector('h1, h2') && main.innerText.trim().length > 80
        && !document.querySelector('.animate-pulse, .ms-loader')
        // A page that still says it is loading (for example "Loading journeys...").
        && !/(^|\n)\s*(Loading\b|جار[يٍ] التحميل|جاري تحميل)/i.test(main.innerText);
    }, null, { timeout: 30000 }).catch(() => console.warn('  still loading:', name, lang, mode));
    await page.waitForTimeout(1200);
    // The schedule opens its how-to guide on the first visit: close it.
    if (name === 'schedule') {
      await page.locator('button').filter({ hasText: /^\s*(Got it|تمام)\s*$/ }).first().click({ timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(800);
    }
    // Chat: open the demo conversation instead of the empty "choose a conversation" panel.
    if (name === 'chat') {
      await page.getByText(/^(Nour|نور)$/).first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(1200);
    }
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation-delay:0s!important;animation-duration:0s!important}' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    // Only the page itself (no sidebar or top bar), so the feature fills the shot; 16:10 like the film's frame.
    const clip = { x: lang === 'ar' ? 0 : 236, y: 80, width: 1204, height: 752 };
    fs.writeFileSync(file(name, mode), await toWebp(await page.screenshot({ type: 'png', clip })));
    console.log('✔', name, lang, mode);
  }
  await ctx.close();
}
