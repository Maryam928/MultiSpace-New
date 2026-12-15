import { useEffect, useMemo, useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import Alert from '../../../components/ui/Alert';
import Button from '../../../components/ui/Button';
import Modal from '../../../components/ui/Modal';
import Spinner from '../../../components/ui/Spinner';
import { getMyWorkspaces } from '../../../services/workspaces.service';
import { inviteContactToWorkspace } from '../../../services/chat.service';
import { DEFAULT_SPACE_VIEW_PERMISSIONS } from '../../../lib/spaceViewPermissions';
import ViewerContentPermissionsFields from '../../workspaces/components/ViewerContentPermissionsFields';

const ROLE_KEYS = { viewer: 'chat.share.viewer', editor: 'chat.share.editor', share_only: 'chat.share.shareOnly' };

export default function ShareSpaceModal({ open, onClose, conversationId, recipientUserId, userId, t, onShared }) {
  const [spaces, setSpaces] = useState([]);
  const [spacesLoading, setSpacesLoading] = useState(false);
  const [spacesError, setSpacesError] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [role, setRole] = useState('viewer');
  const [viewPermissions, setViewPermissions] = useState({ ...DEFAULT_SPACE_VIEW_PERMISSIONS });
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorKey, setErrorKey] = useState('');
  const [resultKey, setResultKey] = useState('');

  const selectedSpace = useMemo(() => spaces.find((space) => space.id === selectedId), [spaces, selectedId]);

  const loadSpaces = async () => {
    setSpacesLoading(true);
    setSpacesError(false);
    try {
      const { data, error } = await getMyWorkspaces(userId);
      if (error) throw error;
      setSpaces((data ?? []).filter((space) => space.user_id === userId && !space.is_archived));
    } catch {
      setSpacesError(true);
    } finally {
      setSpacesLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setSelectedId('');
    setRole('viewer');
    setViewPermissions({ ...DEFAULT_SPACE_VIEW_PERMISSIONS });
    setConfirming(false);
    setErrorKey('');
    setResultKey('');
    void loadSpaces();
  // `loadSpaces` is intentionally scoped to opening a dialog for the current user.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, userId]);

  const submit = async () => {
    if (!selectedSpace || sending) return;
    setSending(true);
    setErrorKey('');
    try {
      const { data, error } = await inviteContactToWorkspace({
        conversationId,
        workspaceId: selectedSpace.id,
        recipientUserId,
        role,
        viewPermissions,
      });
      if (error) throw error;
      const key = {
        invited: 'chat.share.result.invited',
        already_pending: 'chat.share.result.alreadyPending',
        already_member: 'chat.share.result.alreadyMember',
        already_has_copy: 'chat.share.result.alreadyHasCopy',
      }[data?.status];
      if (!key) throw new Error(t('ui.unexpected_sharing_response'));
      setResultKey(key);
      setConfirming(false);
      onShared?.();
    } catch (error) {
      const message = String(error?.message ?? '').toLowerCase();
      if (message.includes('publish content')) {
        setErrorKey('chat.share.error.notPublished');
        setConfirming(false);
        return;
      }
      setErrorKey(message.includes('contact') || message.includes('permission') || message.includes('owner')
        ? 'chat.share.error.permission'
        : 'chat.share.error.request');
    } finally {
      setSending(false);
    }
  };

  const close = () => {
    if (!sending) onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t('chat.share.title')}
      description={t('chat.share.description')}
      size="md"
      footer={resultKey ? (
        <Button onClick={close}>{t('chat.share.close')}</Button>
      ) : confirming ? (
        <>
          <Button variant="secondary" disabled={sending} onClick={() => setConfirming(false)}>{t('chat.share.back')}</Button>
          <Button loading={sending} icon={Share2} onClick={() => void submit()}>{t('chat.share.confirm')}</Button>
        </>
      ) : (
        <>
          <Button variant="secondary" onClick={close}>{t('chat.share.cancel')}</Button>
          <Button disabled={!selectedSpace || spacesLoading || spacesError} onClick={() => { setErrorKey(''); setConfirming(true); }}>
            {t('chat.share.review')}
          </Button>
        </>
      )}
    >
      <div className="space-y-4">
        {resultKey ? <Alert tone={resultKey.endsWith('invited') ? 'success' : 'info'}>{t(resultKey)}</Alert> : null}
        {errorKey && <Alert tone="error">{t(errorKey)}</Alert>}

        {!resultKey && confirming && selectedSpace && (
          <div className="rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-100">
            <p className="font-semibold">{t('chat.share.confirmPrompt')}</p>
            <p className="mt-2">{selectedSpace.name}</p>
            <p className="mt-1 text-xs opacity-80">{t(ROLE_KEYS[role])}</p>
            {role === 'share_only' && <p className="mt-1 text-xs opacity-80">{t('chat.share.eventShareOnly')}</p>}
          </div>
        )}

        {!resultKey && !confirming && (
          <>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink-800 dark:text-ink-100">{t('chat.share.chooseSpace')}</h3>
              {spacesLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-ink-500" role="status">
                  <Spinner className="size-5 text-brand-500" />{t('chat.share.loading')}
                </div>
              ) : spacesError ? (
                <div className="space-y-3">
                  <Alert tone="error">{t('chat.share.error.load')}</Alert>
                  <Button size="sm" variant="secondary" onClick={() => void loadSpaces()}>{t('chat.share.retry')}</Button>
                </div>
              ) : spaces.length === 0 ? (
                <Alert tone="info">{t('chat.share.empty')}</Alert>
              ) : (
                <div className="max-h-52 space-y-2 overflow-y-auto">
                  {spaces.map((space) => (
                    <label key={space.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-ink-200 p-3 text-sm text-ink-800 transition hover:border-brand-300 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 dark:border-ink-700 dark:text-ink-100 dark:hover:border-brand-500 dark:has-[:checked]:bg-brand-500/10">
                      <input type="radio" name="share-space" value={space.id} checked={selectedId === space.id} onChange={() => setSelectedId(space.id)} className="accent-brand-600" />
                      <span className="min-w-0 flex-1 truncate font-medium">{space.name}</span>
                      {selectedId === space.id && <Check className="size-4 text-brand-600 dark:text-brand-300" />}
                    </label>
                  ))}
                </div>
              )}
            </div>

            <fieldset disabled={spacesLoading || spacesError || spaces.length === 0}>
              <legend className="mb-2 text-sm font-semibold text-ink-800 dark:text-ink-100">{t('chat.share.permission')}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {['viewer', 'editor', 'share_only'].map((value) => (
                  <label key={value} className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-200 p-3 text-sm text-ink-700 dark:border-ink-700 dark:text-ink-200">
                    <input type="radio" name="share-role" value={value} checked={role === value} onChange={() => setRole(value)} className="accent-brand-600" />
                    {t(ROLE_KEYS[value])}
                  </label>
                ))}
              </div>
            </fieldset>
            {role === 'share_only' && <Alert tone="info">{t('share.explain')}</Alert>}
            {role === 'viewer' && (
              <ViewerContentPermissionsFields
                value={viewPermissions}
                onChange={setViewPermissions}
                t={t}
                idPrefix="chat-share-view"
              />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
