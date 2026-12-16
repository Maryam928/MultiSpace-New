// Playwright configuration for the isolated local test environment.
// Runs the real frontend (local-test/vite.localtest.config.mjs) on installed Microsoft Edge.
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { APP_URL, LT_DIR, RESULTS_DIR } from './lib/safety.mjs';

export default defineConfig({
  testDir: path.join(LT_DIR, 'e2e'),
  globalSetup: path.join(LT_DIR, 'e2e', 'global-setup.mjs'),
  fullyParallel: false,
  workers: 1, // one shared local database: tests run in a fixed order
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0, // a flaky result must stay visible, never be retried into a pass
  outputDir: path.join(RESULTS_DIR, 'artifacts'),
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join(RESULTS_DIR, 'html'), open: 'never' }],
    ['json', { outputFile: path.join(RESULTS_DIR, 'results.json') }],
  ],
  use: {
    baseURL: APP_URL,
    channel: 'msedge',
    headless: true,
    viewport: { width: 1366, height: 860 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    locale: 'en-US',
    timezoneId: 'Africa/Cairo',
  },
  webServer: {
    command: 'node local-test/lt.mjs app',
    url: APP_URL,
    reuseExistingServer: true,
    timeout: 120_000,
    cwd: path.dirname(LT_DIR),
  },
});
