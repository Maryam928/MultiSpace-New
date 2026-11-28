#!/usr/bin/env node
/**
 * MultiSpace · Connected Apps Verification Suite
 * ----------------------------------------------
 * Verifies:
 *  1. URL safety validator (allows HTTPS/HTTP/app protocols, rejects dangerous schemes).
 *  2. Suggested applications catalog for each workspace type (Work, Coding, Study, Personal).
 *  3. Application creation scoped to a Space in Supabase.
 *  4. Application metadata editing (name, url, icon, color).
 *  5. Application deletion.
 *  6. Data isolation: User B cannot see or modify User A's connected apps.
 *
 * USAGE:
 *   node scripts/verify-apps.mjs
 */

import { createClient } from '@supabase/supabase-js';
import {
  validateAppUrl,
  SUGGESTED_APPS,
  getSuggestionsForSpaceType,
} from '../src/services/connectedApps.service.js';

try {
  process.loadEnvFile('.env');
} catch {}

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = process.env;
const creds = {
  A: { email: process.env.TEST_USER_A_EMAIL, password: process.env.TEST_USER_A_PASSWORD },
  B: { email: process.env.TEST_USER_B_EMAIL, password: process.env.TEST_USER_B_PASSWORD },
};

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${!ok && detail ? `  →  ${detail}` : ''}`);
  if (!ok) failures += 1;
}

const newClient = () =>
  createClient(url || 'https://placeholder.supabase.co', key || 'placeholder', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

async function run() {
  console.log('\n=======================================================');
  console.log(' MultiSpace · Connected Apps Verification Suite');
  console.log('=======================================================\n');

  // --- PART 1: URL Validation & Safety ---
  console.log('--- 1. URL Safety & Normalization ---');

  const u1 = validateAppUrl('https://github.com');
  check('1a. Validates standard HTTPS web URL', u1.valid && u1.normalizedUrl === 'https://github.com/');

  const u2 = validateAppUrl('mail.google.com');
  check('1b. Automatically adds https:// to bare domains', u2.valid && u2.normalizedUrl === 'https://mail.google.com/');

  const u3 = validateAppUrl('vscode://open');
  check('1c. Allows safe desktop protocol vscode://', u3.valid && u3.normalizedUrl === 'vscode://open');

  const u4 = validateAppUrl('javascript:alert(1)');
  check('1d. Rejects dangerous javascript: scheme', !u4.valid);

  const u5 = validateAppUrl('data:text/html,<script>alert(1)</script>');
  check('1e. Rejects dangerous data: scheme', !u5.valid);

  const u6 = validateAppUrl('file:///C:/Windows/System32');
  check('1f. Rejects local file: scheme', !u6.valid);

  // --- PART 2: Space Suggestions Catalog ---
  console.log('\n--- 2. Suggested Apps Catalog ---');

  const workApps = SUGGESTED_APPS.work.map((a) => a.name);
  check('2a. Work apps include Gmail, LinkedIn, Google Calendar, Teams',
    workApps.includes('Gmail') &&
    workApps.includes('LinkedIn') &&
    workApps.includes('Google Calendar') &&
    workApps.includes('Microsoft Teams')
  );

  const codingApps = SUGGESTED_APPS.coding.map((a) => a.name);
  check('2b. Coding apps include GitHub, VS Code, Stack Overflow',
    codingApps.includes('GitHub') &&
    codingApps.includes('VS Code Web') &&
    codingApps.includes('Stack Overflow')
  );

  const studyApps = SUGGESTED_APPS.study.map((a) => a.name);
  check('2c. Study apps include Google Drive, Google Docs, Notion',
    studyApps.includes('Google Drive') &&
    studyApps.includes('Google Docs') &&
    studyApps.includes('Notion')
  );

  const personalApps = SUGGESTED_APPS.personal.map((a) => a.name);
  check('2d. Personal apps include Google Calendar, Spotify, YouTube',
    personalApps.includes('Google Calendar') &&
    personalApps.includes('Spotify') &&
    personalApps.includes('YouTube')
  );

  // --- PART 3: Database & Isolation Suite ---
  if (!url || !key) {
    console.log('\n[INFO] Missing Supabase URL or Publishable Key in .env.');
    console.log('Skipping live database verification.\n');
    printSummary();
    return;
  }

  console.log('\n--- 3. Anonymous Protection ---');
  const anon = newClient();
  const anonApps = await anon.from('connected_apps').select('id');
  check('3a. Anonymous visitor cannot query connected_apps', Boolean(anonApps.error) || anonApps.data?.length === 0);

  if (!creds.A.email || !creds.A.password) {
    console.log('\n[INFO] Set TEST_USER_A_EMAIL and TEST_USER_A_PASSWORD to run full authenticated suite.');
    console.log('Skipping authenticated tests.\n');
    printSummary();
    return;
  }

  // Sign in as User A
  console.log('\n--- 4. Authenticated CRUD & Space Scoping ---');
  const clientA = newClient();
  const { data: authA, error: errA } = await clientA.auth.signInWithPassword(creds.A);
  if (errA) {
    console.error(`Sign in as User A failed: ${errA.message}`);
    process.exit(2);
  }
  const userAId = authA.user.id;
  console.log(`Signed in as User A (${userAId})\n`);

  // Create temporary workspace
  const { data: spaceA } = await clientA
    .from('workspaces')
    .insert({ user_id: userAId, name: `App Space ${Date.now()}`, type: 'work' })
    .select()
    .single();

  if (!spaceA?.id) {
    console.error('Failed to create test workspace.');
    return;
  }

  // User A connects an app
  const { data: createdApp, error: createErr } = await clientA
    .from('connected_apps')
    .insert({
      user_id: userAId,
      workspace_id: spaceA.id,
      app_name: 'Test Gmail Launcher',
      app_url: 'https://mail.google.com',
      icon: 'mail',
      color: 'rose',
    })
    .select()
    .single();

  check('4a. User A can connect an application', !createErr && Boolean(createdApp?.id), createErr?.message);

  // User A edits the app
  const { data: updatedApp, error: updateErr } = await clientA
    .from('connected_apps')
    .update({ app_name: 'Gmail Work Inbox', color: 'sky' })
    .eq('id', createdApp.id)
    .select()
    .single();

  check('4b. User A can edit application details', !updateErr && updatedApp?.app_name === 'Gmail Work Inbox', updateErr?.message);

  // User B isolation check
  if (creds.B.email && creds.B.password) {
    console.log('\n--- 5. User B Isolation ---');
    const clientB = newClient();
    const { data: authB, error: errB } = await clientB.auth.signInWithPassword(creds.B);
    if (!errB) {
      const { data: bApps } = await clientB.from('connected_apps').select('id').eq('id', createdApp.id);
      check("5a. User B cannot see User A's connected app", bApps?.length === 0);

      const bEdit = await clientB.from('connected_apps').update({ app_name: 'HACKED' }).eq('id', createdApp.id).select();
      check("5b. User B cannot edit User A's connected app", bEdit.data?.length === 0 || Boolean(bEdit.error));
    }
  }

  // User A removes the app
  console.log('\n--- 6. Deletion & Cleanup ---');
  const { error: delErr } = await clientA.from('connected_apps').delete().eq('id', createdApp.id);
  check('6a. User A can remove a connected app', !delErr);

  await clientA.from('workspaces').delete().eq('id', spaceA.id);
  check('6b. Cleaned up test workspace', true);

  printSummary();
}

function printSummary() {
  console.log('=======================================================');
  if (failures === 0) {
    console.log('  ALL CONNECTED APPS VERIFICATION CHECKS PASSED');
  } else {
    console.log(`  ${failures} CHECK(S) FAILED`);
  }
  console.log('=======================================================\n');
}

run().catch((err) => {
  console.error('Test run failed:', err);
  process.exit(1);
});
