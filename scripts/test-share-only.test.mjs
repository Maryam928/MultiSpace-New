import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSharedObjectPath, sharedObjectFileName, SHARE_DECISIONS, defaultShareDecision } from '../src/lib/shareOnly.js';

test('shared object path stays inside the publication folder', () => {
  const p = buildSharedObjectPath('pub-1', 'u1/ws1/My Lecture (1).pdf', 'abc');
  assert.equal(p, 'share-only/pub-1/abc/My_Lecture_1_.pdf');
  assert.ok(!buildSharedObjectPath('pub', '../../etc/passwd', 'x').includes('..'));
  assert.equal(buildSharedObjectPath('pub', '..hidden', 'x'), 'share-only/pub/x/hidden');
  assert.equal(sharedObjectFileName(''), 'file');
  assert.equal(buildSharedObjectPath('pub', 'a/b/c.txt', 'x').split('/').length, 4);
});

test('generated ids differ per copy', () => {
  assert.notEqual(buildSharedObjectPath('p', 'f.pdf'), buildSharedObjectPath('p', 'f.pdf'));
});

test('conflicts and removals never default to overwriting or deleting', () => {
  for (const change of ['conflict', 'missing_locally', 'removed', 'removed_modified']) {
    assert.equal(defaultShareDecision(change), 'keep');
    assert.ok(SHARE_DECISIONS[change].includes('keep'));
  }
  assert.equal(defaultShareDecision('added'), 'apply');
  assert.equal(defaultShareDecision('updated'), 'apply');
  assert.ok(!SHARE_DECISIONS.added.includes('remove'));
  assert.ok(SHARE_DECISIONS.conflict.includes('copy'));
});
