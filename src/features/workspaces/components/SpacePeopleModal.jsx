import { useCallback, useEffect, useState } from 'react';
import { Copy, LogOut, Mail, Pencil, Upload, UserMinus, X } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import Avatar from '../../../components/ui/Avatar';
import Alert from '../../../components/ui/Alert';
import Spinner from '../../../components/ui/Spinner';
import { Field, Input } from '../../../components/ui/FormControls';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';
import { DEFAULT_SPACE_VIEW_PERMISSIONS, normalizeSpaceViewPermissions } from '../../../lib/spaceViewPermissions';
import ViewerContentPermissionsFields from './ViewerContentPermissionsFields';
import PublishShareModal from './PublishShareModal';
import ShareOnlyDistribution from './ShareOnlyDistribution';
import InviteSuggestions from './InviteSuggestions';
import { getShareDistribution } from '../../../services/shareOnly.service';
import {
  inviteToWorkspace,
  inviteUserToWorkspace,
  listSpacePeople,
  parseInviteEmails,
  removeSpaceMember,
  revokeInvite,
  updateSpaceMemberAccess,
} from '../../../services/invites.service';

const STATUS_KEYS = {
  invited: 'invites.status.invited',
  invalid: 'invites.status.invalid',
  self: 'invites.status.self',
  already_member: 'invites.status.already_member',
  already_pending: 'invites.status.already_pending',
  already_has_copy: 'invites.status.already_has_copy',
};

const INVITE_ROLES = ['viewer', 'editor', 'share_only'];

export default function SpacePeopleModal({ open, workspace, isOwner, onClose, onLeave }) {
  const { t } = useT();
  const { toast } = useToast();
  const [emails, setEmails] = useState('');
  // People picked from "people you know" (invited by user id, no email shown).
  const [pickedPeople, setPickedPeople] = useState([]);
  const [role, setRole] = useState('viewer'); // 'viewer' | 'editor' | 'share_only'
  const [distribution, setDistribution] = useState(null);
  const [distributionLoading, setDistributionLoading] = useState(false);
  const [distributionError, setDistributionError] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [viewPermissions, setViewPermissions] = useState({ ...DEFAULT_SPACE_VIEW_PERMISSIONS });
  const [people, setPeople] = useState(null);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [editingMemberId, setEditingMemberId] = useState(null);
  const [editRole, setEditRole] = useState('viewer');
  const [editPermissions, setEditPermissions] = useState({ ...DEFAULT_SPACE_VIEW_PERMISSIONS });
  const [savingAccess, setSavingAccess] = useState(false);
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

  const loadDistribution = useCallback(async () => {
    if (!workspace?.id || !isOwner) return;
    setDistributionLoading(true);
    const { data, error: apiErr } = await getShareDistribution(workspace.id);
    setDistributionLoading(false);
    setDistributionError(apiErr ? apiErr.message : '');
    if (!apiErr) setDistribution(data);
  }, [workspace?.id, isOwner]);

  useEffect(() => {
    if (open) loadDistribution();
  }, [open, loadDistribution]);

  const hasPublishedContent = Boolean(distribution?.publication?.latest_release_no);
  // Share Only content is published for someone: never before an email is typed
  // here, or (for later updates) before anyone has been invited.
  const typedEmails = parseInviteEmails(emails);
  const hasInvitees = typedEmails.length > 0 || pickedPeople.length > 0;
  const hasShareRecipients = (distribution?.recipients || []).length > 0;
  // Set when publishing from the invite form: send to the typed emails right after.
  const [sendAfterPublish, setSendAfterPublish] = useState(false);

  useEffect(() => {
    if (!open) {
      setPublishOpen(false);
      setSendAfterPublish(false);
      setEmails('');
      setPickedPeople([]);
      setResults([]);
      setRole('viewer');
      setViewPermissions({ ...DEFAULT_SPACE_VIEW_PERMISSIONS });
      setConfirmLeave(false);
      setEditingMemberId(null);
      setError(null);
      return;
    }
    load();
  }, [open, load]);

  async function sendInvites(event) {
    event?.preventDefault();
    const list = parseInviteEmails(emails);
    if (list.length === 0 && pickedPeople.length === 0) {
      setError(t('invites.emails.hint'));
      return;
    }
    setSending(true);
    setError(null);
    const rows = [];
    let firstError = null;
    if (list.length > 0) {
      const { data, error: apiErr } = await inviteToWorkspace(workspace.id, list, role, viewPermissions);
      if (apiErr) firstError = apiErr;
      else (Array.isArray(data) ? data : []).forEach((row) => rows.push({ key: row.email, label: row.email, status: row.status }));
    }
    for (const person of pickedPeople) {
      const { data, error: apiErr } = await inviteUserToWorkspace(workspace.id, person.id, role, viewPermissions);
      if (apiErr) {
        firstError = firstError || apiErr;
        continue;
      }
      rows.push({ key: person.id, label: person.display_name || t('invites.someone'), status: data?.status || 'invalid' });
    }
    setSending(false);
    if (firstError) setError(firstError.message);
    setResults(rows);
    const sent = rows.filter((row) => row.status === 'invited').length;
    if (sent > 0) {
      setEmails('');
      setPickedPeople([]);
      if (role === 'share_only') loadDistribution();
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

  function editMember(member) {
    setEditingMemberId(member.user_id);
    setEditRole(member.role === 'editor' ? 'editor' : 'viewer');
    setEditPermissions(normalizeSpaceViewPermissions(member.view_permissions));
    setError(null);
  }

  async function saveMemberAccess(event, member) {
    event.preventDefault();
    setSavingAccess(true);
    setError(null);
    const { data: updated, error: apiErr } = await updateSpaceMemberAccess(
      workspace.id,
      member.user_id,
      editRole,
      editPermissions,
    );
    setSavingAccess(false);
    if (apiErr) {
      setError(apiErr.message);
      return;
    }
    setPeople((current) => current ? {
      ...current,
      members: current.members.map((row) => row.user_id === member.user_id
        ? { ...row, role: updated?.role || editRole, view_permissions: updated?.view_permissions || editPermissions }
        : row),
    } : current);
    setEditingMemberId(null);
    toast({ title: t('invites.access.saved'), type: 'success' });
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
    <>
    <Modal
      open={open}
      onClose={publishOpen ? () => {} : onClose}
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

          <InviteSuggestions
            open={open}
            selected={pickedPeople}
            onChange={setPickedPeople}
            excludeIds={(people?.members || []).map((m) => m.user_id)}
            t={t}
          />

          {/* Role selector: Viewer (Read-Only) vs Editor (Read/Write) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-ink-700 dark:text-ink-200">
              {t('invites.permission') || 'Permissions Role'}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {INVITE_ROLES.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={role === value}
                  onClick={() => setRole(value)}
                  className={`flex flex-col items-start rounded-xl border p-2.5 text-start transition ${
                    role === value
                      ? 'border-brand-500 bg-brand-50/70 dark:border-brand-400 dark:bg-brand-500/10'
                      : 'border-ink-200 hover:border-ink-300 dark:border-ink-800 dark:hover:border-ink-700'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs font-bold text-ink-900 dark:text-white">
                    {value === 'share_only' && <Copy className="size-3.5" />}
                    {t(`invites.role.${value}`)}
                  </span>
                  <span className="text-[11px] text-ink-500 dark:text-ink-400">
                    {t(`invites.role.${value}.desc`)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {role === 'viewer' && (
            <ViewerContentPermissionsFields
              value={viewPermissions}
              onChange={setViewPermissions}
              t={t}
              idPrefix="space-invite-view"
            />
          )}

          {role === 'share_only' && (
            <div className="space-y-2">
              <Alert tone="info">{t('share.explain')}</Alert>
              {!hasPublishedContent && !distributionLoading && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
                  <span>{hasInvitees ? t('share.needPublish') : t('share.needEmailFirst')}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    icon={Upload}
                    disabled={!hasInvitees}
                    onClick={() => {
                      setSendAfterPublish(true);
                      setPublishOpen(true);
                    }}
                  >
                    {t('share.publish.open')}
                  </Button>
                </div>
              )}
            </div>
          )}

          <Button type="submit" icon={Mail} loading={sending} disabled={role === 'share_only' && !hasPublishedContent}>
            {t('invites.send')}
          </Button>
          {results.length > 0 && (
            <ul className="space-y-1 text-sm">
              {results.map((row) => (
                <li key={row.key} className="flex items-center justify-between gap-3 text-ink-600 dark:text-ink-300">
                  <span className="truncate">{row.label}</span>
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
            <PersonRow name={ownerName} avatarUrl={people?.owner?.avatar_url || ''} role={t('invites.owner')} />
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
                      avatarUrl={member.avatar_url || ''}
                      role={t(member.role === 'editor' ? 'invites.role.editor' : 'invites.role.viewer')}
                      action={
                        isOwner ? (
                          <div className="flex shrink-0 items-center gap-1 max-sm:w-full max-sm:justify-end">
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={Pencil}
                              disabled={busyId === member.user_id || savingAccess}
                              onClick={() => editingMemberId === member.user_id ? setEditingMemberId(null) : editMember(member)}
                            >
                              {t('invites.editAccess')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={UserMinus}
                              loading={busyId === member.user_id}
                              disabled={savingAccess}
                              onClick={() => remove(member.user_id)}
                            >
                              {t('invites.remove')}
                            </Button>
                          </div>
                        ) : null
                      }
                    />
                    {isOwner && editingMemberId === member.user_id && (
                      <form
                        onSubmit={(event) => saveMemberAccess(event, member)}
                        className="mt-2 space-y-3 rounded-2xl border border-ink-100 bg-white/70 p-4 dark:border-ink-800 dark:bg-ink-900/40"
                      >
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-ink-700 dark:text-ink-200">
                            {t('invites.permission')}
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            {['viewer', 'editor'].map((nextRole) => (
                              <button
                                key={nextRole}
                                type="button"
                                onClick={() => setEditRole(nextRole)}
                                className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                                  editRole === nextRole
                                    ? 'border-brand-500 bg-brand-50/70 dark:border-brand-400 dark:bg-brand-500/10'
                                    : 'border-ink-200 hover:border-ink-300 dark:border-ink-800 dark:hover:border-ink-700'
                                }`}
                              >
                                <span className="text-xs font-bold text-ink-900 dark:text-white">
                                  {t(`invites.role.${nextRole}`)}
                                </span>
                                <span className="text-[11px] text-ink-500 dark:text-ink-400">
                                  {t(`invites.role.${nextRole}.desc`)}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                        {editRole === 'viewer' && (
                          <ViewerContentPermissionsFields
                            value={editPermissions}
                            onChange={setEditPermissions}
                            t={t}
                            idPrefix={`member-${member.user_id}-view`}
                          />
                        )}
                        {member.role === 'editor' && editRole === 'viewer' && (
                          <p className="text-xs text-amber-700 dark:text-amber-300">
                            {t('invites.role.downgradeNotice')}
                          </p>
                        )}
                        <div className="flex justify-end gap-2">
                          <Button type="button" size="sm" variant="secondary" disabled={savingAccess} onClick={() => setEditingMemberId(null)}>
                            {t('common.cancel')}
                          </Button>
                          <Button type="submit" size="sm" loading={savingAccess}>
                            {t('invites.saveAccess')}
                          </Button>
                        </div>
                      </form>
                    )}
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
                      role={`${t('invites.pending')} · ${t(`invites.role.${INVITE_ROLES.includes(invite.role) ? invite.role : 'viewer'}`)}`}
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

          {isOwner && (
            <ShareOnlyDistribution
              distribution={distribution}
              loading={distributionLoading}
              error={distributionError}
              onPublish={() => {
                setSendAfterPublish(false);
                setPublishOpen(true);
              }}
              canPublish={hasShareRecipients}
              t={t}
            />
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
    {isOwner && (
      <PublishShareModal
        open={open && publishOpen}
        workspace={workspace}
        onClose={() => {
          setPublishOpen(false);
          setSendAfterPublish(false);
        }}
        onPublished={async () => {
          await loadDistribution();
          if (sendAfterPublish) {
            setSendAfterPublish(false);
            await sendInvites();
          }
        }}
      />
    )}
    </>
  );
}

function PersonRow({ name, avatarUrl = '', role, action }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-50 px-3 py-2 dark:bg-ink-800/60">
      <Avatar name={name || '?'} src={avatarUrl} size="sm" className="ring-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-ink-900 dark:text-white">{name}</span>
      </span>
      <Badge>{role}</Badge>
      {action}
    </div>
  );
}
