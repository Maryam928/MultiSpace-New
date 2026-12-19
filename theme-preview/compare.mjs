// THEME PREVIEW ONLY — compares the real site (…__live.jpg) with the approved preview (…__after.jpg).
// Prints the pairs that differ most (share of pixels that changed noticeably).
//   node theme-preview/compare.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');
const bases = fs.readdirSync(DIR).filter((f) => f.endsWith('__live.jpg')).map((f) => f.replace('__live.jpg', ''))
  .filter((b) => fs.existsSync(path.join(DIR, `${b}__after.jpg`)));
const b = await chromium.launch({ channel: 'msedge', args: ['--allow-file-access-from-files'] });
const page = await b.newPage();
await page.goto(pathToFileURL(path.join(DIR, 'shots.json')).href);
const out = [];
for (const base of bases) {
  const r = await page.evaluate(async ([a, c]) => {
    const load = (s) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = s; });
    const [x, y] = await Promise.all([load(a), load(c)]);
    const w = x.width, h = x.height, cv = new OffscreenCanvas(w, h), g = cv.getContext('2d');
    g.drawImage(x, 0, 0); const A = g.getImageData(0, 0, w, h).data;
    g.clearRect(0, 0, w, h); g.drawImage(y, 0, 0); const B = g.getImageData(0, 0, w, h).data;
    let diff = 0; for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 60) diff++;
    return diff / (w * h);
  }, [pathToFileURL(path.join(DIR, `${base}__live.jpg`)).href, pathToFileURL(path.join(DIR, `${base}__after.jpg`)).href]);
  out.push([base, r]);
}
await b.close();
out.sort((p, q) => q[1] - p[1]);
console.log(`${out.length} pairs; over 1%: ${out.filter((x) => x[1] > 0.01).length}`);
for (const [k, v] of out.slice(0, 25)) console.log((v * 100).toFixed(2).padStart(6) + '%  ' + k);
