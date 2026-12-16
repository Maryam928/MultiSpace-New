// Runs once before the suite: proves isolation, then resets the fictional data
// so every run starts from the same state (skip with LT_NO_RESET=1).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { LT_DIR, ROOT, readLocalEnv, assertWorkdirUnlinked } from '../lib/safety.mjs';

export default async function globalSetup() {
  readLocalEnv();            // throws unless the env points at the local test API
  assertWorkdirUnlinked();   // throws if the CLI work folder was linked to a hosted project
  if (process.env.LT_NO_RESET !== '1') {
    const r = spawnSync(process.execPath, [path.join(LT_DIR, 'lt.mjs'), 'reset'], { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) throw new Error('Resetting the local fictional data failed.');
  }
  if (!fs.existsSync(path.join(LT_DIR, '.work', 'fixture-ids.json'))) throw new Error('Fixtures are missing.');
}
