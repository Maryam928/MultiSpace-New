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
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Short date in the user's locale, e.g. "Nov 24". */
export function formatShortDate(date) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(date));
}

/** Relative time, e.g. "in 2 days", "3 hours ago". */
export function formatRelative(date, now = new Date()) {
  const diffMs = new Date(date).getTime() - now.getTime();
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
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
