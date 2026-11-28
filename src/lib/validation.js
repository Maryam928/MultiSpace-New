/**
 * Friendly, client-side form validation. Each function returns an error message
 * string, or '' when the value is fine.
 *
 * This is for user experience only. The real rules are enforced by Supabase
 * (Authentication → Policies) and by database constraints.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const PASSWORD_MIN_LENGTH = 8;
export const DISPLAY_NAME_MAX = 80;

export function validateEmail(value) {
  const v = (value || '').trim();
  if (!v) return 'Enter your email address.';
  if (v.length > 254 || !EMAIL_RE.test(v)) return "That doesn't look like a valid email address.";
  return '';
}

/** Used on the login form: only checks that something was typed. */
export function validateLoginPassword(value) {
  return value ? '' : 'Enter your password.';
}

/** The individual rules, so the sign-up form can show a live checklist. */
export function passwordRules(value) {
  const v = value || '';
  return [
    { id: 'length', label: `At least ${PASSWORD_MIN_LENGTH} characters`, ok: v.length >= PASSWORD_MIN_LENGTH },
    { id: 'letter', label: 'A letter', ok: /[A-Za-z\u00C0-\u024F\u0600-\u06FF]/.test(v) },
    { id: 'number', label: 'A number', ok: /\d/.test(v) },
  ];
}

export function validateNewPassword(value) {
  if (!value) return 'Choose a password.';
  const failing = passwordRules(value).filter((r) => !r.ok);
  if (failing.length === 0) return '';
  if (value.length < PASSWORD_MIN_LENGTH) return `Your password needs at least ${PASSWORD_MIN_LENGTH} characters.`;
  return `Your password also needs ${failing.map((r) => r.label.replace(/^An? /, 'a ').toLowerCase()).join(' and ')}.`;
}

export function validatePasswordConfirm(password, confirm) {
  if (!confirm) return 'Type your password again to confirm it.';
  if (password !== confirm) return "The passwords don't match.";
  return '';
}

export function validateDisplayName(value) {
  const v = (value || '').trim();
  if (!v) return 'Enter the name you want to be called.';
  if (v.length > DISPLAY_NAME_MAX) return `Keep your name under ${DISPLAY_NAME_MAX} characters.`;
  return '';
}
