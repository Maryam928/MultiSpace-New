// Screenshots of the whole app for the Pro UI v2 review.
// Runs ONLY against the isolated local test stack (fictional account), never the hosted project.
//   node local-test/shoot-ui.mjs   → docs/ui-preview/*.png + docs/ui-preview/index.html
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { APP_URL, LT_DIR } from './lib/safety.mjs';
import { TEST_PASSWORD, USERS } from './fixtures/fixtures.mjs';

const ROOT = path.dirname(LT_DIR);
const OUT = path.join(ROOT, 'docs', 'ui-preview');
fs.mkdirSync(OUT, { recursive: true });
const ids = JSON.parse(fs.readFileSync(path.join(LT_DIR, '.work', 'fixture-ids.json'), 'utf8'));

const PAGES = [
  ['dashboard', 'Dashboard', 'app'],
  ['spaces', 'My Spaces', 'app/spaces'],
  ['space', 'Space overview', `app/w/${ids.ws.labShared}`],
  ['tasks', 'Task Manager', 'app/tasks'],
  ['journey', 'My Journey', 'app/journey'],
  ['focus', 'Focus Timer', 'app/focus'],
  ['files', 'Files', 'app/files'],
  ['vault', 'Code Vault', 'app/vault'],
  ['mia', 'MIA', 'app/mia'],
  ['chat', 'Chat', 'app/chat'],
  ['apps', 'Connected Apps', 'app/apps'],
  ['resources', 'Resources', 'app/resources'],
  ['settings', 'Settings', 'app/settings'],
];
const THEMES = [
  ['lavender-haze', 'Lavender Dream'], ['cyber-midnight', 'Midnight'], ['plum', 'Plum'], ['mauve', 'Mauve'],
  ['sakura-bloom', 'Rose Quartz'], ['burgundy', 'Burgundy'], ['peach-glow', 'Peach Glow'],
  ['mint-breeze', 'Sage Garden'], ['graphite-mint', 'Graphite Mint'], ['aurora', 'Aurora'], ['petrol', 'Petrol'],
  ['ocean-breeze', 'Ocean Breeze'], ['dusty-blue', 'Dusty Blue'], ['navy', 'Navy'],
  ['monochrome-luxury', 'Monochrome'], ['black', 'Black'],
];
// Accent that each preset pairs with (read from the app so it matches the theme picker).
const presetSrc = fs.readFileSync(path.join(ROOT, 'src', 'contexts', 'ThemeContext.jsx'), 'utf8');
const accentOf = (id) => (presetSrc.match(new RegExp(`id: '${id}'[\\s\\S]*?accent: '([a-z]+)'`)) || [])[1] || 'violet';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'Africa/Cairo' });
const page = await ctx.newPage();
const go = async (p) => {
  try { await page.goto(APP_URL + p, { waitUntil: 'domcontentloaded' }); } catch (e) { if (!/ERR_ABORTED|interrupted/.test(String(e))) throw e; }
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  // Freeze transitions/entrance animations so every shot shows the settled page.
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation-delay:0s!important;animation-duration:0s!important}' }).catch(() => {});
  await page.waitForTimeout(900);
};
const setLook = async (preset, mode) => {
  await page.evaluate(([preset, accent, mode]) => {
    localStorage.setItem('ms-theme-preset', preset);
    localStorage.setItem('ms-accent', accent);
    localStorage.setItem('ms-theme', mode);
    localStorage.setItem('ms-sidebar-spaces-open', '1');
  }, [preset, accentOf(preset), mode]);
};

// Login screen first (signed out), then sign in as the fictional owner.
await go('login');
await setLook('lavender-haze', 'light');
await go('login');
await page.screenshot({ path: path.join(OUT, 'login__lavender-haze__light.png') });
await page.locator('#login-email').fill(USERS.owner.email);
await page.locator('#login-password').fill(TEST_PASSWORD);
await page.locator('button[type="submit"]').click();
await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 30000 });
await page.waitForTimeout(2500);

const shots = [{ file: 'login__lavender-haze__light.png', page: 'Login', theme: 'Lavender Dream', mode: 'light' }];
const shoot = async ([key, label, p], [preset, name], mode) => {
  await setLook(preset, mode);
  await go(p);
  const file = `${key}__${preset}__${mode}.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  shots.push({ file, page: label, theme: name, mode });
  console.log('✔', file);
};

// `node local-test/shoot-ui.mjs <preset>` re-shoots only that theme and updates shots.json.
const only = process.argv[2];
if (only) {
  const th = THEMES.find((t) => t[0] === only);
  if (!th) throw new Error(`Unknown theme ${only}`);
  const prev = JSON.parse(fs.readFileSync(path.join(OUT, 'shots.json'), 'utf8'));
  shots.length = 0;
  await shoot(PAGES[0], th, 'light'); await shoot(PAGES[3], th, 'light'); await shoot(PAGES[0], th, 'dark');
  const files = new Set(shots.map((x) => x.file));
  fs.writeFileSync(path.join(OUT, 'shots.json'), JSON.stringify([...prev.filter((x) => !files.has(x.file)), ...shots], null, 2));
  await browser.close();
  process.exit(0);
}
// 1) Every page, default theme, light + dark.
for (const mode of ['light', 'dark']) for (const pg of PAGES) await shoot(pg, THEMES[0], mode);
// 2) Every theme: dashboard + tasks in light, dashboard in dark.
for (const th of THEMES.slice(1)) {
  await shoot(PAGES[0], th, 'light');
  await shoot(PAGES[3], th, 'light');
  await shoot(PAGES[0], th, 'dark');
}

// 3) Arabic (RTL) check: switch with the top-bar toggle (saved on the LOCAL test account), then switch back.
await setLook('lavender-haze', 'light');
await go('app');
await page.locator('header button', { hasText: 'عربي' }).first().click();
await page.waitForFunction(() => document.documentElement.lang === 'ar', null, { timeout: 15000 });
for (const pg of [PAGES[0], PAGES[3], PAGES[4]]) {
  await go(pg[2]);
  const file = `${pg[0]}__lavender-haze__light__ar.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  shots.push({ file, page: `${pg[1]} (Arabic)`, theme: THEMES[0][1], mode: 'light' });
  console.log('✔', file);
}
await page.locator('header button', { hasText: 'EN' }).first().click();
await page.waitForFunction(() => document.documentElement.lang.startsWith('en'), null, { timeout: 15000 });

fs.writeFileSync(path.join(OUT, 'shots.json'), JSON.stringify(shots, null, 2));
await browser.close();
console.log(`\n${shots.length} screenshots → ${OUT}`);
