/**
 * Central place for allowed values and visual maps.
 * The value lists mirror the CHECK constraints in DATABASE_SCHEMA.md (D-06).
 */
import { Activity, Atom, Bookmark, BookOpen, Bot, Braces, Briefcase, CalendarDays, Camera, ClipboardList, Code, Coffee, Compass, Database, Dumbbell, FileText, Flame, Folder, Globe, GraduationCap, Heart, Laptop, Lightbulb, Map, MessageCircle, Music, Palette, Puzzle, Rocket, Sparkles, Star, Target, Users, Wallet } from 'lucide-react';

/**
 * Storage allowance per account (500 MB). Fixed for now; it moves to the server
 * (a plan / quota column users cannot edit) when Storage is built in Phase 9.
 */
export const STORAGE_QUOTA_BYTES = 524288000;

export const WORKSPACE_TYPES = ['study', 'coding', 'work', 'personal', 'custom'];

export const TASK_STATUSES = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
  { value: 'cancelled', label: 'Cancelled' },
];

/** Priority 1 = highest, 5 = lowest. */
export const PRIORITIES = [
  { value: 1, label: 'Critical' },
  { value: 2, label: 'High' },
  { value: 3, label: 'Medium' },
  { value: 4, label: 'Low' },
  { value: 5, label: 'Minimal' },
];

/** Simplified priority options for standard forms (High, Medium, Low). */
export const PRIORITY_CHOICES = [
  { value: 1, label: 'High (P1)' },
  { value: 2, label: 'Medium (P2)' },
  { value: 3, label: 'Low (P3)' },
];

/** Lucide icon component for each workspace icon key stored in the DB. */
export const WORKSPACE_ICONS = {
  'book-open': BookOpen,
  braces: Braces,
  briefcase: Briefcase,
  heart: Heart,
  folder: Folder,
  'graduation-cap': GraduationCap,
  rocket: Rocket,
  dumbbell: Dumbbell,
  music: Music,
  sparkles: Sparkles,
  palette: Palette,
  globe: Globe,
  target: Target,
  flame: Flame,
  lightbulb: Lightbulb,
  compass: Compass,
  coffee: Coffee,
  camera: Camera,
  activity: Activity,
  atom: Atom,
  bookmark: Bookmark,
  bot: Bot,
  calendar: CalendarDays,
  clipboard: ClipboardList,
  code: Code,
  database: Database,
  'file-text': FileText,
  laptop: Laptop,
  map: Map,
  message: MessageCircle,
  puzzle: Puzzle,
  star: Star,
  users: Users,
  wallet: Wallet,
};

/**
 * Accent colors for workspaces (D-14). Full class names are written out
 * so Tailwind can find them when it scans the source code.
 */
// Ordered by hue, with light, mid and deep shades so spaces are easy to tell apart.
export const ACCENTS = {
  violet: {
    label: 'Purple',
    hex: '#8b5cf6',
    solid: 'bg-brand-500',
    soft: 'bg-brand-50 dark:bg-brand-500/10',
    text: 'text-brand-700 dark:text-brand-300',
    ring: 'ring-brand-200 dark:ring-brand-500/30',
    gradient: 'from-brand-500 to-brand-700',
  },
  lavender: {
    label: 'Lavender',
    hex: '#a78bfa',
    solid: 'bg-violet-400',
    soft: 'bg-violet-50 dark:bg-violet-500/10',
    text: 'text-violet-700 dark:text-violet-300',
    ring: 'ring-violet-200 dark:ring-violet-500/30',
    gradient: 'from-violet-300 to-violet-500',
  },
  plum: {
    label: 'Plum',
    hex: '#6b21a8',
    solid: 'bg-purple-800',
    soft: 'bg-purple-50 dark:bg-purple-500/10',
    text: 'text-purple-800 dark:text-purple-300',
    ring: 'ring-purple-200 dark:ring-purple-500/30',
    gradient: 'from-purple-700 to-purple-900',
  },
  fuchsia: {
    label: 'Fuchsia',
    hex: '#d946ef',
    solid: 'bg-fuchsia-500',
    soft: 'bg-fuchsia-50 dark:bg-fuchsia-500/10',
    text: 'text-fuchsia-700 dark:text-fuchsia-300',
    ring: 'ring-fuchsia-200 dark:ring-fuchsia-500/30',
    gradient: 'from-fuchsia-400 to-fuchsia-600',
  },
  blush: {
    label: 'Blush',
    hex: '#f472b6',
    solid: 'bg-pink-400',
    soft: 'bg-pink-50 dark:bg-pink-500/10',
    text: 'text-pink-700 dark:text-pink-300',
    ring: 'ring-pink-200 dark:ring-pink-500/30',
    gradient: 'from-pink-300 to-pink-500',
  },
  pink: {
    label: 'Pink',
    hex: '#db2777',
    solid: 'bg-pink-600',
    soft: 'bg-pink-50 dark:bg-pink-500/10',
    text: 'text-pink-700 dark:text-pink-300',
    ring: 'ring-pink-200 dark:ring-pink-500/30',
    gradient: 'from-pink-500 to-pink-700',
  },
  rose: {
    label: 'Rose',
    hex: '#f43f5e',
    solid: 'bg-rose-500',
    soft: 'bg-rose-50 dark:bg-rose-500/10',
    text: 'text-rose-700 dark:text-rose-300',
    ring: 'ring-rose-200 dark:ring-rose-500/30',
    gradient: 'from-rose-400 to-rose-600',
  },
  red: {
    label: 'Red',
    hex: '#dc2626',
    solid: 'bg-red-600',
    soft: 'bg-red-50 dark:bg-red-500/10',
    text: 'text-red-700 dark:text-red-300',
    ring: 'ring-red-200 dark:ring-red-500/30',
    gradient: 'from-red-500 to-red-700',
  },
  wine: {
    label: 'Wine',
    hex: '#881337',
    solid: 'bg-rose-900',
    soft: 'bg-rose-50 dark:bg-rose-500/10',
    text: 'text-rose-800 dark:text-rose-300',
    ring: 'ring-rose-200 dark:ring-rose-500/30',
    gradient: 'from-rose-800 to-rose-950',
  },
  peach: {
    label: 'Peach',
    hex: '#fb923c',
    solid: 'bg-orange-400',
    soft: 'bg-orange-50 dark:bg-orange-500/10',
    text: 'text-orange-700 dark:text-orange-300',
    ring: 'ring-orange-200 dark:ring-orange-500/30',
    gradient: 'from-orange-300 to-orange-500',
  },
  orange: {
    label: 'Orange',
    hex: '#ea580c',
    solid: 'bg-orange-600',
    soft: 'bg-orange-50 dark:bg-orange-500/10',
    text: 'text-orange-700 dark:text-orange-300',
    ring: 'ring-orange-200 dark:ring-orange-500/30',
    gradient: 'from-orange-500 to-orange-700',
  },
  brown: {
    label: 'Brown',
    hex: '#92400e',
    solid: 'bg-amber-800',
    soft: 'bg-amber-50 dark:bg-amber-500/10',
    text: 'text-amber-800 dark:text-amber-300',
    ring: 'ring-amber-200 dark:ring-amber-500/30',
    gradient: 'from-amber-700 to-amber-900',
  },
  amber: {
    label: 'Amber',
    hex: '#f59e0b',
    solid: 'bg-amber-500',
    soft: 'bg-amber-50 dark:bg-amber-500/10',
    text: 'text-amber-700 dark:text-amber-300',
    ring: 'ring-amber-200 dark:ring-amber-500/30',
    gradient: 'from-amber-400 to-amber-600',
  },
  yellow: {
    label: 'Yellow',
    hex: '#facc15',
    solid: 'bg-yellow-400',
    soft: 'bg-yellow-50 dark:bg-yellow-500/10',
    text: 'text-yellow-700 dark:text-yellow-300',
    ring: 'ring-yellow-200 dark:ring-yellow-500/30',
    gradient: 'from-yellow-300 to-yellow-500',
    light: true, // pale swatch: marks drawn on it use dark ink
  },
  lime: {
    label: 'Lime',
    hex: '#84cc16',
    solid: 'bg-lime-500',
    soft: 'bg-lime-50 dark:bg-lime-500/10',
    text: 'text-lime-700 dark:text-lime-300',
    ring: 'ring-lime-200 dark:ring-lime-500/30',
    gradient: 'from-lime-400 to-lime-600',
  },
  mint: {
    label: 'Mint',
    hex: '#34d399',
    solid: 'bg-emerald-400',
    soft: 'bg-emerald-50 dark:bg-emerald-500/10',
    text: 'text-emerald-700 dark:text-emerald-300',
    ring: 'ring-emerald-200 dark:ring-emerald-500/30',
    gradient: 'from-emerald-300 to-emerald-500',
  },
  emerald: {
    label: 'Emerald',
    hex: '#059669',
    solid: 'bg-emerald-600',
    soft: 'bg-emerald-50 dark:bg-emerald-500/10',
    text: 'text-emerald-700 dark:text-emerald-300',
    ring: 'ring-emerald-200 dark:ring-emerald-500/30',
    gradient: 'from-emerald-500 to-emerald-700',
  },
  forest: {
    label: 'Forest',
    hex: '#166534',
    solid: 'bg-green-800',
    soft: 'bg-green-50 dark:bg-green-500/10',
    text: 'text-green-800 dark:text-green-300',
    ring: 'ring-green-200 dark:ring-green-500/30',
    gradient: 'from-green-700 to-green-900',
  },
  teal: {
    label: 'Teal',
    hex: '#0f766e',
    solid: 'bg-teal-700',
    soft: 'bg-teal-50 dark:bg-teal-500/10',
    text: 'text-teal-700 dark:text-teal-300',
    ring: 'ring-teal-200 dark:ring-teal-500/30',
    gradient: 'from-teal-600 to-teal-800',
  },
  cyan: {
    label: 'Cyan',
    hex: '#06b6d4',
    solid: 'bg-cyan-500',
    soft: 'bg-cyan-50 dark:bg-cyan-500/10',
    text: 'text-cyan-700 dark:text-cyan-300',
    ring: 'ring-cyan-200 dark:ring-cyan-500/30',
    gradient: 'from-cyan-400 to-cyan-600',
  },
  sky: {
    label: 'Soft blue',
    hex: '#60a5fa',
    solid: 'bg-blue-400',
    soft: 'bg-blue-50 dark:bg-blue-500/10',
    text: 'text-blue-700 dark:text-blue-300',
    ring: 'ring-blue-200 dark:ring-blue-500/30',
    gradient: 'from-blue-300 to-blue-500',
  },
  blue: {
    label: 'Blue',
    hex: '#2563eb',
    solid: 'bg-blue-600',
    soft: 'bg-blue-50 dark:bg-blue-500/10',
    text: 'text-blue-700 dark:text-blue-300',
    ring: 'ring-blue-200 dark:ring-blue-500/30',
    gradient: 'from-blue-500 to-blue-700',
  },
  navy: {
    label: 'Navy',
    hex: '#1e3a8a',
    solid: 'bg-blue-900',
    soft: 'bg-blue-50 dark:bg-blue-500/10',
    text: 'text-blue-800 dark:text-blue-300',
    ring: 'ring-blue-200 dark:ring-blue-500/30',
    gradient: 'from-blue-800 to-blue-950',
  },
  indigo: {
    label: 'Indigo',
    hex: '#6366f1',
    solid: 'bg-indigo-500',
    soft: 'bg-indigo-50 dark:bg-indigo-500/10',
    text: 'text-indigo-700 dark:text-indigo-300',
    ring: 'ring-indigo-200 dark:ring-indigo-500/30',
    gradient: 'from-indigo-400 to-indigo-600',
  },
  slate: {
    label: 'Gray',
    hex: '#64748b',
    solid: 'bg-slate-500',
    soft: 'bg-slate-50 dark:bg-slate-500/10',
    text: 'text-slate-700 dark:text-slate-300',
    ring: 'ring-slate-200 dark:ring-slate-500/30',
    gradient: 'from-slate-400 to-slate-600',
  },
  charcoal: {
    label: 'Charcoal',
    hex: '#334155',
    solid: 'bg-slate-700',
    soft: 'bg-slate-50 dark:bg-slate-500/10',
    text: 'text-slate-700 dark:text-slate-300',
    ring: 'ring-slate-200 dark:ring-slate-500/30',
    gradient: 'from-slate-600 to-slate-800',
  },
};

export function getAccent(key) {
  return ACCENTS[key] || ACCENTS.violet;
}

/** Hex colors used by charts, in a fixed order so every chart matches. */
export const CHART_COLORS = ['#8b5cf6', '#3b8beb', '#22ad80', '#f26d3d', '#a27cec', '#f43f5e'];

/** Phase in which a not-yet-built feature arrives. Used by "Coming soon" messages. */
export const PHASES = {
  workspaces: 'Phase 3 (Workspaces)',
  tasks: 'Phase 4 (Tasks)',
  scheduler: 'Phase 6 (Scheduler UI)',
  notes: 'Phase 7 (Notes)',
  deadlines: 'Phase 8 (Deadlines)',
  files: 'Phase 9 (Files)',
  shortcuts: 'Phase 10 (App shortcuts)',
  vault: 'Phase 12 (Code Vault)',
  i18n: 'Phase 1b (Arabic & RTL)',
};
