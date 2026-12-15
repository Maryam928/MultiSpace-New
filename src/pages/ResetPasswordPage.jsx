import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react';
import AuthLayout from '../features/auth/components/AuthLayout';
import PasswordRules from '../features/auth/components/PasswordRules';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import Spinner from '../components/ui/Spinner';
import { PasswordInput, Field } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { friendlyAuthError, readLinkError } from '../lib/authErrors';
import { validateNewPassword, validatePasswordConfirm } from '../lib/validation';
import { useT } from '../contexts/LanguageContext';

/**
 * Opened from the "reset your password" e-mail: /reset-password?code=…
 * 1. Trade the one-time code for a (recovery) session.
 * 2. Let the person choose a new password with `updateUser`.
 * Also works for a signed-in person who navigates here directly (no code needed).
 */
export default function ResetPasswordPage() {
  const { t } = useT();
  const { loading, session, exchangeCode, updatePassword } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();

  // Read the link once, on first render.
  const [link] = useState(() => ({
    code: new URLSearchParams(window.location.search).get('code'),
    error: readLinkError(),
  }));
  const [exchange, setExchange] = useState(link.code && !link.error ? { status: 'pending' } : null);

  const [values, setValues] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!link.code || link.error) return undefined;
    let cancelled = false;
    exchangeCode(link.code).then(({ data, error }) => {
      if (cancelled) return;
      navigate(location.pathname, { replace: true }); // remove the one-time code from the address bar
      setExchange(
        error || !data?.session
          ? { status: 'error', message: friendlyAuthError(error) || 'That reset link is no longer valid. Please request a new one.' }
          : { status: 'ok' },
      );
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  let phase;
  if (link.error) phase = 'invalid';
  else if (link.code) phase = exchange.status === 'pending' ? 'checking' : exchange.status === 'ok' ? 'ready' : 'invalid';
  else phase = loading ? 'checking' : session ? 'ready' : 'invalid';

  const set = (field) => (e) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field]) setErrors((er) => ({ ...er, [field]: '' }));
  };

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const next = {
      password: validateNewPassword(values.password),
      confirm: validatePasswordConfirm(values.password, values.confirm),
    };
    setErrors(next);
    setFormError('');
    const firstInvalid = ['password', 'confirm'].find((f) => next[f]);
    if (firstInvalid) {
      document.getElementById(`reset-${firstInvalid}`)?.focus();
      return;
    }

    setSubmitting(true);
    const { error } = await updatePassword(values.password);
    setSubmitting(false);
    if (error) {
      setFormError(friendlyAuthError(error));
      return;
    }
    toast({ type: 'success', title: t('ui.password_updated'), description: t('ui.youre_signed_in_with_your_new_password') });
    navigate('/app', { replace: true });
  }

  if (phase === 'checking') {
    return (
      <AuthLayout icon={ShieldCheck} title={t('ui.checking_your_link')}>
        <div role="status" className="flex items-center gap-2 text-sm text-ink-500 dark:text-ink-400">
          <Spinner className="text-brand-500" /> One moment while we verify it.
        </div>
      </AuthLayout>
    );
  }

  if (phase === 'invalid') {
    const message = link.error?.message || exchange?.message || 'This reset link is missing, has expired or was already used.';
    return (
      <AuthLayout
        icon={TriangleAlert}
        title={t('ui.this_link_doesnt_work')}
        footer={
          <Link to="/login" className="font-semibold text-brand-600 hover:underline dark:text-brand-300">
            {t('ui.back_to_login')}
          </Link>
        }
      >
        <div className="space-y-4">
          <Alert tone="error">{message}</Alert>
          <Button icon={KeyRound} className="w-full" onClick={() => navigate('/forgot-password')}>
            {t('ui.request_a_new_reset_link')}
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout icon={KeyRound} title={t('ui.choose_a_new_password')} subtitle={t('ui.pick_something_you_dont_use_anywhere_else')}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        <div>
          <Field label={t('ui.new_password')} htmlFor="reset-password" error={errors.password}>
            <PasswordInput
              id="reset-password"
              name="new-password"
              autoComplete="new-password"
              placeholder={t('ui.choose_a_new_password')}
              value={values.password}
              onChange={set('password')}
              disabled={submitting}
            />
          </Field>
          <PasswordRules password={values.password} />
        </div>
        <Field label={t('ui.confirm_new_password')} htmlFor="reset-confirm" error={errors.confirm}>
          <PasswordInput
            id="reset-confirm"
            name="confirm-password"
            autoComplete="new-password"
            placeholder={t('ui.type_it_again')}
            value={values.confirm}
            onChange={set('confirm')}
            disabled={submitting}
          />
        </Field>
        <Button type="submit" size="lg" icon={ShieldCheck} loading={submitting} className="w-full">
          {submitting ? 'Saving…' : 'Update password'}
        </Button>
      </form>
    </AuthLayout>
  );
}
