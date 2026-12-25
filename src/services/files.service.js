/**
 * MultiSpace · Files & Storage Service
 * ------------------------------------
 * Handles secure file uploads, signed download URLs, private Supabase Storage,
 * file metadata, and optional task integration.
 */
import { supabase, supabaseUrl, supabaseKey } from '../lib/supabase';
import { fetchAllPages } from '../lib/fetchAllPages';
import { hideItem, unhideItem, purgeEntity, processStorageCleanupJobs, setOwnerSharedItemVisibility, isMissingSharedVisibilitySupport } from './hiddenItems.service';
import { createTask } from './tasks.service';
import { isSpaceSuspendedError } from './spacePreferences.service';

/**
 * A write refused because the Space is suspended (frozen). Database guards say
 * `space_suspended`; Storage only says "row-level security", so ask the server.
 */
async function frozenSpaceError(error, workspaceId) {
  if (!error) return null;
  let frozen = isSpaceSuspendedError(error);
  if (!frozen && workspaceId && /row-level security|unauthorized|42501|403/i.test(`${error.message || ''} ${error.statusCode || ''} ${error.code || ''}`)) {
    const { data } = await supabase.rpc('is_space_frozen', { p_workspace_id: workspaceId });
    frozen = data === true;
  }
  return frozen
    ? Object.assign(new Error('This Space is suspended. Resume it to make changes.'), { code: 'space_suspended' })
    : null;
}

export const STORAGE_BUCKET = 'space-files';
export const MAX_FILE_SIZE_BYTES = 52428800; // 50 MB

export const FILE_CATEGORIES = [
  'General',
  'Lecture Notes',
  'Assignment',
  'Reference Material',
  'Documentation',
  'Code & Scripts',
  'Personal',
  'Other',
];

const FILE_COLUMNS =
  'id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, title, category, priority, personal_note, deadline, status, linked_task_id, folder_id, created_at, updated_at';

/** Any type of file is accepted. Only empty files and files over the size limit are refused. */
export function validateFile(file) {
  if (!file) return { valid: false, error: 'No file provided.' };

  if (!file.size) return { valid: false, code: 'empty', error: 'This file is empty (0 bytes).' };

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      code: 'too_big',
      error: `File size exceeds the 50 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }

  return { valid: true, error: null };
}

/**
 * Sanitize a filename to avoid path traversal or problematic characters.
 */
function sanitizeFilename(name) {
  return (name || 'file')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 100);
}

/**
 * Generates an isolated, collision-free storage path:
 * <userId>/<workspaceId>/<timestamp>_<random>_<filename>
 */
export function generateStoragePath(userId, workspaceId, filename) {
  const timestamp = Date.now();
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  const cleanName = sanitizeFilename(filename);
  return `${userId}/${workspaceId}/${timestamp}_${randomSuffix}_${cleanName}`;
}

export async function getFilesForWorkspace(workspaceId) {
  if (!supabase || !workspaceId) return { data: [], error: null };
  const res = await fetchAllPages((from, to) => supabase
    .from('files')
    .select(FILE_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, to));

  // Fallback in case newly added columns aren't in older DB rows
  if (res.error && res.error.message?.includes('column')) {
    return supabase
      .from('files')
      .select('id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, created_at')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });
  }

  return res;
}

export async function getAllFilesForUser(userId) {
  if (!supabase || !userId) return { data: [], error: null };
  const res = await fetchAllPages((from, to) => supabase
    .from('files')
    .select(FILE_COLUMNS)
    .order('created_at', { ascending: false })
    .order('id')
    .range(from, to));

  if (res.error && res.error.message?.includes('column')) {
    return supabase
      .from('files')
      .select('id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, created_at')
      .order('created_at', { ascending: false });
  }

  return res;
}

/**
 * Sends the file to Storage. The Supabase client can't report progress, so when the caller
 * wants it the same request goes through XMLHttpRequest. Access rules are the same.
 */
async function sendToStorage(storagePath, file, onProgress) {
  if (!onProgress || typeof XMLHttpRequest === 'undefined') {
    return supabase.storage.from(STORAGE_BUCKET).upload(storagePath, file, { cacheControl: '3600', upsert: false });
  }
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) return { error: Object.assign(new Error('Please sign in again.'), { statusCode: '401' }) };
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const lost = () => resolve({ error: Object.assign(new Error('The connection was lost during the upload.'), { code: 'network' }) });
    xhr.open('POST', `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/${STORAGE_BUCKET}/${storagePath}`);
    xhr.setRequestHeader('apikey', supabaseKey);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onerror = lost;
    xhr.onabort = lost;
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { resolve({ error: null }); return; }
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      resolve({ error: Object.assign(new Error(body.message || `HTTP ${xhr.status}`), { statusCode: String(body.statusCode || xhr.status) }) });
    };
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('', file);
    xhr.send(form);
  });
}

/**
 * Uploads a physical file to Supabase Storage and records metadata in database.
 * If database insert fails, safely cleans up the storage object.
 */
export async function uploadFile({
  file,
  userId,
  workspaceId,
  title,
  category = 'General',
  priority = null,
  personalNote = null,
  deadline = null,
  status = null,
  createLinkedTask = false,
  folderId = null,
  onProgress = null, // called with 0–100 while the file is being sent
}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  if (!userId || !workspaceId) return { data: null, error: new Error('Missing user or workspace identifier') };
  const taskPriority = priority == null || priority === '' ? null : Number(priority);
  if (createLinkedTask && (!status || !Number.isInteger(taskPriority) || taskPriority < 1 || taskPriority > 5)) {
    return { data: null, error: new Error('Task priority and status are required to create a linked task.') };
  }
  if (createLinkedTask && !Number.isFinite(deadline ? new Date(deadline).getTime() : NaN)) {
    return { data: null, error: new Error('A task deadline is required to create a linked task.') };
  }

  const validation = validateFile(file);
  if (!validation.valid) {
    return { data: null, error: new Error(validation.error) };
  }

  const storagePath = generateStoragePath(userId, workspaceId, file.name);

  // 1. Upload to Supabase Storage bucket
  const { error: storageError } = await sendToStorage(storagePath, file, onProgress);

  if (storageError) {
    const frozen = await frozenSpaceError(storageError, workspaceId);
    return {
      data: null,
      error: frozen || Object.assign(new Error(`Storage upload failed: ${storageError.message}`), { code: storageError.code }),
    };
  }

  // 2. Prepare database record
  const row = {
    user_id: userId,
    workspace_id: workspaceId,
    file_name: file.name.trim(),
    mime_type: file.type || 'application/octet-stream',
    file_size: file.size,
    storage_path: storagePath,
    title: (title || file.name).trim(),
    category: category || 'General',
    priority: null,
    personal_note: personalNote ? personalNote.trim() : null,
    deadline: null,
    status: null,
    folder_id: folderId || null,
  };

  // 3. Insert record into database
  let dbResult = await supabase
    .from('files')
    .insert(row)
    .select(FILE_COLUMNS)
    .single();

  // Older databases still have files.priority as NOT NULL (it came from the original
  // table, where every file carried a task-style priority). Files no longer use it, so
  // retry once with the old default (3) until the 20261231170000 migration is applied.
  if (dbResult.error?.code === '23502' && /"priority"/.test(dbResult.error.message || '')) {
    dbResult = await supabase
      .from('files')
      .insert({ ...row, priority: 3 })
      .select(FILE_COLUMNS)
      .single();
  }

  // If new columns not yet migrated in DB, retry with standard columns
  if (dbResult.error && dbResult.error.message?.includes('null value') === false && dbResult.error.message?.includes('column')) {
    const fallbackRow = {
      user_id: userId,
      workspace_id: workspaceId,
      file_name: file.name.trim(),
      mime_type: file.type || 'application/octet-stream',
      file_size: file.size,
      storage_path: storagePath,
    };
    dbResult = await supabase
      .from('files')
      .insert(fallbackRow)
      .select('id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, created_at')
      .single();
  }

  // 4. Cleanup storage object if DB insert failed
  if (dbResult.error) {
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
    const frozen = await frozenSpaceError(dbResult.error, workspaceId);
    return {
      data: null,
      error: frozen || new Error(`Database record failed: ${dbResult.error.message}`),
    };
  }

  const createdFile = dbResult.data;

  // 5. Optional Task Conversion/Creation. The file is already saved, so a problem here is
  // returned as `linkError` next to the file, never hidden.
  let linkError = null;
  if (createLinkedTask) {
    try {
      const taskRes = await createTaskForFile(createdFile.id, userId, {
        userId,
        workspaceId,
        title: (title || file.name).trim(),
        description: personalNote ? `${personalNote}\nAttached: ${file.name}` : `Attached file: ${file.name}`,
        status: status === 'completed' ? 'done' : status,
        priority: taskPriority,
        estimatedMinutes: 30,
        deadline,
      });

      if (taskRes.error) linkError = taskRes.error;
      else createdFile.linked_task_id = taskRes.data.id;
    } catch (err) {
      linkError = err;
    }
  }

  return { data: createdFile, error: null, linkError };
}

/** Creates a task and links the file to it. If the link fails the new task is removed again. */
async function createTaskForFile(fileId, userId, task) {
  const created = await createTask({ userId, ...task });
  if (created.error || !created.data?.id) return { data: null, error: created.error || new Error('The task was not created.') };
  const linked = await updateFileMetadata(fileId, userId, { linkedTaskId: created.data.id });
  if (!linked.error) return { data: created.data, error: null };
  const undone = await supabase.from('tasks').delete().eq('id', created.data.id);
  return {
    data: null,
    error: new Error(undone.error
      ? `The task “${created.data.title}” was created, but the file could not be linked to it.`
      : 'The file could not be linked to a task, so the task was not kept. Please try again.'),
  };
}

/**
 * Creates a signed URL for private file access (preview or secure download).
 */
export async function getSignedFileUrl(storagePath, options = {}) {
  if (!supabase || !storagePath) return { data: null, error: new Error('Missing storage path') };

  const expiresIn = options.expiresIn || 3600; // 1 hour default
  const config = options.download ? { download: options.fileName || true } : {};

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(storagePath, expiresIn, config);

  if (error) {
    return { data: null, error };
  }

  return { signedUrl: data.signedUrl, error: null };
}

/**
 * Updates file metadata (title, category, priority, notes, deadline, status).
 */
export async function updateFileMetadata(fileId, userId, patch) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  if (!fileId || !userId) return { data: null, error: new Error('Missing file or user identifier') };

  const updates = {
    updated_at: new Date().toISOString(),
  };

  if (patch.title !== undefined) updates.title = patch.title?.trim() || null;
  if (patch.category !== undefined) updates.category = patch.category;
  if (patch.priority !== undefined) updates.priority = patch.priority == null ? null : Number(patch.priority);
  if (patch.personalNote !== undefined) updates.personal_note = patch.personalNote ? patch.personalNote.trim() : null;
  if (patch.personal_note !== undefined) updates.personal_note = patch.personal_note ? patch.personal_note.trim() : null;
  if (patch.deadline !== undefined) updates.deadline = patch.deadline ? new Date(patch.deadline).toISOString() : null;
  if (patch.status !== undefined) updates.status = patch.status || null;
  if (patch.linkedTaskId !== undefined) updates.linked_task_id = patch.linkedTaskId;
  if (patch.linked_task_id !== undefined) updates.linked_task_id = patch.linked_task_id;
  if (patch.fileName !== undefined) updates.file_name = patch.fileName.trim();

  const res = await supabase
    .from('files')
    .update(updates)
    .eq('id', fileId)
    .select(FILE_COLUMNS)
    .maybeSingle();

  if (res.error && res.error.message?.includes('column')) {
    // Fallback if extended columns not present
    const basicUpdates = {};
    if (patch.fileName !== undefined) basicUpdates.file_name = patch.fileName.trim();
    const fallback = await supabase
      .from('files')
      .update(basicUpdates)
      .eq('id', fileId)
      .select('id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, created_at')
      .maybeSingle();
    if (!fallback.error && !fallback.data) {
      return { data: null, error: new Error('File was not found or you do not have permission to update it.') };
    }
    return fallback;
  }

  if (!res.error && !res.data) {
    return { data: null, error: new Error('File was not found or you do not have permission to update it.') };
  }

  return res;
}

/** Space writers hide a file for every member; read-only members hide it personally. */
export async function softDeleteFileRecord(file, userId) {
  if (file?.workspace_id && userId) {
    const shared = await setOwnerSharedItemVisibility({ type: 'file', id: file.id, isHidden: true, userId });
    if (shared.error) return { error: shared.error };
    if (shared.shared) return { error: null, shared: true };
  }
  return hideItem({ type: 'file', id: file.id, workspaceId: file.workspace_id, userId });
}

/** Restores the owner's shared hide, or the caller's personal hide. */
export async function restoreFileRecord(fileId, userId) {
  if (supabase && userId) {
    const hidden = await supabase
      .from('user_hidden_items')
      .select('workspace_id')
      .eq('user_id', userId)
      .eq('entity_type', 'file')
      .eq('entity_id', fileId)
      .maybeSingle();
    if (hidden.error) return { error: hidden.error };
    if (hidden.data?.workspace_id) {
      const shared = await setOwnerSharedItemVisibility({ type: 'file', id: fileId, isHidden: false, userId });
      if (shared.error) {
        if (isMissingSharedVisibilitySupport(shared.error)) return unhideItem({ type: 'file', id: fileId, userId });
        return { error: shared.error };
      }
      if (shared.shared) return { error: null };
    }
  }
  return unhideItem({ type: 'file', id: fileId, userId });
}

/**
 * Deletes a file permanently for every member (shared), through purge_entity.
 * The database enqueues the Storage object in storage_cleanup_jobs in the same
 * transaction; the object is then removed by processStorageCleanupJobs, which
 * retries until the server confirms the object is gone.
 */
export async function deleteFileRecord(fileId, userId, options) {
  const res = await purgeEntity('file', fileId, options);
  if (!res.error) await processStorageCleanupJobs();
  return res;
}

export async function convertFileToTask({ file, userId, workspaceId, status, priority, deadline = null }) {
  if (!file || !userId || !workspaceId) {
    return { data: null, error: new Error('Missing file, user, or workspace') };
  }
  const deadlineMs = deadline ? new Date(deadline).getTime() : NaN;
  if (!Number.isFinite(deadlineMs)) {
    return { data: null, error: new Error('Choose a task deadline before converting this file.') };
  }
  const taskPriority = Number(priority);
  if (!status || !Number.isInteger(taskPriority) || taskPriority < 1 || taskPriority > 5) {
    return { data: null, error: new Error('Choose a task status and priority before converting this file.') };
  }

  return createTaskForFile(file.id, userId, {
    workspaceId,
    title: (file.title || file.name || file.file_name).trim(),
    description: file.personal_note || file.personalNote
      ? `${file.personal_note || file.personalNote}\nAttached: ${file.name || file.file_name}`
      : `Attached file: ${file.name || file.file_name}`,
    status,
    priority: taskPriority,
    estimatedMinutes: 30,
    deadline: new Date(deadlineMs).toISOString(),
  });
}

// ── Folders ─────────────────────────────────────────────────────────────────
// Folders are logical: a file's storage path never changes when it moves.
// Deleting a folder deletes its sub-folders; the files inside go back to the main files.

const FOLDER_COLUMNS = 'id, workspace_id, user_id, parent_id, name, color, created_at, updated_at';

function folderError(error) {
  if (!error) return null;
  if (isSpaceSuspendedError(error)) return Object.assign(new Error('This Space is suspended. Resume it to make changes.'), { code: 'space_suspended' });
  if (error.code === '23505') return new Error('A folder with this name already exists here.');
  if (error.code === '23514') return new Error(error.message || 'That folder move is not allowed.');
  if (error.code === '42501') return new Error('You do not have permission to change this folder.');
  return new Error(error.message || 'Folder request failed.');
}

export async function getFoldersForWorkspace(workspaceId) {
  if (!supabase || !workspaceId) return { data: [], error: null };
  const { data, error } = await supabase
    .from('file_folders')
    .select(FOLDER_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('name', { ascending: true });
  // Older databases without the folders migration simply have no folders.
  if (error && (error.code === 'PGRST205' || error.code === '42P01')) return { data: [], error: null, unsupported: true };
  return { data: data || [], error };
}

/** Folders of every space the user can open (RLS decides). Used by the global Files page. */
export async function getAllFolders() {
  if (!supabase) return { data: [], error: null };
  const { data, error } = await supabase.from('file_folders').select(FOLDER_COLUMNS).order('name', { ascending: true });
  if (error && (error.code === 'PGRST205' || error.code === '42P01')) return { data: [], error: null, unsupported: true };
  return { data: data || [], error };
}

export async function createFolder({ workspaceId, userId, parentId = null, name }) {
  const clean = String(name || '').trim();
  if (!clean) return { data: null, error: new Error('Please enter a folder name.') };
  if (clean.length > 80) return { data: null, error: new Error('Folder names can be at most 80 characters.') };
  const { data, error } = await supabase
    .from('file_folders')
    .insert({ workspace_id: workspaceId, user_id: userId, parent_id: parentId, name: clean })
    .select(FOLDER_COLUMNS)
    .single();
  return { data, error: folderError(error) };
}

export async function renameFolder(folderId, name) {
  const clean = String(name || '').trim();
  if (!clean) return { data: null, error: new Error('Please enter a folder name.') };
  if (clean.length > 80) return { data: null, error: new Error('Folder names can be at most 80 characters.') };
  const { data, error } = await supabase
    .from('file_folders')
    .update({ name: clean })
    .eq('id', folderId)
    .select(FOLDER_COLUMNS)
    .maybeSingle();
  if (!error && !data) return { data: null, error: new Error('You do not have permission to change this folder.') };
  return { data, error: folderError(error) };
}

export async function deleteFolder(folderId) {
  const { data, error } = await supabase.from('file_folders').delete().eq('id', folderId).select('id');
  if (!error && !data?.length) return { error: new Error('You do not have permission to delete this folder.') };
  return { error: folderError(error) };
}

/** Moves files into a folder (null = the space's main files). */
export async function moveFilesToFolder(fileIds, folderId) {
  if (!fileIds?.length) return { data: [], error: null };
  const { data, error } = await supabase
    .from('files')
    .update({ folder_id: folderId || null })
    .in('id', fileIds)
    .select('id, folder_id');
  if (!error && (data?.length || 0) < fileIds.length) {
    return { data, error: new Error('Some files could not be moved (only the uploader or the space owner can move a file).') };
  }
  return { data, error: folderError(error) };
}
