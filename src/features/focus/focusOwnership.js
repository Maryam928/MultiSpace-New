/**
 * Focus timer ownership.
 *
 * The timer state lives in this browser's localStorage, which every account that signs
 * in here shares. A session therefore carries the id of the account that started it
 * (`ownerUserId`) and is only ever resumed, finalized or saved for that account:
 *  - stored state is adopted only by its owner (another account, or a legacy state with
 *    no owner, starts fresh, and nothing from it is saved);
 *  - every save is made for the owner, and only while the owner is the account the
 *    database client is signed in as right now; otherwise it is dropped, never retried;
 *  - signing out clears the timer.
 */
import { createInitialFocusState, endedUntaskedSession, restoreFocusState } from './focusTracking.js';

export function focusStateOwner(state) {
  return state && typeof state.ownerUserId === 'string' && state.ownerUserId ? state.ownerUserId : null;
}

/** Same state, owned by `userId` (the owner is set when the state is taken over, never at save time). */
export function bindFocusOwner(state, userId) {
  return { ...state, ownerUserId: userId || null };
}

/** Stored state may be resumed only by the account that owns it. */
export function adoptStoredFocusState(raw, userId) {
  if (!raw || typeof raw !== 'object' || !userId) return null;
  return focusStateOwner(raw) === userId ? raw : null;
}

/** A save is allowed only while the session's owner is the signed-in account. */
export function canPersistForOwner(ownerUserId, signedInUserId) {
  return Boolean(ownerUserId) && ownerUserId === signedInUserId;
}

/** A tab must not overwrite another account's stored timer (e.g. a stale tab after an account switch). */
export function canOverwriteStoredState(stored, nextState) {
  const storedOwner = focusStateOwner(stored);
  const nextOwner = focusStateOwner(nextState);
  if (!nextOwner) return false;
  return !storedOwner || storedOwner === nextOwner;
}

/**
 * Restores the stored timer for `userId`. Effects (a phase that finished while the page
 * was closed) are returned only for the owner's own state, tagged with that owner.
 */
export function restoreForUser(raw, userId, nowMs = Date.now()) {
  const adopted = adoptStoredFocusState(raw, userId);
  const restored = restoreFocusState(adopted, nowMs);
  return {
    ...restored,
    state: bindFocusOwner(restored.state, userId),
    owner: userId || null,
    untaskedSession: adopted ? endedUntaskedSession(adopted, restored.state, nowMs) : null,
  };
}

/**
 * What the timer becomes when the signed-in account is known or changes.
 * Same owner → unchanged. Signed out → cleared (nothing saved). Another account →
 * that account's own stored state, or a fresh timer.
 */
export function focusStateForAuth({ current, stored, userId, nowMs = Date.now() }) {
  if (userId && focusStateOwner(current) === userId) return { changed: false };
  if (!userId) {
    return { changed: true, state: createInitialFocusState(), pending: null, clearStorage: true };
  }
  const restored = restoreForUser(stored, userId, nowMs);
  return { changed: true, state: restored.state, pending: restored, clearStorage: false };
}

/**
 * Runs `save(ownerUserId)` only if `ownerUserId` is still the signed-in account
 * (`getSignedInUserId` reads the database client's live session, not React state).
 * The save always receives the owner's id, never the current user's.
 */
export async function persistAsOwner(ownerUserId, getSignedInUserId, save) {
  if (!ownerUserId) return { skipped: 'no_owner' };
  let signedIn = null;
  try {
    signedIn = await getSignedInUserId();
  } catch {
    signedIn = null;
  }
  if (!canPersistForOwner(ownerUserId, signedIn)) return { skipped: 'owner_not_signed_in' };
  return save(ownerUserId);
}

/**
 * Tabs of the same account share one timer. Each tab keeps its own copy in memory, so
 * a tab must take the latest stored copy before acting on it (and when another tab
 * writes it); otherwise it would pause / stop / checkpoint from an old copy and count
 * an interval that another tab already saved. Only the same owner's state is taken.
 */
export function adoptExternalFocusState(current, incomingRaw) {
  const owner = focusStateOwner(current);
  if (!owner || !incomingRaw || typeof incomingRaw !== 'object') return null;
  if (focusStateOwner(incomingRaw) !== owner) return null;
  return bindFocusOwner(createInitialFocusState(incomingRaw), owner);
}
