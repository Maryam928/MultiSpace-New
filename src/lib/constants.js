/**
 * Central place for allowed values and visual maps.
 * The value lists mirror the CHECK constraints in DATABASE_SCHEMA.md (D-06).
 */
import {
  BookOpen, Braces, Briefcase, Heart, Folder, GraduationCap, Rocket,
  Dumbbell, Music, Sparkles, Palette, Globe, Target, Flame, Lightbulb, Compass, Coffee, Camera,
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
