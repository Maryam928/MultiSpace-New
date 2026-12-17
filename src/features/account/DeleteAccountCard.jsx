import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, UserX } from 'lucide-react';
import Card, { CardHeader } from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { Field, Input } from '../../components/ui/FormControls';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useT } from '../../contexts/LanguageContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { deleteMyAccount } from '../../services/account.service';

/**
 * Settings › Privacy & data › Delete account.
 * Permanent: the person types their e-mail address to confirm.
 */
export default function DeleteAccountCard() {
  const { user } = useAuth();
  const { workspaces } = useWorkspaces();
  const { toast } = useToast();
  const { lang } = useT();
  const navigate = useNavigate();
  const ar = lang === 'ar';
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const email = user?.email || '';
  const owned = workspaces.filter((w) => w.my_role === 'owner');
  const matches = typed.trim().toLowerCase() === email.toLowerCase() && email.length > 0;

  const close = () => { if (busy) return; setOpen(false); setTyped(''); setError(''); };

  async function handleDelete() {
    if (!matches || busy) return;
    setBusy(true); setError('');
    const { error: err, filesLeft } = await deleteMyAccount({ userId: user.id, ownedSpaceIds: owned.map((w) => w.id), suspendedOwnedSpaceIds: owned.filter((w) => w.is_suspended).map((w) => w.id) });
    if (err) {
      setBusy(false);
      setError(err.message === 'ACCOUNT_DELETION_UNAVAILABLE'
        ? (ar ? 'مسح الحساب مش متاح على السيرفر لسه. مفيش أي حاجة اتمسحت.' : 'Account deletion is not available on the server yet. Nothing was deleted.')
        : (ar ? `الحساب ماتمسحش: ${err.message}` : `The account was not deleted: ${err.message}`));
      return;
    }
    try { Object.keys(localStorage).filter((k) => k.startsWith('ms-') && k !== 'ms-lang' && k !== 'ms-theme').forEach((k) => localStorage.removeItem(k)); } catch { /* storage unavailable */ }
    try { localStorage.setItem('ms-welcome-seen', '1'); } catch { /* storage unavailable */ }
    toast({
      type: 'success',
      title: ar ? 'الحساب اتمسح' : 'Your account was deleted',
      description: filesLeft
        ? (ar ? `كل البيانات اتمسحت، ما عدا ${filesLeft} ملف ماتشالوش من التخزين.` : `All data was removed except ${filesLeft} stored file(s) that could not be deleted.`)
        : (ar ? 'كل البيانات والملفات اتمسحت نهائيًا.' : 'All of your data and files were permanently removed.'),
    });
    navigate('/welcome', { replace: true });
  }

  const points = ar
    ? [
        `كل المساحات اللي الحساب ده صاحبها (${owned.length})، بكل مهامها وملفاتها وملاحظاتها، وهتختفي كمان من عند أي حد كانت متشاركة معاه.`,
        'العضوية في مساحات الناس التانية، وأي محتوى اتضاف فيها من الحساب ده.',
        'الملفات، وخزنة الكود، والرحلات، وجلسات التركيز، والشات، وذاكرة MIA، والتطبيقات المتصلة.',
        'الحساب نفسه: مش هينفع تسجيل الدخول بيه تاني.',
      ]
    : [
        `Every Space you own (${owned.length}), with all its tasks, files and notes. They also disappear for anyone you shared them with.`,
        'Your membership in other people’s Spaces, and anything this account added there.',
        'Files, Code Vault, journeys, focus sessions, chat, MIA memory and connected apps.',
        'The account itself: you will not be able to sign in with it again.',
      ];

  return (
    <>
      <Card className="border-rose-200 dark:border-rose-500/30">
        <CardHeader
          title={ar ? 'مسح الحساب' : 'Delete account'}
          subtitle={ar ? 'مسح الحساب وكل بياناته نهائيًا. مفيش رجوع بعد كده.' : 'Permanently delete your account and everything in it. This cannot be undone.'}
        />
        <Button variant="danger" icon={UserX} className="w-full" onClick={() => setOpen(true)}>
          {ar ? 'مسح الحساب نهائيًا' : 'Delete my account'}
        </Button>
      </Card>

      <Modal
        open={open}
        onClose={close}
        title={ar ? 'مسح الحساب نهائيًا؟' : 'Delete your account permanently?'}
        size="sm"
        footer={(
          <>
            <Button variant="ghost" onClick={close} disabled={busy}>{ar ? 'إلغاء' : 'Cancel'}</Button>
            <Button variant="danger" icon={UserX} loading={busy} disabled={!matches} onClick={handleDelete}>
              {busy ? (ar ? 'جاري المسح…' : 'Deleting…') : (ar ? 'مسح الحساب' : 'Delete account')}
            </Button>
          </>
        )}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-500" />
            <div>
              <p className="font-semibold">{ar ? 'اللي هيتمسح:' : 'This deletes:'}</p>
              <ul className="mt-1.5 list-disc space-y-1 ps-4">
                {points.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </div>
          </div>
          <p className="text-sm text-ink-600 dark:text-ink-300">
            {ar ? 'الأفضل تنزيل تقرير بالبيانات الأول من زرار "تنزيل تقرير البيانات" اللي فوق.' : 'You may want to download a report of your data first (button above).'}
          </p>
          <Field label={ar ? `للتأكيد، مطلوب كتابة البريد الإلكتروني: ${email}` : `To confirm, type your e-mail: ${email}`} htmlFor="delete-account-email">
            <Input
              id="delete-account-email"
              type="email"
              dir="ltr"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={busy}
              placeholder={email}
            />
          </Field>
          {error && <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">{error}</p>}
        </div>
      </Modal>
    </>
  );
}
