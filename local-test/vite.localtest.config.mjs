/**
 * Runs the REAL MultiSpace frontend (same src/, same plugins, same base path)
 * against the isolated local Supabase stack.
 *
 * - envDir points at local-test/.work/env, so the project's own .env (hosted
 *   project) is never read.
 * - The build stops if the Supabase URL is anything but the local test API.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, mergeConfig } from 'vite';
import base from '../vite.config.js';
import { APP_PORT, ENV_DIR, assertLocalApiUrl } from './lib/safety.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function isolationGuard() {
  return {
    name: 'multispace-localtest-isolation-guard',
    configResolved(config) {
      const url = config.env.VITE_SUPABASE_URL;
      assertLocalApiUrl(url); // throws for any hosted URL
      for (const [k, v] of Object.entries(config.env)) {
        if (/supabase\.co/i.test(String(v))) throw new Error(`Isolation guard: ${k} points at a hosted Supabase project.`);
      }
    },
  };
}

export default defineConfig(() => {
  const env = loadEnv('localtest', ENV_DIR, 'VITE_');
  assertLocalApiUrl(env.VITE_SUPABASE_URL);
  return mergeConfig(base, {
    root: ROOT,
    mode: 'localtest',
    envDir: ENV_DIR,
    cacheDir: path.join(ROOT, 'node_modules', '.vite-localtest'),
    plugins: [isolationGuard()],
    // The tests write their recordings under local-test/results while they run. An .html file
    // among them would make Vite reload the page in the middle of a test.
    server: { host: '127.0.0.1', port: APP_PORT, strictPort: true, watch: { ignored: ['**/local-test/results/**', '**/local-test/.work/**'] } },
    preview: { host: '127.0.0.1', port: APP_PORT, strictPort: true },
  });
});
