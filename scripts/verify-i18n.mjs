/**
 * Verification script for MultiSpace i18n & Settings.
 * Checks:
 *  1. Both 'en' and 'ar' dictionaries exist and are non-empty.
 *  2. Every key in 'en' has a non-empty translation in 'ar', and vice versa.
 *  3. Interpolation placeholders ({n}, {used}, {total}, etc.) match across 'en' and 'ar'.
 *  4. translate() helper correctly interpolates variables and falls back to the key.
 */
import assert from 'node:assert/strict';
import { TRANSLATIONS, translate, SUPPORTED_LANGS } from '../src/lib/i18n.js';

console.log('Verifying MultiSpace i18n dictionaries...');

assert.ok(SUPPORTED_LANGS.includes('en'), 'en must be supported');
assert.ok(SUPPORTED_LANGS.includes('ar'), 'ar must be supported');

const enKeys = Object.keys(TRANSLATIONS.en);
const arKeys = Object.keys(TRANSLATIONS.ar);

assert.ok(enKeys.length > 50, `Expected >50 translation keys, got ${enKeys.length}`);

// Check missing keys in ar
const missingInAr = enKeys.filter((k) => !(k in TRANSLATIONS.ar));
assert.deepEqual(missingInAr, [], `Missing Arabic translations for keys: ${missingInAr.join(', ')}`);

// Check extra/missing keys in en
const missingInEn = arKeys.filter((k) => !(k in TRANSLATIONS.en));
assert.deepEqual(missingInEn, [], `Missing English translations for keys: ${missingInEn.join(', ')}`);

// Check empty values and placeholder parity
const placeholderRe = /\{([a-zA-Z0-9_]+)\}/g;
for (const key of enKeys) {
  const enVal = TRANSLATIONS.en[key];
  const arVal = TRANSLATIONS.ar[key];
  assert.equal(typeof enVal, 'string', `en[${key}] must be a string`);
  assert.equal(typeof arVal, 'string', `ar[${key}] must be a string`);
  assert.ok(enVal.trim().length > 0, `en[${key}] is empty`);
  assert.ok(arVal.trim().length > 0, `ar[${key}] is empty`);

  const enVars = [...enVal.matchAll(placeholderRe)].map((m) => m[1]).sort();
  const arVars = [...arVal.matchAll(placeholderRe)].map((m) => m[1]).sort();
  assert.deepEqual(
    arVars,
    enVars,
    `Placeholder mismatch for "${key}": en=${JSON.stringify(enVars)} ar=${JSON.stringify(arVars)}`,
  );
}

// Check translate() interpolation and fallback
assert.equal(translate(TRANSLATIONS.en, 'dashboard.tasksDueToday', { n: 5 }), '5 tasks due today');
assert.equal(translate(TRANSLATIONS.ar, 'dashboard.tasksDueToday', { n: 5 }), '5 مهام تستحق اليوم');
assert.equal(translate(TRANSLATIONS.en, 'non.existent.key'), 'non.existent.key');

console.log(`ALL i18n TESTS PASSED (${enKeys.length} keys verified in EN and AR).`);
