import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock3, ContactRound, MessageCircle, RefreshCw, Search, Send, UserPlus, UserRoundMinus, Users, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import Alert from '../components/ui/Alert';
import Avatar from '../components/ui/Avatar';
import Button from '../components/ui/Button';
import Card, { CardHeader } from '../components/ui/Card';
import EmptyState from '../components/ui/EmptyState';
import { Input } from '../components/ui/FormControls';
import Modal from '../components/ui/Modal';
import PageHeader from '../components/ui/PageHeader';
import Spinner from '../components/ui/Spinner';
import { useAuth } from '../contexts/AuthContext';
import { useChatNotifications } from '../contexts/ChatNotificationsContext';
import { useT } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import {
  cancelContactRequest,
  getContactProfiles,
  listContactRequests,
  removeContact,
  respondToContactRequest,
  searchUsers,
  sendContactRequest,
} from '../services/contacts.service';
import { startDirectConversation } from '../services/chat.service';

function otherUserId(row, userId) {
  return row.from_user === userId ? row.to_user : row.from_user;
}

function ContactIdentity({ id, name, avatarUrl, subtitle }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={name} src={avatarUrl} />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{name}</p>
        {subtitle && <p className="truncate text-xs text-ink-500 dark:text-ink-400">{subtitle}</p>}
        {id && <p dir="ltr" className="truncate text-[10px] text-ink-400">{id.slice(0, 8)}</p>}
      </div>
    </div>
  );
}

function LoadingRows({ label }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-sm text-ink-500 dark:text-ink-400" role="status">
      <Spinner className="size-5 text-brand-500" />
      <span>{label}</span>
    </div>
  );
}

export default function ContactsPage({ embedded = false }) {
  const { user } = useAuth();
  const { lang, t } = useT();
  const { contactRequestRevision } = useChatNotifications();
  const { toast } = useToast();
  const navigate = useNavigate();
  const userId = user?.id;

  const [requests, setRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestsError, setRequestsError] = useState(false);
  const [requestReload, setRequestReload] = useState(0);
  const [contactProfiles, setContactProfiles] = useState([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profilesError, setProfilesError] = useState(false);
  const [profilesReload, setProfilesReload] = useState(0);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);
  const searchSequence = useRef(0);

  useEffect(() => {
    let active = true;
    setRequestsLoading(true);
    setRequestsError(false);
    listContactRequests(userId).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setRequestsError(true);
        setRequests([]);
      } else {
        setRequests(data ?? []);
      }
      setRequestsLoading(false);
    }).catch(() => {
      if (!active) return;
      setRequestsError(true);
      setRequests([]);
      setRequestsLoading(false);
    });
    return () => { active = false; };
  }, [userId, requestReload, contactRequestRevision]);

  const relatedUserIds = useMemo(
    () => [...new Set(requests.map((row) => otherUserId(row, userId)).filter(Boolean))],
    [requests, userId],
  );
  const relatedUserIdsKey = relatedUserIds.join(',');

  useEffect(() => {
    let active = true;
    if (!relatedUserIds.length) {
      setContactProfiles([]);
      setProfilesError(false);
      setProfilesLoading(false);
      return () => { active = false; };
    }

    setProfilesLoading(true);
    setProfilesError(false);
    getContactProfiles(relatedUserIds).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setProfilesError(true);
      } else {
        setContactProfiles(data ?? []);
      }
    }).catch(() => {
      if (active) setProfilesError(true);
    }).finally(() => {
      if (active) setProfilesLoading(false);
    });
    return () => { active = false; };
  }, [userId, relatedUserIdsKey, profilesReload]);

  const normalizedQuery = query.trim();
  useEffect(() => {
    const sequence = ++searchSequence.current;
    let active = true;
    if (normalizedQuery.length < 3) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError(false);
      return () => { active = false; };
    }

    setSearchResults([]);
    setSearchLoading(true);
    setSearchError(false);
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await searchUsers(normalizedQuery);
        if (!active || sequence !== searchSequence.current) return;
        if (error) {
          setSearchResults([]);
          setSearchError(true);
        } else {
          setSearchResults((data ?? []).filter((person) => person.id !== userId));
        }
      } catch {
        if (active && sequence === searchSequence.current) {
          setSearchResults([]);
          setSearchError(true);
        }
      } finally {
        if (active && sequence === searchSequence.current) setSearchLoading(false);
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [normalizedQuery, userId]);

  const accepted = useMemo(() => requests.filter((row) => row.status === 'accepted'), [requests]);
  const incoming = useMemo(() => requests.filter((row) => row.status === 'pending' && row.to_user === userId), [requests, userId]);
  const outgoing = useMemo(() => requests.filter((row) => row.status === 'pending' && row.from_user === userId), [requests, userId]);
  const profileById = useMemo(() => new Map([
    ...contactProfiles.map((profile) => [profile.id, profile]),
    ...searchResults.map((profile) => [profile.id, profile]),
  ]), [contactProfiles, searchResults]);

  const identityFor = useCallback((id) => {
    const profile = profileById.get(id);
    return {
      id,
      name: profile?.display_name || `${t('contacts.person')} ${id.slice(0, 8)}`,
      avatarUrl: profile?.avatar_url || '',
    };
  }, [profileById, t]);

  const runAction = useCallback(async (key, operation, successKey) => {
    if (busyAction) return;
    setBusyAction(key);
    try {
      const { error } = await operation();
      if (error) {
        toast({ title: t('contacts.actionError'), description: t('contacts.error.tryAgain'), type: 'error' });
        return;
      }
      toast({ title: t(successKey), type: 'success' });
      setRequestReload((count) => count + 1);
      setRemoveTarget(null);
    } catch {
      toast({ title: t('contacts.actionError'), description: t('contacts.error.tryAgain'), type: 'error' });
    } finally {
      setBusyAction('');
    }
  }, [busyAction, t, toast]);

  const openChat = async (otherUserId) => {
    if (busyAction) return;
    setBusyAction(`chat-${otherUserId}`);
    try {
      const { data, error } = await startDirectConversation(otherUserId);
      if (error || !data) {
        toast({ title: t('contacts.actionError'), description: t('contacts.error.tryAgain'), type: 'error' });
        return;
      }
      navigate(`/app/chat/${data}`);
    } catch {
      toast({ title: t('contacts.actionError'), description: t('contacts.error.tryAgain'), type: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const locale = lang === 'ar' ? 'ar' : 'en';
  const formatDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(locale, { dateStyle: 'medium' });
  };

  const renderRequestRow = (row, type) => {
    const personId = otherUserId(row, userId);
    const person = identityFor(personId);
    const date = formatDate(row.created_at);
    return (
      <div key={row.id} className="flex flex-col gap-3 rounded-2xl border border-ink-100 p-3 dark:border-ink-800">
        <div className="min-w-0 flex-1">
          <ContactIdentity {...person} subtitle={date} />
          {row.message && <p className="ms-12 mt-2 break-words text-sm text-ink-600 dark:text-ink-300">{row.message}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {type === 'incoming' ? (
            <>
              <Button size="sm" icon={Check} loading={busyAction === `accept-${row.id}`} disabled={Boolean(busyAction)} onClick={() => runAction(`accept-${row.id}`, () => respondToContactRequest(row.id, true), 'contacts.success.accepted')}>
                {t('contacts.accept')}
              </Button>
              <Button size="sm" variant="ghost" icon={X} disabled={Boolean(busyAction)} onClick={() => runAction(`reject-${row.id}`, () => respondToContactRequest(row.id, false), 'contacts.success.rejected')}>
                {t('contacts.reject')}
              </Button>
            </>
          ) : (
            <Button size="sm" variant="secondary" icon={X} loading={busyAction === `cancel-${row.id}`} disabled={Boolean(busyAction)} onClick={() => runAction(`cancel-${row.id}`, () => cancelContactRequest(row.id), 'contacts.success.canceled')}>
              {t('contacts.cancelRequest')}
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {!embedded && <PageHeader eyebrow={t('chat.eyebrow')} title={t('contacts.title')} description={t('contacts.description')} />}

      {profilesLoading && relatedUserIds.length > 0 && (
        <LoadingRows label={t('contacts.profiles.loading')} />
      )}
      {profilesError && (
        <Alert tone="error" action={(
          <Button size="sm" variant="secondary" onClick={() => setProfilesReload((count) => count + 1)}>
            {t('contacts.refresh')}
          </Button>
        )}>
          {t('contacts.profiles.error')}
        </Alert>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title={t('contacts.search.title')} subtitle={t('contacts.search.subtitle')} icon={Search} />
            <label htmlFor="contacts-search" className="mb-1.5 block text-sm font-medium text-ink-700 dark:text-ink-200">{t('contacts.search.label')}</label>
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" aria-hidden="true" />
              <Input
                id="contacts-search"
                type="search"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('contacts.search.placeholder')}
                maxLength={80}
                className="ps-10"
              />
            </div>
            {searchLoading && <LoadingRows label={t('contacts.search.loading')} />}
            {searchError && <Alert tone="error" className="mt-4">{t('contacts.search.error')}</Alert>}
            {!searchLoading && !searchError && normalizedQuery.length > 0 && normalizedQuery.length < 3 && (
              <p className="mt-3 text-sm text-ink-500 dark:text-ink-400">{t('contacts.search.minimum')}</p>
            )}
            {!searchLoading && !searchError && normalizedQuery.length >= 3 && searchResults.length === 0 && (
              <EmptyState className="mt-4" icon={Users} title={t('contacts.search.empty')} description={t('contacts.search.emptyDescription')} />
            )}
            {searchResults.length > 0 && (
              <div className="mt-4 space-y-2">
                {searchResults.map((person) => {
                  const existingContact = accepted.some((row) => otherUserId(row, userId) === person.id);
                  const sentRequest = outgoing.some((row) => row.to_user === person.id);
                  const receivedRequest = incoming.some((row) => row.from_user === person.id);
                  return (
                    <div key={person.id} className="flex flex-col gap-3 rounded-2xl border border-ink-100 p-3 dark:border-ink-800 sm:flex-row sm:items-center sm:justify-between">
                      <ContactIdentity id={person.id} name={person.display_name} avatarUrl={person.avatar_url} />
                      {existingContact ? (
                        <span className="text-sm font-medium text-mint-700 dark:text-mint-300">{t('contacts.alreadyContact')}</span>
                      ) : receivedRequest ? (
                        <span className="text-sm text-ink-500 dark:text-ink-400">{t('contacts.incomingPending')}</span>
                      ) : sentRequest ? (
                        <span className="text-sm text-ink-500 dark:text-ink-400">{t('contacts.requestSent')}</span>
                      ) : (
                        <Button size="sm" icon={UserPlus} loading={busyAction === `send-${person.id}`} disabled={Boolean(busyAction) || requestsLoading} onClick={() => runAction(`send-${person.id}`, () => sendContactRequest(person.id), 'contacts.success.sent')}>
                          {t('contacts.sendRequest')}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title={t('contacts.list.title')} subtitle={t('contacts.list.subtitle')} icon={ContactRound} />
            {requestsError ? <Alert tone="error">{t('contacts.list.error')}</Alert> : requestsLoading ? <LoadingRows label={t('contacts.loading')} /> : accepted.length === 0 ? (
              <EmptyState icon={Users} title={t('contacts.list.empty')} description={t('contacts.list.emptyDescription')} />
            ) : (
              <div className="space-y-2">
                {accepted.map((row) => {
                  const personId = otherUserId(row, userId);
                  const person = identityFor(personId);
                  return (
                    <div key={row.id} className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-ink-100 p-3 dark:border-ink-800">
                      <ContactIdentity {...person} subtitle={t('contacts.accepted')} />
                      <div className="flex shrink-0 items-center gap-1">
                        <Button size="sm" variant="soft" icon={MessageCircle} aria-label={`${t('chat.open')} ${person.name}`} title={t('chat.open')} loading={busyAction === `chat-${personId}`} disabled={Boolean(busyAction)} onClick={() => void openChat(personId)}>
                          <span className="hidden sm:inline">{t('chat.open')}</span>
                        </Button>
                        <Button size="sm" variant="ghost" icon={UserRoundMinus} aria-label={`${t('contacts.remove')} ${person.name}`} title={t('contacts.remove')} disabled={Boolean(busyAction)} onClick={() => setRemoveTarget({ id: personId, name: person.name })}>
                          <span className="hidden sm:inline">{t('contacts.remove')}</span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title={t('contacts.incoming.title')} subtitle={t('contacts.incoming.subtitle')} icon={UserPlus} />
            {requestsError ? <Alert tone="error">{t('contacts.list.error')}</Alert> : requestsLoading ? <LoadingRows label={t('contacts.loading')} /> : incoming.length === 0 ? (
              <EmptyState className="py-6" icon={Clock3} title={t('contacts.incoming.empty')} description={t('contacts.incoming.emptyDescription')} />
            ) : <div className="space-y-2">{incoming.map((row) => renderRequestRow(row, 'incoming'))}</div>}
          </Card>

          <Card>
            <CardHeader title={t('contacts.outgoing.title')} subtitle={t('contacts.outgoing.subtitle')} icon={Send} />
            {requestsError ? <Alert tone="error">{t('contacts.list.error')}</Alert> : requestsLoading ? <LoadingRows label={t('contacts.loading')} /> : outgoing.length === 0 ? (
              <EmptyState className="py-6" icon={Send} title={t('contacts.outgoing.empty')} description={t('contacts.outgoing.emptyDescription')} />
            ) : <div className="space-y-2">{outgoing.map((row) => renderRequestRow(row, 'outgoing'))}</div>}
          </Card>
        </div>
      </div>

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" icon={RefreshCw} loading={requestsLoading} disabled={Boolean(busyAction)} onClick={() => setRequestReload((count) => count + 1)}>
          {t('contacts.refresh')}
        </Button>
      </div>

      <Modal
        open={Boolean(removeTarget)}
        onClose={() => !busyAction && setRemoveTarget(null)}
        title={t('contacts.removeConfirm.title')}
        description={t('contacts.removeConfirm.description', { name: removeTarget?.name || '' })}
        size="sm"
        footer={(
          <>
            <Button variant="ghost" disabled={Boolean(busyAction)} onClick={() => setRemoveTarget(null)}>{t('common.cancel')}</Button>
            <Button variant="danger" icon={UserRoundMinus} loading={busyAction === 'remove'} disabled={Boolean(busyAction)} onClick={() => removeTarget && runAction('remove', () => removeContact(removeTarget.id), 'contacts.success.removed')}>
              {t('contacts.remove')}
            </Button>
          </>
        )}
      >
        <p className="text-sm text-ink-600 dark:text-ink-300">{t('contacts.removeConfirm.history')}</p>
      </Modal>
    </div>
  );
}
