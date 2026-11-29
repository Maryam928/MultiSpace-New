/**
 * MultiSpace · Files & Storage Service
 * ------------------------------------
 * Handles secure file uploads, signed download URLs, private Supabase Storage,
 * file metadata, and optional task integration.
 */
import { supabase } from '../lib/supabase';
import { createTask } from './tasks.service';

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

export const ALLOWED_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.doc',
  '.txt',
  '.markdown',
  '.md',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.zip',
];

const FILE_COLUMNS =
  'id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, title, category, priority, personal_note, deadline, status, linked_task_id, folder_id, created_at, updated_at';

/**
 * Validates file size and file format/MIME type.
 */
export function validateFile(file) {
  if (!file) return { valid: false, error: 'No file provided.' };

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `File size exceeds the 50 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }

  const name = (file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext));

  // MIME check or extension fallback
  const isAllowedMime =
    file.type.startsWith('image/') ||
    file.type === 'application/pdf' ||
    file.type.includes('word') ||
    file.type.includes('document') ||
    file.type.startsWith('text/') ||
    file.type.includes('zip') ||
    file.type.includes('compressed');

  if (!hasAllowedExt && !isAllowedMime) {
    return {
      valid: false,
      error: 'Unsupported file format. Please upload PDF, DOCX, DOC, TXT, PNG, JPG, or ZIP.',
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
  let query = supabase
    .from('files')
    .select(FILE_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });

  const res = await query;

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
  const res = await supabase
    .from('files')
    .select(FILE_COLUMNS)
    .order('created_at', { ascending: false });

  if (res.error && res.error.message?.includes('column')) {
    return supabase
      .from('files')
      .select('id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, created_at')
      .order('created_at', { ascending: false });
  }

  return res;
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
  priority = 2,
  personalNote = null,
  deadline = null,
  status = 'todo',
  createLinkedTask = false,
  folderId = null,
}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  if (!userId || !workspaceId) return { data: null, error: new Error('Missing user or workspace identifier') };

  const validation = validateFile(file);
  if (!validation.valid) {
    return { data: null, error: new Error(validation.error) };
  }

  const storagePath = generateStoragePath(userId, workspaceId, file.name);

  // 1. Upload to Supabase Storage bucket
  const { error: storageError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: false,
    });

  if (storageError) {
    return {
      data: null,
      error: new Error(`Storage upload failed: ${storageError.message}`),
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
    priority: Number(priority) || 2,
    personal_note: personalNote ? personalNote.trim() : null,
    deadline: deadline ? new Date(deadline).toISOString() : null,
    status: status || 'todo',
    folder_id: folderId || null,
  };

  // 3. Insert record into database
  let dbResult = await supabase
    .from('files')
    .insert(row)
    .select(FILE_COLUMNS)
    .single();

  // If new columns not yet migrated in DB, retry with standard columns
  if (dbResult.error && dbResult.error.message?.includes('column')) {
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
    return {
      data: null,
      error: new Error(`Database record failed: ${dbResult.error.message}`),
    };
  }

  const createdFile = dbResult.data;

  // 5. Optional Task Conversion/Creation
  if (createLinkedTask) {
    try {
      const taskRes = await createTask({
        userId,
        workspaceId,
        title: (title || file.name).trim(),
        description: personalNote ? `${personalNote}\nAttached: ${file.name}` : `Attached file: ${file.name}`,
        status: status === 'completed' || status === 'done' ? 'done' : 'todo',
        priority: Number(priority) || 2,
        estimatedMinutes: 30,
        deadline,
      });

      if (taskRes.data?.id) {
        // Link task ID to file
        await supabase
          .from('files')
          .update({ linked_task_id: taskRes.data.id })
          .eq('id', createdFile.id);
        createdFile.linked_task_id = taskRes.data.id;
      }
    } catch {
      // Non-fatal if task creation had minor issue
    }
  }

  return { data: createdFile, error: null };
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

  const updates = {
    updated_at: new Date().toISOString(),
  };

  if (patch.title !== undefined) updates.title = patch.title?.trim() || null;
  if (patch.category !== undefined) updates.category = patch.category;
  if (patch.priority !== undefined) updates.priority = Number(patch.priority);
  if (patch.personalNote !== undefined) updates.personal_note = patch.personalNote ? patch.personalNote.trim() : null;
  if (patch.personal_note !== undefined) updates.personal_note = patch.personal_note ? patch.personal_note.trim() : null;
  if (patch.deadline !== undefined) updates.deadline = patch.deadline ? new Date(patch.deadline).toISOString() : null;
  if (patch.status !== undefined) updates.status = patch.status;
  if (patch.linkedTaskId !== undefined) updates.linked_task_id = patch.linkedTaskId;
  if (patch.linked_task_id !== undefined) updates.linked_task_id = patch.linked_task_id;
  if (patch.fileName !== undefined) updates.file_name = patch.fileName.trim();

  const res = await supabase
    .from('files')
    .update(updates)
    .eq('id', fileId)
    .eq('user_id', userId)
    .select(FILE_COLUMNS)
    .single();

  if (res.error && res.error.message?.includes('column')) {
    // Fallback if extended columns not present
    const basicUpdates = {};
    if (patch.fileName !== undefined) basicUpdates.file_name = patch.fileName.trim();
    return supabase
      .from('files')
      .update(basicUpdates)
      .eq('id', fileId)
      .eq('user_id', userId)
      .select('id, user_id, workspace_id, file_name, mime_type, file_size, storage_path, created_at')
      .single();
  }

  return res;
}

const TRASH_FILES_KEY = 'ms-trash-files';

export function getLocalTrashFiles() {
  try {
    return JSON.parse(localStorage.getItem(TRASH_FILES_KEY) || '[]');
  } catch {
    return [];
  }
}

export function softDeleteFileLocally(file) {
  try {
    const list = getLocalTrashFiles().filter((f) => f.id !== file.id);
    list.unshift({ ...file, deleted_at: new Date().toISOString() });
    localStorage.setItem(TRASH_FILES_KEY, JSON.stringify(list));
  } catch {}
}

export function restoreFileLocally(fileId) {
  try {
    const list = getLocalTrashFiles().filter((f) => f.id !== fileId);
    localStorage.setItem(TRASH_FILES_KEY, JSON.stringify(list));
  } catch {}
}

export function permanentlyDeleteFileLocally(fileId) {
  restoreFileLocally(fileId);
}

/**
 * Soft deletes file: records it in trash without immediately unlinking physical storage.
 */
export async function softDeleteFileRecord(file, userId) {
  softDeleteFileLocally(file);
  return { error: null };
}

/**
 * Restores file from trash back to active list.
 */
export async function restoreFileRecord(fileId, userId) {
  restoreFileLocally(fileId);
  return { error: null };
}

/**
 * Deletes file record permanently from database and storage, reclaiming storage quota.
 */
export async function deleteFileRecord(fileId, userId, storagePath = null) {
  permanentlyDeleteFileLocally(fileId);
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  // 1. Delete DB record
  const dbRes = await supabase
    .from('files')
    .delete()
    .eq('id', fileId)
    .eq('user_id', userId);

  if (dbRes.error) return dbRes;

  // 2. Remove physical object from Storage if path known to reclaim quota
  if (storagePath) {
    try {
      await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
    } catch {
      // Ignored if already removed
    }
  }

  return { error: null };
}

/**
 * Converts a file into a space Task, and links them together.
 */
export async function convertFileToTask({ file, userId, workspaceId }) {
  if (!file || !userId || !workspaceId) {
    return { data: null, error: new Error('Missing file, user, or workspace') };
  }

  const { data: task, error: taskErr } = await createTask({
    userId,
    workspaceId,
    title: (file.title || file.name || file.file_name).trim(),
    description: file.personal_note || file.personalNote
      ? `${file.personal_note || file.personalNote}\nAttached: ${file.name || file.file_name}`
      : `Attached file: ${file.name || file.file_name}`,
    status: file.status === 'completed' || file.status === 'done' ? 'done' : 'todo',
    priority: Number(file.priority) || 2,
    estimatedMinutes: 30,
    deadline: file.deadline,
  });

  if (taskErr) return { data: null, error: taskErr };

  // Update file record with linked_task_id
  await updateFileMetadata(file.id, userId, { linkedTaskId: task.id });

  return { data: task, error: null };
}

// ── Folders ─────────────────────────────────────────────────────────────────
// Folders are logical: a file's storage path never changes when it moves.
// Deleting a folder deletes its sub-folders; the files inside go back to the main files.

const FOLDER_COLUMNS = 'id, workspace_id, user_id, parent_id, name, color, created_at, updated_at';

function folderError(error) {
  if (!error) return null;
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
