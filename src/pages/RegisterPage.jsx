import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MailCheck, UserPlus } from 'lucide-react';
import AuthLayout from '../features/auth/components/AuthLayout';
import PasswordRules from '../features/auth/components/PasswordRules';
import ResendConfirmation from '../features/auth/components/ResendConfirmation';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import { Field, Input, PasswordInput } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { useT } from '../contexts/LanguageContext';
import { friendlyAuthError } from '../lib/authErrors';
import {
  DISPLAY_NAME_MAX,
  validateDisplayName,
  validateEmail,
  validateNewPassword,
  validatePasswordConfirm,
} from '../lib/validation';

const FIELDS = ['displayName', 'email', 'password', 'confirm'];

export default function RegisterPage() {
  const { signUp } = useAuth();
  const { t, lang } = useT();
  const [values, setValues] = useState({ displayName: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState(''); // set when we're waiting for the person to confirm their email

  const set = (field) => (e) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field]) setErrors((er) => ({ ...er, [field]: '' }));
  };

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const raw = {
      displayName: validateDisplayName(values.displayName),
      email: validateEmail(values.email),
      password: validateNewPassword(values.password),
      confirm: validatePasswordConfirm(values.password, values.confirm),
    };
    const next = Object.fromEntries(Object.entries(raw).map(([field, message]) => [field, localizeValidation(message, lang)]));
    setErrors(next);
    setFormError('');
    const firstInvalid = FIELDS.find((f) => next[f]);
    if (firstInvalid) {
      document.getElementById(`register-${firstInvalid}`)?.focus();
      return;
    }

    setSubmitting(true);
    const { data, error } = await signUp({
      email: values.email,
      password: values.password,
      displayName: values.displayName,
    });
    setSubmitting(false);

    if (error) {
      setFormError(friendlyAuthError(error, lang));
      return;
    }
    // If e-mail confirmation is OFF in Supabase we already have a session and
    // <PublicOnlyRoute> redirects to the Dashboard. If it's ON there is no session
    // yet, so ask the person to check their inbox. (Supabase deliberately answers
    // the same way for an e-mail that already has an account, to avoid revealing
    // who is registered, so we show the same message in that case too.)
    if (!data?.session) setSentTo(values.email.trim());
  }

  if (sentTo) {
    return (
      <AuthLayout
        icon={MailCheck}
        title={t('auth.register.confirmationTitle')}
        subtitle={t('auth.register.confirmationBody', { email: sentTo })}
        footer={
          <Link to="/login" className="font-semibold text-brand-600 hover:underline dark:text-brand-300">
            {t('auth.register.backLogin')}
          </Link>
        }
      >
        <div className="space-y-4">
          <Alert tone="info">
            {t('auth.register.confirmationHint')}
          </Alert>
          <ResendConfirmation email={sentTo} />
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t('auth.register.title')}
      subtitle={t('auth.register.subtitle')}
      footer={
        <>
          {t('auth.register.haveAccount')}{' '}
          <Link to="/login" className="font-semibold text-brand-600 hover:underline dark:text-brand-300">
            {t('auth.login')}
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}

        <Field label={t('auth.register.name')} htmlFor="register-displayName" error={errors.displayName}>
          <Input
            id="register-displayName"
            name="name"
            autoComplete="name"
            placeholder={t('auth.register.namePlaceholder')}
            maxLength={DISPLAY_NAME_MAX}
            value={values.displayName}
            onChange={set('displayName')}
            disabled={submitting}
          />
        </Field>

        <Field label={t('auth.email')} htmlFor="register-email" error={errors.email}>
          <Input
            id="register-email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            placeholder={t('auth.email.placeholder')}
            value={values.email}
            onChange={set('email')}
            disabled={submitting}
          />
        </Field>

        <div>
          <Field label={t('auth.password')} htmlFor="register-password" error={errors.password}>
            <PasswordInput
              id="register-password"
              name="new-password"
              autoComplete="new-password"
              placeholder={t('auth.register.passwordPlaceholder')}
              showPasswordLabel={lang === 'ar' ? 'إظهار كلمة المرور' : 'Show password'}
              hidePasswordLabel={lang === 'ar' ? 'إخفاء كلمة المرور' : 'Hide password'}
              value={values.password}
              onChange={set('password')}
              disabled={submitting}
            />
          </Field>
          <PasswordRules password={values.password} />
        </div>

        <Field label={t('auth.confirmPassword')} htmlFor="register-confirm" error={errors.confirm}>
          <PasswordInput
            id="register-confirm"
            name="confirm-password"
            autoComplete="new-password"
            placeholder={t('auth.register.confirmPlaceholder')}
            showPasswordLabel={lang === 'ar' ? 'إظهار كلمة المرور' : 'Show password'}
            hidePasswordLabel={lang === 'ar' ? 'إخفاء كلمة المرور' : 'Hide password'}
            value={values.confirm}
            onChange={set('confirm')}
            disabled={submitting}
          />
        </Field>

        <Button type="submit" size="lg" icon={UserPlus} loading={submitting} className="w-full">
          {submitting ? t('auth.register.submitting') : t('auth.register.submit')}
        </Button>
      </form>
    </AuthLayout>
  );
}

function localizeValidation(message, lang) {
  if (!message || lang !== 'ar') return message;
  if (message === 'Enter the name you want to be called.') return 'مطلوب الاسم المفضّل للمناداة.';
  if (message.startsWith('Keep your name under ')) return `يجب ألا يتجاوز الاسم ${DISPLAY_NAME_MAX} حرفًا.`;
  if (message === 'Enter your email address.') return 'مطلوب البريد الإلكتروني.';
  if (message.startsWith("That doesn't look like a valid email address")) return 'يُرجى التحقق من صحة البريد الإلكتروني.';
  if (message === 'Choose a password.') return 'مطلوب كلمة مرور.';
  if (message.startsWith('Your password needs at least')) return 'يجب أن تتكوّن كلمة المرور من ٨ أحرف على الأقل.';
  if (message.startsWith('Your password also needs')) return 'استوفِ متطلبات كلمة المرور الموضحة أسفل الحقل.';
  if (message === 'Type your password again to confirm it.') return 'مطلوب إعادة كتابة كلمة المرور للتأكيد.';
  if (message === "The passwords don't match.") return 'كلمتا المرور غير متطابقتين.';
  return message;
}
