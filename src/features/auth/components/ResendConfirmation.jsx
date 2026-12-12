import { useState } from 'react';
import { Mail } from 'lucide-react';
import Alert from '../../../components/ui/Alert';
import Button from '../../../components/ui/Button';
import { useAuth } from '../../../contexts/AuthContext';
import { friendlyAuthError } from '../../../lib/authErrors';
import { useT } from '../../../contexts/LanguageContext';

/** "Send the confirmation e-mail again" button with its own loading / result messages. */
export default function ResendConfirmation({ email }) {
  const { resendConfirmation } = useAuth();
  const { t, lang } = useT();
  const [state, setState] = useState({ status: 'idle', message: '' });

  async function resend() {
    setState({ status: 'sending', message: '' });
    const { error } = await resendConfirmation(email);
    setState(error ? { status: 'error', message: friendlyAuthError(error, lang) } : { status: 'sent', message: '' });
  }

  return (
    <div className="space-y-3">
      {state.status === 'sent' && <Alert tone="success">{t('auth.resend.sent')}</Alert>}
      {state.status === 'error' && <Alert tone="error">{state.message}</Alert>}
      <Button variant="secondary" size="sm" icon={Mail} loading={state.status === 'sending'} onClick={resend}>
        {t('auth.resend.button')}
      </Button>
    </div>
  );
}
