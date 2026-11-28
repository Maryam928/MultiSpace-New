/**
 * Joins class names and skips empty values.
 * Example: cn('p-2', isActive && 'bg-brand-500') → 'p-2 bg-brand-500'
 */
export function cn(...classes) {
  return classes.filter(Boolean).join(' ');
}
