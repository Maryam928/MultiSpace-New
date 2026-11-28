/**
 * MultiSpace · Language Context (i18n)
 * ─────────────────────────────────────
 * Provides:
 *   lang      – 'en' | 'ar'
 *   isRTL     – true when lang === 'ar'
 *   setLang   – change and persist the language
 *   t(key, vars?) – translate a UI key
 *
 * On change it immediately updates:
 *   • document.documentElement.lang
 *   • document.documentElement.dir  ('ltr' | 'rtl')
 *   • localStorage (key: 'ms-lang')
 *   • Supabase profile.preferred_language (when signed in)
 *
 * Charts, code blocks and URL spans must keep dir="ltr"
 * regardless of the global setting — wrap them locally.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { TRANSLATIONS, translate, LANG_STORAGE_KEY, SUPPORTED_LANGS } from '../lib/i18n';
import { useAuth } from './AuthContext';

const LanguageContext = createContext(null);

/** Read the persisted language, defaulting to 'en'. */
function readSavedLang() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && SUPPORTED_LANGS.includes(saved)) return saved;
  } catch {}
  return 'en';
}

/** Apply lang + dir to <html> so Tailwind RTL utilities activate instantly. */
function applyToDocument(lang) {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.setAttribute('lang', lang);
  document.documentElement.setAttribute('dir', dir);
}

/** Safe wrapper to read AuthContext when LanguageProvider is inside AuthProvider. */
function useOptionalAuth() {
  try {
    return useAuth();
  } catch {
    return null;
  }
}

export function LanguageProvider({ children }) {
  const auth = useOptionalAuth();
  const [lang, setLangState] = useState(() => readSavedLang());
  const syncedUserRef = useRef(null);

  /* Apply on mount + whenever lang changes */
  useEffect(() => {
    applyToDocument(lang);
  }, [lang]);

  /* Sync from Supabase profile when a user signs in and their profile loads */
  useEffect(() => {
    const userId = auth?.user?.id;
    const pref = auth?.profile?.preferred_language;
    if (!userId || !pref || !SUPPORTED_LANGS.includes(pref)) return;
    if (syncedUserRef.current === userId) return;
    syncedUserRef.current = userId;
    if (pref !== lang) {
      setLangState(pref);
      try { localStorage.setItem(LANG_STORAGE_KEY, pref); } catch {}
      applyToDocument(pref);
    }
  }, [auth?.user?.id, auth?.profile?.preferred_language, lang]);

  const setLang = useCallback(
    async (nextLang) => {
      if (!SUPPORTED_LANGS.includes(nextLang)) return;
      setLangState(nextLang);
      try { localStorage.setItem(LANG_STORAGE_KEY, nextLang); } catch {}
      applyToDocument(nextLang);
      if (auth?.user?.id && typeof auth?.updateProfile === 'function') {
        await auth.updateProfile({ preferred_language: nextLang });
      }
    },
    [auth],
  );

  const dict = TRANSLATIONS[lang] ?? TRANSLATIONS.en;
  const t = useCallback((key, vars) => translate(dict, key, vars), [dict]);

  const value = useMemo(
    () => ({ lang, isRTL: lang === 'ar', setLang, t }),
    [lang, setLang, t],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

/** Must be used inside <LanguageProvider>. */
export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used inside LanguageProvider');
  return ctx;
}

/** Convenience alias: const { t } = useT(); */
export const useT = useLanguage;
