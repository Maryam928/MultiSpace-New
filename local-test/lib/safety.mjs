/**
 * MultiSpace local test environment: isolation rules.
 *
 * Every script in local-test/ goes through these checks. The test stack must be
 * the separate local Supabase instance ("multispace-localtest", ports 553xx)
 * and nothing else: never the hosted project, never the older "tagroba" stack.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LT_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const ROOT = path.dirname(LT_DIR);
export const WORK_DIR = path.join(LT_DIR, '.work');
export const ENV_DIR = path.join(WORK_DIR, 'env');
export const ENV_FILE = path.join(ENV_DIR, '.env.localtest');
export const SECRETS_FILE = path.join(WORK_DIR, 'secrets.json');
export const RESULTS_DIR = path.join(LT_DIR, 'results');

export const PROJECT_ID = 'multispace-localtest';
export const API_PORT = 55321;
export const DB_PORT = 55322;
export const STUDIO_PORT = 55323;
export const MAIL_PORT = 55324;
// LT_APP_PORT: a second checkout or session can test on its own port (always 127.0.0.1).
export const APP_PORT = Number(process.env.LT_APP_PORT) || 5180;
export const LOCAL_API_URL = `http://127.0.0.1:${API_PORT}`;
export const APP_URL = `http://127.0.0.1:${APP_PORT}/MultiSpace-New/`;

/** Only these hosts may ever be contacted by the test app or the test scripts. */
export const ALLOWED_HOSTS = new Set([`127.0.0.1:${API_PORT}`, `localhost:${API_PORT}`, `127.0.0.1:${APP_PORT}`, `localhost:${APP_PORT}`]);

export class IsolationError extends Error {}

/** Throws unless the URL is the local test API. */
export function assertLocalApiUrl(url) {
  let u;
  try { u = new URL(String(url)); } catch { throw new IsolationError(`Not a URL: refusing to continue.`); }
  const okHost = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if (u.protocol !== 'http:' || !okHost || Number(u.port) !== API_PORT) {
    throw new IsolationError(`Refusing to use ${u.protocol}//${u.hostname}:${u.port || '(default)'} — only ${LOCAL_API_URL} is allowed.`);
  }
  return u.toString().replace(/\/$/, '');
}

/** True when a request URL is outside the isolated environment. */
export function isExternal(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return false;
    return !ALLOWED_HOSTS.has(u.host);
  } catch {
    return false;
  }
}

/** The CLI work folder must never be linked to a hosted project. */
export function assertWorkdirUnlinked() {
  const linkFiles = ['project-ref', 'linked-project.json', 'pooler-url'];
  for (const f of linkFiles) {
    const p = path.join(WORK_DIR, 'supabase', '.temp', f);
    if (fs.existsSync(p)) {
      throw new IsolationError(`The test work folder is linked to a hosted project (${path.relative(ROOT, p)}). Delete local-test/.work and run "npm run lt -- up" again.`);
    }
  }
}

/** Reads the generated local env. Never prints values. */
export function readLocalEnv() {
  if (!fs.existsSync(ENV_FILE) || !fs.existsSync(SECRETS_FILE)) {
    throw new IsolationError('The local test environment is not prepared. Run: npm run lt -- up');
  }
  const env = Object.fromEntries(
    fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
  );
  const secrets = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
  assertLocalApiUrl(env.VITE_SUPABASE_URL);
  assertLocalApiUrl(secrets.apiUrl);
  return { url: env.VITE_SUPABASE_URL, anonKey: env.VITE_SUPABASE_PUBLISHABLE_KEY, serviceKey: secrets.serviceKey, dbUrl: secrets.dbUrl };
}

/** Masks anything that looks like a key or JWT before it is printed or saved. */
export function redact(text) {
  return String(text)
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-jwt]')
    .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, 'sb_$1_[redacted]')
    .replace(/(postgres(?:ql)?:\/\/[^:]+:)[^@]+@/g, '$1[redacted]@');
}
