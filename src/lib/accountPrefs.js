/**
 * Appearance and notification choices belong to the account, not to the browser.
 * They are saved in profiles.ui_preferences; the browser keeps a copy for the first paint.
 */
export const PREFS_OWNER_KEY = 'ms-prefs-owner';
export const LEGACY_NOTIF_KEY = 'ms-notifications';
export const notifKey = (userId) => `ms-notifications:${userId}`;
export const DEFAULT_NOTIF_PREFS = { deadlines: true, storage: true, weekly: false };

/**
 * What to show for the account that just signed in.
 * Returns { theme, preset }; a missing value means "keep what this browser shows".
 */
export function accountAppearance(profile, deviceOwner) {
  const ui = profile?.ui_preferences || {};
  // 'system' is also the default of an account that never chose.
  const theme = ui.theme || (profile?.preferred_theme && profile.preferred_theme !== 'system' ? profile.preferred_theme : null);
  const preset = ui.preset || null;
  const someoneElses = Boolean(deviceOwner) && deviceOwner !== profile?.id;
  return {
    theme: theme || (someoneElses ? 'system' : undefined),
    preset: preset || (someoneElses ? 'lavender-haze' : undefined),
  };
}

/** The account's copy wins, then this account's copy in the browser, then the defaults. */
export function notificationPrefs(profile, userId, storage = globalThis.localStorage) {
  let local = null;
  try { local = userId ? JSON.parse(storage.getItem(notifKey(userId)) || 'null') : null; } catch { /* storage unavailable */ }
  return { ...DEFAULT_NOTIF_PREFS, ...(profile?.ui_preferences?.notifications || local || {}) };
}

/** The browser now holds `userId`'s choices. The old shared copy goes to its first owner only. */
export function claimDevicePrefs(userId, storage = globalThis.localStorage) {
  try {
    const owner = storage.getItem(PREFS_OWNER_KEY);
    const legacy = storage.getItem(LEGACY_NOTIF_KEY);
    if (legacy && (!owner || owner === userId) && !storage.getItem(notifKey(userId))) storage.setItem(notifKey(userId), legacy);
    if (legacy) storage.removeItem(LEGACY_NOTIF_KEY);
    storage.setItem(PREFS_OWNER_KEY, userId);
  } catch { /* storage unavailable */ }
}
