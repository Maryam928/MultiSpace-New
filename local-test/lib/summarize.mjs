/**
 * Turns Playwright's results.json into a plain table:
 * local-test/results/summary.md  (ID, result, how it was tested, evidence)
 * A skipped test is reported as BLOCKED with its reason — never as PASS.
 */
import fs from 'node:fs';
import path from 'node:path';
import { RESULTS_DIR, redact } from './safety.mjs';

const file = path.join(RESULTS_DIR, 'results.json');
if (!fs.existsSync(file)) {
  console.log('No results yet.');
  process.exit(0);
}
const report = JSON.parse(fs.readFileSync(file, 'utf8'));
const rows = [];
function walk(suite, fileName) {
  for (const s of suite.suites || []) walk(s, s.file || fileName);
  for (const spec of suite.specs || []) {
    for (const t of spec.tests || []) {
      const last = t.results?.[t.results.length - 1] || {};
      const ann = [...(t.annotations || []), ...(last.annotations || [])];
      const status = last.status === 'passed' ? 'PASS' : last.status === 'skipped' ? 'BLOCKED' : 'FAIL';
      const get = (type) => [...new Set(ann.filter((a) => a.type === type).map((a) => a.description))].join(' ; ');
      const err = (last.errors || [last.error]).filter(Boolean).map((e) => (e.message || '').split('\n')[0]).join(' | ');
      rows.push({
        id: spec.title.split(' ')[0],
        title: spec.title,
        status,
        logic: get('logic'),
        evidence: [get('evidence'), status === 'BLOCKED' ? get('skip') : '', status === 'FAIL' ? err : ''].filter(Boolean).join(' — '),
        file: fileName,
      });
    }
  }
}
for (const s of report.suites || []) walk(s, s.file);
const clean = (x) => redact(String(x || '')).replace(/\x1b\[[0-9;]*m/g, '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const lines = [
  `# Local test results (${new Date().toISOString()})`,
  '',
  `PASS ${rows.filter((r) => r.status === 'PASS').length} · FAIL ${rows.filter((r) => r.status === 'FAIL').length} · BLOCKED ${rows.filter((r) => r.status === 'BLOCKED').length}`,
  '',
  '| ID | Result | Scenario | How it was exercised | Evidence |',
  '|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.id} | ${r.status} | ${clean(r.title.replace(r.id, ''))} | ${clean(r.logic)} | ${clean(r.evidence).slice(0, 600)} |`),
];
fs.writeFileSync(path.join(RESULTS_DIR, 'summary.md'), `${lines.join('\n')}\n`);
console.log(`\nSummary: local-test/results/summary.md  (PASS ${rows.filter((r) => r.status === 'PASS').length}, FAIL ${rows.filter((r) => r.status === 'FAIL').length}, BLOCKED ${rows.filter((r) => r.status === 'BLOCKED').length})`);
