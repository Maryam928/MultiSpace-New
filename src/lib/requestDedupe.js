/**
 * Shares identical read requests made within a short window (E2E-12: one Dashboard load
 * asked for the same lists up to 5 times because several components load them on mount).
 *
 * Safety rules:
 * - The key always includes the signed-in user's id, so one account never receives
 *   another account's result (see SEC-03 / loadGuard).
 * - Everything is forgotten when the signed-in user changes.
 * - Failed results are never kept.
 * - Writers call `forgetShared(prefix)` so the next read is fresh.
 */
import { supabase } from './supabase';

const DEFAULT_TTL_MS = 3000;
const entries = new Map();
let currentUserId = null;

if (supabase?.auth?.onAuthStateChange) {
  supabase.auth.onAuthStateChange((_event, session) => {
    const next = session?.user?.id || null;
    if (next !== currentUserId) entries.clear();
    currentUserId = next;
  });
}

async function signedInUserId() {
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.user?.id || 'anon';
  } catch {
    return 'anon';
  }
}

const copy = (res) => (res && Array.isArray(res.data) ? { ...res, data: [...res.data] } : res);

/**
 * Runs `run()` once for every identical call (same `name` + `args`, same user) made while
 * it is in flight or less than `ttlMs` after it finished; the others get the same result.
 */
export async function sharedRead(name, args, run, ttlMs = DEFAULT_TTL_MS) {
  if (!supabase) return run();
  const uid = await signedInUserId();
  const key = `${name}|${uid}|${JSON.stringify(args ?? null)}`;
  const hit = entries.get(key);
  if (hit && (hit.pending || Date.now() - hit.at < ttlMs)) return copy(await hit.promise);
  const entry = { at: Date.now(), pending: true, promise: null };
  entry.promise = Promise.resolve()
    .then(run)
    .then((res) => {
      entry.pending = false;
      entry.at = Date.now();
      if (res?.error || entries.get(key) !== entry) entries.delete(key);
      return res;
    }, (err) => {
      entries.delete(key);
      throw err;
    });
  entries.set(key, entry);
  return copy(await entry.promise);
}

/** Forget shared results whose name starts with `prefix` (call after a write). */
export function forgetShared(prefix = '') {
  for (const key of [...entries.keys()]) {
    if (key.startsWith(prefix)) entries.delete(key);
  }
}
