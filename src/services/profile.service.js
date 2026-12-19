/**
 * Reads and updates the signed-in user's own row in `public.profiles`.
 * Row Level Security guarantees that a user can only ever see or change their
 * own row (see supabase/migrations). The `.eq('id', userId)` filters below are
 * for clarity and efficiency — they are NOT what keeps other people's data safe.
 */
import { supabase } from '../lib/supabase';

// Some deployments use `preferred_language`/`preferred_theme`, older live data
// uses `language`/`theme`. Selecting `*` avoids a 42703 on either schema.
const PROFILE_COLUMNS = '*';

/** Expose the canonical names the app uses, regardless of the live column names. */
function normalizeProfile(profile) {
  if (!profile) return profile;
  return {
    ...profile,
    preferred_language: profile.preferred_language ?? profile.language ?? 'en',
    preferred_theme: profile.preferred_theme ?? profile.theme ?? 'system',
  };
}
const AVATAR_BUCKET = 'space-files';
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

export function avatarCacheKey(userId) {
  return `ms-avatar-${userId}`;
}

export function readCachedAvatar(userId) {
  if (!userId) return '';
  try {
    return localStorage.getItem(avatarCacheKey(userId)) || '';
  } catch {
    return '';
  }
}

export function writeCachedAvatar(userId, url) {
  if (!userId) return;
  try {
    if (url) localStorage.setItem(avatarCacheKey(userId), url);
    else localStorage.removeItem(avatarCacheKey(userId));
  } catch {}
}

/** Resize an image File to a compact square JPEG data URL (fallback if Storage/DB is unavailable). */
function fileToCompactDataUrl(file, maxSize = 192) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** Returns { data: profile | null, error } with canonical preference names. */
export async function getMyProfile(userId) {
  const res = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  if (res.error) return res;

  // If the row doesn't exist yet, auto-create a minimal profile row so the user can proceed
  if (res.data === null) {
    const displayName = userId; // will be overwritten by auth metadata in AuthContext
    const insert = await supabase
      .from('profiles')
      .insert({ id: userId, display_name: displayName })
      .select(PROFILE_COLUMNS)
      .single();
    // If insert also fails (e.g. row already exists race), just return null without error
    if (insert.error) return { data: null, error: null };
    return { ...insert, data: normalizeProfile(insert.data) };
  }

  return { ...res, data: normalizeProfile(res.data) };
}

/** `patch` may contain: display_name, avatar_url, preferred_language, preferred_theme, ui_preferences. */
export async function updateMyProfile(userId, patch) {
  // Detect the real column names from the live row before writing.
  const { data: raw } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  const usesPreferredNames = raw && Object.prototype.hasOwnProperty.call(raw, 'preferred_language');
  const dbPatch = { ...patch };
  // Before 20261231250000_safe_saving_and_access_fixes.sql these choices stay in the browser.
  if (raw && !Object.prototype.hasOwnProperty.call(raw, 'ui_preferences')) delete dbPatch.ui_preferences;
  if (!Object.keys(dbPatch).length) return { data: normalizeProfile(raw), error: null };

  if (!usesPreferredNames) {
    if (dbPatch.preferred_language !== undefined) {
      dbPatch.language = dbPatch.preferred_language;
      delete dbPatch.preferred_language;
    }
    if (dbPatch.preferred_theme !== undefined) {
      dbPatch.theme = dbPatch.preferred_theme;
      delete dbPatch.preferred_theme;
    }
  }

  const res = await supabase.from('profiles').update(dbPatch).eq('id', userId).select(PROFILE_COLUMNS).single();
  return { ...res, data: normalizeProfile(res.data) };
}

/**
 * Uploads an avatar image to Supabase Storage under `<userId>/avatars/...`,
 * saves the URL to `profiles.avatar_url`, auth `user_metadata`, and localStorage cache.
 * Falls back to a compact data URL if Storage upload is blocked.
 */
export async function uploadProfileAvatar(userId, file) {
  if (!supabase || !userId || !file) {
    return { data: null, avatarUrl: '', error: new Error('Missing user or file.') };
  }

  if (!file.type?.startsWith('image/')) {
    return { data: null, avatarUrl: '', error: new Error('Please choose an image file (PNG, JPG, WebP, GIF).') };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return { data: null, avatarUrl: '', error: new Error('Image must be 5 MB or smaller.') };
  }

  let finalUrl = '';

  // 1. Try Supabase Storage upload + 1-year signed URL
  try {
    const ext = (file.name?.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    const path = `${userId}/avatars/avatar_${Date.now()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(path, file, { cacheControl: '3600', upsert: true });

    if (!uploadErr) {
      const { data: signed } = await supabase.storage
        .from(AVATAR_BUCKET)
        .createSignedUrl(path, 60 * 60 * 24 * 365);
      if (signed?.signedUrl) finalUrl = signed.signedUrl;
    }
  } catch {
    /* fallback below */
  }

  // 2. Fallback to compact resized data URL if Storage failed
  if (!finalUrl) {
    try {
      finalUrl = await fileToCompactDataUrl(file, 192);
    } catch (err) {
      return { data: null, avatarUrl: '', error: err };
    }
  }

  // 3. Cache locally & persist in auth user_metadata so it always survives reloads
  writeCachedAvatar(userId, finalUrl);
  try {
    await supabase.auth.updateUser({ data: { avatar_url: finalUrl } });
  } catch {
    /* non-fatal */
  }

  // 4. Also update public.profiles if available
  const dbRes = await updateMyProfile(userId, { avatar_url: finalUrl });
  return { data: dbRes.data || null, avatarUrl: finalUrl, error: null };
}

/** Clears avatar from localStorage, auth user_metadata, and profiles. */
export async function removeProfileAvatar(userId) {
  writeCachedAvatar(userId, '');
  try {
    await supabase.auth.updateUser({ data: { avatar_url: null } });
  } catch {
    /* non-fatal */
  }
  await updateMyProfile(userId, { avatar_url: null });
  return { error: null };
}
