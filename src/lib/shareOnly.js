/**
 * Share Only helpers with no Supabase dependency (unit-tested in
 * scripts/test-share-only.test.mjs).
 */

/** Safe last path segment for a copied object (keeps the extension). */
export function sharedObjectFileName(name) {
  const base = String(name || 'file').split(/[\\/]/).pop() || 'file';
  const cleaned = base.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^\.+/, '');
  return (cleaned || 'file').slice(-120);
}

function randomId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** share-only/<publication>/<random>/<name>: the only folder the publisher may write. */
export function buildSharedObjectPath(publicationId, fileName, id = randomId()) {
  return `share-only/${publicationId}/${id}/${sharedObjectFileName(fileName)}`;
}

/** Choices the server accepts for each kind of change (mirrors share_decision_allowed). */
export const SHARE_DECISIONS = {
  added: ['apply', 'keep'],
  updated: ['apply', 'keep'],
  conflict: ['keep', 'apply', 'copy'],
  missing_locally: ['keep', 'apply'],
  removed: ['keep', 'remove'],
  removed_modified: ['keep', 'remove'],
};

/** Mirrors share_default_decision: only clean additions/updates apply by default. */
export function defaultShareDecision(change) {
  return change === 'added' || change === 'updated' ? 'apply' : 'keep';
}
