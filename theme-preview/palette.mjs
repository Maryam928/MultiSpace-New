// THEME PREVIEW ONLY — not used by the app.
// Builds the proposed colour ramps for the 8 themes from one signature accent each,
// checks contrast (WCAG), and writes theme-preview/proposed.css + palette.json.
// The CSS is injected into the running local app by shoot.mjs; no source file changes.
//   node theme-preview/palette.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DIRECT = path.basename(process.argv[1] || '') === 'palette.mjs'; // importing it must not write files

// ---------- colour maths (OKLCH <-> sRGB) ----------
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rgb2hex = (rgb) => '#' + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('');
function rgb2oklch(rgb) {
  const [r, g, b] = rgb.map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}
function oklch2rgbRaw([L, C, H]) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const inGamut = (lin) => lin.every((c) => c >= -0.0005 && c <= 1.0005);
function oklch(L, C, H) {
  let c = C;
  while (c > 0 && !inGamut(oklch2rgbRaw([L, c, H]))) c -= 0.002;
  return rgb2hex(oklch2rgbRaw([L, Math.max(0, c), H]).map(toGam));
}
const lum = (h) => { const [r, g, b] = hex2rgb(h).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// ---------- the eight themes ----------
// accent: the signature colour (adjusted from the brief where noted).
// deep:   the light-mode anchor for buttons / links (same hue, dark enough for white text).
// tint:   chroma of the page/surface tint (light) and of the dark surfaces.
export const THEMES = [
  { id: 'lavender-haze', ar: 'حلم اللافندر', en: 'Lavender Dream', brief: '#B9A0FF', accent: '#B9A0FF', deepL: 0.5, deepC: 0.19, tint: 0.012, dTint: 0.012 },
  { id: 'plum', ar: 'برقوقي', en: 'Plum', brief: '#C77DDA', accent: '#C985DB', deepL: 0.46, deepC: 0.17, tint: 0.012, dTint: 0.014 },
  { id: 'burgundy', ar: 'برجندي', en: 'Burgundy', brief: '#D68BA7', accent: '#D88BA8', deepL: 0.45, deepC: 0.15, tint: 0.010, dTint: 0.012 },
  { id: 'navy', ar: 'كحلي', en: 'Navy', brief: '#91BCEB', accent: '#91BCEB', deepL: 0.37, deepC: 0.105, tint: 0.010, dTint: 0.014 },
  { id: 'petrol', ar: 'بترولي', en: 'Petrol', brief: '#79D8D0', accent: '#72D3D6', deepL: 0.48, deepC: 0.085, tint: 0.010, dTint: 0.012 },
  { id: 'graphite-mint', ar: 'فحمي نعناعي', en: 'Graphite Mint', brief: '#83D6B2', accent: '#86D8AE', deepL: 0.5, deepC: 0.1, tint: 0.008, dTint: 0.008 },
  { id: 'monochrome-luxury', ar: 'أحادي اللون', en: 'Monochrome', brief: '#B8C0CC', accent: '#B8C0CC', deepL: 0.42, deepC: 0.025, tint: 0.006, dTint: 0.008 },
  { id: 'black', ar: 'أسود', en: 'Black', brief: '#C9B99A', accent: '#C9B99A', deepL: 0.2, deepC: 0.0, tint: 0.004, dTint: 0.0 },
];

const INK_LIGHT_TEXT = '#2b2635'; // body text (ink-800)
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

function build(t) {
  const [aL, aC, H] = rgb2oklch(hex2rgb(t.accent));
  const isBlack = t.id === 'black';
  // Light mode: deep anchor (500-700) for solid fills & links, the signature pastel at 300/400.
  const light = {
    50: oklch(0.977, Math.min(aC * 0.18, 0.02), H),
    100: oklch(0.948, Math.min(aC * 0.35, 0.04), H),
    200: oklch(0.9, aC * 0.6, H),
    300: oklch(Math.min(aL + 0.05, 0.86), aC * 0.9, H),
    400: t.accent,
    500: oklch(t.deepL + (t.id === 'graphite-mint' ? 0.045 : 0.06), t.deepC, H),
    600: oklch(t.deepL, t.deepC, H),
    700: oklch(t.deepL - 0.06, t.deepC * 0.95, H),
    800: oklch(t.deepL - 0.12, t.deepC * 0.85, H),
    900: oklch(t.deepL - 0.17, t.deepC * 0.75, H),
    950: oklch(t.deepL - 0.22, t.deepC * 0.6, H),
  };
  if (isBlack) Object.assign(light, { 500: '#1c1b19', 600: '#121110', 700: '#000000', 800: '#000000', 900: '#000000', 950: '#000000' });
  // Dark mode: the signature pastel IS the fill; text on it is dark ink.
  const dark = {
    50: light[50], 100: light[100],
    200: oklch(Math.min(aL + 0.09, 0.93), aC * 0.7, H),
    300: oklch(Math.min(aL + 0.04, 0.9), aC * 0.92, H),
    400: t.accent,
    500: t.accent,
    600: oklch(aL - 0.05, aC, H),
    700: oklch(aL - 0.1, aC, H),
    800: oklch(0.36, aC * 0.55, H),
    900: oklch(0.28, aC * 0.45, H),
    950: oklch(0.21, aC * 0.35, H),
  };
  const onAccent = oklch(0.2, Math.min(aC * 0.25, 0.03), H); // dark text on pastel fills
  // Surfaces
  const inkLight = { 50: oklch(0.982, t.tint, H), 100: oklch(0.958, t.tint * 1.4, H), 200: oklch(0.918, t.tint * 1.8, H) };
  const dC = t.dTint;
  const inkDark = isBlack
    ? { 950: '#000000', 900: '#0c0c0b', 850: '#151514', 800: '#262523' }
    : { 950: oklch(0.165, dC, H), 900: oklch(0.205, dC * 1.1, H), 850: oklch(0.245, dC * 1.2, H), 800: oklch(0.31, dC * 1.3, H) };
  // Hero banner (dashboard) and night sidebar base
  const hero = isBlack
    ? { s: '#000000', m: '#141412', e: '#2b2924' }
    : t.id === 'graphite-mint'
      ? { s: oklch(0.19, 0.004, H), m: oklch(0.26, 0.01, H), e: oklch(t.deepL, t.deepC * 0.9, H) }
      : { s: oklch(0.2, t.deepC * 0.45, H), m: oklch(0.29, t.deepC * 0.7, H), e: oklch(t.deepL, t.deepC, H) };
  // Dark mode: the same banner, quieter (less chroma, a little darker) so it does not glow on charcoal.
  const heroDark = isBlack ? hero : { s: oklch(0.18, t.deepC * 0.25, H), m: oklch(0.24, t.deepC * 0.4, H), e: oklch(Math.min(t.deepL, 0.42), t.deepC * 0.6, H) };
  return { light, dark, onAccent, inkLight, inkDark, hero, heroDark, H };
}

const vars = (prefix, obj) => Object.entries(obj).map(([k, v]) => `--color-${prefix}-${k}: ${v};`).join(' ');
const NOT = ':not(#ms-theme-preview)'; // specificity bump so these win over the app's own rules

let css = `/* THEME PREVIEW ONLY — generated by theme-preview/palette.mjs. Not part of the app. */\n`;
const report = [];
for (const t of THEMES) {
  const p = build(t);
  const sel = `html[data-theme-preset="${t.id}"]`;
  css += `\n/* ${t.en} — accent ${t.accent} */\n`;
  css += `${sel}:not(.dark)${NOT} { ${vars('brand', p.light)} ${vars('ink', p.inkLight)} --ms-on-accent: #ffffff; --ms-accent: ${t.accent}; --ms-hero-start: ${p.hero.s}; --ms-hero-mid: ${p.hero.m}; --ms-hero-end: ${p.hero.e}; --shadow-glow: 0 6px 18px -8px color-mix(in srgb, ${p.light[600]} 45%, transparent); }\n`;
  css += `html.dark[data-theme-preset="${t.id}"]${NOT} { ${vars('brand', p.dark)} ${vars('ink', p.inkDark)} --ms-on-accent: ${p.onAccent}; --ms-accent: ${t.accent}; --ms-hero-start: ${p.heroDark.s}; --ms-hero-mid: ${p.heroDark.m}; --ms-hero-end: ${p.heroDark.e}; --shadow-glow: 0 6px 18px -8px color-mix(in srgb, ${t.accent} 30%, transparent); }\n`;
  // Black: light-mode buttons stay black, champagne is the highlight colour.
  const r = {
    theme: t.en, ar: t.ar, brief: t.brief, accent: t.accent,
    light: { fill: p.light[600], link: p.light[600], tint: p.light[50], surface: p.inkLight[50] },
    dark: { fill: p.dark[500], onFill: p.onAccent, text: p.dark[300], bg: p.inkDark[950], card: p.inkDark[900] },
    checks: {
      'light: white text on button': contrast('#ffffff', p.light[600]),
      'light: link text on white': contrast(p.light[600], '#ffffff'),
      'light: brand-700 text on tint': contrast(p.light[700], p.light[50]),
      'light: accent mark vs white (non-text ≥3)': contrast(t.accent, '#ffffff'),
      'dark: dark text on accent button': contrast(p.onAccent, p.dark[500]),
      'dark: accent text on card': contrast(p.dark[300], p.inkDark[900]),
      'dark: accent text on page': contrast(p.dark[300], p.inkDark[950]),
      'body text on light page': contrast(INK_LIGHT_TEXT, p.inkLight[50]),
    },
  };
  report.push(r);
}

// Shared rules: text on accent fills follows --ms-on-accent (white in light, dark ink in dark).
css += `
/* Solid accent fills: readable text in both modes */
html.dark${NOT} :is(.bg-brand-400, .bg-brand-500, .bg-brand-600, .bg-brand-700):is(.text-white, [class*="text-white"]),
html.dark${NOT} :is(.bg-brand-400, .bg-brand-500, .bg-brand-600, .bg-brand-700) > :is(.text-white, svg) { color: var(--ms-on-accent) !important; }
html.dark${NOT} :is(.hover\\:bg-brand-700, .hover\\:bg-brand-600):hover { color: var(--ms-on-accent); }
/* Focus rings use the signature colour */
html:not(.dark)${NOT} :focus-visible { outline-color: var(--color-brand-500); } html.dark${NOT} :focus-visible { outline-color: var(--color-brand-400); }
/* Night sidebar: calmer, less glow */
html.dark${NOT} { --ms-night-1: var(--color-ink-900); --ms-night-2: var(--color-ink-950); }
html.dark${NOT} .ms-night, html.dark${NOT} .app-shell--product > .app-shell__sidebar.ms-night { background-image: radial-gradient(140% 50% at 100% 0%, color-mix(in srgb, var(--color-brand-500) 7%, transparent) 0%, transparent 60%), linear-gradient(180deg, var(--ms-night-1) 0%, var(--ms-night-2) 100%) !important; }
/* Night sidebar: the active item carries the signature accent */
html${NOT} .ms-night nav a.nav-item[aria-current="page"] { background: color-mix(in srgb, var(--ms-accent) 16%, transparent) !important; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ms-accent) 22%, transparent) !important; }
html${NOT} .ms-night nav a.nav-item[aria-current="page"] svg { color: var(--ms-accent); }
html${NOT} .ms-night nav a.nav-item[aria-current="page"]::before { background: var(--ms-accent) !important; }
/* Avatar: theme gradient instead of the fixed lavender→sky one */
html${NOT} .bg-gradient-to-br.from-brand-400.via-lavender-500 { background-image: linear-gradient(135deg, var(--color-brand-500), var(--color-brand-700)) !important; color: var(--ms-on-accent) !important; }
/* Black: champagne active marks, hero name in champagne */
html[data-theme-preset="black"]${NOT} .dashboard-hero-name { color: #c9b99a; }
html[data-theme-preset="black"]:not(.dark)${NOT} { --color-brand-50: #f7f4ee; --color-brand-100: #efe9dd; --color-brand-200: #e3d9c6; }
`;

if (DIRECT) fs.writeFileSync(path.join(DIR, 'proposed.css'), css);

// Production block for src/styles/index.css (same values, no preview-only hacks).
let prod = `/* ==== THEME PALETTES (8 themes) — generated by theme-preview/palette.mjs; edit there, then paste. ====
   Light: deep shade of each accent for buttons/links (white text); the pastel accent for tints and charts.
   Dark: the pastel accent is the fill, text on it is dark (--color-on-brand). */\n`;
for (const t of THEMES) {
  const p = build(t);
  prod += `/* ${t.en} — accent ${t.accent} */\n`;
  prod += `html[data-theme-preset="${t.id}"]:not(.dark) { ${vars('brand', p.light)} ${vars('ink', p.inkLight)} --color-on-brand: #ffffff; --ms-accent: ${t.accent}; --ms-hero-start: ${p.hero.s}; --ms-hero-mid: ${p.hero.m}; --ms-hero-end: ${p.hero.e}; --shadow-glow: 0 6px 18px -8px color-mix(in srgb, ${p.light[600]} 45%, transparent); }\n`;
  prod += `html.dark[data-theme-preset="${t.id}"] { ${vars('brand', p.dark)} ${vars('ink', p.inkDark)} --color-on-brand: ${p.onAccent}; --ms-accent: ${t.accent}; --ms-hero-start: ${p.heroDark.s}; --ms-hero-mid: ${p.heroDark.m}; --ms-hero-end: ${p.heroDark.e}; --shadow-glow: 0 6px 18px -8px color-mix(in srgb, ${t.accent} 30%, transparent); }\n`;
}
prod += `html[data-theme-preset="black"]:not(.dark) { --color-brand-50: #f7f4ee; --color-brand-100: #efe9dd; --color-brand-200: #e3d9c6; }
html[data-theme-preset="black"] .dashboard-hero-name { color: #c9b99a; }
/* Solid accent fills: text follows --color-on-brand (safety net for any text-white left on a brand fill). */
html.dark :is(.bg-brand-400, .bg-brand-500, .bg-brand-600, .bg-brand-700).text-white,
html.dark :is(.bg-brand-400, .bg-brand-500, .bg-brand-600, .bg-brand-700) > :is(.text-white, svg) { color: var(--color-on-brand); }
/* Focus rings use the theme colour */
html:not(.dark) :focus-visible { outline-color: var(--color-brand-500); }
html.dark :focus-visible { outline-color: var(--color-brand-400); }
/* Dark sidebar: calm surface with a faint hint of the theme */
html.dark { --ms-night-1: var(--color-ink-900); --ms-night-2: var(--color-ink-950); }
html.dark .ms-night, html.dark .app-shell--product > .app-shell__sidebar.ms-night { background-image: radial-gradient(140% 50% at 100% 0%, color-mix(in srgb, var(--color-brand-500) 7%, transparent) 0%, transparent 60%), linear-gradient(180deg, var(--ms-night-1) 0%, var(--ms-night-2) 100%); }
/* Sidebar: the active item carries the signature accent */
html .ms-night nav a.nav-item[aria-current="page"], html .app-shell--product > .app-shell__sidebar.ms-night nav a.nav-item[aria-current="page"], html.dark .app-shell--product > .app-shell__sidebar.ms-night nav a.nav-item[aria-current="page"] { background: color-mix(in srgb, var(--ms-accent) 16%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ms-accent) 22%, transparent); }
html .ms-night .nav-item[aria-current="page"] :is(svg, .ms-nav-icon) { color: var(--ms-accent); opacity: 1; }
html .ms-night nav a.nav-item[aria-current="page"]::before { background: var(--ms-accent); }
/* Sidebar dots of theme-coloured spaces: the deep light-mode shade disappears on the dark sidebar */
html .ms-night .size-2.bg-brand-500 { background-color: var(--ms-accent); }
/* ==== END THEME PALETTES ==== */
`;
if (DIRECT) fs.writeFileSync(path.join(DIR, 'prod-themes.css'), prod);
if (DIRECT) fs.writeFileSync(path.join(DIR, 'palette.json'), JSON.stringify(report, null, 2));
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) for (const r of report) {
  console.log(`\n${r.theme}  accent ${r.accent}  light fill ${r.light.fill}  dark fill ${r.dark.fill}`);
  for (const [k, v] of Object.entries(r.checks)) console.log(`  ${v >= (k.includes('≥3') ? 3 : 4.5) ? '✔' : '✘'} ${k}: ${v.toFixed(2)}`);
}
