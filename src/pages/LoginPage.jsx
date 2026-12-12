import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import AuthLayout from '../features/auth/components/AuthLayout';
import ResendConfirmation from '../features/auth/components/ResendConfirmation';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import { Field, Input, PasswordInput } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { useT } from '../contexts/LanguageContext';
import { friendlyAuthError } from '../lib/authErrors';
import { validateEmail, validateLoginPassword } from '../lib/validation';

export default function LoginPage() {
  const { signIn } = useAuth();
  const { t, lang } = useT();
  const location = useLocation();
  const notice = location.state?.notice === 'Your email is confirmed. Log in to continue.'
    ? t('auth.notice.emailConfirmed')
    : location.state?.notice;

  const [values, setValues] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState({ message: '', code: '' });
  const [submitting, setSubmitting] = useState(false);

  const set = (field) => (e) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field]) setErrors((er) => ({ ...er, [field]: '' }));
  };

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const emailProblem = validateEmail(values.email);
    const next = {
      email: emailProblem
        ? t(emailProblem === 'Enter your email address.' ? 'auth.validation.emailRequired' : 'auth.validation.emailInvalid')
        : '',
      password: validateLoginPassword(values.password) ? t('auth.validation.passwordRequired') : '',
    };
    setErrors(next);
    setFormError({ message: '', code: '' });
    const firstInvalid = ['email', 'password'].find((f) => next[f]);
    if (firstInvalid) {
      document.getElementById(`login-${firstInvalid}`)?.focus();
      return;
    }

    setSubmitting(true);
    const { error } = await signIn({ email: values.email, password: values.password });
    setSubmitting(false);
    // On success nothing else is needed: the session changes and <PublicOnlyRoute>
    // sends the user to where they were going (or the Dashboard).
    if (error) setFormError({ message: friendlyAuthError(error, lang), code: error.code || '' });
  }

  return (
    <AuthLayout
      icon={LogIn}
      title={t('auth.welcomeBack')}
      subtitle={t('auth.welcomeBack.sub')}
      footer={
        <>
          {t('auth.noAccount')}{' '}
          <Link to="/register" className="font-semibold text-brand-600 hover:underline dark:text-brand-300">
            {t('auth.createAccount')}
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {notice && <Alert tone="info">{notice}</Alert>}
        {formError.message && (
          <div className="space-y-3">
            <Alert tone="error">{formError.message}</Alert>
            {formError.code === 'email_not_confirmed' && <ResendConfirmation email={values.email} />}
          </div>
        )}

        <Field label={t('auth.email')} htmlFor="login-email" error={errors.email}>
          <Input
            id="login-email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            dir="ltr"
            placeholder={t('auth.email.placeholder')}
            value={values.email}
            onChange={set('email')}
            disabled={submitting}
          />
        </Field>

        <Field label={t('auth.password')} htmlFor="login-password" error={errors.password}>
          <PasswordInput
            id="login-password"
            name="password"
            autoComplete="current-password"
            placeholder={t('auth.password.placeholder')}
            showPasswordLabel={lang === 'ar' ? 'إظهار كلمة المرور' : 'Show password'}
            hidePasswordLabel={lang === 'ar' ? 'إخفاء كلمة المرور' : 'Hide password'}
            value={values.password}
            onChange={set('password')}
            disabled={submitting}
          />
        </Field>

        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-semibold text-brand-600 hover:underline dark:text-brand-300">
            {t('auth.forgotPassword')}
          </Link>
        </div>

        <Button type="submit" size="lg" icon={LogIn} loading={submitting} className="w-full">
          {submitting ? t('auth.loggingIn') : t('auth.login')}
        </Button>
      </form>
    </AuthLayout>
  );
}
