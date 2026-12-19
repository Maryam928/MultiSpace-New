/** Space notes are shared through Supabase; browser-local notes are imported once. */
import { supabase } from '../lib/supabase';

function listKey(workspaceId, userId) {
  return `ms-space-notes-list-${workspaceId}-${userId}`;
}

function legacyKey(workspaceId) {
  return `ms-space-notes-${workspaceId}`;
}

function readLocalNotes(workspaceId, userId) {
  if (!workspaceId || !userId) return [];
  try {
    const raw = localStorage.getItem(listKey(workspaceId, userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    const legacy = localStorage.getItem(legacyKey(workspaceId));
    if (!legacy?.trim()) return [];
    const now = new Date().toISOString();
    return [{ id: `legacy-${Date.now()}`, title: 'Quick Note', content: legacy, color: 'lavender', pinned: false, created_at: now, updated_at: now }];
  } catch {
    return [];
  }
}

function saveLocalNotes(workspaceId, userId, notes) {
  if (!workspaceId || !userId) return;
  try { localStorage.setItem(listKey(workspaceId, userId), JSON.stringify(notes)); } catch {}
}

function normalizeNote(note) {
  return { ...note, emoji: note.emoji || '', color: note.color || 'lavender', pinned: Boolean(note.pinned) };
}

const NOTE_COLUMNS = 'id, workspace_id, created_by, title, content, emoji, color, pinned, created_at, updated_at, legacy_id';
const NOTE_COLUMNS_WITHOUT_EMOJI = 'id, workspace_id, created_by, title, content, color, pinned, created_at, updated_at, legacy_id';

function missingEmojiColumn(error) {
  return error?.code === '42703'
    || (error?.code === 'PGRST204' && /emoji/i.test(error.message || ''))
    || /column .*emoji.* does not exist/i.test(error?.message || '');
}

async function fetchNotes(workspaceId) {
  let result = await supabase
    .from('space_notes')
    .select(NOTE_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('pinned', { ascending: false })
    .order('updated_at', { ascending: false });

  // Keep existing notes usable until the optional emoji migration is applied.
  if (result.error && missingEmojiColumn(result.error)) {
    result = await supabase
      .from('space_notes')
      .select(NOTE_COLUMNS_WITHOUT_EMOJI)
      .eq('workspace_id', workspaceId)
      .order('pinned', { ascending: false })
      .order('updated_at', { ascending: false });
  }
  return result;
}

export async function getSpaceNotes(workspaceId, userId, { canWrite = false } = {}) {
  if (!workspaceId || !userId) return { data: [], error: null };
  if (!supabase) return { data: readLocalNotes(workspaceId, userId), error: null, localOnly: true };

  const result = await fetchNotes(workspaceId);

  if (result.error) return { data: readLocalNotes(workspaceId, userId), error: result.error };

  // Import this user's old browser-only notes once so existing owner notes survive the upgrade.
  const localNotes = readLocalNotes(workspaceId, userId);
  if (canWrite && localNotes.length) {
    const existingLegacyIds = new Set(result.data.map((note) => note.legacy_id).filter(Boolean));
    const toImport = localNotes.filter((note) => !existingLegacyIds.has(String(note.id)));
    if (toImport.length) {
      const imported = await supabase.from('space_notes').upsert(
        toImport.map((note) => ({
          workspace_id: workspaceId,
          created_by: userId,
          legacy_id: String(note.id),
          title: note.title || 'Untitled Note',
          content: note.content || '',
          ...(note.emoji ? { emoji: note.emoji } : {}),
          color: note.color || 'lavender',
          pinned: Boolean(note.pinned),
          created_at: note.created_at || new Date().toISOString(),
          updated_at: note.updated_at || new Date().toISOString(),
        })),
        { onConflict: 'workspace_id,created_by,legacy_id', ignoreDuplicates: true },
      );
      if (imported.error) return { data: result.data.map(normalizeNote), error: imported.error };
      try {
        localStorage.removeItem(listKey(workspaceId, userId));
        localStorage.removeItem(legacyKey(workspaceId));
      } catch {}
      const refreshed = await fetchNotes(workspaceId);
      if (refreshed.error) return { data: result.data.map(normalizeNote), error: refreshed.error };
      return { data: refreshed.data.map(normalizeNote), error: null };
    }
  }

  return { data: result.data.map(normalizeNote), error: null };
}

export async function createSpaceNote(workspaceId, userId, note) {
  if (!supabase) {
    const next = [{ ...note, id: note.id || `note-${Date.now()}`, created_by: userId }, ...readLocalNotes(workspaceId, userId)];
    saveLocalNotes(workspaceId, userId, next);
    return { data: next[0], error: null };
  }
  return supabase.from('space_notes').insert({ workspace_id: workspaceId, created_by: userId, ...note }).select().single();
}

/**
 * `base` = the note's updated_at when it was opened. If somebody saved it since, nothing is
 * written and error code 'note_conflict' is returned.
 */
export async function updateSpaceNote(noteId, changes, workspaceId, userId, { base = null } = {}) {
  if (!supabase) {
    const notes = readLocalNotes(workspaceId, userId).map((note) => note.id === noteId ? { ...note, ...changes } : note);
    saveLocalNotes(workspaceId, userId, notes);
    return { data: notes.find((note) => note.id === noteId), error: null };
  }
  if (!base) return supabase.from('space_notes').update(changes).eq('id', noteId).select().single();
  const res = await supabase.from('space_notes').update(changes).eq('id', noteId).eq('updated_at', base).select().maybeSingle();
  if (res.error || res.data) return res;
  // Nothing was written: either the note changed, or it can't be edited any more.
  const now = await supabase.from('space_notes').select('updated_at').eq('id', noteId).maybeSingle();
  if (now.error) return { data: null, error: now.error };
  if (now.data && new Date(now.data.updated_at).getTime() !== new Date(base).getTime()) {
    return { data: null, error: Object.assign(new Error('Someone else changed this note after it was opened.'), { code: 'note_conflict' }) };
  }
  return { data: null, error: new Error(now.data ? 'You can no longer edit this note.' : 'This note was deleted.') };
}

export async function deleteSpaceNote(noteId, workspaceId, userId) {
  if (!supabase) {
    const notes = readLocalNotes(workspaceId, userId).filter((note) => note.id !== noteId);
    saveLocalNotes(workspaceId, userId, notes);
    return { error: null };
  }
  return supabase.from('space_notes').delete().eq('id', noteId);
}

// Legacy exports retained for any older client code during a staggered rollout.
export function loadSpaceNotes(workspaceId, userId) { return readLocalNotes(workspaceId, userId); }
export function saveSpaceNotes(workspaceId, userId, notes) { saveLocalNotes(workspaceId, userId, notes); }
