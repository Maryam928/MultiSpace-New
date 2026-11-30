/**
 * Turns Supabase auth errors into short, friendly messages.
 * Codes come from @supabase/auth-js (`error.code`). Anything we don't recognise
 * gets a generic message — raw server text is never shown to the user.
 */

const MESSAGES = {
  invalid_credentials: 'Incorrect email or password. Please try again.',
  email_not_confirmed: 'Please confirm your email first. Check your inbox for the confirmation link.',
  user_already_exists: 'An account with this email already exists. Try logging in instead.',
  email_exists: 'An account with this email already exists. Try logging in instead.',
  weak_password: 'That password is too easy to guess. Try a longer one with letters and numbers.',
  same_password: 'Your new password must be different from your current one.',
  signup_disabled: 'Sign-ups are turned off right now. Please contact the site owner.',
  email_address_invalid: "That email address can't be used. Please check it and try again.",
  email_address_not_authorized: "We can't send email to that address right now. Please use a different one.",
  over_request_rate_limit: 'Too many attempts. Please wait a minute and try again.',
  over_email_send_rate_limit: "We've reached the email limit for now. Please try again later — it resets within an hour.",
  user_banned: 'This account has been suspended. Please contact support.',
  captcha_failed: 'Verification failed. Please try again.',
  otp_expired: 'That link has expired. Please request a new one.',
  flow_state_expired: 'That link has expired. Please request a new one.',
  flow_state_not_found: 'That link is no longer valid. Please request a new one.',
  bad_code_verifier: 'That link must be opened in the same browser where you asked for it. Please request a new one.',
  session_expired: 'Your session has expired. Please log in again.',
  session_not_found: 'Your session has expired. Please log in again.',
  refresh_token_not_found: 'Your session has expired. Please log in again.',
  reauthentication_needed: 'For your security, please log in again before changing your password.',
};

const NETWORK_MESSAGE = "We couldn't reach the server. Check your internet connection and try again.";
const GENERIC_MESSAGE = 'Something went wrong. Please try again in a moment.';

export function friendlyAuthError(error) {
  if (!error) return '';
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];

  const name = error.name || '';
  const status = error.status;
  const text = String(error.message || '').toLowerCase();

  if (name === 'AuthRetryableFetchError' || status === 0 || text.includes('failed to fetch') || text.includes('networkerror') || text.includes('load failed')) {
    return NETWORK_MESSAGE;
  }
  if (name === 'AuthPKCECodeVerifierMissingError') return MESSAGES.bad_code_verifier;
  if (name === 'AuthWeakPasswordError') return MESSAGES.weak_password;
  if (name === 'AuthSessionMissingError') return MESSAGES.session_expired;
  if (status === 429) return MESSAGES.over_request_rate_limit;
  if (status >= 500) return 'Our servers are having a problem. Please try again in a moment.';
  return GENERIC_MESSAGE;
}

/** Error info Supabase puts in the URL when an e-mail link is invalid or expired. */
export function readLinkError(location = window.location) {
  const params = new URLSearchParams(location.search);
  const hash = new URLSearchParams((location.hash || '').replace(/^#/, ''));
  const get = (k) => params.get(k) || hash.get(k);
  const code = get('error_code');
  const description = get('error_description');
  if (!code && !get('error')) return null;
  return {
    code: code || get('error'),
    message: MESSAGES[code] || (description ? 'That link is invalid or has expired. Please request a new one.' : GENERIC_MESSAGE),
  };
}
