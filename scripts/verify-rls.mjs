#!/usr/bin/env node
/**
 * Live data-isolation check against YOUR real Supabase project.
 *
 * It signs in as two test users through the normal public API (the same way the
 * browser does, using only the publishable key) and tries to read / change one
 * user's profile as the other. Every attempt must be blocked.
 *
 * SETUP (once)
 *   1. Create two throwaway accounts in the app and confirm their e-mails
 *      (or create them in Supabase → Authentication → Users → Add user, with
 *      "Auto Confirm User" ticked).
 *   2. Run, passing the credentials in the shell (never save them in a file):
 *
 *      TEST_USER_A_EMAIL=a@example.com TEST_USER_A_PASSWORD='...' \
 *      TEST_USER_B_EMAIL=b@example.com TEST_USER_B_PASSWORD='...' \
 *      npm run verify:rls
 *
 * VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are read from .env.
 * This script makes no lasting changes (it only re-saves each user's current name).
 */
import { createClient } from '@supabase/supabase-js';

try {
  process.loadEnvFile('.env'); // Node 20.12+
} catch {
  /* .env missing: rely on variables already in the environment */
}

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = process.env;
const creds = {
  A: { email: process.env.TEST_USER_A_EMAIL, password: process.env.TEST_USER_A_PASSWORD },
  B: { email: process.env.TEST_USER_B_EMAIL, password: process.env.TEST_USER_B_PASSWORD },
};

if (!url || !key || !creds.A.email || !creds.A.password || !creds.B.email || !creds.B.password) {
  console.error('Missing settings. Need VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY (from .env) and');
  console.error('TEST_USER_A_EMAIL / TEST_USER_A_PASSWORD / TEST_USER_B_EMAIL / TEST_USER_B_PASSWORD.');
  process.exit(2);
}

const newClient = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${!ok && detail ? `  →  ${detail}` : ''}`);
  if (!ok) failures += 1;
}
/** A blocked write is either an error (permission denied) or zero affected rows. */
const blocked = ({ data, error }) => Boolean(error) || (Array.isArray(data) && data.length === 0);

async function login(who) {
  const client = newClient();
  const { data, error } = await client.auth.signInWithPassword(creds[who]);
  if (error) {
    console.error(`Could not sign in as user ${who}: ${error.message}`);
    process.exit(2);
  }
  return { client, id: data.user.id };
}

const a = await login('A');
const b = await login('B');
if (a.id === b.id) {
  console.error('User A and B must be two different accounts.');
  process.exit(2);
}
console.log(`\nChecking profile isolation between two users on ${new URL(url).host}\n`);

// 1. Signed-out visitor
const anon = newClient();
const anonRead = await anon.from('profiles').select('id');
check('signed-out visitor cannot read any profile', Boolean(anonRead.error) || anonRead.data.length === 0, `got ${anonRead.data?.length} rows`);

// 2. A can read exactly their own row
const aAll = await a.client.from('profiles').select('id, display_name');
check('user A can read their own profile', !aAll.error && aAll.data.some((r) => r.id === a.id), aAll.error?.message);
check('user A sees ONLY their own profile (no other rows)', !aAll.error && aAll.data.length === 1, `saw ${aAll.data?.length} rows`);

// 3. A cannot read B by id
const aReadsB = await a.client.from('profiles').select('id').eq('id', b.id);
check("user A cannot read user B's profile", !aReadsB.error && aReadsB.data.length === 0, `saw ${aReadsB.data?.length} rows`);

// 4. A cannot modify B
const before = await b.client.from('profiles').select('display_name').eq('id', b.id).single();
const aEditsB = await a.client.from('profiles').update({ display_name: 'HACKED-BY-A' }).eq('id', b.id).select();
check("user A cannot update user B's profile", blocked(aEditsB), 'the update went through!');
const after = await b.client.from('profiles').select('display_name').eq('id', b.id).single();
check("user B's name is unchanged after A's attempt", !after.error && after.data.display_name === before.data.display_name);

// 5. A can update their own row (no-op: same value)
const aName = aAll.data.find((r) => r.id === a.id)?.display_name;
const aEditsSelf = await a.client.from('profiles').update({ display_name: aName }).eq('id', a.id).select();
check('user A can update their own profile', !aEditsSelf.error && aEditsSelf.data.length === 1, aEditsSelf.error?.message);

// 6. A cannot change protected columns
const aCreated = await a.client.from('profiles').update({ created_at: new Date().toISOString() }).eq('id', a.id).select();
check('user A cannot change created_at', Boolean(aCreated.error), 'the update went through!');
const aId = await a.client.from('profiles').update({ id: crypto.randomUUID() }).eq('id', a.id).select();
check('user A cannot change their profile id', Boolean(aId.error), 'the update went through!');

// 7. A cannot insert or delete
const aInsert = await a.client.from('profiles').insert({ id: crypto.randomUUID(), display_name: 'Fake' }).select();
check('user A cannot insert profile rows', blocked(aInsert), 'the insert went through!');
const aDelete = await a.client.from('profiles').delete().eq('id', b.id).select();
check("user A cannot delete user B's profile", blocked(aDelete), 'the delete went through!');
const stillThere = await b.client.from('profiles').select('id').eq('id', b.id);
check("user B's profile still exists", !stillThere.error && stillThere.data.length === 1);

await Promise.all([a.client.auth.signOut({ scope: 'local' }), b.client.auth.signOut({ scope: 'local' })]);

console.log(failures === 0 ? '\nAll isolation checks passed.\n' : `\n${failures} check(s) FAILED. Do not ship until these are fixed.\n`);
process.exit(failures === 0 ? 0 : 1);
