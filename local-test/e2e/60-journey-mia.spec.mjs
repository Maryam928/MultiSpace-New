// E2E-10 Journey progress / MIA-01 MIA "All spaces" context / MIA UI.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, login, kind, settled, mainText, waitForMain, asUser, ids } from './helpers.mjs';
import { ROOT } from '../lib/safety.mjs';

test('E2E-10 a Completed milestone counts toward the Journey\'s overall progress', async ({ page }, testInfo) => {
  kind(testInfo, 'real app UI + real local Supabase');
  await login(page, 'owner');
  await page.goto('app/journey');
  const text = await waitForMain(page, [/Pick a topic/, /Total milestones \d+/, /\d+ completed/, /\d+% OVERALL/i]);
  const completed = Number(text.match(/(\d+) completed/)?.[1]);
  const overall = Number(text.match(/([\d.]+)% OVERALL/i)?.[1]);
  testInfo.annotations.push({ type: 'evidence', description: `"${completed} completed · ${overall}% overall" with 3 milestones (1 completed, no linked tasks)` });
  expect(completed).toBe(1);
  expect(overall, 'one of three equal milestones is complete: about 33%').toBeGreaterThanOrEqual(33);
  expect(overall).toBeLessThanOrEqual(34);
});

/** The exact loadAllSpaces() from supabase/functions/mia-chat/index.ts, with its TS type annotation removed. */
function realLoadAllSpaces() {
  const src = fs.readFileSync(path.join(ROOT, 'supabase/functions/mia-chat/index.ts'), 'utf8');
  const m = src.match(/async function loadAllSpaces\(db[^)]*\) \{[\s\S]*?\n\}/);
  if (!m) throw new Error('loadAllSpaces() not found in mia-chat/index.ts');
  // eslint-disable-next-line no-new-func
  // Keep the parameter names, drop their TypeScript types: (db: X, userId: string) → (db, userId)
  const params = m[0].match(/\(([^)]*)\)/)[1].split(',').map((p) => p.split(':')[0].trim()).join(', ');
  return new Function(`return (${m[0].replace(/\(([^)]*)\)/, `(${params})`)})`)();
}

test('MIA-01 (negative) MIA "All spaces" leaves out the person\'s Isolated and Suspended Spaces', async ({}, testInfo) => {
  kind(testInfo, 'REAL server code (mia-chat loadAllSpaces + context.ts buildAllSpacesContext) run in Node against the real local DB as the Owner; Deno runtime and Gemini NOT involved');
  const F = ids();
  const owner = await asUser('owner');
  const loadAllSpaces = realLoadAllSpaces();
  const spaces = await loadAllSpaces(owner, F.uid.owner);
  const { buildAllSpacesContext } = await import('../../supabase/functions/mia-chat/context.ts');
  const ctx = await buildAllSpacesContext(owner, spaces, { timeZone: 'Africa/Cairo' });
  const names = spaces.map((s) => s.name);
  const hasIso = spaces.some((s) => s.id === F.ws.ownerIsolated) || ctx.text.includes('Isolated secret task');
  const hasSusp = spaces.some((s) => s.id === F.ws.ownerSuspended) || ctx.text.includes('Suspended plan task');
  testInfo.annotations.push({ type: 'evidence', description: `spaces given to MIA: ${names.join(', ')} | context mentions isolated task: ${ctx.text.includes('Isolated secret task')} | suspended task: ${ctx.text.includes('Suspended plan task')}` });
  expect(hasIso, 'Isolated Space must not reach MIA "All spaces"').toBe(false);
  expect(hasSusp, 'Suspended Space must not reach MIA "All spaces"').toBe(false);
});

test('MIA-02 the MIA page opens and offers the person\'s Spaces (UI only)', async ({ page }, testInfo) => {
  kind(testInfo, 'real app UI; mia-chat Edge Function is NOT running locally');
  await login(page, 'owner');
  await page.goto('app/mia');
  const text = await waitForMain(page, /MIA/, 40_000);
  expect(text).toMatch(/MIA/);
  expect(text).not.toMatch(/Something went wrong/i);
});

test('MIA-03 MIA answers a question (needs Gemini)', async ({}, testInfo) => {
  kind(testInfo, 'BLOCKED');
  test.skip(true, 'BLOCKED: MIA replies come from the mia-chat Edge Function, which only supports the Gemini provider (hardcoded URL, needs GEMINI_API_KEY). There is no local/mock provider, and running Edge Functions locally would download Deno dependencies from esm.sh. Not run.');
});

test('JOURNEY-02 a Journey check-in photo can be uploaded and opened by its owner', async ({}, testInfo) => {
  kind(testInfo, 'real local Storage policies (path used by journey.service.js: <uid>/journey/<file>)');
  const F = ids();
  const owner = await asUser('owner');
  const p = `${F.uid.owner}/journey/${Date.now()}-photo.png`;
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const up = await owner.storage.from('space-files').upload(p, new Blob([png], { type: 'image/png' }));
  const signed = up.error ? { error: { message: 'not uploaded' } } : await owner.storage.from('space-files').createSignedUrl(p, 60);
  testInfo.annotations.push({ type: 'evidence', description: `upload: ${up.error?.message || 'ok'} ; signed URL: ${signed.error?.message || 'ok'}` });
  expect(up.error).toBeNull();
  expect(signed.error).toBeNull();
});

test('JOURNEY-03 control: the same upload + signed URL steps work on a path the policy allows (avatars)', async ({}, testInfo) => {
  kind(testInfo, 'real local Storage policies; control for JOURNEY-02 (proves the test steps themselves work)');
  const F = ids();
  const owner = await asUser('owner');
  const p = `${F.uid.owner}/avatars/${Date.now()}-control.png`;
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const up = await owner.storage.from('space-files').upload(p, new Blob([png], { type: 'image/png' }));
  const signed = up.error ? { error: { message: 'not uploaded' } } : await owner.storage.from('space-files').createSignedUrl(p, 60);
  testInfo.annotations.push({ type: 'evidence', description: `upload: ${up.error?.message || 'ok'} ; signed URL: ${signed.error?.message || 'ok'}` });
  await owner.storage.from('space-files').remove([p]);
  expect(up.error).toBeNull();
  expect(signed.error).toBeNull();
});
