import { useCallback, useEffect, useState } from 'react';
import { LogOut, Mail, UserMinus, X } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import Alert from '../../../components/ui/Alert';
import Spinner from '../../../components/ui/Spinner';
import { Field, Input } from '../../../components/ui/FormControls';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';
import {
  inviteToWorkspace,
  listSpacePeople,
  parseInviteEmails,
  removeSpaceMember,
  revokeInvite,
} from '../../../services/invites.service';

const STATUS_KEYS = {
  invited: 'invites.status.invited',
  invalid: 'invites.status.invalid',
  self: 'invites.status.self',
  already_member: 'invites.status.already_member',
  already_pending: 'invites.status.already_pending',
};

export default function SpacePeopleModal({ open, workspace, isOwner, onClose, onLeave }) {
  const { t } = useT();
  const { toast } = useToast();
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState('viewer'); // 'viewer' | 'editor'
  const [people, setPeople] = useState(null);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const load = useCallback(async () => {
    if (!workspace?.id) return;
    setLoading(true);
    setError(null);
    const { data, error: apiErr } = await listSpacePeople(workspace.id);
    setLoading(false);
    if (apiErr) {
      setPeople(null);
      setError(apiErr.message);
      return;
    }
    setPeople(data);
  }, [workspace?.id]);

  useEffect(() => {
    if (!open) {
      setEmails('');
      setResults([]);
      setConfirmLeave(false);
      setError(null);
      return;
    }
    load();
  }, [open, load]);

  async function sendInvites(event) {
    event.preventDefault();
    const list = parseInviteEmails(emails);
    if (list.length === 0) {
      setError(t('invites.emails.hint'));
      return;
    }
    setSending(true);
    setError(null);
    const { data, error: apiErr } = await inviteToWorkspace(workspace.id, list, role);
    setSending(false);
    if (apiErr) {
      setError(apiErr.message);
      return;
    }
    const rows = Array.isArray(data) ? data : [];
    setResults(rows);
    const sent = rows.filter((row) => row.status === 'invited').length;
    if (sent > 0) {
      setEmails('');
      toast({
        title: t('invites.send'),
        description: t('invites.status.invited'),
        type: 'success',
      });
      load();
    }
  }

  async function revoke(inviteId) {
    setBusyId(inviteId);
    const { error: apiErr } = await revokeInvite(inviteId);
    setBusyId(null);
    if (apiErr) {
      toast({ title: t('invites.revoke'), description: apiErr.message, type: 'error' });
      return;
    }
    load();
  }

  async function remove(userId) {
    setBusyId(userId);
    const { error: apiErr } = await removeSpaceMember(workspace.id, userId);
    setBusyId(null);
    if (apiErr) {
      toast({ title: t('invites.remove'), description: apiErr.message, type: 'error' });
      return;
    }
    load();
  }

  async function leave() {
    setBusyId('leave');
    const res = await onLeave(workspace.id);
    setBusyId(null);
    if (!res?.error) onClose();
  }

  const members = people?.members || [];
  const invites = people?.invites || [];
  const ownerName = people?.owner?.display_name || t('invites.owner');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('invites.title')}
      description={isOwner ? t('invites.description') : workspace?.name}
      size="lg"
    >
      {error && (
        <div className="mb-4">
          <Alert tone="error">{error}</Alert>
        </div>
      )}

      {isOwner && (
        <form onSubmit={sendInvites} className="mb-5 space-y-3">
          <Field label={t('invites.emails')} hint={t('invites.emails.hint')} htmlFor="space-invite-emails">
            <Input
              id="space-invite-emails"
              type="text"
              autoComplete="off"
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
              placeholder="ada@example.com, grace@example.com"
            />
          </Field>

          {/* Role selector: Viewer (Read-Only) vs Editor (Read/Write) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-ink-700 dark:text-ink-200">
              {t('invites.permission') || 'Permissions Role'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRole('viewer')}
                className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                  role === 'viewer'
                    ? 'border-brand-500 bg-brand-50/70 dark:border-brand-400 dark:bg-brand-500/10'
                    : 'border-ink-200 hover:border-ink-300 dark:border-ink-800 dark:hover:border-ink-700'
                }`}
              >
                <span className="text-xs font-bold text-ink-900 dark:text-white">
                  {t('invites.role.viewer') || 'Viewer (Read-Only)'}
                </span>
                <span className="text-[11px] text-ink-500 dark:text-ink-400">
                  {t('invites.role.viewer.desc') || 'Can view & download, cannot edit/delete'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setRole('editor')}
                className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                  role === 'editor'
                    ? 'border-brand-500 bg-brand-50/70 dark:border-brand-400 dark:bg-brand-500/10'
                    : 'border-ink-200 hover:border-ink-300 dark:border-ink-800 dark:hover:border-ink-700'
                }`}
              >
                <span className="text-xs font-bold text-ink-900 dark:text-white">
                  {t('invites.role.editor') || 'Editor (Read/Write)'}
                </span>
                <span className="text-[11px] text-ink-500 dark:text-ink-400">
                  {t('invites.role.editor.desc') || 'Full access to tasks, files, notes'}
                </span>
              </button>
            </div>
          </div>

          <Button type="submit" icon={Mail} loading={sending}>
            {t('invites.send')}
          </Button>
          {results.length > 0 && (
            <ul className="space-y-1 text-sm">
              {results.map((row) => (
                <li key={row.email} className="flex items-center justify-between gap-3 text-ink-600 dark:text-ink-300">
                  <span className="truncate">{row.email}</span>
                  <span className="shrink-0 text-xs font-semibold">{t(STATUS_KEYS[row.status] || 'invites.status.invalid')}</span>
                </li>
              ))}
            </ul>
          )}
        </form>
      )}

      {loading && !people ? (
        <div className="flex items-center gap-2 py-6 text-sm text-ink-500">
          <Spinner className="size-4" />
          {t('invites.loading')}
        </div>
      ) : (
        <div className="space-y-5">
          <section>
            <h3 className="mb-2 text-xs font-bold tracking-wide text-ink-400 uppercase">{t('invites.owner')}</h3>
            <PersonRow name={ownerName} role={t('invites.owner')} />
          </section>

          <section>
            <h3 className="mb-2 text-xs font-bold tracking-wide text-ink-400 uppercase">{t('invites.members')}</h3>
            {members.length === 0 ? (
              <p className="text-sm text-ink-500 dark:text-ink-400">{t('invites.empty')}</p>
            ) : (
              <ul className="space-y-2">
                {members.map((member) => (
                  <li key={member.user_id}>
                    <PersonRow
                      name={member.display_name || t('invites.member')}
                      role={t('invites.member')}
                      action={
                        isOwner ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={UserMinus}
                            loading={busyId === member.user_id}
                            onClick={() => remove(member.user_id)}
                          >
                            {t('invites.remove')}
                          </Button>
                        ) : null
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {isOwner && invites.length > 0 && (
            <section>
              <h3 className="mb-2 text-xs font-bold tracking-wide text-ink-400 uppercase">{t('invites.pending')}</h3>
              <ul className="space-y-2">
                {invites.map((invite) => (
                  <li key={invite.id}>
                    <PersonRow
                      name={invite.email}
                      role={t('invites.pending')}
                      action={
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={X}
                          loading={busyId === invite.id}
                          onClick={() => revoke(invite.id)}
                        >
                          {t('invites.revoke')}
                        </Button>
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!isOwner && (
            <div className="rounded-2xl border border-ink-100 p-4 dark:border-ink-800">
              {confirmLeave ? (
                <div className="space-y-3">
                  <p className="text-sm text-ink-600 dark:text-ink-300">{t('invites.leave.confirm')}</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="danger" icon={LogOut} loading={busyId === 'leave'} onClick={leave}>
                      {t('invites.leave.action')}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setConfirmLeave(false)}>
                      {t('common.cancel')}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" variant="ghost" icon={LogOut} onClick={() => setConfirmLeave(true)}>
                  {t('invites.leave')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function PersonRow({ name, role, action }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-ink-50 px-3 py-2 dark:bg-ink-800/60">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200">
        {(name || '?').slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-ink-900 dark:text-white">{name}</span>
      </span>
      <Badge>{role}</Badge>
      {action}
    </div>
  );
}
