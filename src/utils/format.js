/** Formats a byte count, e.g. 1536 → "1.5 KB". */
export function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** i;
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

/** Formats minutes, e.g. 90 → "1h 30m". */
export function formatMinutes(minutes) {
  // Arabic pages show Arabic unit letters (د = minutes, س = hours) instead of m / h.
  const ar = typeof document !== 'undefined' && document.documentElement.lang === 'ar';
  const mu = ar ? ' د' : 'm';
  const hu = ar ? ' س' : 'h';
  if (minutes < 60) return `${minutes}${mu}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}${hu} ${m}${mu}` : `${h}${hu}`;
}

/**
 * Locale of the app's chosen language (LanguageContext sets <html lang>), so dates
 * follow the site language instead of the browser's. Arabic keeps Latin digits
 * like the rest of the UI.
 */
function uiLocale() {
  const lang = typeof document !== 'undefined' ? document.documentElement.lang : '';
  if (lang === 'ar') return 'ar-u-nu-latn';
  return lang || undefined;
}

/** Short date in the app's language, e.g. "Nov 24". */
export function formatShortDate(date) {
  return new Intl.DateTimeFormat(uiLocale(), { month: 'short', day: 'numeric' }).format(new Date(date));
}

/** Relative time in the app's language, e.g. "in 2 days", "3 hours ago". */
export function formatRelative(date, now = new Date()) {
  const diffMs = new Date(date).getTime() - now.getTime();
  const rtf = new Intl.RelativeTimeFormat(uiLocale(), { numeric: 'auto' });
  const minutes = Math.round(diffMs / 60000);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour');
  const days = Math.round(hours / 24);
  return rtf.format(days, 'day');
}

/** "overdue" | "today" | "soon" (within 7 days) | "later" | null */
export function dueUrgency(date, now = new Date()) {
  if (!date) return null;
  const d = new Date(date);
  if (d < now) return 'overdue';
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return 'today';
  if (d.getTime() - now.getTime() < 7 * 86400000) return 'soon';
  return 'later';
}
