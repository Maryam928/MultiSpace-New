/** Helpers for saving a task safely (see save_task in 20261231250000_safe_saving_and_access_fixes.sql). */

const TIME_FIELDS = new Set(['deadline', 'arrival_at']);
const BASE_FIELDS = ['title', 'description', 'status', 'priority', 'estimated_minutes', 'deadline', 'arrival_at'];

function sameValue(field, a, b) {
  if (TIME_FIELDS.has(field)) {
    if (!a || !b) return !a && !b;
    return new Date(a).getTime() === new Date(b).getTime();
  }
  if (a === null || a === undefined || a === '') return b === null || b === undefined || b === '';
  return String(a) === String(b);
}

/** The values the person saw when the form opened, with the database's own names. */
export function taskBase(task) {
  if (!task) return null;
  const base = {};
  BASE_FIELDS.forEach((field) => { if (task[field] !== undefined) base[field] = task[field]; });
  return base;
}

/** Only what the person really changed, so somebody else's newer values are not sent back. */
export function changedFields(fields, base) {
  if (!base) return { ...fields };
  return Object.fromEntries(
    Object.entries(fields).filter(([field, value]) => !(field in base) || !sameValue(field, value, base[field])),
  );
}

/** Applies one live task change ({ id, task, deleted }) to a list already on the screen. */
export function applyTaskChange(list, { id, task, deleted }, belongs = () => true) {
  const key = String(task?.id ?? id);
  const index = list.findIndex((row) => String(row.id) === key);
  if (deleted || !task || !belongs(task)) return index === -1 ? list : list.filter((_, i) => i !== index);
  if (index === -1) return [task, ...list];
  return list.map((row, i) => (i === index ? { ...row, ...task } : row));
}

/** A random id made by the form, so sending the same form twice makes one task. */
export function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
