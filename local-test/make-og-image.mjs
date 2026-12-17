// Renders public/og-image.png (1200×630): the picture shown when a MultiSpace link
// is shared on WhatsApp, LinkedIn, X, Slack… Run again after changing the design:
//   node local-test/make-og-image.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const orbit = fs.readFileSync(path.join(ROOT, 'public', 'multispace-orbit.svg'), 'utf8')
  .replace(/<style>[\s\S]*?<\/style>/, ''); // still image: drop the animation
const html = `<!doctype html><html><head>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  *{margin:0;box-sizing:border-box}
  body{width:1200px;height:630px;font-family:Inter,sans-serif;color:#fff;overflow:hidden;
    background:radial-gradient(60% 80% at 78% 30%,rgba(124,92,255,.45),transparent 70%),linear-gradient(112deg,#1d1730 0%,#35215e 55%,#5b3fc4 100%)}
  .orbit{position:absolute;right:-40px;top:120px;width:640px;height:302px}
  .orbit svg{width:100%;height:100%}
  .wrap{position:absolute;left:84px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;width:600px}
  .brand{display:flex;align-items:center;gap:16px;font-size:34px;font-weight:700;letter-spacing:-.03em}
  .mark{display:grid;grid-template-columns:repeat(2,20px);gap:6px}
  .mark i{width:20px;height:20px;border-radius:6px;background:#fff;display:block}
  .mark i:nth-child(2),.mark i:nth-child(3){background:#c9b8ff}
  .brand b{color:#c9b8ff;font-weight:700}
  h1{margin-top:40px;font-size:68px;line-height:1.05;font-weight:600;letter-spacing:-.035em}
  p{margin-top:24px;font-size:26px;line-height:1.45;color:rgba(255,255,255,.75)}
  .chip{position:absolute;right:96px;bottom:84px;display:flex;align-items:center;gap:14px;padding:16px 22px;border-radius:18px;
    background:rgba(255,255,255,.1);box-shadow:inset 0 0 0 1px rgba(255,255,255,.18);font-size:21px}
  .chip small{display:block;color:rgba(255,255,255,.65);font-size:16px;margin-top:2px}
  .dot{width:28px;height:28px;border-radius:50%;background:#dff9a8}
</style></head><body>
<div class="orbit">${orbit}</div>
<div class="wrap">
  <div class="brand"><span class="mark"><i></i><i></i><i></i><i></i></span><span>Multi<b>Space</b></span></div>
  <h1>All your work,<br>in the right place.</h1>
  <p>Spaces, tasks, focus, files and an AI assistant in one calm workspace.</p>
</div>
<div class="chip"><span class="dot"></span><span>3 tasks done today<small>Focus · 1h 25m</small></span></div>
</body></html>`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(ROOT, 'public', 'og-image.png') });
await browser.close();
console.log('✔ public/og-image.png');
