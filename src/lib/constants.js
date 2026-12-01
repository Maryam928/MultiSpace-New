/**
 * Central place for allowed values and visual maps.
 * The value lists mirror the CHECK constraints in DATABASE_SCHEMA.md (D-06).
 */
import {
  Activity, Atom, Bookmark, BookOpen, Bot, Braces, Briefcase, CalendarDays, Camera,
  ClipboardList, Code, Coffee, Compass, Database, Dumbbell, FileText, Flame, Folder,
  Globe, GraduationCap, Heart, Laptop, Lightbulb, Map, MessageCircle, Music, Palette,
  Puzzle, Rocket, Sparkles, Star, Target, Users, Wallet,
} from 'lucide-react';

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
  sky: {
    label: 'Soft blue',
    hex: '#3b8beb',
    solid: 'bg-sky-500',
    soft: 'bg-sky-50 dark:bg-sky-500/10',
    text: 'text-sky-700 dark:text-sky-300',
    ring: 'ring-sky-200 dark:ring-sky-500/30',
    gradient: 'from-sky-400 to-sky-600',
  },
  mint: {
    label: 'Mint',
    hex: '#22ad80',
    solid: 'bg-mint-500',
    soft: 'bg-mint-50 dark:bg-mint-500/10',
    text: 'text-mint-700 dark:text-mint-300',
    ring: 'ring-mint-200 dark:ring-mint-500/30',
    gradient: 'from-mint-400 to-mint-600',
  },
  peach: {
    label: 'Peach',
    hex: '#f26d3d',
    solid: 'bg-peach-500',
    soft: 'bg-peach-50 dark:bg-peach-500/10',
    text: 'text-peach-700 dark:text-peach-300',
    ring: 'ring-peach-200 dark:ring-peach-500/30',
    gradient: 'from-peach-300 to-peach-500',
  },
  lavender: {
    label: 'Lavender',
    hex: '#a27cec',
    solid: 'bg-lavender-500',
    soft: 'bg-lavender-50 dark:bg-lavender-500/10',
    text: 'text-lavender-700 dark:text-lavender-300',
    ring: 'ring-lavender-200 dark:ring-lavender-500/30',
    gradient: 'from-lavender-400 to-lavender-600',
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
  amber: {
    label: 'Amber',
    hex: '#f59e0b',
    solid: 'bg-amber-500',
    soft: 'bg-amber-50 dark:bg-amber-500/10',
    text: 'text-amber-700 dark:text-amber-300',
    ring: 'ring-amber-200 dark:ring-amber-500/30',
    gradient: 'from-amber-400 to-amber-600',
  },
  blue: {
    label: 'Blue',
    hex: '#3b82f6',
    solid: 'bg-blue-500',
    soft: 'bg-blue-50 dark:bg-blue-500/10',
    text: 'text-blue-700 dark:text-blue-300',
    ring: 'ring-blue-200 dark:ring-blue-500/30',
    gradient: 'from-blue-400 to-blue-600',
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
  emerald: {
    label: 'Emerald',
    hex: '#10b981',
    solid: 'bg-emerald-500',
    soft: 'bg-emerald-50 dark:bg-emerald-500/10',
    text: 'text-emerald-700 dark:text-emerald-300',
    ring: 'ring-emerald-200 dark:ring-emerald-500/30',
    gradient: 'from-emerald-400 to-emerald-600',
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
  indigo: {
    label: 'Indigo',
    hex: '#6366f1',
    solid: 'bg-indigo-500',
    soft: 'bg-indigo-50 dark:bg-indigo-500/10',
    text: 'text-indigo-700 dark:text-indigo-300',
    ring: 'ring-indigo-200 dark:ring-indigo-500/30',
    gradient: 'from-indigo-400 to-indigo-600',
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
  orange: {
    label: 'Orange',
    hex: '#f97316',
    solid: 'bg-orange-500',
    soft: 'bg-orange-50 dark:bg-orange-500/10',
    text: 'text-orange-700 dark:text-orange-300',
    ring: 'ring-orange-200 dark:ring-orange-500/30',
    gradient: 'from-orange-400 to-orange-600',
  },
  pink: {
    label: 'Pink',
    hex: '#ec4899',
    solid: 'bg-pink-500',
    soft: 'bg-pink-50 dark:bg-pink-500/10',
    text: 'text-pink-700 dark:text-pink-300',
    ring: 'ring-pink-200 dark:ring-pink-500/30',
    gradient: 'from-pink-400 to-pink-600',
  },
  teal: {
    label: 'Teal',
    hex: '#14b8a6',
    solid: 'bg-teal-500',
    soft: 'bg-teal-50 dark:bg-teal-500/10',
    text: 'text-teal-700 dark:text-teal-300',
    ring: 'ring-teal-200 dark:ring-teal-500/30',
    gradient: 'from-teal-400 to-teal-600',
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
