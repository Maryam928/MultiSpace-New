/**
 * MultiSpace · Personal Trash (user_hidden_items)
 * ------------------------------------------------
 * "Move to trash" hides an item for the signed-in user only. Other members of a
 * shared Space keep seeing it. Restore removes the hidden row again.
 * Permanent deletion is a separate, shared operation: `purgeEntity` → the
 * `purge_entity` RPC, which runs under the caller's RLS in one transaction.
 *
 * A module-level cache keeps the hidden ids so list pages can filter
 * synchronously after `ensureHiddenLoaded()` has resolved once.
 *
 * Storage objects of permanently deleted files are removed through the
 * `storage_cleanup_jobs` outbox (`processStorageCleanupJobs`).
 */
import { supabase } from '../lib/supabase';
import { dropTrashed } from '../lib/trashFilter';

export const HIDDEN_TYPES = ['task', 'file', 'space'];

const emptyCache = () => ({ task: new Map(), file: new Map(), space: new Map() });
let cache = emptyCache();
let cacheUserId = null;
let loading = null;
let cacheRequest = 0; // increases with every load; only the newest may fill the cache

/** Hidden ids of one type for the current user (call ensureHiddenLoaded first). */
export function getHiddenIds(type) {
  return new Set(cache[type] ? cache[type].keys() : []);
}

/** Every trashed id, by type. */
export function getTrash() {
  return { task: getHiddenIds('task'), file: getHiddenIds('file'), space: getHiddenIds('space') };
}

/** Rows without anything in the Trash (see lib/trashFilter). */
export function withoutTrashed(type, rows) {
  return dropTrashed(type, rows, getTrash());
}

export function isHidden(type, id) {
  return Boolean(cache[type]?.has(id));
}

/** Rows of one type: [{ entity_id, workspace_id, hidden_at }]. */
export function getHiddenRows(type) {
  return [...(cache[type]?.values() || [])];
}

export function resetHiddenCache() {
  cache = emptyCache();
  cacheUserId = null;
  cacheRequest += 1; // a load still running belongs to the signed-out account
  loading = null;
}

/** Loads the user's hidden items once (shared promise). `force` reloads. */
export async function ensureHiddenLoaded(userId, { force = false } = {}) {
  if (!supabase || !userId) return { error: null };
  if (!force && cacheUserId === userId && !loading) return { error: null };
  if (!force && loading && cacheUserId === userId) return loading;

  if (cacheUserId !== userId) cache = emptyCache(); // never keep another account's Trash
  cacheUserId = userId;
  const request = ++cacheRequest;
  const pending = (async () => {
    const { data, error } = await supabase
      .from('user_hidden_items')
      .select('entity_type, entity_id, workspace_id, hidden_at, label, size_bytes')
      .eq('user_id', userId);
    // SEC-03: a slower, older request (or another account's) must not
    // overwrite the cache that a newer request already filled.
    const latest = request === cacheRequest && cacheUserId === userId;
    if (!error && latest) {
      const next = emptyCache();
      for (const row of data || []) {
        if (next[row.entity_type]) next[row.entity_type].set(row.entity_id, row);
      }
      cache = next;
    }
    if (loading === pending) loading = null;
    return { error };
  })();
  loading = pending;
  return pending;
}

/** Same, for readers that do not know the signed-in user's id. */
export async function ensureTrashLoaded() {
  if (!supabase) return { error: null };
  const { data } = await supabase.auth.getSession();
  return ensureHiddenLoaded(data?.session?.user?.id);
}

/** Checks the authoritative Space owner from the row visible to this member. */
export async function isSpaceOwnerForUser(workspaceId, userId) {
  if (!supabase || !workspaceId || !userId) return { isOwner: false, error: null };
  const { data, error } = await supabase
    .from('workspaces')
    .select('user_id')
    .eq('id', workspaceId)
    .maybeSingle();
  return { isOwner: Boolean(data && data.user_id === userId), error };
}

/** Space writers can hide/restore shared items; non-writers use their personal Trash. */
export async function setOwnerSharedItemVisibility({ type, id, isHidden, userId }) {
  if (!supabase || !userId) return { shared: false, error: new Error('Not signed in') };
  const { data, error } = await supabase.rpc('set_owner_shared_item_visibility', {
    p_entity_type: type,
    p_entity_id: id,
    p_is_hidden: Boolean(isHidden),
  });
  if (error) return { shared: false, error };
  if (data) {
    if (isHidden) {
      cache[type]?.set(id, { entity_type: type, entity_id: id, hidden_at: new Date().toISOString() });
    } else {
      cache[type]?.delete(id);
    }
  }
  return { shared: Boolean(data), error: null };
}

export function isMissingSharedVisibilitySupport(error) {
  return error?.code === 'PGRST202' || error?.code === '42883'
    || /set_owner_shared_item_visibility.*(not found|schema cache)|could not find the function/i.test(error?.message || '');
}

/** Hide an item for the current user only. Duplicate hides are treated as success. */
export async function hideItem({ type, id, workspaceId, userId }) {
  if (!supabase || !userId) return { error: new Error('Not signed in') };
  if (!HIDDEN_TYPES.includes(type) || !id || !workspaceId) {
    return { error: new Error('Missing item information') };
  }
  const row = { user_id: userId, entity_type: type, entity_id: id, workspace_id: workspaceId };
  const { error } = await supabase.from('user_hidden_items').insert(row);
  if (error && error.code !== '23505') return { error };
  cache[type].set(id, { entity_type: type, entity_id: id, workspace_id: workspaceId, hidden_at: new Date().toISOString() });
  return { error: null };
}

/** Restore (un-hide) an item for the current user. */
export async function unhideItem({ type, id, userId }) {
  if (!supabase || !userId) return { error: new Error('Not signed in') };
  const { error } = await supabase
    .from('user_hidden_items')
    .delete()
    .eq('user_id', userId)
    .eq('entity_type', type)
    .eq('entity_id', id);
  if (error) return { error };
  cache[type]?.delete(id);
  return { error: null };
}

/**
 * Permanently deletes an item from the shared Workspace (every member).
 * Errors carry a stable `code`: 'not_found' | 'not_permitted' | 'generic'.
 */
export async function purgeEntity(type, id, { forgetMemory = false } = {}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  const { data, error } = await supabase.rpc('purge_entity', {
    p_entity_type: type,
    p_entity_id: id,
    p_forget_memory: Boolean(forgetMemory),
  });
  if (error) {
    const err = new Error(error.message || 'Delete failed');
    // 0A000: the memory ↔ trash migration is not applied yet; nothing was deleted.
    err.code = error.code === 'P0002' ? 'not_found' : error.code === '42501' ? 'not_permitted'
      : error.code === '0A000' ? 'memory_unavailable' : 'generic';
    return { data: null, error: err };
  }
  for (const t of HIDDEN_TYPES) cache[t]?.delete(id);
  return { data, error: null };
}

// ── Storage cleanup outbox ───────────────────────────────────────────────────

/** Pending + failed Storage removals the user is involved in (deleted or uploaded). */
export async function listStorageCleanupJobs() {
  if (!supabase) return { data: [], error: null };
  const { data, error } = await supabase
    .from('storage_cleanup_jobs')
    .select('id, file_name, status, attempts, last_error, next_attempt_at, object_path, bucket_id, awaiting_uploader, object_owner, requested_by')
    .neq('status', 'done')
    .order('created_at', { ascending: false })
    .limit(50);
  return { data: data || [], error };
}

/**
 * Removes the Storage objects of due jobs, then lets the server confirm each one
 * (it re-checks storage.objects). Safe to call repeatedly; jobs are idempotent.
 *
 * Retry model (no server worker): runs in the browser of the requester or the
 * uploader on every app load, after each permanent delete and on "Retry".
 * Jobs handed to the uploader (awaiting_uploader) are skipped for everyone else,
 * so a deleted Space never burns the uploader's attempts.
 */
export async function processStorageCleanupJobs({ limit = 20 } = {}) {
  if (!supabase) return { done: 0, pending: 0, failed: 0 };
  const { data: sessionData } = await supabase.auth.getSession();
  const me = sessionData?.session?.user?.id;
  if (!me) return { done: 0, pending: 0, failed: 0 };
  const { data: jobs, error } = await supabase
    .from('storage_cleanup_jobs')
    .select('id, bucket_id, object_path')
    .eq('status', 'pending')
    .lte('next_attempt_at', new Date().toISOString())
    .or(`awaiting_uploader.eq.false,object_owner.eq.${me}`)
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error || !jobs?.length) return { done: 0, pending: 0, failed: 0 };

  const summary = { done: 0, pending: 0, failed: 0 };
  for (const job of jobs) {
    let removeError = null;
    try {
      const res = await supabase.storage.from(job.bucket_id || 'space-files').remove([job.object_path]);
      removeError = res.error;
    } catch (err) {
      removeError = err;
    }
    const { data: updated } = await supabase.rpc('complete_storage_cleanup_job', {
      p_job_id: job.id,
      p_error: removeError ? String(removeError.message || removeError).slice(0, 300) : null,
    });
    const status = updated?.status || 'pending';
    summary[status] = (summary[status] || 0) + 1;
  }
  return summary;
}

export async function retryStorageCleanupJob(jobId) {
  if (!supabase) return { error: null };
  const { error } = await supabase.rpc('retry_storage_cleanup_job', { p_job_id: jobId });
  return { error };
}

// ── One-time move of the old localStorage trash ─────────────────────────────

const LEGACY_KEYS = { task: 'ms-trash-tasks', file: 'ms-trash-files', space: 'ms-trash-spaces' };
const MIGRATED_FLAG = 'ms-trash-migrated-v1';
const REPORT_KEY = 'ms-trash-migration-report';

function readLegacy(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return null; // unreadable: leave the key untouched
  }
}

function writeLegacy(key, list) {
  try {
    if (list.length) localStorage.setItem(key, JSON.stringify(list));
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable: nothing is removed */
  }
}

/** Last migration report saved on this device: { failed: [{type,id,name,reason}], at }. */
export function getTrashMigrationReport() {
  try {
    return JSON.parse(localStorage.getItem(REPORT_KEY) || 'null');
  } catch {
    return null;
  }
}

async function migrateOne(type, item, userId) {
  const id = item?.id;
  if (!id) return { ok: false, reason: 'invalid' };

  if (type === 'space') {
    // Archived Spaces stay archived (shared state) — nothing to move for those.
    const { data, error } = await supabase
      .from('workspaces')
      .select('id, is_archived')
      .eq('id', id)
      .maybeSingle();
    if (error) return { ok: false, reason: 'network' };
    if (!data) return { ok: false, reason: 'not_found' };
    if (data.is_archived) return { ok: true };
    const res = await hideItem({ type: 'space', id, workspaceId: id, userId });
    return res.error ? { ok: false, reason: reasonFor(res.error) } : { ok: true };
  }

  const workspaceId = item.workspace_id;
  if (!workspaceId) return { ok: false, reason: 'invalid' };
  const res = await hideItem({ type, id, workspaceId, userId });
  return res.error ? { ok: false, reason: reasonFor(res.error) } : { ok: true };
}

function reasonFor(error) {
  if (error?.code === '23503') return 'not_found';
  if (error?.code === '42501') return 'no_access';
  return 'network';
}

/**
 * Moves this device's old localStorage trash into user_hidden_items.
 * An item is removed from localStorage ONLY after its own row was saved.
 * The device is marked migrated ONLY when every legacy list is empty.
 * Failed items stay in localStorage and are listed in the returned report.
 */
export async function migrateLocalTrashOnce(userId) {
  if (!supabase || !userId || typeof localStorage === 'undefined') return { migrated: 0, failed: [] };
  try {
    if (localStorage.getItem(MIGRATED_FLAG) === '1') return { migrated: 0, failed: [], skipped: true };
  } catch {
    return { migrated: 0, failed: [] };
  }

  let migrated = 0;
  const failed = [];
  let anyLeft = false;

  for (const type of HIDDEN_TYPES) {
    const key = LEGACY_KEYS[type];
    const list = readLegacy(key);
    if (list === null) {
      anyLeft = true;
      failed.push({ type, id: null, name: key, reason: 'unreadable' });
      continue;
    }
    let remaining = [...list];
    for (const item of list) {
      const result = await migrateOne(type, item, userId);
      if (result.ok) {
        migrated += 1;
        remaining = remaining.filter((x) => x?.id !== item?.id);
        writeLegacy(key, remaining); // persist progress after each successful item
      } else {
        failed.push({
          type,
          id: item?.id || null,
          name: item?.name || item?.title || item?.file_name || '',
          reason: result.reason,
        });
      }
    }
    if (remaining.length) anyLeft = true;
  }

  try {
    if (!anyLeft) {
      localStorage.setItem(MIGRATED_FLAG, '1');
      localStorage.removeItem(REPORT_KEY);
    } else {
      localStorage.setItem(REPORT_KEY, JSON.stringify({ failed, at: new Date().toISOString() }));
    }
  } catch {
    /* storage unavailable */
  }
  return { migrated, failed };
}

/** Explicit user action: drop one failed legacy item from this device's old trash. */
export function discardLegacyTrashItem(type, id) {
  const key = LEGACY_KEYS[type];
  if (!key) return;
  const list = readLegacy(key);
  if (list === null) return;
  writeLegacy(key, list.filter((x) => x?.id !== id));
  try {
    const report = getTrashMigrationReport();
    if (report) {
      const failed = (report.failed || []).filter((f) => !(f.type === type && f.id === id));
      if (failed.length) localStorage.setItem(REPORT_KEY, JSON.stringify({ ...report, failed }));
      else localStorage.removeItem(REPORT_KEY);
    }
    const allEmpty = HIDDEN_TYPES.every((t) => (readLegacy(LEGACY_KEYS[t]) || []).length === 0);
    if (allEmpty) localStorage.setItem(MIGRATED_FLAG, '1');
  } catch {
    /* storage unavailable */
  }
}

// ── Trash view ───────────────────────────────────────────────────────────────

/**
 * Everything the Trash shows for the current user:
 *  - tasks / files / spaces they hid (with the live rows, so names are current)
 *  - spaces they own that were archived before the personal trash existed
 */
export async function loadTrashContents(userId) {
  const empty = { tasks: [], files: [], spaces: [], archivedSpaces: [], error: null };
  if (!supabase || !userId) return empty;
  const { error: hiddenErr } = await ensureHiddenLoaded(userId, { force: true });
  if (hiddenErr) return { ...empty, error: hiddenErr };

  const byId = (rows) => new Map(getHiddenRowsMap(rows));
  const taskRows = byId(getHiddenRows('task'));
  const fileRows = byId(getHiddenRows('file'));
  const spaceRows = byId(getHiddenRows('space'));

  const [tasksRes, filesRes, spacesRes, archivedRes] = await Promise.all([
    taskRows.size
      ? supabase.from('tasks').select('id, workspace_id, user_id, title, priority').in('id', [...taskRows.keys()])
      : Promise.resolve({ data: [] }),
    fileRows.size
      ? supabase.from('files').select('id, workspace_id, user_id, file_name, file_size').in('id', [...fileRows.keys()])
      : Promise.resolve({ data: [] }),
    spaceRows.size
      ? supabase.from('workspaces').select('id, user_id, name, type, is_archived').in('id', [...spaceRows.keys()])
      : Promise.resolve({ data: [] }),
    supabase
      .from('workspaces')
      .select('id, user_id, name, type, is_archived, updated_at')
      .eq('user_id', userId)
      .eq('is_archived', true),
  ]);

  const withHidden = (rows, map) => (rows || []).map((r) => ({ ...r, hidden_at: map.get(r.id)?.hidden_at }));
  // Hidden rows whose item is no longer readable: the user lost access to its Space
  // (deleted items and deleted Spaces remove their hidden rows in the database).
  // They are kept and shown from the snapshot taken when they were hidden.
  const lostAccess = (res, map, nameField) => {
    if (res.error) return [];
    const seen = new Set((res.data || []).map((r) => r.id));
    return [...map.values()]
      .filter((h) => !seen.has(h.entity_id))
      .map((h) => ({
        id: h.entity_id,
        workspace_id: h.workspace_id,
        [nameField]: h.label || null,
        file_size: h.size_bytes ?? null,
        hidden_at: h.hidden_at,
        access_lost: true,
      }));
  };
  return {
    tasks: [...withHidden(tasksRes.data, taskRows), ...lostAccess(tasksRes, taskRows, 'title')],
    files: [...withHidden(filesRes.data, fileRows), ...lostAccess(filesRes, fileRows, 'file_name')],
    spaces: [
      ...withHidden(spacesRes.data, spaceRows).filter((s) => !s.is_archived),
      ...lostAccess(spacesRes, spaceRows, 'name'),
    ],
    archivedSpaces: archivedRes.data || [],
    error: tasksRes.error || filesRes.error || spacesRes.error || archivedRes.error || null,
  };
}

function getHiddenRowsMap(rows) {
  return rows.map((r) => [r.entity_id, r]);
}
