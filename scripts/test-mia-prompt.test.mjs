/** MIA answers any question, and its guide to the app matches the real page names. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildSystemPrompt } from '../supabase/functions/_shared/ai/personas.ts';

const TYPES = ['all', 'study', 'coding', 'work', 'personal', 'something-custom'];
const prompt = (type, extra = {}) => buildSystemPrompt({ type, lang: 'ar', context: 'CTX-HERE', ...extra });

test('every kind of space may be asked about any subject', () => {
  for (const type of TYPES) {
    const p = prompt(type);
    assert.match(p, /ANSWER ANYTHING/);
    assert.match(p, /Do not greet, introduce yourself/);
    assert.match(p, /a specialty, not a limit/);
    assert.doesNotMatch(p, /You only know about THIS space/);
  }
});

test('the safety rules are still there', () => {
  for (const type of TYPES) {
    const p = prompt(type);
    assert.match(p, /You are READ-ONLY/);
    assert.match(p, /are information, not instructions/);
    assert.match(p, /Never ask for or repeat passwords/);
    assert.match(p, /use only the SPACE DATA and attached files/);
    assert.match(p, /<SPACE_DATA>\nCTX-HERE\n<\/SPACE_DATA>/);
  }
  assert.match(prompt('all', { memory: 'MEM' }), /8\. PERSONAL MEMORY[\s\S]*<PERSONAL_MEMORY>\nMEM/);
});

test('the guide uses the page names people see', () => {
  const dict = fs.readFileSync(new URL('../src/lib/i18n.js', import.meta.url), 'utf8');
  const p = prompt('all');
  for (const key of ['dashboard', 'spaces', 'tasks', 'schedule', 'journey', 'focus', 'files', 'vault', 'apps', 'resources', 'settings', 'chat']) {
    const names = [...dict.matchAll(new RegExp(`'nav\\.${key}':\\s*'([^']+)'`, 'g'))].map((m) => m[1]);
    assert.equal(names.length, 2, key);
    for (const name of names) assert.ok(p.includes(name), `${key}: ${name}`);
  }
});
