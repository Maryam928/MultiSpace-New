/**
 * Finished focus sessions waiting to reach the database.
 *
 * A session is written here BEFORE it is sent and removed once the server has answered,
 * so a lost connection or a closed page cannot lose it. Each account has its own list in
 * this browser; it is only ever sent while that account is signed in. Sending twice is
 * safe: the server keeps one row per `clientSessionKey`.
 */
const KEY = 'ms-focus-pending';
const MAX_PENDING = 100;

export function pendingFocusKey(ownerUserId) {
  return `${KEY}:${ownerUserId}`;
}

export function readPendingFocus(ownerUserId, storage = globalThis.localStorage) {
  if (!ownerUserId) return [];
  try {
    const list = JSON.parse(storage.getItem(pendingFocusKey(ownerUserId)) || '[]');
    return Array.isArray(list) ? list.filter((x) => x?.session?.clientSessionKey) : [];
  } catch {
    return [];
  }
}

function write(ownerUserId, list, storage) {
  try {
    if (list.length) storage.setItem(pendingFocusKey(ownerUserId), JSON.stringify(list.slice(-MAX_PENDING)));
    else storage.removeItem(pendingFocusKey(ownerUserId));
    return true;
  } catch {
    return false;
  }
}

/** `kind`: 'task' (linked to a task) or 'untasked'. Returns false when it could not be stored. */
export function addPendingFocus(ownerUserId, kind, session, storage = globalThis.localStorage) {
  if (!ownerUserId || !session?.clientSessionKey) return false;
  // The task's title and details never stay behind on a shared device.
  const { taskSnapshot: _omitted, ...rest } = session;
  const others = readPendingFocus(ownerUserId, storage).filter((x) => x.session.clientSessionKey !== rest.clientSessionKey);
  return write(ownerUserId, [...others, { kind, session: rest }], storage);
}

export function removePendingFocus(ownerUserId, clientSessionKey, storage = globalThis.localStorage) {
  const list = readPendingFocus(ownerUserId, storage);
  const next = list.filter((x) => x.session.clientSessionKey !== clientSessionKey);
  if (next.length !== list.length) write(ownerUserId, next, storage);
}

/**
 * Is it worth sending again later? Yes when nobody answered, the sign-in has to be
 * renewed, or the server was busy. No when the database refused the session itself.
 */
export function isRetryableFocusError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  if (!code) return true; // network failure: no database code
  return /^(PGRST0|PGRST3|08|40|53|55|57)/.test(code) || /^5\d\d$/.test(code);
}

/** The server has dealt with this session (saved, already saved, or its task is gone). */
export function isFocusSaveSettled(res) {
  if (!res || res.skipped) return false;
  return !res.error || !isRetryableFocusError(res.error);
}
