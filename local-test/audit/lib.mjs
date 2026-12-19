// Audit helpers: LOCAL isolated stack only, fictional accounts created per script.
import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { readLocalEnv } from '../lib/safety.mjs';
import { TEST_PASSWORD } from '../fixtures/fixtures.mjs';
const env = readLocalEnv(); // throws unless it points at the local test API
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin = createClient(env.url, env.serviceKey, opts);
export const PW = TEST_PASSWORD;
export async function user(tag, name = tag) {
  const email = `audit.${tag}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@multispace.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true, user_metadata: { display_name: name, full_name: name } });
  if (error) throw error;
  const c = createClient(env.url, env.anonKey, opts);
  const s = await c.auth.signInWithPassword({ email, password: PW });
  if (s.error) throw s.error;
  return { id: data.user.id, email, name, c };
}
export const anon = () => createClient(env.url, env.anonKey, opts);
export const must = (r) => { if (r.error) throw new Error(`setup: ${r.error.message}`); return r.data; };
export const space = async (u, name, extra = {}) => must(await u.c.from('workspaces').insert({ user_id: u.id, name, type: 'work', ...extra }).select().single());
export const member = async (ws, u, role, view = null) => must(await admin.from('workspace_members').insert({ workspace_id: ws.id, user_id: u.id, role, ...(view ? { view_permissions: view } : {}) }).select().single());
export const task = async (u, ws, title, extra = {}) => must(await u.c.from('tasks').insert({ user_id: u.id, workspace_id: ws.id, title, status: 'todo', priority: 3, estimated_minutes: 60, original_estimated_minutes: 60, ...extra }).select().single());
export const sql = (q) => execFileSync('docker', ['exec', '-i', 'supabase_db_multispace-localtest', 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }).trim();
const out = [];
export async function check(id, title, fn) {
  try {
    const r = await fn();
    out.push({ id, title, ...r });
  } catch (e) { out.push({ id, title, status: 'ERROR', evidence: String(e.message || e).slice(0, 300) }); }
  const x = out.at(-1);
  console.log(`${x.status.padEnd(5)} ${id} ${title}\n        ${x.evidence || ''}`);
}
export const res = (ok, evidence) => ({ status: ok ? 'PASS' : 'FAIL', evidence });
export const e = (r) => r.error ? `refused(${r.error.code || ''} ${r.error.message.slice(0, 70)})` : `ok rows=${Array.isArray(r.data) ? r.data.length : r.data == null ? 0 : 1}`;
export const summary = () => { const n = {}; out.forEach((x) => { n[x.status] = (n[x.status] || 0) + 1; }); console.log('SUMMARY', JSON.stringify(n)); };
/** Loads the REAL app modules (src/…) against the local stack, signed in as `u`. */
export async function appModules(u) {
  const { createServer } = await import('vite');
  const path = await import('node:path');
  const store = new Map();
  globalThis.localStorage ??= { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear(), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  const root = path.resolve(import.meta.dirname, '..', '..');
  const s = await createServer({ configFile: path.join(root, 'local-test/vite.localtest.config.mjs'), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, cacheDir: path.join(process.env.TEMP || '.', 'ms-audit-vite'), logLevel: 'error' });
  const load = (p) => s.ssrLoadModule(p);
  const { supabase } = await load('/src/lib/supabase.js');
  if (!/127\.0\.0\.1:55321/.test(supabase.supabaseUrl)) throw new Error('not the local stack');
  const signIn = async (x) => { const r = await supabase.auth.signInWithPassword({ email: x.email, password: PW }); if (r.error) throw r.error; };
  if (u) await signIn(u);
  return { load, supabase, signIn, close: () => s.close() };
}
