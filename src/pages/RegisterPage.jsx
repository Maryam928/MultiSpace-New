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

    const next = {
      displayName: validateDisplayName(values.displayName),
      email: validateEmail(values.email),
      password: validateNewPassword(values.password),
      confirm: validatePasswordConfirm(values.password, values.confirm),
    };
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
      setFormError(friendlyAuthError(error));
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
        title="Check your email"
        subtitle={`We sent a confirmation link to ${sentTo}. Click it to activate your account.`}
        footer={
          <Link to="/login" className="font-semibold text-brand-600 hover:underline dark:text-brand-300">
            Back to login
          </Link>
        }
      >
        <div className="space-y-4">
          <Alert tone="info">
            Can’t find it? Look in your spam folder. If you already have an account with this email, try logging in or resetting your
            password instead.
          </Alert>
          <ResendConfirmation email={sentTo} />
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="It takes less than a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-brand-600 hover:underline dark:text-brand-300">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}

        <Field label="Your name" htmlFor="register-displayName" error={errors.displayName}>
          <Input
            id="register-displayName"
            name="name"
            autoComplete="name"
            placeholder="How should we call you?"
            maxLength={DISPLAY_NAME_MAX + 20}
            value={values.displayName}
            onChange={set('displayName')}
            disabled={submitting}
          />
        </Field>

        <Field label="Email" htmlFor="register-email" error={errors.email}>
          <Input
            id="register-email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            value={values.email}
            onChange={set('email')}
            disabled={submitting}
          />
        </Field>

        <div>
          <Field label="Password" htmlFor="register-password" error={errors.password}>
            <PasswordInput
              id="register-password"
              name="new-password"
              autoComplete="new-password"
              placeholder="Choose a password"
              value={values.password}
              onChange={set('password')}
              disabled={submitting}
            />
          </Field>
          <PasswordRules password={values.password} />
        </div>

        <Field label="Confirm password" htmlFor="register-confirm" error={errors.confirm}>
          <PasswordInput
            id="register-confirm"
            name="confirm-password"
            autoComplete="new-password"
            placeholder="Type it again"
            value={values.confirm}
            onChange={set('confirm')}
            disabled={submitting}
          />
        </Field>

        <Button type="submit" size="lg" icon={UserPlus} loading={submitting} className="w-full">
          {submitting ? 'Creating your account…' : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  );
}
