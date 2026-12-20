/**
 * MultiSpace · Smart Code Vault Service
 * -------------------------------------
 * Handles code projects, version tracking, secure ZIP archives via Supabase Storage,
 * and current active version restoration for coding spaces.
 *
 * Rules:
 *  - Never permanently overwrite previous versions; preserve complete version history.
 *  - Connect each project to its designated Coding Space.
 *  - Upload project ZIP files to secure Supabase Storage.
 *  - Allow marking any previous version as the current active version without data loss.
 *  - Display the latest uploaded version by default if no active version is manually selected.
 */
import { supabase } from '../lib/supabase';

export const VAULT_STORAGE_BUCKET = 'space-files';
export const MAX_VERSION_ZIP_SIZE = 52428800; // 50 MB

export const PROJECT_COLUMNS =
  'id, user_id, workspace_id, project_name, description, repo_url, language, current_version_id, created_at, updated_at';
export const VERSION_COLUMNS =
  'id, user_id, project_id, version_name, changelog, version_notes, snippet, snippet_language, storage_path, file_size, file_name, is_current, created_at';

/**
 * Validates that an uploaded file is a valid ZIP archive within size limits.
 */
export function validateVersionZip(file) {
  if (!file) {
    return { valid: false, error: 'Please choose a ZIP file for this version.' };
  }

  if (file.size > MAX_VERSION_ZIP_SIZE) {
    return {
      valid: false,
      error: `File size exceeds the 50 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }

  const name = (file.name || '').toLowerCase();
  const isZipExt = name.endsWith('.zip');
  const isZipMime =
    file.type === 'application/zip' ||
    file.type === 'application/x-zip-compressed' ||
    file.type === 'multipart/x-zip' ||
    file.type === 'application/octet-stream';

  if (!isZipExt && !isZipMime) {
    return {
      valid: false,
      error: 'Unsupported file format. Please upload a project ZIP file (.zip).',
    };
  }

  return { valid: true, error: null };
}

/**
 * Sanitizes version label or project name for storage paths.
 */
function sanitizeSegment(str) {
  return (str || 'version')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 60);
}

/**
 * Generates collision-free isolated storage path for version archives:
 * <userId>/vault/<projectId>/<timestamp>_<versionName>.zip
 *
 * Starts with userId to satisfy the database check constraint:
 * "code_versions_storage_path_in_user_folder" (storage_path LIKE user_id || '/%').
 */
export function generateVersionStoragePath(userId, projectId, versionName) {
  const timestamp = Date.now();
  const cleanVersion = sanitizeSegment(versionName);
  return `${userId}/vault/${projectId}/${timestamp}_${cleanVersion}.zip`;
}

/**
 * Retrieves all code projects scoped to a specific workspace.
 */
export async function getProjectsForWorkspace(workspaceId) {
  if (!supabase || !workspaceId) return { data: [], error: null };

  let query = supabase
    .from('code_projects')
    .select(PROJECT_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });

  const res = await query;

  // Fallback in case extended columns (repo_url, current_version_id) are not yet migrated
  if (res.error && res.error.message?.includes('column')) {
    return supabase
      .from('code_projects')
      .select('id, user_id, workspace_id, project_name, description, created_at, updated_at')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false });
  }

  return res;
}

/**
 * Retrieves all code projects owned by the user across coding spaces.
 */
export async function getAllProjectsForUser(userId) {
  if (!supabase || !userId) return { data: [], error: null };

  const res = await supabase
    .from('code_projects')
    .select(PROJECT_COLUMNS)
    .order('created_at', { ascending: false });

  if (res.error && res.error.message?.includes('column')) {
    return supabase
      .from('code_projects')
      .select('id, user_id, workspace_id, project_name, description, created_at, updated_at')
      .order('created_at', { ascending: false });
  }

  return res;
}

/**
 * Retrieves all recorded versions for a project, newest first.
 */
export async function getVersionsForProject(projectId) {
  if (!supabase || !projectId) return { data: [], error: null };

  let query = supabase
    .from('code_versions')
    .select(VERSION_COLUMNS)
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  const res = await query;

  if (res.error && res.error.message?.includes('column')) {
    return supabase
      .from('code_versions')
      .select('id, user_id, project_id, version_name, changelog, snippet, storage_path, file_size, created_at')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });
  }

  return res;
}

/**
 * How many versions each project has, and its newest one: { [projectId]: { count, latest } }.
 */
export async function getVersionSummaries(projectIds = []) {
  if (!supabase || !projectIds.length) return { data: {}, error: null };
  const { data, error } = await supabase
    .from('code_versions')
    .select('project_id, version_name, created_at')
    .in('project_id', projectIds)
    .order('created_at', { ascending: false });
  if (error) return { data: null, error };
  const summaries = Object.fromEntries(projectIds.map((id) => [id, { count: 0, latest: null }]));
  for (const row of data || []) {
    const entry = summaries[row.project_id];
    entry.count += 1;
    entry.latest ||= row; // newest first
  }
  return { data: summaries, error: null };
}

/**
 * Creates a new coding project connected to a coding space.
 */
export async function createProject({
  userId,
  workspaceId,
  projectName,
  description = '',
  repoUrl = '',
  language = 'JavaScript',
}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  if (!userId || !workspaceId) return { data: null, error: new Error('User and workspace are required.') };

  const trimmedName = (projectName || '').trim();
  if (!trimmedName) {
    return { data: null, error: new Error('Project name is required.') };
  }

  const row = {
    user_id: userId,
    workspace_id: workspaceId,
    project_name: trimmedName,
    description: description ? description.trim() : null,
    repo_url: repoUrl ? repoUrl.trim() : null,
    language: language || 'JavaScript',
  };

  let res = await supabase.from('code_projects').insert(row).select(PROJECT_COLUMNS).single();

  if (res.error && res.error.message?.includes('column')) {
    // Fallback without newly added columns
    const fallbackRow = {
      user_id: userId,
      workspace_id: workspaceId,
      project_name: trimmedName,
      description: description ? description.trim() : null,
    };
    res = await supabase
      .from('code_projects')
      .insert(fallbackRow)
      .select('id, user_id, workspace_id, project_name, description, created_at, updated_at')
      .single();
  }

  return res;
}

/**
 * Updates project details (name, description, repo URL, language, current_version_id).
 * The database policies decide who may: the Space owner and its Editors.
 */
export async function updateProject(projectId, patch) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };

  const updates = {
    updated_at: new Date().toISOString(),
  };

  if (patch.projectName !== undefined) updates.project_name = patch.projectName.trim();
  if (patch.project_name !== undefined) updates.project_name = patch.project_name.trim();
  if (patch.description !== undefined) updates.description = patch.description ? patch.description.trim() : null;
  if (patch.repoUrl !== undefined) updates.repo_url = patch.repoUrl ? patch.repoUrl.trim() : null;
  if (patch.repo_url !== undefined) updates.repo_url = patch.repo_url ? patch.repo_url.trim() : null;
  if (patch.language !== undefined) updates.language = patch.language;
  if (patch.currentVersionId !== undefined) updates.current_version_id = patch.currentVersionId || null;
  if (patch.current_version_id !== undefined) updates.current_version_id = patch.current_version_id || null;

  let res = await supabase
    .from('code_projects')
    .update(updates)
    .eq('id', projectId)
    .select(PROJECT_COLUMNS)
    .single();

  if (res.error && res.error.message?.includes('column')) {
    const basicUpdates = { updated_at: updates.updated_at };
    if (patch.projectName !== undefined || patch.project_name !== undefined) {
      basicUpdates.project_name = (patch.projectName || patch.project_name).trim();
    }
    if (patch.description !== undefined) {
      basicUpdates.description = patch.description ? patch.description.trim() : null;
    }
    res = await supabase
      .from('code_projects')
      .update(basicUpdates)
      .eq('id', projectId)
      .select('id, user_id, workspace_id, project_name, description, created_at, updated_at')
      .single();
  }

  return res;
}

/**
 * Removes ZIP archives from storage. Best effort: the database row is the source of truth.
 * Storage lets people remove only their own files, so another member's archive stays in
 * that member's folder until their account is deleted.
 */
async function removeVersionFiles(paths) {
  const list = (paths || []).filter(Boolean);
  if (!supabase || !list.length) return;
  try {
    await supabase.storage.from(VAULT_STORAGE_BUCKET).remove(list);
  } catch {
    /* an orphaned file is harmless; it is private to the owner */
  }
}

/**
 * Deletes a project, its versions (database cascade) and their ZIP files.
 * The database policies decide who may: the person who created it and the Space owner.
 */
export async function deleteProject(projectId) {
  if (!supabase) return { error: new Error('Supabase client is not configured') };

  // Collect the archive paths first: once the rows cascade away they cannot be found.
  const { data: files } = await supabase
    .from('code_versions')
    .select('storage_path')
    .eq('project_id', projectId);

  const res = await supabase
    .from('code_projects')
    .delete()
    .eq('id', projectId)
    .select('id');

  if (res.error) return { error: res.error };
  if (!res.data?.length) return { error: new Error('This project could not be deleted.') };

  await removeVersionFiles((files || []).map((f) => f.storage_path));
  return { error: null };
}

/**
 * Deletes one version and its ZIP file. If it was the current version,
 * the newest remaining version becomes current (or none, if it was the last one).
 * The database policies decide who may: the person who uploaded it and the Space owner.
 */
export async function deleteVersion({ projectId, version }) {
  if (!supabase) return { error: new Error('Supabase client is not configured') };
  if (!projectId || !version?.id) return { error: new Error('Missing project or version ID.') };

  const res = await supabase
    .from('code_versions')
    .delete()
    .eq('id', version.id)
    .eq('project_id', projectId)
    .select('id');

  if (res.error) return { error: res.error };
  if (!res.data?.length) return { error: new Error('This version could not be deleted.') };

  await removeVersionFiles([version.storage_path]);

  if (version.is_current) {
    const { data: next } = await supabase
      .from('code_versions')
      .select('id')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .limit(1);
    if (next?.[0]?.id) {
      await markVersionAsCurrent({ projectId, versionId: next[0].id });
    }
    // With no versions left, current_version_id is cleared by the "on delete set null" foreign key.
  }

  return { error: null };
}

/**
 * Uploads a version ZIP file to Supabase Storage and records the new version in code_versions.
 * Never overwrites previous versions.
 */
export async function uploadProjectVersion({
  file,
  userId,
  projectId,
  versionName,
  changelog = '',
  versionNotes = '',
  snippet = null,
  snippetLanguage = 'javascript',
  makeCurrent = true,
}) {
  if (!supabase) return { data: null, error: new Error('Supabase client is not configured') };
  if (!userId || !projectId) return { data: null, error: new Error('Missing user or project id.') };

  const trimmedVersion = (versionName || '').trim();
  if (!trimmedVersion) {
    return { data: null, error: new Error('Version tag or name is required (e.g. v1.0.0).') };
  }

  // Checked before the upload; the database checks again when the version is saved.
  const sameName = await supabase.from('code_versions').select('version_name').eq('project_id', projectId);
  if ((sameName.data || []).some((v) => v.version_name.trim().toLowerCase() === trimmedVersion.toLowerCase())) {
    return { data: null, error: Object.assign(new Error('This project already has a version with this name.'), { code: 'version_name_taken' }) };
  }

  let storagePath = null;
  let fileSize = 0;
  let fileName = null;

  // 1. If file is provided, upload to Supabase Storage
  if (file) {
    const validation = validateVersionZip(file);
    if (!validation.valid) {
      return { data: null, error: new Error(validation.error) };
    }

    storagePath = generateVersionStoragePath(userId, projectId, trimmedVersion);
    fileSize = file.size;
    fileName = file.name;

    const { error: storageErr } = await supabase.storage
      .from(VAULT_STORAGE_BUCKET)
      .upload(storagePath, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (storageErr) {
      return {
        data: null,
        error: new Error(`Storage upload failed: ${storageErr.message}`),
      };
    }
  }

  // 2. Insert into code_versions table
  const finalChangelog = (versionNotes || changelog || '').trim();
  const row = {
    user_id: userId,
    project_id: projectId,
    version_name: trimmedVersion,
    changelog: finalChangelog || null,
    version_notes: finalChangelog || null,
    snippet: snippet ? snippet.trim() : null,
    snippet_language: snippetLanguage || 'javascript',
    storage_path: storagePath,
    file_size: fileSize,
    file_name: fileName,
    // Made current in its own step below, together with clearing the old one.
    is_current: false,
  };

  let dbResult = await supabase.from('code_versions').insert(row).select(VERSION_COLUMNS).single();

  if (dbResult.error && dbResult.error.message?.includes('column')) {
    const fallbackRow = {
      user_id: userId,
      project_id: projectId,
      version_name: trimmedVersion,
      changelog: finalChangelog || null,
      snippet: snippet ? snippet.trim() : null,
      storage_path: storagePath,
      file_size: fileSize,
    };
    dbResult = await supabase
      .from('code_versions')
      .insert(fallbackRow)
      .select('id, user_id, project_id, version_name, changelog, snippet, storage_path, file_size, created_at')
      .single();
  }

  // Clean up uploaded file if DB insert fails
  if (dbResult.error) {
    if (storagePath) {
      try {
        await supabase.storage.from(VAULT_STORAGE_BUCKET).remove([storagePath]);
      } catch {
        /* ignore */
      }
    }
    if (dbResult.error.hint === 'code_version_name_taken') {
      return { data: null, error: Object.assign(new Error('This project already has a version with this name.'), { code: 'version_name_taken' }) };
    }
    return {
      data: null,
      error: new Error(`Database error saving version: ${dbResult.error.message}`),
    };
  }

  const newVersion = dbResult.data;

  // 3. If marked as current, update other versions and project pointer
  if (makeCurrent && newVersion?.id) {
    const marked = await markVersionAsCurrent({
      projectId,
      versionId: newVersion.id,
      userId,
    });
    // The version itself is saved, so this is a warning, not a failed upload.
    if (marked.error) return { data: newVersion, error: null, currentError: marked.error };
    newVersion.is_current = true;
  }

  return { data: newVersion, error: null };
}

/**
 * Marks a specific version as the current active version.
 * Does NOT overwrite previous versions; history is preserved.
 */
export async function markVersionAsCurrent({ projectId, versionId }) {
  if (!supabase || !projectId || !versionId) {
    return { error: new Error('Missing project or version ID.') };
  }

  try {
    const res = await supabase.rpc('set_current_code_version', { p_version_id: versionId });
    if (!res.error) return { error: null };
    if (res.error.code !== 'PGRST202' && res.error.code !== '42883') return { error: res.error };

    // Older database: step by step, the new version first, stopping at the first problem.
    const steps = [
      () => supabase.from('code_versions').update({ is_current: true }).eq('id', versionId).select('id'),
      () => supabase.from('code_versions').update({ is_current: false }).eq('project_id', projectId).neq('id', versionId),
      () => supabase
        .from('code_projects')
        .update({ current_version_id: versionId, updated_at: new Date().toISOString() })
        .eq('id', projectId),
    ];
    for (const step of steps) {
      const done = await step();
      if (done.error) return { error: done.error };
    }
    return { error: null };
  } catch (err) {
    return { error: err };
  }
}

/**
 * Generates a signed download URL for an archived version ZIP file.
 */
export async function getSignedVersionDownloadUrl(storagePath, options = {}) {
  if (!supabase || !storagePath) {
    return { data: null, error: new Error('Missing storage path.') };
  }

  const expiresIn = options.expiresIn || 3600; // 1 hour
  const downloadName = options.fileName || 'project-version.zip';

  const { data, error } = await supabase.storage
    .from(VAULT_STORAGE_BUCKET)
    .createSignedUrl(storagePath, expiresIn, {
      download: downloadName,
    });

  if (error) {
    return { signedUrl: null, error };
  }

  return { signedUrl: data.signedUrl, error: null };
}
