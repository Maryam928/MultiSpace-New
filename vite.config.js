import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/*
 * Where the site is hosted.
 * - Cloudflare Pages sets CF_PAGES=1 during its build: the site lives at the domain root.
 * - GitHub Pages (and the local dev/test setup): under /MultiSpace-New/.
 * SITE_URL is the public address used in link previews (og:image needs a full URL).
 */
const onCloudflare = process.env.CF_PAGES === '1';
const base = process.env.DEPLOY_BASE || (onCloudflare ? '/' : '/MultiSpace-New/');
const siteUrl = (process.env.SITE_URL || (onCloudflare ? 'https://multispace.pages.dev/' : 'https://maryam928.github.io/MultiSpace-New/')).replace(/\/?$/, '/');

/** Fills %SITE_URL% in index.html, and keeps the hosting-specific files right. */
function hosting() {
  let outDir = 'dist';
  return {
    name: 'multispace-hosting',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    transformIndexHtml: (html) => html.replaceAll('%SITE_URL%', siteUrl),
    closeBundle() {
      const notFound = path.join(outDir, '404.html');
      if (!fs.existsSync(notFound)) return;
      if (base === '/') {
        // Cloudflare Pages: with no 404.html it serves index.html for every unknown
        // path (single-page app mode), so deep links and refresh just work.
        fs.rmSync(notFound);
      } else {
        // GitHub Pages: the 404 fallback must redirect to the same base.
        fs.writeFileSync(notFound, fs.readFileSync(notFound, 'utf8').replaceAll('/MultiSpace-New/', base));
      }
    },
  };
}

export default defineConfig({
  base,
  plugins: [react(), tailwindcss(), hosting()],
});
