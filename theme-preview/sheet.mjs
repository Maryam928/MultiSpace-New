// THEME PREVIEW ONLY — contact sheet of shots for quick review: node theme-preview/sheet.mjs <page> <before|after> <out.png>
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { THEMES } from './palette.mjs';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const [pg, kind, out] = process.argv.slice(2);
const cells = ['light', 'dark'].flatMap((m) => THEMES.map((t) => `<figure><img src="${pathToFileURL(path.join(DIR, 'shots', `${pg}__${t.id}__${m}__${kind}.jpg`)).href}"><figcaption>${t.en} · ${m}</figcaption></figure>`)).join('');
const html = `<html><body style="margin:0;background:#888;display:grid;grid-template-columns:repeat(4,480px);gap:4px;font:14px sans-serif">${cells.replace(/<figure>/g, '<figure style="margin:0">').replace(/<img /g, '<img style="width:480px;display:block" ')}</body></html>`;
const b = await chromium.launch({ channel: 'msedge' });
const p = await b.newPage({ viewport: { width: 1932, height: 800 } });
const fs = await import('node:fs'); const tmp = path.join(DIR, 'shots', '_sheet.html'); fs.writeFileSync(tmp, html);
await p.goto(pathToFileURL(tmp).href); await p.waitForTimeout(500);
await p.screenshot({ path: out, fullPage: true }); fs.unlinkSync(tmp); await b.close();
