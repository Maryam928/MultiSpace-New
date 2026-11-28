import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MailCheck, TriangleAlert } from 'lucide-react';
import AuthLayout from '../features/auth/components/AuthLayout';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import Spinner from '../components/ui/Spinner';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { friendlyAuthError, readLinkError } from '../lib/authErrors';

/**
 * Landing page for the "confirm your email" link: /auth/callback?code=…
 * Trades the one-time code for a session, then opens the Dashboard.
 */
export default function AuthCallbackPage() {
  const { loading, session, exchangeCode } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [link] = useState(() => ({
    code: new URLSearchParams(window.location.search).get('code'),
    error: readLinkError(),
  }));
  const [problem, setProblem] = useState(link.error?.message || '');

  // A link with a code in it: sign the person in.
  useEffect(() => {
    if (!link.code || link.error) return undefined;
    let cancelled = false;
    exchangeCode(link.code).then(({ data, error }) => {
      if (cancelled) return;
      if (!error && data?.session) {
        toast({ type: 'success', title: 'Email confirmed', description: 'Welcome to MultiSpace!' });
        navigate('/app', { replace: true });
      } else if (error?.name === 'AuthPKCECodeVerifierMissingError') {
        // The link was opened in a different browser than the one used to sign up.
        // Supabase has already confirmed the address, so just ask them to log in.
        navigate('/login', { replace: true, state: { notice: 'Your email is confirmed. Log in to continue.' } });
      } else {
        setProblem(friendlyAuthError(error) || 'That link is no longer valid.');
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Opened without a link at all: send the person somewhere sensible.
  useEffect(() => {
    if (link.code || link.error || loading) return;
    navigate(session ? '/app' : '/login', { replace: true });
  }, [link, loading, session, navigate]);

  if (problem) {
    return (
      <AuthLayout icon={TriangleAlert} title="This link doesn’t work">
        <div className="space-y-4">
          <Alert tone="error">{problem}</Alert>
          <Button className="w-full" onClick={() => navigate('/login', { replace: true })}>
            Go to login
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout icon={MailCheck} title="Confirming your email…">
      <div role="status" className="flex items-center gap-2 text-sm text-ink-500 dark:text-ink-400">
        <Spinner className="text-brand-500" /> Hang tight, this only takes a moment.
      </div>
    </AuthLayout>
  );
}
