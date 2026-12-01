/**
 * Space notes are browser-local (they are not stored in Supabase).
 *
 * They MUST be scoped by both space and signed-in user: otherwise switching
 * accounts in the same browser lets one person read/change another person's
 * notes. The old single-key format is migrated once into the current user's
 * list and then removed so it cannot leak into a different account.
 */

function listKey(workspaceId, userId) {
  return `ms-space-notes-list-${workspaceId}-${userId}`;
}

function legacyKey(workspaceId) {
  return `ms-space-notes-${workspaceId}`;
}

export function loadSpaceNotes(workspaceId, userId) {
  if (!workspaceId || !userId) return [];
  const key = listKey(workspaceId, userId);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }

    const legacy = localStorage.getItem(legacyKey(workspaceId));
    if (legacy && legacy.trim()) {
      const now = new Date().toISOString();
      const migrated = [
        {
          id: `note-${Date.now()}`,
          title: 'Quick Note',
          content: legacy,
          color: 'lavender',
          pinned: false,
          created_at: now,
          updated_at: now,
        },
      ];
      localStorage.setItem(key, JSON.stringify(migrated));
      localStorage.removeItem(legacyKey(workspaceId));
      return migrated;
    }
  } catch {
    // Corrupt or unavailable localStorage: behave as an empty note list.
  }
  return [];
}

export function saveSpaceNotes(workspaceId, userId, notes) {
  if (!workspaceId || !userId) return;
  try {
    localStorage.setItem(listKey(workspaceId, userId), JSON.stringify(notes));
  } catch {
    // Storage can be disabled; the in-memory list still works for this tab.
  }
}
