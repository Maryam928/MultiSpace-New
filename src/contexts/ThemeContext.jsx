import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Rich Theme Presets representing distinct OS aesthetics.
 */
export const THEME_PRESETS = [
  {
    id: 'cyber-midnight',
    name: 'Midnight',
    nameAr: 'منتصف الليل',
    tagline: 'Obsidian & Neon Violet',
    taglineAr: 'أسود فحمي مع نيون بنفسجي',
    accent: 'indigo',
    mode: 'dark',
    primaryColor: '#8a75e2',
    bgColor: '#211d2b',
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
    bgColor: '#12151c',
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
    bgColor: '#111519',
  },
  {
    id: 'sunset-aura',
    name: 'Sunset Aura',
    nameAr: 'أورا الغروب',
    tagline: 'Plum Velvet & Rose Peach',
    taglineAr: 'مخملي خوخي مع لمسات دافئة',
    accent: 'fuchsia',
    mode: 'dark',
    primaryColor: '#fb7185',
    bgColor: '#151319',
  },
  {
    id: 'ocean-abyss',
    name: 'Ocean at Night',
    nameAr: 'محيط ليلي',
    tagline: 'Charcoal & Azure',
    taglineAr: 'فحمي مع أزرق سماوي',
    accent: 'ocean',
    mode: 'dark',
    primaryColor: '#3b82f6',
    bgColor: '#11151c',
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
    bgColor: '#151516',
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
    bgColor: '#15151b',
  },
  {
    id: 'monochrome-luxury',
    name: 'Monochrome',
    nameAr: 'أحادي اللون',
    tagline: 'Charcoal & Platinum',
    taglineAr: 'فحمي مع بلاتيني',
    accent: 'slate',
    mode: 'dark',
    primaryColor: '#454e5b',
    accentColor: '#B8C0CC',
    bgColor: '#242327',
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
    id: 'ocean-breeze',
    name: 'Ocean Breeze',
    nameAr: 'نسيم المحيط',
    tagline: 'Airy Blue & Soft Lavender',
    taglineAr: 'أزرق هوائي مع لافندر هادئ',
    accent: 'ocean',
    mode: 'light',
    primaryColor: '#1676a8',
    bgColor: '#f3f7fd',
  },
  {
    id: 'peach-glow',
    name: 'Peach Glow',
    nameAr: 'وهج الخوخ',
    tagline: 'Soft Peach & Violet',
    taglineAr: 'خوخي ناعم مع بنفسجي',
    accent: 'sunset',
    mode: 'light',
    primaryColor: '#a84e33',
    bgColor: '#fff7f3',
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
  // ── Light ────────────────────────────────────────────────────────────────
  {
    id: 'sakura-bloom',
    name: 'Rose Quartz',
    nameAr: 'كوارتز وردي',
    tagline: 'Blush Petal & Violet',
    taglineAr: 'وردي هادئ مع بنفسجي',
    accent: 'fuchsia',
    mode: 'light',
    primaryColor: '#b74376',
    bgColor: '#fdf6f8',
  },
  {
    id: 'burgundy',
    name: 'Burgundy',
    nameAr: 'برجندي',
    tagline: 'Deep Wine & Soft Blush',
    taglineAr: 'نبيتي عميق مع وردي هادئ',
    accent: 'coral',
    mode: 'light',
    primaryColor: '#902558',
    accentColor: '#D88BA8',
    bgColor: '#fbf3f6',
  },
  {
    id: 'plum',
    name: 'Plum',
    nameAr: 'برقوقي',
    tagline: 'Deep Plum & Soft Lilac',
    taglineAr: 'برقوقي غامق مع ليلكي هادئ',
    accent: 'violet',
    mode: 'light',
    primaryColor: '#7e2d92',
    accentColor: '#C985DB',
    bgColor: '#f8f4fa',
  },
  {
    id: 'petrol',
    name: 'Petrol',
    nameAr: 'بترولي',
    tagline: 'Petrol Teal & Mist',
    taglineAr: 'بترولي هادئ مع رمادي ضبابي',
    accent: 'teal',
    mode: 'light',
    primaryColor: '#036b6e',
    accentColor: '#72D3D6',
    bgColor: '#f1f7f8',
  },
  {
    id: 'navy',
    name: 'Navy',
    nameAr: 'كحلي',
    tagline: 'Deep Navy & Paper',
    taglineAr: 'كحلي غامق مع أبيض ورقي',
    accent: 'indigo',
    mode: 'light',
    primaryColor: '#044175',
    accentColor: '#91BCEB',
    bgColor: '#f4f6fb',
  },
  {
    id: 'mauve',
    name: 'Mauve',
    nameAr: 'موف',
    tagline: 'Muted Mauve & Blush',
    taglineAr: 'موف مطفي مع وردي هادئ',
    accent: 'fuchsia',
    mode: 'light',
    primaryColor: '#7d4f6e',
    bgColor: '#faf5f8',
  },
  {
    id: 'dusty-blue',
    name: 'Dusty Blue',
    nameAr: 'أزرق رمادي',
    tagline: 'Dusty Blue & Fog',
    taglineAr: 'أزرق مطفي مع رمادي ضبابي',
    accent: 'ocean',
    mode: 'light',
    primaryColor: '#3f6185',
    bgColor: '#f3f6f9',
  },
  {
    id: 'black',
    name: 'Black',
    nameAr: 'أسود',
    tagline: 'Pure Black & White',
    taglineAr: 'أسود صافي مع أبيض',
    accent: 'slate',
    mode: 'dark',
    primaryColor: '#121110',
    accentColor: '#C9B99A',
    bgColor: '#f5f5f5',
  },
  {
    id: 'graphite-mint',
    name: 'Graphite Mint',
    nameAr: 'فحمي نعناعي',
    tagline: 'Graphite & Fresh Mint',
    taglineAr: 'فحمي غامق مع لمسة نعناع',
    accent: 'emerald',
    mode: 'light',
    primaryColor: '#1d7450',
    accentColor: '#86D8AE',
    bgColor: '#f3f6f5',
  },
  {
    id: 'mint-breeze',
    name: 'Sage Garden',
    nameAr: 'حديقة المريمية',
    tagline: 'Soft Sage & Teal',
    taglineAr: 'مريمية هادئة مع فيروزي',
    accent: 'emerald',
    mode: 'light',
    primaryColor: '#39794f',
    bgColor: '#f2faf8',
  },
  {
    id: 'sky-cloud',
    name: 'Sky Cloud',
    nameAr: 'سحاب السما (فاتح)',
    tagline: 'Airy Blue & Ocean',
    taglineAr: 'أزرق سماوي هادي',
    accent: 'ocean',
    mode: 'light',
    primaryColor: '#2563eb',
    bgColor: '#f3f7fd',
  },
  {
    id: 'lavender-haze',
    name: 'Lavender Dream',
    nameAr: 'حلم اللافندر',
    tagline: 'Soft Lilac & Violet',
    taglineAr: 'ليلكي هادئ مع بنفسجي',
    accent: 'violet',
    mode: 'light',
    primaryColor: '#6f41c1',
    accentColor: '#B9A0FF',
    bgColor: '#f8f7fb',
  },
  {
    id: 'matcha-latte',
    name: 'Matcha Latte',
    nameAr: 'ماتشا لاتيه (فاتح)',
    tagline: 'Cream & Matcha Green',
    taglineAr: 'كريمي مع أخضر ماتشا',
    accent: 'lime',
    mode: 'light',
    primaryColor: '#65a30d',
    bgColor: '#f7f6ef',
  },
  // ── Dark ─────────────────────────────────────────────────────────────────
  {
    id: 'midnight-lagoon',
    name: 'Midnight Lagoon',
    nameAr: 'بحيرة منتصف الليل',
    tagline: 'Deep Teal & Cyan Glow',
    taglineAr: 'فيروزي غامق مع توهج سيان',
    accent: 'cyan',
    mode: 'dark',
    primaryColor: '#06b6d4',
    bgColor: '#111619',
  },
  {
    id: 'royal-navy',
    name: 'Royal Navy',
    nameAr: 'الأزرق الملكي',
    tagline: 'Midnight Navy & Gold',
    taglineAr: 'كحلي ملكي مع ذهبي',
    accent: 'amber',
    mode: 'dark',
    primaryColor: '#f59e0b',
    bgColor: '#11141b',
  },
  {
    id: 'ember-night',
    name: 'Ember Night',
    nameAr: 'جمر الليل',
    tagline: 'Charcoal & Coral Ember',
    taglineAr: 'فحمي دافي مع جمر مرجاني',
    accent: 'coral',
    mode: 'dark',
    primaryColor: '#f97316',
    bgColor: '#171518',
  },
  {
    id: 'forest-moss',
    name: 'Forest Moss',
    nameAr: 'طحالب الغابة',
    tagline: 'Deep Moss & Lime',
    taglineAr: 'أخضر غابات مع ليموني',
    accent: 'lime',
    mode: 'dark',
    primaryColor: '#84cc16',
    bgColor: '#141613',
  },
  {
    id: 'aurora',
    name: 'Aurora',
    nameAr: 'الشفق القطبي',
    tagline: 'Indigo Night & Teal Lights',
    taglineAr: 'ليل نيلي مع أضواء فيروزية',
    accent: 'teal',
    mode: 'dark',
    primaryColor: '#147c78',
    bgColor: '#12151c',
  },
];

const THEME_GALLERY_IDS = [
  // Eight clearly different themes, from cool to warm, then neutral.
  'lavender-haze', 'plum', 'burgundy', 'navy', 'petrol', 'graphite-mint',
  'monochrome-luxury', 'black',
];
// Themes that were removed from the picker → the closest theme that stayed.
const RETIRED_PRESETS = {
  'cyber-midnight': 'lavender-haze', 'lavender-haze': 'lavender-haze', 'minimal-light': 'lavender-haze', 'dracula-tech': 'lavender-haze',
  mauve: 'plum', 'sakura-bloom': 'burgundy', 'peach-glow': 'burgundy', 'sunset-aura': 'burgundy', 'ember-night': 'burgundy', 'solar-amber': 'burgundy',
  'dusty-blue': 'navy', 'royal-navy': 'navy', 'nordic-frost': 'navy', 'sky-cloud': 'navy',
  'ocean-breeze': 'petrol', 'ocean-abyss': 'petrol', 'aurora': 'petrol', 'midnight-lagoon': 'petrol',
  'mint-breeze': 'graphite-mint', 'emerald-matrix': 'graphite-mint', 'forest-moss': 'graphite-mint', 'matcha-latte': 'graphite-mint',
  'nordic-paper': 'monochrome-luxury',
};
const GALLERY_SET = new Set(THEME_GALLERY_IDS);

/** Moves a saved theme that is no longer offered to its closest remaining theme (once). */
function migrateStoredPreset() {
  try {
    const saved = localStorage.getItem('ms-theme-preset');
    if (!saved || GALLERY_SET.has(saved)) return;
    const next = RETIRED_PRESETS[saved] || 'lavender-haze';
    const target = THEME_PRESETS.find((p) => p.id === next);
    localStorage.setItem('ms-theme-preset', next);
    if (target?.accent) localStorage.setItem('ms-accent', target.accent);
  } catch { /* storage unavailable */ }
}
migrateStoredPreset();

export const THEME_GALLERY_PRESETS = THEME_GALLERY_IDS.map((id) => THEME_PRESETS.find((preset) => preset.id === id)).filter(Boolean);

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
    return val && GALLERY_SET.has(val) ? val : 'lavender-haze';
  } catch {
    return 'lavender-haze';
  }
}

function systemPrefersDark() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readStored);
  const [accent, setAccentState] = useState(readStoredAccent);
  const [preset, setPresetState] = useState(readStoredPreset);
  // A page may show one fixed theme (the public pages are always violet) while it is open.
  // The person's saved theme is left alone and comes back when that page closes.
  const [lockedPreset, setLockedPreset] = useState(null);
  const lockedAccent = lockedPreset ? THEME_PRESETS.find((p) => p.id === lockedPreset)?.accent : null;
  const shownPreset = lockedPreset || preset;
  const shownAccent = lockedAccent || accent;
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  // Briefly cross-fade colors when the theme/palette changes (never on first paint,
  // so the page doesn't animate from the wrong colors on load).
  const themeReadyRef = useRef(false);
  const switchTimerRef = useRef(null);
  const markSwitching = useCallback(() => {
    if (!themeReadyRef.current) return;
    const root = document.documentElement;
    root.classList.add('ms-theme-switching');
    clearTimeout(switchTimerRef.current);
    switchTimerRef.current = setTimeout(() => root.classList.remove('ms-theme-switching'), 320);
  }, []);
  useEffect(() => {
    const id = requestAnimationFrame(() => { themeReadyRef.current = true; });
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(switchTimerRef.current);
      document.documentElement.classList.remove('ms-theme-switching');
    };
  }, []);

  useEffect(() => {
    markSwitching();
    document.documentElement.classList.toggle('dark', resolved === 'dark');
  }, [resolved, markSwitching]);

  useEffect(() => {
    document.documentElement.setAttribute('data-accent', shownAccent);
  }, [shownAccent]);

  useEffect(() => {
    if (shownPreset) {
      markSwitching();
      document.documentElement.setAttribute('data-theme-preset', shownPreset);
    }
  }, [shownPreset, markSwitching]);

  // Set by AccountPreferencesProvider while somebody is signed in.
  const saveRef = useRef(null);
  const setSaveHandler = useCallback((handler) => { saveRef.current = handler; }, []);

  const setTheme = useCallback((next) => {
    setThemeState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch {}
    saveRef.current?.({ theme: next });
  }, []);

  const setAccent = useCallback((next) => {
    if (!ACCENT_THEMES.includes(next)) return;
    setAccentState(next);
    try { localStorage.setItem(ACCENT_KEY, next); } catch {}
  }, []);

  const showPreset = useCallback((presetId) => {
    const found = THEME_PRESETS.find((p) => p.id === presetId);
    if (!found) return false;
    setPresetState(found.id);
    setAccentState(found.accent);
    try {
      localStorage.setItem(PRESET_KEY, found.id);
      localStorage.setItem(ACCENT_KEY, found.accent);
    } catch {}
    return true;
  }, []);

  const applyPreset = useCallback((presetId) => {
    if (showPreset(presetId)) saveRef.current?.({ preset: presetId });
  }, [showPreset]);

  // The signed-in account's own choice: shown, but not saved back.
  const loadAppearance = useCallback(({ theme: nextTheme, preset: nextPreset }) => {
    if (['light', 'dark', 'system'].includes(nextTheme)) {
      setThemeState(nextTheme);
      try { localStorage.setItem(STORAGE_KEY, nextTheme); } catch {}
    }
    if (nextPreset) showPreset(GALLERY_SET.has(nextPreset) ? nextPreset : RETIRED_PRESETS[nextPreset] || 'lavender-haze');
  }, [showPreset]);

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
      presets: THEME_GALLERY_PRESETS,
      loadAppearance,
      setSaveHandler,
      lockPreset: setLockedPreset,
    }),
    [theme, resolved, setTheme, toggleTheme, accent, setAccent, preset, applyPreset, loadAppearance, setSaveHandler],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
