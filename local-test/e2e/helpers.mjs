/**
 * Shared test helpers.
 *
 * Every browser test gets an isolation guard: any request to a host outside
 * the local test stack is blocked and recorded; a request to a hosted Supabase
 * project fails the test. Console errors are collected as evidence.
 */
import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { LT_DIR, isExternal, readLocalEnv } from '../lib/safety.mjs';
import { FEEDS, TEST_PASSWORD, USERS } from '../fixtures/fixtures.mjs';

export { expect, USERS, FEEDS };
export const ids = () => JSON.parse(fs.readFileSync(path.join(LT_DIR, '.work', 'fixture-ids.json'), 'utf8'));
const env = readLocalEnv();
const opts = { auth: { persistSession: false, autoRefreshToken: false } };

/** A supabase-js client signed in as a fictional user (API-level tests, real RLS). */
export async function asUser(key) {
  const c = createClient(env.url, env.anonKey, opts);
  const { error } = await c.auth.signInWithPassword({ email: USERS[key].email, password: TEST_PASSWORD });
  if (error) throw new Error(`sign in ${key}: ${error.message}`);
  return c;
}
/** Local service client: only for reading ground truth in assertions. */
export const adminClient = () => createClient(env.url, env.serviceKey, opts);

export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

export function userKeyOf(userId) {
  if (!userId) return null;
  const { uid } = ids();
  return Object.keys(uid).find((k) => uid[k] === userId) || null;
}

/** What app-feed would return for this fictional account's Gmail (shape of supabase/functions/app-feed). */
export function simulatedFeed(who) {
  const f = FEEDS[who];
  if (!f) return { account: null, view: { kind: 'gmail', unreadCount: 0, totalCount: 0, messages: [] }, notifications: [] };
  const now = new Date().toISOString();
  return {
    account: { app_id: 'gmail', account_email: USERS[who].email, account_name: USERS[who].name, account_avatar_url: null },
    view: {
      kind: 'gmail', unreadCount: 1, totalCount: 1,
      messages: [{ id: `m-${f.marker}`, threadId: `t-${f.marker}`, subject: f.subject, from: 'Fixture Sender', fromRaw: 'Fixture Sender <sender@multispace.test>', snippet: f.marker, date: now, unread: true, url: 'https://mail.google.com/' }],
    },
    notifications: [{ id: `n-${f.marker}`, app_id: 'gmail', title: f.subject, body: `Fixture Sender — ${f.marker}`, destination_url: 'https://mail.google.com/', is_read: false, created_at: now, source_metadata: {} }],
  };
}

export const test = base.extend({
  isolation: [async ({ page }, use, testInfo) => {
    const blocked = [];
    const consoleErrors = [];
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (isExternal(url)) {
        blocked.push(url);
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    // Simulated provider: Edge Functions are not run locally (they call Google/GitHub/Gemini).
    // The browser gets a per-account feed built from fixtures; the client logic is real.
    const feedCalls = [];
    await page.route('**/functions/v1/app-feed', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const who = userKeyOf(requestUserId(route.request()));
      feedCalls.push(who);
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(simulatedFeed(who)) });
    });
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    await use({ blocked, consoleErrors, feedCalls });
    const hosts = [...new Set(blocked.map((u) => { try { return new URL(u).host; } catch { return u; } }))];
    if (hosts.length) testInfo.annotations.push({ type: 'blocked-external', description: hosts.join(', ') });
    const real = consoleErrors.filter((e) => !/ERR_BLOCKED_BY_CLIENT|Failed to load resource/.test(e));
    if (real.length) testInfo.annotations.push({ type: 'console-errors', description: real.slice(0, 5).join(' | ').slice(0, 900) });
    expect(hosts.filter((h) => /supabase\.co$/i.test(h)), 'the test app must never contact a hosted Supabase project').toEqual([]);
  }, { auto: true }],
});

/** Records how a test exercised the system (shown in the report). */
export function kind(testInfo, value) {
  testInfo.annotations.push({ type: 'logic', description: value });
}

export async function login(page, key) {
  await page.goto('login');
  await page.locator('#login-email').fill(USERS[key].email);
  await page.locator('#login-password').fill(TEST_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/app(\/|$|\?)/, { timeout: 20_000 });
  await expect(page.getByText('Loading your profile…')).toHaveCount(0, { timeout: 15_000 });
  // Language is saved on the account (profiles.preferred_language). Every test expects to start in English;
  // anything else means an earlier test leaked its setting, which must be visible, not silently tolerated.
  await expect(page.locator('html'), 'account language left in another state by an earlier test').toHaveAttribute('lang', /^en/, { timeout: 5_000 });
}

/**
 * Signs in, runs `fn` with the account really in `lang`, and puts it back to English.
 * (Setting 'ms-lang' is not enough: after sign-in the language saved on the account wins.)
 */
export async function loggedInAs(page, key, lang, fn) {
  const save = async (value) => {
    const { error } = await adminClient().from('profiles').update({ preferred_language: value }).eq('id', ids().uid[key]);
    expect(error).toBeNull();
  };
  await login(page, key);
  try {
    await save(lang);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    await fn();
  } finally {
    await save('en');
  }
}

export async function logout(page) {
  await page.getByRole('button', { name: /^(Profile|الملف الشخصي)$/ }).first().click();
  await page.getByRole('menuitem', { name: /sign out|تسجيل الخروج/i }).or(page.getByRole('button', { name: /sign out|تسجيل الخروج/i })).first().click();
  await page.waitForURL(/\/login/, { timeout: 20_000 });
}

/** User id (JWT `sub`) of the account that sent a request, or null. */
export function requestUserId(request) {
  const auth = request.headers().authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).sub || null;
  } catch {
    return null;
  }
}

/** A promise you can resolve from outside (used to hold a response). */
export function gate() {
  let open;
  const p = new Promise((r) => { open = r; });
  return { wait: () => p, open: () => open() };
}

/** Waits until the main area stopped showing loaders. */
export async function settled(page) {
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
  await page.waitForTimeout(400);
}

export const mainText = async (page) => (await page.locator('main').innerText()).replace(/\s+/g, ' ');

/** Opens a page; an in-app redirect that aborts the first navigation is not a failure. */
export async function visit(page, p) {
  try {
    await page.goto(p, { waitUntil: 'domcontentloaded' });
  } catch (err) {
    if (!/ERR_ABORTED|interrupted by another navigation/.test(String(err))) throw err;
  }
  await settled(page);
}

/** Opens the bell menu on its "Apps" tab (Connected-App notifications) and returns the menu text. */
export async function appNotificationsText(page) {
  await page.getByRole('button', { name: 'Notifications' }).first().click();
  await page.getByRole('tab', { name: /^Apps/ }).click();
  await page.waitForTimeout(600);
  return page.getByRole('tabpanel').first().innerText();
}

/** datetime-local value N days from now at 18:00. */
export function localDateTime(daysAhead = 1) {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T18:00`;
}

/** Waits until the main area's text matches every pattern (data loaded), then returns that text. */
/**
 * Reads a value from the page until two reads 1 s apart agree (count-up animations and
 * late-loading history show temporary numbers). Fails if it never settles.
 */
export async function readStable(page, read, timeout = 20_000) {
  let prev = null;
  let value = null;
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    value = await read();
    const key = JSON.stringify(value);
    if (prev !== null && key === prev) return value;
    prev = key;
    await page.waitForTimeout(1000);
  }
  throw new Error(`value never settled: ${prev}`);
}

export async function waitForMain(page, patterns, timeout = 25_000) {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  let last = '';
  await expect.poll(async () => {
    last = await mainText(page).catch(() => '');
    return list.every((re) => re.test(last));
  }, { timeout, message: `page content did not load: ${list.join(' , ')}` }).toBe(true);
  return last;
}
