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

const ARABIC_MESSAGES = {
  invalid_credentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة. حاول مرة أخرى.',
  email_not_confirmed: 'أكد بريدك الإلكتروني أولاً. تحقّق من رسالة التأكيد في بريدك.',
  user_already_exists: 'يوجد حساب بهذا البريد بالفعل. جرّب تسجيل الدخول.',
  email_exists: 'يوجد حساب بهذا البريد بالفعل. جرّب تسجيل الدخول.',
  weak_password: 'كلمة المرور سهلة التخمين. اختر كلمة أطول تجمع بين الحروف والأرقام.',
  same_password: 'يجب أن تختلف كلمة المرور الجديدة عن الحالية.',
  signup_disabled: 'إنشاء الحسابات متوقف حالياً. تواصل مع مسؤول الموقع.',
  email_address_invalid: 'تعذّر استخدام هذا البريد. راجعه وحاول مرة أخرى.',
  email_address_not_authorized: 'لا يمكن إرسال بريد إلى هذا العنوان حالياً. استخدم عنواناً آخر.',
  over_request_rate_limit: 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.',
  over_email_send_rate_limit: 'وصلنا إلى حد إرسال الرسائل حالياً. حاول لاحقاً.',
  user_banned: 'تم إيقاف هذا الحساب. تواصل مع الدعم.',
  captcha_failed: 'تعذّر التحقق. حاول مرة أخرى.',
  otp_expired: 'انتهت صلاحية الرابط. اطلب رابطاً جديداً.',
  flow_state_expired: 'انتهت صلاحية الرابط. اطلب رابطاً جديداً.',
  flow_state_not_found: 'الرابط لم يعد صالحاً. اطلب رابطاً جديداً.',
  bad_code_verifier: 'افتح الرابط من المتصفح نفسه الذي طلبت منه إعادة التعيين.',
  session_expired: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
  session_not_found: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
  refresh_token_not_found: 'انتهت جلستك. سجّل الدخول مرة أخرى.',
  reauthentication_needed: 'لأمانك، سجّل الدخول مرة أخرى قبل تغيير كلمة المرور.',
};

const NETWORK_MESSAGE = "We couldn't reach the server. Check your internet connection and try again.";
const NETWORK_MESSAGE_AR = 'تعذّر الاتصال بالخادم. تحقّق من اتصال الإنترنت وحاول مرة أخرى.';
const GENERIC_MESSAGE = 'Something went wrong. Please try again in a moment.';
const GENERIC_MESSAGE_AR = 'حدث خطأ ما. حاول مرة أخرى بعد قليل.';

export function friendlyAuthError(error, lang = 'en') {
  if (!error) return '';
  const messages = lang === 'ar' ? ARABIC_MESSAGES : MESSAGES;
  if (error.code && messages[error.code]) return messages[error.code];

  const name = error.name || '';
  const status = error.status;
  const text = String(error.message || '').toLowerCase();

  if (name === 'AuthRetryableFetchError' || status === 0 || text.includes('failed to fetch') || text.includes('networkerror') || text.includes('load failed')) {
    return lang === 'ar' ? NETWORK_MESSAGE_AR : NETWORK_MESSAGE;
  }
  if (name === 'AuthPKCECodeVerifierMissingError') return messages.bad_code_verifier;
  if (name === 'AuthWeakPasswordError') return messages.weak_password;
  if (name === 'AuthSessionMissingError') return messages.session_expired;
  if (status === 429) return messages.over_request_rate_limit;
  if (status >= 500) return lang === 'ar' ? 'تواجه خوادمنا مشكلة. حاول مرة أخرى بعد قليل.' : 'Our servers are having a problem. Please try again in a moment.';
  return lang === 'ar' ? GENERIC_MESSAGE_AR : GENERIC_MESSAGE;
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
