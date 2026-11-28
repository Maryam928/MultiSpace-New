import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

/**
 * Rich Theme Presets representing distinct OS aesthetics.
 */
export const THEME_PRESETS = [
  {
    id: 'cyber-midnight',
    name: 'Cyber Midnight',
    nameAr: 'سايبر منتصف الليل',
    tagline: 'Obsidian & Neon Violet',
    taglineAr: 'أسود فحمي مع نيون بنفسجي',
    accent: 'violet',
    mode: 'dark',
    primaryColor: '#8b5cf6',
    bgColor: '#0b0d17',
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    nameAr: 'الصقيع النوردي',
    tagline: 'Ice Slate & Indigo',
    taglineAr: 'رمادي جليدي مع نيلي ناصع',
    accent: 'indigo',
    mode: 'dark',
    primaryColor: '#6366f1',
    bgColor: '#0f172a',
  },
  {
    id: 'emerald-matrix',
    name: 'Emerald Matrix',
    nameAr: 'المصفوفة الزمردية',
    tagline: 'Deep Pine & Mint Glow',
    taglineAr: 'أخضر زمردي مع توهج نعناعي',
    accent: 'emerald',
    mode: 'dark',
    primaryColor: '#10b981',
    bgColor: '#061a14',
  },
  {
    id: 'sunset-aura',
    name: 'Sunset Aura',
    nameAr: 'أورا الغروب',
    tagline: 'Plum Velvet & Rose Peach',
    taglineAr: 'مخملي خوخي مع لمسات دافئة',
    accent: 'sunset',
    mode: 'dark',
    primaryColor: '#fb7185',
    bgColor: '#180b24',
  },
  {
    id: 'ocean-abyss',
    name: 'Ocean Abyss',
    nameAr: 'محيط الأعماق',
    tagline: 'Deep Sea & Azure Neon',
    taglineAr: 'أزرق كحلي عميق مع توهج أزرق',
    accent: 'ocean',
    mode: 'dark',
    primaryColor: '#3b82f6',
    bgColor: '#08172e',
  },
  {
    id: 'solar-amber',
    name: 'Solar Amber',
    nameAr: 'العنبر الشمسي',
    tagline: 'Warm Gold & Dark Carbon',
    taglineAr: 'كربون داكن مع ذهب عنبري',
    accent: 'amber',
    mode: 'dark',
    primaryColor: '#f59e0b',
    bgColor: '#1c1408',
  },
  {
    id: 'dracula-tech',
    name: 'Dracula Tech',
    nameAr: 'دراكولا التقني',
    tagline: 'Gothic Orchid & Cyan',
    taglineAr: 'أرجواني قوطي مع سيان مشرق',
    accent: 'fuchsia',
    mode: 'dark',
    primaryColor: '#e879f9',
    bgColor: '#1a1625',
  },
  {
    id: 'monochrome-luxury',
    name: 'Titanium Luxe',
    nameAr: 'التيتانيوم الفاخر',
    tagline: 'Pure Onyx & Crisp Platinum',
    taglineAr: 'أسود نقي مع فضي بلاتيني',
    accent: 'slate',
    mode: 'dark',
    primaryColor: '#94a3b8',
    bgColor: '#101010',
  },
  {
    id: 'minimal-light',
    name: 'Minimal Light',
    nameAr: 'النهار النقي (فاتح)',
    tagline: 'Clean Pearl & Lavender',
    taglineAr: 'لؤلؤي ناصع مع لافندر هادئ',
    accent: 'violet',
    mode: 'light',
    primaryColor: '#7c3aed',
    bgColor: '#ffffff',
  },
  {
    id: 'nordic-paper',
    name: 'Nordic Paper',
    nameAr: 'الورق النوردي (فاتح)',
    tagline: 'Warm Cream & Amber Coral',
    taglineAr: 'بيج دافئ مع لمسات مرجانية',
    accent: 'coral',
    mode: 'light',
    primaryColor: '#f97316',
    bgColor: '#faf8f5',
  },
];

const ThemeContext = createContext(null);
const STORAGE_KEY = 'ms-theme';
const ACCENT_KEY = 'ms-accent';
const PRESET_KEY = 'ms-theme-preset';

export const ACCENT_THEMES = [
  'violet',
  'indigo',
  'ocean',
  'cyan',
  'teal',
  'emerald',
  'lime',
  'amber',
  'coral',
  'sunset',
  'fuchsia',
  'slate',
];

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY) || 'system';
  } catch {
    return 'system';
  }
}

function readStoredAccent() {
  try {
    const val = localStorage.getItem(ACCENT_KEY);
    return ACCENT_THEMES.includes(val) ? val : 'violet';
  } catch {
    return 'violet';
  }
}

function readStoredPreset() {
  try {
    const val = localStorage.getItem(PRESET_KEY);
    return val && THEME_PRESETS.some((p) => p.id === val) ? val : 'cyber-midnight';
  } catch {
    return 'cyber-midnight';
  }
}

function systemPrefersDark() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readStored);
  const [accent, setAccentState] = useState(readStoredAccent);
  const [preset, setPresetState] = useState(readStoredPreset);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolved === 'dark');
  }, [resolved]);

  useEffect(() => {
    document.documentElement.setAttribute('data-accent', accent);
  }, [accent]);

  useEffect(() => {
    if (preset) {
      document.documentElement.setAttribute('data-theme-preset', preset);
    }
  }, [preset]);

  const setTheme = useCallback((next) => {
    setThemeState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch {}
  }, []);

  const setAccent = useCallback((next) => {
    if (!ACCENT_THEMES.includes(next)) return;
    setAccentState(next);
    try { localStorage.setItem(ACCENT_KEY, next); } catch {}
  }, []);

  const applyPreset = useCallback((presetId) => {
    const found = THEME_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setPresetState(found.id);
    setAccentState(found.accent);
    setThemeState(found.mode);
    try {
      localStorage.setItem(PRESET_KEY, found.id);
      localStorage.setItem(ACCENT_KEY, found.accent);
      localStorage.setItem(STORAGE_KEY, found.mode);
    } catch {}
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(resolved === 'dark' ? 'light' : 'dark');
  }, [resolved, setTheme]);

  const value = useMemo(
    () => ({
      theme,
      resolved,
      setTheme,
      toggleTheme,
      accent,
      setAccent,
      preset,
      applyPreset,
      presets: THEME_PRESETS,
    }),
    [theme, resolved, setTheme, toggleTheme, accent, setAccent, preset, applyPreset],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
