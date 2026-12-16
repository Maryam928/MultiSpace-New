/**
 * Runs supabase/tests/*.sql against the LOCAL test database container only
 * (supabase_db_multispace-localtest). Each file is run as-is through psql.
 *
 *  - DO-block tests signal success by raising "... PASSED (rolled back ...)".
 *  - pgTAP tests (select plan(n) … finish()) pass when every line is "ok".
 *  - *.verify.sql (read-only catalog checks) pass when no row has ok = false.
 * Results: local-test/results/db-tests.json
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ID, RESULTS_DIR, ROOT, redact } from './safety.mjs';

const CONTAINER = `supabase_db_${PROJECT_ID}`;

function docker(args, input) {
  return spawnSync('docker', args, { encoding: 'utf8', input, shell: false, maxBuffer: 32 * 1024 * 1024 });
}

const ps = docker(['ps', '--filter', `name=${CONTAINER}`, '--format', '{{.Names}}|{{.Ports}}']);
if (!ps.stdout.split(/\r?\n/).some((l) => l.split('|')[0] === CONTAINER && l.includes(':55322->'))) {
  console.error(`✖ The local test database (${CONTAINER}, port 55322) is not running. Run: npm run lt -- up`);
  process.exit(1);
}
docker(['exec', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-qc', 'create extension if not exists pgtap with schema extensions;']);

const only = process.argv.slice(2);
const dir = path.join(ROOT, 'supabase', 'tests');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).filter((f) => !only.length || only.some((o) => f.includes(o))).sort();
const results = [];
for (const file of files) {
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  const started = Date.now();
  const r = docker(['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=0', '-P', 'pager=off', '-f', '-'], sql);
  const out = redact(`${r.stdout || ''}\n${r.stderr || ''}`);
  let status;
  let detail;
  if (/select plan\(\d+\)/i.test(sql)) {
    const plan = Number(out.match(/1\.\.(\d+)/)?.[1] || 0);
    const ok = (out.match(/^\s*ok \d+/gm) || []).length;
    const notOk = (out.match(/^\s*not ok \d+/gm) || []).length;
    status = plan > 0 && ok === plan && notOk === 0 && !/ERROR:/.test(out) ? 'PASS' : 'FAIL';
    detail = `pgTAP ${ok}/${plan} ok, ${notOk} not ok`;
  } else if (file.endsWith('.verify.sql')) {
    const falseRows = (out.match(/\|\s*f\s*(\||$)/gm) || []).length;
    status = !/ERROR:/.test(out.replace(/ERROR:\s+[^\n]*PASSED[^\n]*/g, '')) && falseRows === 0 ? 'PASS' : 'FAIL';
    detail = `${falseRows} check(s) false`;
  } else {
    const passLine = out.match(/[^\n]*PASSED[^\n]*/)?.[0]?.trim();
    const otherError = out.split('\n').filter((l) => /ERROR:/.test(l) && !/PASSED/.test(l));
    status = passLine && !otherError.length ? 'PASS' : 'FAIL';
    detail = passLine || otherError[0] || out.trim().split('\n').slice(-3).join(' ');
  }
  results.push({ file, status, detail: detail.slice(0, 400), ms: Date.now() - started });
  console.log(`${status === 'PASS' ? '✔' : '✖'} ${status}  ${file}  — ${detail.slice(0, 160)}`);
  if (status !== 'PASS') fs.writeFileSync(path.join(RESULTS_DIR, `db-${file}.log`), out);
}
fs.mkdirSync(RESULTS_DIR, { recursive: true });
fs.writeFileSync(path.join(RESULTS_DIR, 'db-tests.json'), JSON.stringify({ ranAt: new Date().toISOString(), database: `${CONTAINER} (local, port 55322)`, results }, null, 2));
const failed = results.filter((r) => r.status !== 'PASS').length;
console.log(`\n${results.length - failed}/${results.length} SQL test files passed on the LOCAL test database.`);
process.exit(failed ? 1 : 0);
