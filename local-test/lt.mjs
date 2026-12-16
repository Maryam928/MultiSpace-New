#!/usr/bin/env node
/**
 * MultiSpace isolated local test environment: one safe entry point.
 *
 *   npm run lt -- up         start the local test database (Docker) and load fictional data
 *   npm run lt -- reset      wipe the LOCAL test database, re-apply migrations, reload fictional data
 *   npm run lt -- app        start the real MultiSpace frontend against the local test database
 *   npm run lt -- test       run the browser + API test suite (starts the app itself if needed)
 *   npm run lt -- db-tests   run supabase/tests/*.sql against the LOCAL test database
 *   npm run lt -- report     open the last HTML test report
 *   npm run lt -- status     show what is running (no keys printed)
 *   npm run lt -- down       stop the local test database (data kept until the next reset)
 *
 * Safety: the Supabase CLI always runs with --workdir local-test/.work, a folder
 * that is never linked to a hosted project. Commands that could reach a hosted
 * project (link, push, deploy, --linked, --db-url, --project-ref) are refused.
 */
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  API_PORT, APP_PORT, APP_URL, DB_PORT, ENV_DIR, ENV_FILE, LOCAL_API_URL, LT_DIR, MAIL_PORT, PROJECT_ID,
  RESULTS_DIR, ROOT, SECRETS_FILE, STUDIO_PORT, WORK_DIR, IsolationError, assertLocalApiUrl,
  assertWorkdirUnlinked, redact,
} from './lib/safety.mjs';

const isWin = process.platform === 'win32';
const NPX = isWin ? 'npx.cmd' : 'npx';
const FORBIDDEN = [/^link$/, /^push$/, /^deploy$/, /^--linked$/, /^--db-url/, /^--project-ref/, /^login$/, /^secrets$/];

function log(msg) { console.log(redact(msg)); }
function fail(msg) { console.error(`\n✖ ${redact(msg)}\n`); process.exit(1); }

/** Runs the Supabase CLI against the isolated work folder only. */
function supabase(args, { capture = false } = {}) {
  for (const a of args) if (FORBIDDEN.some((re) => re.test(a))) fail(`Refused: "supabase ${a}" could reach a hosted project.`);
  assertWorkdirUnlinked();
  // Output is always captured and redacted: the CLI prints keys in some commands.
  const res = spawnSync(NPX, ['supabase', ...args, '--workdir', WORK_DIR], {
    cwd: LT_DIR, encoding: 'utf8', shell: isWin, stdio: ['ignore', 'pipe', 'pipe'],
    env: cleanEnv(), maxBuffer: 64 * 1024 * 1024,
  });
  assertWorkdirUnlinked();
  if (!capture) {
    const shown = `${res.stdout || ''}${res.stderr || ''}`
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/^\{".*KEY/.test(l) && !/new version of Supabase CLI|recommend updating/.test(l))
      .join('\n');
    if (shown) console.log(redact(shown).replace(/"(S3_PROTOCOL_ACCESS_KEY_(ID|SECRET)|JWT_SECRET)":"[^"]*"/g, '"$1":"[redacted]"'));
  }
  if (res.status !== 0) {
    if (capture) console.error(redact(`${res.stdout || ''}\n${res.stderr || ''}`));
    fail(`supabase ${args.join(' ')} failed (exit ${res.status}).`);
  }
  return res.stdout || '';
}

/** Environment without any hosted-project variables. */
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(VITE_SUPABASE|SUPABASE_|SB_)/i.test(k)) delete env[k];
  }
  return { ...env, ...extra };
}

/** Builds local-test/.work/supabase from the repository's migrations with isolated names/ports. */
function syncWorkdir() {
  const src = path.join(ROOT, 'supabase');
  const dst = path.join(WORK_DIR, 'supabase');
  fs.mkdirSync(dst, { recursive: true });
  let cfg = fs.readFileSync(path.join(src, 'config.jsonc'), 'utf8');
  const before = cfg;
  cfg = cfg
    .replace(/"project_id":\s*"[^"]*"/, `"project_id": "${PROJECT_ID}"`)
    .replace(/"port":\s*54321\b/, `"port": ${API_PORT}`)
    .replace(/"port":\s*54322\b/, `"port": ${DB_PORT}`)
    .replace(/"shadow_port":\s*54320\b/, '"shadow_port": 55320')
    .replace(/"port":\s*54329\b/, '"port": 55329')
    .replace(/"port":\s*54323\b/, `"port": ${STUDIO_PORT}`)
    .replace(/"port":\s*54324\b/, `"port": ${MAIL_PORT}`)
    .replace(/"port":\s*54327\b/, '"port": 55327')
    .replace(/"inspector_port":\s*8083\b/, '"inspector_port": 8093')
    // Edge functions call Google, GitHub and Gemini: never run them in tests.
    .replace(/("edge_runtime":\s*\{\s*"enabled":\s*)true/, '$1false')
    // Logs stack is not needed and is heavy.
    .replace(/("analytics":\s*\{\s*"enabled":\s*)true(,\s*"port")/, '$1false$2')
    .replace(/"site_url":\s*"[^"]*"/, `"site_url": "${APP_URL.replace(/\/$/, '')}"`)
    .replace(/"additional_redirect_urls":\s*\[[^\]]*\]/, `"additional_redirect_urls": ["${APP_URL}auth/callback", "${APP_URL}reset-password"]`);
  if (cfg === before || !cfg.includes(`"project_id": "${PROJECT_ID}"`) || cfg.includes('54321') || cfg.includes('54322')) {
    fail('Could not rewrite supabase/config.jsonc safely (unexpected format). Nothing was started.');
  }
  fs.writeFileSync(path.join(dst, 'config.jsonc'), cfg);
  for (const sub of ['migrations', 'tests']) {
    const out = path.join(dst, sub);
    fs.rmSync(out, { recursive: true, force: true });
    fs.cpSync(path.join(src, sub), out, { recursive: true });
  }
  fs.copyFileSync(path.join(LT_DIR, 'fixtures', 'seed.sql'), path.join(dst, 'seed.sql'));
  assertWorkdirUnlinked();
}

/** Reads keys of the LOCAL stack and stores them under .work (gitignored). Prints nothing secret. */
function writeLocalEnv() {
  const out = supabase(['status', '-o', 'env'], { capture: true });
  const kv = Object.fromEntries(out.split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')];
  }));
  const apiUrl = assertLocalApiUrl(kv.API_URL);
  const anon = kv.PUBLISHABLE_KEY || kv.ANON_KEY;
  const service = kv.SECRET_KEY || kv.SERVICE_ROLE_KEY;
  if (!anon || !service) fail('Local keys not found in "supabase status". Is the local stack running?');
  fs.mkdirSync(ENV_DIR, { recursive: true });
  fs.writeFileSync(ENV_FILE, `VITE_SUPABASE_URL=${apiUrl}\nVITE_SUPABASE_PUBLISHABLE_KEY=${anon}\n`);
  fs.writeFileSync(SECRETS_FILE, JSON.stringify({ apiUrl, serviceKey: service, dbUrl: kv.DB_URL || '' }, null, 2));
  log(`Local test API: ${apiUrl}   (keys saved to local-test/.work, not printed)`);
}

function node(script, args = []) {
  const res = spawnSync(process.execPath, [path.join(LT_DIR, script), ...args], { cwd: ROOT, stdio: 'inherit', env: cleanEnv() });
  if (res.status !== 0) process.exit(res.status || 1);
}

function dockerOk() {
  const r = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', shell: isWin });
  return r.status === 0;
}

const cmd = process.argv[2] || 'help';
try {
  switch (cmd) {
    case 'up': {
      if (!dockerOk()) fail('Docker is not running. Open Docker Desktop, wait until it says "Engine running", then try again.');
      syncWorkdir();
      supabase(['start']);
      writeLocalEnv();
      node('fixtures/seed.mjs');
      log(`\n✔ Isolated test environment ready.\n  Database Studio: http://127.0.0.1:${STUDIO_PORT}\n  Test e-mail inbox: http://127.0.0.1:${MAIL_PORT}\n  Next: npm run lt -- app   (then open ${APP_URL})`);
      break;
    }
    case 'reset': {
      syncWorkdir();
      supabase(['db', 'reset', '--local']);
      writeLocalEnv();
      node('fixtures/seed.mjs');
      log('✔ Local test data reset to the fictional fixtures.');
      break;
    }
    case 'seed': node('fixtures/seed.mjs'); break;
    // Any other Supabase CLI command, still pinned to the isolated work folder and still filtered.
    case 'raw': supabase(process.argv.slice(3)); break;
    case 'status': {
      supabase(['status']);
      break;
    }
    case 'down': supabase(['stop']); log('✔ Local test database stopped (data kept until "reset").'); break;
    case 'app': {
      if (!fs.existsSync(ENV_FILE)) fail('Run "npm run lt -- up" first.');
      log(`Starting MultiSpace against ${LOCAL_API_URL} at ${APP_URL}`);
      const p = spawn(NPX, ['vite', '--config', path.join(LT_DIR, 'vite.localtest.config.mjs')], { cwd: ROOT, stdio: 'inherit', shell: isWin, env: cleanEnv() });
      p.on('exit', (c) => process.exit(c ?? 0));
      break;
    }
    case 'test': {
      if (!fs.existsSync(ENV_FILE)) fail('Run "npm run lt -- up" first.');
      fs.mkdirSync(RESULTS_DIR, { recursive: true });
      const extra = process.argv.slice(3);
      const r = spawnSync(NPX, ['playwright', 'test', '-c', path.join(LT_DIR, 'playwright.config.mjs'), ...extra], { cwd: ROOT, stdio: 'inherit', shell: isWin, env: cleanEnv() });
      node('lib/summarize.mjs');
      process.exit(r.status ?? 1);
      break;
    }
    case 'db-tests': {
      // The repository's SQL tests assume an empty database: reset (no fixtures), run, then reload fixtures.
      syncWorkdir();
      supabase(['db', 'reset', '--local']);
      writeLocalEnv();
      const r = spawnSync(process.execPath, [path.join(LT_DIR, 'lib', 'db-tests.mjs'), ...process.argv.slice(3)], { cwd: ROOT, stdio: 'inherit', env: cleanEnv() });
      node('fixtures/seed.mjs');
      process.exit(r.status ?? 1);
      break;
    }
    case 'report': {
      spawnSync(NPX, ['playwright', 'show-report', path.join(RESULTS_DIR, 'html')], { cwd: ROOT, stdio: 'inherit', shell: isWin });
      break;
    }
    default:
      log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
  }
} catch (err) {
  if (err instanceof IsolationError) fail(err.message);
  throw err;
}
