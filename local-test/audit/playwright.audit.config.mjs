// Audit browser tests: own fictional accounts per test, so files can run side by side. No DB reset.
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { APP_URL, LT_DIR } from '../lib/safety.mjs';
export default defineConfig({ testDir: path.join(LT_DIR, 'audit', 'ui'), workers: Number(process.env.AW || 2), fullyParallel: true, timeout: 90_000, expect: { timeout: 12_000 }, retries: 0, reporter: [['list']], outputDir: path.join(process.env.TEMP || '.', 'ms-audit-art'),
  use: { baseURL: APP_URL, channel: 'msedge', headless: true, viewport: { width: 1366, height: 860 }, locale: 'en-US', timezoneId: 'Africa/Cairo', screenshot: 'only-on-failure' } });
