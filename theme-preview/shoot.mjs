// THEME PREVIEW ONLY — before/after screenshots of the real app on the ISOLATED local test stack.
// "Before" = the app as it is. "After" = the same page with theme-preview/proposed.css injected
// into the browser. No source file, database or setting of the app is changed.
//   node theme-preview/shoot.mjs [themeId]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { APP_URL, readLocalEnv } from '../local-test/lib/safety.mjs';
import { createClient } from '@supabase/supabase-js';
import { TEST_PASSWORD } from '../local-test/fixtures/fixtures.mjs';
import { DEMO } from '../local-test/seed-demo-data.mjs';
import { THEMES } from './palette.mjs';

const BASE = process.env.SHOOT_PORT ? APP_URL.replace(/:\d+\//, `:${Number(process.env.SHOOT_PORT)}/`) : APP_URL;
const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(DIR, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const CSS = fs.readFileSync(path.join(DIR, 'proposed.css'), 'utf8');
const ACCENT = { 'lavender-haze': 'violet', plum: 'violet', burgundy: 'coral', navy: 'indigo', petrol: 'teal', 'graphite-mint': 'emerald', 'monochrome-luxury': 'slate', black: 'slate' };
// Theme picker swatches are inline styles: map each old swatch colour to the proposed pair.
const presetSrc = fs.readFileSync(path.join(DIR, '..', 'src', 'contexts', 'ThemeContext.jsx'), 'utf8');
const palette = JSON.parse(fs.readFileSync(path.join(DIR, 'palette.json'), 'utf8'));
const SWATCH = THEMES.map((t, i) => ({ old: (presetSrc.match(new RegExp(`id: '${t.id}'[\\s\\S]*?primaryColor: '(#[0-9a-f]{6})'`)) || [])[1], deep: palette[i].light.fill, accent: t.accent }));
const LIVE = process.argv.includes('--live');
const args = process.argv.slice(2).filter((a) => a !== '--live');
const only = args[0] === 'all' ? undefined : args[0];
const onlyPage = args[1];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block' });
const page = await ctx.newPage();
await page.goto(BASE + 'login');
await page.evaluate(() => { localStorage.setItem('ms-welcome-seen', '1'); localStorage.setItem('ms-lang', 'ar'); });
await page.locator('#login-email').fill(DEMO.ar.email);
await page.locator('#login-password').fill(TEST_PASSWORD);
await page.locator('button[type="submit"]').click();
await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 30000 });
await page.waitForTimeout(2000);

// First space of the demo account (for the space pages).
// Read-only lookup on the LOCAL test API, signed in as the fictional demo user.
const env = readLocalEnv();
const sb = createClient(env.url, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: auth } = await sb.auth.signInWithPassword({ email: DEMO.ar.email, password: TEST_PASSWORD });
const UID = auth.user.id;
const { data: wsRow, error: wsErr } = await sb.from('workspaces').select('id').eq('name', 'مشروع التخرج').single();
if (wsErr) throw wsErr;
const SPACE = `app/w/${wsRow.id}`;
console.log('space:', SPACE);

const header = () => page.locator('header').first();
const PAGES = [
  ['dashboard', 'الرئيسية', 'app'],
  ['spaces', 'مساحاتي', 'app/spaces'],
  ['space', 'صفحة مساحة', SPACE],
  ['tasks', 'المهام (كلها)', 'app/tasks'],
  ['space-tasks', 'مهام المساحة', `${SPACE}/tasks`],
  ['scheduler', 'الجدولة الذكية', `${SPACE}/scheduler`],
  ['deadlines', 'المواعيد المهمة', `${SPACE}/deadlines`],
  ['files', 'الملفات', 'app/files'],
  ['focus', 'مؤقت التركيز', 'app/focus'],
  ['chat', 'المحادثات', 'app/chat'],
  ['mia', 'مساعد MIA', 'app/mia'],
  ['apps', 'التطبيقات المتصلة', 'app/apps'],
  ['journey', 'رحلتي', 'app/journey'],
  ['settings', 'الإعدادات', 'app/settings'],
  ['m-theme', 'نافذة اختيار الثيم', 'app', async () => { await header().locator('button[aria-label*="ثيم"], button[title*="ثيم"], button[aria-label*="الألوان"], button[title*="الألوان"]').first().click(); }],
  ['m-quick', 'نافذة إضافة سريعة', 'app', async () => { await header().getByRole('button', { name: /إضافة سريعة/ }).first().click(); }],
  ['m-notif', 'قائمة الإشعارات', 'app', async () => { await header().locator('button[aria-label*="إشعار"], button[title*="إشعار"]').first().click(); }],
];

const go = async (p) => {
  try { await page.goto(BASE + p, { waitUntil: 'domcontentloaded' }); } catch (e) { if (!/ERR_ABORTED|interrupted/.test(String(e))) throw e; }
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation-delay:0s!important;animation-duration:0s!important}' }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
};

const manifest = fs.existsSync(path.join(OUT, 'shots.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'shots.json'), 'utf8')) : {};
for (const t of THEMES.filter((x) => !only || x.id === only)) for (const mode of ['light', 'dark']) {
  await page.evaluate(([p, a, m, u]) => { localStorage.setItem('ms-theme-preset', p); localStorage.setItem('ms-accent', a); localStorage.setItem('ms-theme', m); localStorage.setItem('ms-sidebar-spaces-open', '1'); localStorage.setItem('ms-schedule-guide-seen:' + u, '1'); }, [t.id, ACCENT[t.id], mode, UID]);
  for (const [key, label, p, action] of PAGES.filter((x) => !onlyPage || x[0] === onlyPage)) {
    if (LIVE && fs.existsSync(path.join(OUT, `${key}__${t.id}__${mode}__live.jpg`))) continue;
    try {
      await go(p);
      if (LIVE) await page.waitForFunction(() => !document.querySelector('main .animate-pulse'), null, { timeout: 8000 }).catch(() => console.log('✘ still loading', key, t.id, mode));
      if (action) { await action(); await page.waitForTimeout(700); }
      const base = `${key}__${t.id}__${mode}`;
      if (LIVE) {
        const bad = await page.evaluate(() => {
          const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
          const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data]; };
          const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const out = new Set();
          for (const el of document.querySelectorAll('[class*="bg-brand-"]')) {
            const bg = rgb(getComputedStyle(el).backgroundColor); if (bg[3] < 250 || !el.getClientRects().length || el.closest('[disabled]')) continue;
            for (const n of [el, ...el.querySelectorAll('*')]) {
              if (!(n.tagName === 'svg' || [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))) continue;
              let p = n, own = false; while (p !== el) { if (rgb(getComputedStyle(p).backgroundColor)[3] > 20) own = true; p = p.parentElement; } if (own) continue;
              const a = lum(rgb(getComputedStyle(n).color)), b = lum(bg), r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
              if (r < (n.tagName === 'svg' ? 3 : 4.5)) out.add(r.toFixed(1) + ' ' + (n.textContent.trim().slice(0, 25) || n.tagName) + ' | ' + String(n.getAttribute('class')).slice(0, 90));
            }
          }
          return [...out];
        });
        for (const x of bad) console.log('LOW', key, t.id, mode, x);
        await page.screenshot({ path: path.join(OUT, `${base}__live.jpg`), type: 'jpeg', quality: 80 }); console.log('✔', base); continue; }
      await page.screenshot({ path: path.join(OUT, `${base}__before.jpg`), type: 'jpeg', quality: 80 });
      await page.evaluate((css) => { const s = document.createElement('style'); s.id = 'ms-theme-preview'; s.textContent = css; document.head.appendChild(s); }, CSS);
      await page.evaluate((sw) => {
        const rgb = (h) => `rgb(${parseInt(h.slice(1, 3), 16)}, ${parseInt(h.slice(3, 5), 16)}, ${parseInt(h.slice(5, 7), 16)})`;
        for (const el of document.querySelectorAll('span[style*="background"]')) {
          const m = sw.find((x) => x.old && rgb(x.old) === el.style.backgroundColor);
          if (m) { el.style.backgroundColor = m.accent; if (el.matches(".group .size-4")) el.parentElement.style.backgroundColor = m.deep; }
        }
      }, SWATCH);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, `${base}__after.jpg`), type: 'jpeg', quality: 80 });
      manifest[base] = { page: key, label, theme: t.id, mode };
      console.log('✔', base);
    } catch (e) {
      console.log('✘', key, t.id, mode, String(e).split('\n')[0]);
    }
  }
}
if (!LIVE) fs.writeFileSync(path.join(OUT, 'shots.json'), JSON.stringify(manifest, null, 2));
await browser.close();
