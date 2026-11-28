import { useState } from 'react';
import { Mail } from 'lucide-react';
import Alert from '../../../components/ui/Alert';
import Button from '../../../components/ui/Button';
import { useAuth } from '../../../contexts/AuthContext';
import { friendlyAuthError } from '../../../lib/authErrors';

/** "Send the confirmation e-mail again" button with its own loading / result messages. */
export default function ResendConfirmation({ email }) {
  const { resendConfirmation } = useAuth();
  const [state, setState] = useState({ status: 'idle', message: '' });

  async function resend() {
    setState({ status: 'sending', message: '' });
    const { error } = await resendConfirmation(email);
    setState(error ? { status: 'error', message: friendlyAuthError(error) } : { status: 'sent', message: '' });
  }

  return (
    <div className="space-y-3">
      {state.status === 'sent' && <Alert tone="success">We’ve sent a new confirmation email. It can take a minute to arrive.</Alert>}
      {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}
      <Button variant="secondary" size="sm" icon={Mail} loading={state.status === 'sending'} onClick={resend}>
        Resend confirmation email
      </Button>
    </div>
  );
}
