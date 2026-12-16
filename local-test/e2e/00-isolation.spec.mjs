// ISO: proves the app under test talks only to the local stack.
import { test, expect, login, kind, settled } from './helpers.mjs';

test('ISO-01 the app only contacts the local test API', async ({ page, isolation }, testInfo) => {
  kind(testInfo, 'real app + real local Supabase');
  const hosts = new Set();
  page.on('request', (r) => { try { hosts.add(new URL(r.url()).host); } catch {} });
  await login(page, 'owner');
  await settled(page);
  const supabaseHosts = [...hosts].filter((h) => h.includes(':55321') || /supabase/.test(h));
  testInfo.annotations.push({ type: 'evidence', description: `hosts contacted: ${[...hosts].join(', ')}` });
  expect(supabaseHosts).toEqual(['127.0.0.1:55321']);
  expect(isolation.blocked.filter((u) => /supabase\.co/.test(u))).toEqual([]);
});

test('ISO-02 the bundle carries the local URL, never a hosted one', async ({ page }, testInfo) => {
  kind(testInfo, 'real app build output');
  await page.goto('login');
  const found = await page.evaluate(async () => {
    const urls = [...document.scripts].map((s) => s.src).filter(Boolean);
    let hosted = false;
    let local = false;
    for (const u of urls) {
      const t = await fetch(u).then((r) => r.text());
      hosted ||= /[a-z0-9]{20}\.supabase\.co/.test(t);
      local ||= t.includes('127.0.0.1:55321');
    }
    // Vite dev serves env through import.meta.env in the client module.
    const envMod = await fetch('/MultiSpace-New/src/lib/supabase.js').then((r) => r.text()).catch(() => '');
    hosted ||= /[a-z0-9]{20}\.supabase\.co/.test(envMod);
    local ||= envMod.includes('127.0.0.1:55321');
    return { hosted, local };
  });
  expect(found.hosted, 'no hosted Supabase URL in served code').toBe(false);
  expect(found.local, 'the local API URL is what the app uses').toBe(true);
});

test('ISO-03 (negative) the guards refuse a hosted Supabase URL and any linking command', async ({}, testInfo) => {
  kind(testInfo, 'local-test safety layer');
  const { assertLocalApiUrl, isExternal } = await import('../lib/safety.mjs');
  const { spawnSync } = await import('node:child_process');
  expect(() => assertLocalApiUrl('https://abcdefghijklmnopqrst.supabase.co')).toThrow(/Refusing/);
  expect(() => assertLocalApiUrl('http://127.0.0.1:54321')).toThrow(/Refusing/); // the older "tagroba" stack
  expect(isExternal('https://abcdefghijklmnopqrst.supabase.co/rest/v1/tasks')).toBe(true);
  expect(isExternal('http://127.0.0.1:55321/rest/v1/tasks')).toBe(false);
  for (const args of [['link'], ['db', 'push'], ['status', '--linked'], ['db', 'reset', '--db-url=postgres://x']]) {
    const r = spawnSync(process.execPath, ['local-test/lt.mjs', 'raw', ...args], { encoding: 'utf8' });
    expect(r.status, `lt raw ${args.join(' ')} must be refused`).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toMatch(/Refused/);
  }
});
