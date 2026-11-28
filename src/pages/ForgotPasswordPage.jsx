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

export default function ForgotPasswordPage() {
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
        title="Check your email"
        subtitle={`If an account exists for ${sentTo}, we’ve sent a link to reset the password.`}
        footer={backToLogin}
      >
        <Alert tone="info">
          The link works for a limited time and must be opened in this same browser. Nothing arrived after a few minutes? Check your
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
      title="Forgot your password?"
      subtitle="Enter your email and we’ll send you a link to choose a new one."
      footer={backToLogin}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        <Field label="Email" htmlFor="forgot-email" error={error}>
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
