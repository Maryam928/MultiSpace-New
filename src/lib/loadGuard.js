/**
 * SEC-03 (full audit 2026-12-15): drop data loads that finished too late.
 *
 * A load for account A can still be running when A signs out and B signs in
 * (or when a newer load starts). Its results were fetched with A's session and
 * must never be written into state that now belongs to B, nor overwrite a newer
 * load of the same account.
 *
 *   const guard = createLoadGuard();
 *   const token = guard.begin(userId);           // at the start of every load
 *   ...await...
 *   if (!guard.isCurrent(token, liveUserId())) return;   // before every write
 */
export function createLoadGuard() {
  let seq = 0;
  return {
    /** Starts a load for this user (null = signed out). Older loads become stale. */
    begin(userId) {
      seq += 1;
      return { seq, userId: userId ?? null };
    },
    /** Cancels every running load (for example on sign-out or unmount). */
    invalidate() {
      seq += 1;
    },
    /** True only for the newest load, and only while the same user is signed in. */
    isCurrent(token, liveUserId) {
      return Boolean(token)
        && token.seq === seq
        && token.userId !== null
        && token.userId === (liveUserId ?? null);
    },
  };
}
