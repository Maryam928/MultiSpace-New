import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, MailCheck, Send } from 'lucide-react';
import AuthLayout from '../features/auth/components/AuthLayout';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import { Field, Input } from '../components/ui/FormControls';
import { useAuth } from '../contexts/AuthContext';
import { friendlyAuthError } from '../lib/authErrors';
import { validateEmail } from '../lib/validation';
import { useT } from '../contexts/LanguageContext';

export default function ForgotPasswordPage() {
  const { t } = useT();
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const problem = validateEmail(email);
    setError(problem);
    setFormError('');
    if (problem) {
      document.getElementById('forgot-email')?.focus();
      return;
    }

    setSubmitting(true);
    const { error: requestError } = await requestPasswordReset(email);
    setSubmitting(false);
    if (requestError) {
      setFormError(friendlyAuthError(requestError));
      return;
    }
    // Supabase answers the same way whether or not the e-mail has an account,
    // and so do we, so this form can't be used to discover who is registered.
    setSentTo(email.trim());
  }

  const backToLogin = (
    <Link to="/login" className="inline-flex items-center gap-1.5 font-semibold text-brand-600 hover:underline dark:text-brand-300">
      <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" /> Back to login
    </Link>
  );

  if (sentTo) {
    return (
      <AuthLayout
        icon={MailCheck}
        title={t('ui.check_your_email')}
        subtitle={`If an account exists for ${sentTo}, we’ve sent a link to reset the password.`}
        footer={backToLogin}
      >
        <Alert tone="info">
          {t('ui.the_link_works_for_a_limited_time_and_must_be_op')}
          spam folder, or{' '}
          <button type="button" onClick={() => setSentTo('')} className="font-semibold underline">
            try again
          </button>
          .
        </Alert>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      icon={KeyRound}
      title={t('ui.forgot_your_password')}
      subtitle={t('ui.enter_your_email_and_well_send_you_a_link_to_cho')}
      footer={backToLogin}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        <Field label={t('ui.email')} htmlFor="forgot-email" error={error}>
          <Input
            id="forgot-email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError('');
            }}
            disabled={submitting}
          />
        </Field>
        <Button type="submit" size="lg" icon={Send} loading={submitting} className="w-full">
          {submitting ? 'Sending…' : 'Send reset link'}
        </Button>
      </form>
    </AuthLayout>
  );
}
