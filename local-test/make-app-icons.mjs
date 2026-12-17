// Renders the installable-app icons in public/icons/ from the MultiSpace mark.
//   node local-test/make-app-icons.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'public', 'icons');
// The 4-square mark in light tones for the dark tile.
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <path d="M19 19H45V45H19Z" stroke="#C4B5FD" stroke-opacity=".6" stroke-width="2.5" stroke-linejoin="round" fill="none"/>
  <rect x="10" y="10" width="18" height="18" rx="5" fill="#ffffff"/>
  <rect x="36" y="10" width="18" height="18" rx="5" fill="#c9b8ff"/>
  <rect x="36" y="36" width="18" height="18" rx="5" fill="#ffffff"/>
  <rect x="10" y="36" width="18" height="18" rx="5" fill="#c9b8ff"/></svg>`;
const tile = (size, markScale, rounded) => `<!doctype html><html><body style="margin:0">
<div style="width:${size}px;height:${size}px;display:grid;place-items:center;border-radius:${rounded ? size * 0.22 : 0}px;overflow:hidden;
background:radial-gradient(70% 70% at 70% 25%,rgba(124,92,255,.55),transparent 70%),linear-gradient(135deg,#1d1730 0%,#35215e 55%,#5b3fc4 100%)">
<div style="width:${size * markScale}px;height:${size * markScale}px">${mark.replace('<svg ', '<svg width="100%" height="100%" ')}</div></div></body></html>`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
for (const [name, size, scale, rounded, transparent] of [
  ['icon-192.png', 192, 0.62, true, true],
  ['icon-512.png', 512, 0.62, true, true],
  ['maskable-512.png', 512, 0.5, false, false], // full-bleed: the OS applies its own mask
  ['apple-touch-icon.png', 180, 0.6, false, false],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(tile(size, scale, rounded));
  await page.screenshot({ path: path.join(OUT, name), omitBackground: transparent });
  console.log('✔', name);
}
await browser.close();
