import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCheck, ContactRound, MessageCircle, Send, Share2, Wifi, WifiOff } from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import Alert from '../components/ui/Alert';
import Avatar from '../components/ui/Avatar';
import Button from '../components/ui/Button';
import Card from '../components/ui/Card';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import SearchInput from '../components/ui/SearchInput';
import SegmentedControl from '../components/ui/SegmentedControl';
import Spinner from '../components/ui/Spinner';
import { useAuth } from '../contexts/AuthContext';
import { useChatNotifications } from '../contexts/ChatNotificationsContext';
import { useT } from '../contexts/LanguageContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import ShareSpaceModal from '../features/chat/components/ShareSpaceModal';
import ContactsPage from './ContactsPage';
import {
  hasAcceptedContact,
  listConversationSpaceShares,
  listConversations,
  listMessages,
  markConversationRead,
  sendMessage,
  subscribeToConversationMessages,
  subscribeToConversationSpaceShares,
} from '../services/chat.service';
import { cn } from '../utils/cn';

function mergeMessages(current, incoming) {
  const next = [...current];
  for (const row of incoming) {
    const index = next.findIndex((message) => (
      message.id === row.id
      || (row.client_message_id && message.client_message_id === row.client_message_id)
    ));
    const persisted = { ...row, delivery: 'sent' };
    if (index < 0) next.push(persisted);
    else next[index] = { ...next[index], ...persisted };
  }
  return next.sort((a, b) => {
    return compareMessageOrder(a, b);
  });
}

function compareMessageOrder(a, b) {
  if (!a) return b ? -1 : 0;
  if (!b) return 1;
  const timeDelta = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  return timeDelta || String(a.id).localeCompare(String(b.id));
}

function messageKeys(message) {
  return [
    message.id ? `id:${message.id}` : null,
    message.client_message_id ? `client:${message.client_message_id}` : null,
  ].filter(Boolean);
}

function rememberMessage(seenKeys, message) {
  const keys = messageKeys(message);
  const isNew = keys.length > 0 && keys.every((key) => !seenKeys.has(key));
  keys.forEach((key) => seenKeys.add(key));
  return isNew;
}

function sortConversations(rows) {
  return rows.sort((a, b) => (
    new Date(b.last_message_at ?? 0).getTime() - new Date(a.last_message_at ?? 0).getTime()
  ));
}

function applyLatestMessage(conversation, message, userId, markRead = false) {
  const previous = conversation.latestMessage;
  if (compareMessageOrder(message, previous) <= 0) return conversation;

  const readAt = conversation.participant_a === userId
    ? conversation.participant_a_last_read_at
    : conversation.participant_b_last_read_at;
  const isUnreadIncoming = message.sender_id !== userId
    && new Date(message.created_at).getTime() > new Date(readAt ?? 0).getTime();
  return {
    ...conversation,
    latestMessage: message,
    last_message_at: message.created_at,
    unread: markRead ? false : message.sender_id === userId ? conversation.unread : isUnreadIncoming,
  };
}

function mergeConversationSnapshot(snapshot, current, userId) {
  const currentById = new Map(current.map((conversation) => [conversation.id, conversation]));
  return sortConversations(snapshot.map((serverConversation) => {
    const local = currentById.get(serverConversation.id);
    if (!local) return serverConversation;

    let merged = serverConversation;
    const messageOrder = compareMessageOrder(local.latestMessage, serverConversation.latestMessage);
    if (messageOrder > 0) {
      merged = applyLatestMessage(merged, local.latestMessage, userId);
    } else if (messageOrder === 0 && local.latestMessage) {
      merged = {
        ...merged,
        latestMessage: local.latestMessage,
        last_message_at: local.last_message_at,
        unread: local.unread,
      };
    }

    const readField = serverConversation.participant_a === userId
      ? 'participant_a_last_read_at'
      : 'participant_b_last_read_at';
    if (new Date(local[readField] ?? 0).getTime() > new Date(serverConversation[readField] ?? 0).getTime()) {
      merged = { ...merged, [readField]: local[readField], unread: local.unread };
    }
    return merged;
  }));
}

function timeLabel(value, locale) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

function fallbackName(profile, id, t) {
  return profile?.display_name || `${t('chat.unknownUser')} ${id?.slice(0, 8) || ''}`.trim();
}

function ConversationList({ conversations: allConversations, selectedId, loading, error, onSelect, t, lang }) {
  const locale = lang === 'ar' ? 'ar' : 'en';
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  const conversations = q
    ? allConversations.filter((c) => `${fallbackName(c.profile, c.otherUserId, t)} ${c.latestMessage?.body || ''}`.toLowerCase().includes(q))
    : allConversations;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-3 px-4 pt-4 pb-2">
        <h2 className="text-lg font-bold tracking-tight text-ink-900 dark:text-white">{t('chat.inbox')}</h2>
        <SearchInput value={filter} onChange={setFilter} placeholder={t('chat.searchPlaceholder')} aria-label={t('chat.searchPlaceholder')} />
        <p className="pt-2 text-[10px] font-semibold tracking-[0.14em] text-ink-500 uppercase">{t('chat.directMessages')}</p>
      </div>
      {error ? (
        <div className="p-4"><Alert tone="error">{t('chat.listError')}</Alert></div>
      ) : loading ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 text-sm text-ink-500" role="status">
          <Spinner className="size-5 text-brand-500" />{t('chat.loading')}
        </div>
      ) : allConversations.length === 0 ? (
        <div className="p-5">
          <EmptyState icon={MessageCircle} title={t('chat.empty')} description={t('chat.emptyDescription')} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {conversations.map((conversation) => {
            const name = fallbackName(conversation.profile, conversation.otherUserId, t);
            const message = conversation.latestMessage;
            return (
              <button
                key={conversation.id}
                type="button"
                onClick={() => onSelect(conversation.id)}
                aria-current={conversation.id === selectedId ? 'page' : undefined}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg p-2.5 text-start transition-colors',
                  conversation.id === selectedId
                    ? 'bg-brand-50 dark:bg-brand-500/15'
                    : 'hover:bg-ink-50 dark:hover:bg-ink-800/70',
                )}
              >
                <Avatar name={name} src={conversation.profile?.avatar_url || ''} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-ink-900 dark:text-white">{name}</span>
                    <span className="shrink-0 text-[11px] text-ink-400">
                      {message ? timeLabel(message.created_at, locale) : ''}
                    </span>
                  </span>
                  <span className="mt-1 flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-ink-500 dark:text-ink-400">
                      {message?.body || t('chat.noMessages')}
                    </span>
                    {conversation.unread && <span className="ms-badge size-2.5 shrink-0 rounded-full bg-brand-500" aria-label={t('chat.unread')} />}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const contactsView = location.pathname.replace(/\/$/, '') === '/app/contacts';
  const { user } = useAuth();
  const { refreshUnreadCount, unreadCount, contactNotificationCount } = useChatNotifications();
  const { lang, t } = useT();
  const { respondToSpaceInvite } = useWorkspaces();
  const userId = user?.id;
  const locale = lang === 'ar' ? 'ar' : 'en';

  const [conversations, setConversations] = useState([]);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [conversationsError, setConversationsError] = useState(false);
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [canSend, setCanSend] = useState(null);
  const [contactCheckFailed, setContactCheckFailed] = useState(false);
  const [spaceShares, setSpaceShares] = useState([]);
  const [spaceSharesLoading, setSpaceSharesLoading] = useState(false);
  const [spaceSharesError, setSpaceSharesError] = useState(false);
  const [spaceShareActionFailed, setSpaceShareActionFailed] = useState(false);
  const [spaceSharesRefreshKey, setSpaceSharesRefreshKey] = useState(0);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [respondingInviteId, setRespondingInviteId] = useState(null);
  const [newWhileAway, setNewWhileAway] = useState(0);
  const [atLatest, setAtLatest] = useState(true);
  const scrollRef = useRef(null);
  const sendingRef = useRef(false);
  const readTimerRef = useRef(null);
  const seenMessageKeysRef = useRef(new Set());
  const listRequestRef = useRef(null);
  const lastListRequestRef = useRef({ userId: null, startedAt: 0 });
  const currentUserIdRef = useRef(userId);
  const previousConversationIdRef = useRef(conversationId);
  const refreshHistoryRef = useRef(null);
  const contactCheckRef = useRef(null);
  const currentConversationIdRef = useRef(conversationId);
  const atLatestRef = useRef(true);
  const conversation = useMemo(
    () => conversations.find((item) => item.id === conversationId) ?? null,
    [conversations, conversationId],
  );
  const otherUserId = conversation?.otherUserId;
  const displayName = fallbackName(conversation?.profile, conversation?.otherUserId, t);

  currentUserIdRef.current = userId;
  currentConversationIdRef.current = conversationId;

  const loadConversations = useCallback((force = false) => {
    if (!userId) return Promise.resolve();
    const existing = listRequestRef.current;
    if (existing?.userId === userId) return existing.promise;

    const now = Date.now();
    const lastRequest = lastListRequestRef.current;
    if (!force && lastRequest.userId === userId && now - lastRequest.startedAt < 900) {
      return Promise.resolve();
    }
    lastListRequestRef.current = { userId, startedAt: now };

    const promise = Promise.resolve().then(() => listConversations(userId)).then(({ data, error }) => {
      if (currentUserIdRef.current !== userId) return;
      setConversationsError(Boolean(error));
      if (!error) setConversations((current) => mergeConversationSnapshot(data ?? [], current, userId));
    }).catch(() => {
      if (currentUserIdRef.current === userId) setConversationsError(true);
    }).finally(() => {
      if (listRequestRef.current?.promise === promise) {
        listRequestRef.current = null;
        setConversationsLoading(false);
      }
    });
    listRequestRef.current = { userId, promise };
    return promise;
  }, [userId]);

  useEffect(() => {
    setConversationsLoading(true);
    setConversationsError(false);
    void loadConversations(true);
  }, [loadConversations]);

  useEffect(() => {
    const wasInConversation = Boolean(previousConversationIdRef.current);
    if (wasInConversation && !conversationId) void loadConversations(true);
    previousConversationIdRef.current = conversationId;
  }, [conversationId, loadConversations]);

  const clearUnread = useCallback((id) => {
    const now = new Date().toISOString();
    setConversations((current) => current.map((item) => {
      if (item.id !== id) return item;
      const readField = item.participant_a === userId
        ? 'participant_a_last_read_at'
        : 'participant_b_last_read_at';
      return { ...item, unread: false, [readField]: now };
    }));
  }, [userId]);

  const queueMarkRead = useCallback((id) => {
    if (readTimerRef.current) clearTimeout(readTimerRef.current);
    readTimerRef.current = setTimeout(async () => {
      if (document.visibilityState !== 'visible') return;
      const { error } = await markConversationRead(id);
      if (!error) {
        clearUnread(id);
        void refreshUnreadCount();
      }
    }, 350);
  }, [clearUnread, refreshUnreadCount]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void loadConversations();
      void contactCheckRef.current?.();
      if (conversationId && newWhileAway > 0 && atLatestRef.current) {
        setNewWhileAway(0);
        requestAnimationFrame(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          atLatestRef.current = true;
          setAtLatest(true);
        });
        queueMarkRead(conversationId);
      }
      void refreshHistoryRef.current?.();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [conversationId, loadConversations, newWhileAway, queueMarkRead]);

  useEffect(() => {
    setMessages([]);
    setMessagesError(false);
    setNewWhileAway(0);
    atLatestRef.current = true;
    seenMessageKeysRef.current = new Set();
    setConnectionStatus('connecting');
    if (readTimerRef.current) clearTimeout(readTimerRef.current);
    if (!conversationId || conversationsLoading) {
      setMessagesLoading(Boolean(conversationId));
      refreshHistoryRef.current = null;
      return undefined;
    }
    if (!conversation) {
      setMessagesLoading(false);
      setMessagesError(true);
      refreshHistoryRef.current = null;
      return undefined;
    }

    let active = true;
    let loadedOnce = false;
    let historyInFlight = false;
    let historyRefreshQueued = false;
    let subscribedOnce = false;
    setMessagesLoading(true);
    const refreshHistory = async () => {
      if (historyInFlight) {
        historyRefreshQueued = true;
        return;
      }
      historyInFlight = true;
      try {
        do {
          historyRefreshQueued = false;
          let result;
          try {
            result = await listMessages(conversationId);
          } catch {
            result = { data: null, error: true };
          }
          if (!active) break;
          if (result.error) {
            setMessagesError(true);
            setMessagesLoading(false);
            continue;
          }

          const rows = result.data ?? [];
          const wasInitialLoad = !loadedOnce;
          const scrollElement = scrollRef.current;
          const wasAtLatest = scrollElement
            ? scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight < 100
            : atLatestRef.current;
          const recoveredRows = [];
          const recoveredIncoming = [];
          for (const row of rows) {
            const isNew = rememberMessage(seenMessageKeysRef.current, row);
            if (loadedOnce && isNew) {
              recoveredRows.push(row);
              if (row.sender_id !== userId) recoveredIncoming.push(row);
            }
          }
          const canFollowLatest = loadedOnce
            && recoveredRows.length > 0
            && wasAtLatest
            && document.visibilityState === 'visible';

          setMessagesError(false);
          setMessages((current) => mergeMessages(current, rows));
          const latest = rows.at(-1);
          if (latest) {
            setConversations((current) => sortConversations(current.map((item) => (
              item.id === conversationId
                ? applyLatestMessage(item, latest, userId, canFollowLatest && recoveredIncoming.length > 0)
                : item
            ))));
          }

          if (wasInitialLoad) {
            loadedOnce = true;
            setMessagesLoading(false);
            requestAnimationFrame(() => {
              if (!active) return;
              if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
              atLatestRef.current = true;
              setAtLatest(true);
              if (rows.length) queueMarkRead(conversationId);
            });
          } else if (recoveredRows.length > 0) {
            if (canFollowLatest) {
              setNewWhileAway(0);
              requestAnimationFrame(() => {
                if (!active) return;
                if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
                atLatestRef.current = true;
                setAtLatest(true);
              });
              if (recoveredIncoming.length > 0) queueMarkRead(conversationId);
            } else if (recoveredIncoming.length > 0) {
              setNewWhileAway((count) => count + recoveredIncoming.length);
            }
          }
        } while (active && historyRefreshQueued);
      } finally {
        historyInFlight = false;
      }
    };
    refreshHistoryRef.current = refreshHistory;

    const unsubscribe = subscribeToConversationMessages(
      conversationId,
      (row) => {
        if (!active) return;
        const element = scrollRef.current;
        const nearLatest = !element || element.scrollHeight - element.scrollTop - element.clientHeight < 100;
        const shouldMarkRead = row.sender_id !== userId
          && nearLatest
          && document.visibilityState === 'visible';
        const isDistinctMessage = rememberMessage(seenMessageKeysRef.current, row);
        setMessages((current) => mergeMessages(current, [row]));
        setConversations((current) => sortConversations(current.map((item) => (
          item.id === conversationId
            ? applyLatestMessage(item, row, userId, shouldMarkRead)
            : item
        ))));
        if (row.sender_id !== userId) {
          if (shouldMarkRead) {
            requestAnimationFrame(() => {
              if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
              atLatestRef.current = true;
              setAtLatest(true);
            });
            queueMarkRead(conversationId);
            setNewWhileAway(0);
          } else {
            if (isDistinctMessage) setNewWhileAway((count) => count + 1);
          }
        }
      },
      (status) => {
        if (!active) return;
        setConnectionStatus(status === 'SUBSCRIBED' ? 'connected' : 'disconnected');
        if (status === 'SUBSCRIBED') {
          if (subscribedOnce) void refreshHistory();
          subscribedOnce = true;
        }
      },
    );
    void refreshHistory();

    return () => {
      active = false;
      if (refreshHistoryRef.current === refreshHistory) refreshHistoryRef.current = null;
      if (readTimerRef.current) clearTimeout(readTimerRef.current);
      unsubscribe();
    };
  }, [conversationId, otherUserId, conversationsLoading, queueMarkRead, userId]);

  useEffect(() => {
    if (!conversationId || !otherUserId || conversationsLoading) {
      setCanSend(null);
      setContactCheckFailed(false);
      contactCheckRef.current = null;
      return undefined;
    }
    let active = true;
    let request = null;
    let lastCheckAt = 0;
    const checkContact = async (force = false) => {
      if (!active) return;
      if (request) return request;
      const now = Date.now();
      if (!force && now - lastCheckAt < 900) return;
      lastCheckAt = now;
      setCanSend(null);
      setContactCheckFailed(false);
      request = (async () => {
        try {
          const { data, error } = await hasAcceptedContact(userId, otherUserId);
          if (!active) return;
          if (error) {
            setCanSend(null);
            setContactCheckFailed(true);
          } else {
            setCanSend(Boolean(data));
            setContactCheckFailed(false);
          }
        } catch {
          if (active) {
            setCanSend(null);
            setContactCheckFailed(true);
          }
        } finally {
          request = null;
        }
      })();
      return request;
    };
    contactCheckRef.current = checkContact;
    void checkContact(true);
    return () => {
      active = false;
      if (contactCheckRef.current === checkContact) contactCheckRef.current = null;
    };
  }, [conversationId, conversationsLoading, otherUserId, userId]);

  useEffect(() => {
    setSpaceShares([]);
    setSpaceSharesError(false);
    if (!conversationId || conversationsLoading) {
      setSpaceSharesLoading(Boolean(conversationId));
      return undefined;
    }
    if (!conversation) {
      setSpaceSharesLoading(false);
      setSpaceSharesError(true);
      return undefined;
    }

    let active = true;
    let requestInFlight = false;
    let refreshQueued = false;
    let subscribedOnce = false;
    setSpaceSharesLoading(true);

    const refreshShares = async () => {
      if (requestInFlight) {
        refreshQueued = true;
        return;
      }
      requestInFlight = true;
      try {
        do {
          refreshQueued = false;
          let result;
          try {
            result = await listConversationSpaceShares(conversationId);
          } catch {
            result = { data: null, error: true };
          }
          if (!active || currentConversationIdRef.current !== conversationId) break;
          if (result.error) {
            setSpaceSharesError(true);
          } else {
            setSpaceSharesError(false);
            setSpaceShares(result.data ?? []);
          }
          setSpaceSharesLoading(false);
        } while (active && refreshQueued);
      } finally {
        requestInFlight = false;
      }
    };

    const unsubscribe = subscribeToConversationSpaceShares(
      conversationId,
      () => {
        if (active && currentConversationIdRef.current === conversationId) void refreshShares();
      },
      (status) => {
        if (!active || status !== 'SUBSCRIBED') return;
        if (subscribedOnce && currentConversationIdRef.current === conversationId) {
          void refreshShares();
        }
        subscribedOnce = true;
      },
    );
    void refreshShares();

    return () => {
      active = false;
      unsubscribe();
    };
  }, [conversationId, conversationsLoading, conversation?.id, spaceSharesRefreshKey]);

  const respondToShareInvite = async (share, accept) => {
    if (respondingInviteId) return;
    setRespondingInviteId(share.invite_id);
    setSpaceShareActionFailed(false);
    try {
      const { error } = await respondToSpaceInvite({
        id: share.invite_id,
        workspace_id: share.workspace_id,
        space_name: share.workspace_name,
        role: share.role,
      }, accept);
      if (error) {
        setSpaceShareActionFailed(true);
      } else {
        setSpaceShares((current) => current.map((item) => item.id === share.id
          ? { ...item, invite_status: accept ? 'accepted' : 'declined', updated_at: new Date().toISOString() }
          : item));
      }
    } catch {
      setSpaceShareActionFailed(true);
    } finally {
      setRespondingInviteId(null);
    }
  };

  const sendExisting = useCallback(async (message) => {
    if (sendingRef.current || !conversationId || !userId) return;
    sendingRef.current = true;
    setSending(true);
    setMessages((current) => current.map((item) => (
      item.client_message_id === message.client_message_id
        ? { ...item, delivery: 'sending' }
        : item
    )));
    let data;
    let error;
    try {
      ({ data, error } = await sendMessage({
        conversationId,
        senderId: userId,
        body: message.body,
        clientMessageId: message.client_message_id,
      }));
    } catch (sendError) {
      error = sendError;
    }
    const stillOpen = currentConversationIdRef.current === conversationId;
    if (error) {
      if (stillOpen) {
        setMessages((current) => current.map((item) => (
          item.client_message_id === message.client_message_id
            ? { ...item, delivery: 'failed' }
            : item
        )));
        void contactCheckRef.current?.(true);
      }
    } else if (data) {
      if (stillOpen) setMessages((current) => mergeMessages(current, [data]));
      const mayMarkRead = stillOpen && atLatestRef.current && document.visibilityState === 'visible';
      setConversations((current) => sortConversations(current.map((item) => (
        item.id === conversationId
          ? applyLatestMessage(item, data, userId, mayMarkRead)
          : item
      ))));
      if (mayMarkRead) {
        queueMarkRead(conversationId);
      }
    }
    sendingRef.current = false;
    setSending(false);
  }, [conversationId, queueMarkRead, userId]);

  const submitMessage = useCallback(async () => {
    const body = draft.trim();
    if (!body || body.length > 4000 || sendingRef.current || canSend === false) return;
    const message = {
      id: `optimistic-${crypto.randomUUID()}`,
      conversation_id: conversationId,
      sender_id: userId,
      body,
      client_message_id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      delivery: 'sending',
    };
    setMessages((current) => mergeMessages(current, [message]));
    setDraft('');
    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    });
    await sendExisting(message);
  }, [canSend, conversationId, draft, sendExisting, userId]);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const nearLatest = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    setAtLatest(nearLatest);
    atLatestRef.current = nearLatest;
    if (nearLatest) {
      setNewWhileAway(0);
      if (messages.length) queueMarkRead(conversationId);
    } else if (readTimerRef.current) {
      clearTimeout(readTimerRef.current);
      readTimerRef.current = null;
    }
  };

  const openConversation = (id) => navigate(`/app/chat/${id}`);
  const showChat = Boolean(conversationId);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <PageHeader
        eyebrow={t('chat.eyebrow')}
        title={t('chat.title')}
        description={t('chat.description')}
        actions={(
          <SegmentedControl
            label={t('chat.views')}
            value={contactsView ? 'contacts' : 'messages'}
            onChange={(value) => navigate(value === 'contacts' ? '/app/contacts' : '/app/chat')}
            options={[
              { value: 'messages', label: t('chat.tab.messages'), icon: MessageCircle, ...(unreadCount > 0 ? { count: unreadCount > 99 ? '99+' : unreadCount } : {}) },
              { value: 'contacts', label: t('nav.contacts'), icon: ContactRound, ...(contactNotificationCount > 0 ? { count: contactNotificationCount > 99 ? '99+' : contactNotificationCount } : {}) },
            ]}
          />
        )}
      />
      {contactsView ? <ContactsPage embedded /> : (
      <Card padded={false} className="overflow-hidden">
        <div className="grid h-[min(74vh,760px)] min-h-[420px] grid-cols-1 lg:grid-cols-[17.5rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_15rem]">
          <aside className={cn('flex min-h-0 flex-col border-e border-ink-200 dark:border-ink-800', showChat && 'hidden lg:flex')}>
            <ConversationList
              conversations={conversations}
              selectedId={conversationId}
              loading={conversationsLoading}
              error={conversationsError}
              onSelect={openConversation}
              t={t}
              lang={lang}
            />
          </aside>

          <section className={cn('min-h-0 flex-col', showChat ? 'flex' : 'hidden lg:flex')} aria-label={t('chat.thread')}>
            {!showChat ? (
              <div className="flex flex-1 items-center justify-center p-8">
                <EmptyState icon={MessageCircle} title={t('chat.chooseConversation')} description={t('chat.chooseDescription')} />
              </div>
            ) : conversationsLoading || messagesLoading ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-sm text-ink-500" role="status">
                <Spinner className="size-5 text-brand-500" />{t('chat.loadingMessages')}
              </div>
            ) : messagesError ? (
              <div className="p-5"><Alert tone="error">{t('chat.messagesError')}</Alert></div>
            ) : (
              <>
                <header key={conversationId} className="ms-page flex items-center gap-3 border-b border-ink-200 px-3 py-3.5 dark:border-ink-800 sm:px-5">
                  <button type="button" className="rounded-lg p-2 text-ink-500 hover:bg-ink-100 dark:hover:bg-ink-800 lg:hidden" onClick={() => navigate('/app/chat')} aria-label={t('chat.back')}>
                    <ArrowLeft className="size-4 rtl:rotate-180" />
                  </button>
                  <Avatar name={displayName} src={conversation?.profile?.avatar_url || ''} size="sm" />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-semibold text-ink-900 dark:text-white">{displayName}</h2>
                    <p className="text-xs text-ink-500 dark:text-ink-400">{t('chat.privateConversation')}</p>
                  </div>
                  {canSend === true && (
                    <Button size="sm" variant="soft" icon={Share2} onClick={() => setShareModalOpen(true)}>
                      <span className="hidden sm:inline">{t('chat.share.action')}</span>
                    </Button>
                  )}
                  <span className="flex items-center gap-1.5 text-xs text-ink-400" title={t(connectionStatus === 'connected' ? 'chat.realtimeConnected' : 'chat.realtimeReconnecting')}>
                    {connectionStatus === 'connected' ? <Wifi className="size-3.5 text-mint-500" /> : <WifiOff className="size-3.5" />}
                    <span className="hidden sm:inline">{t(connectionStatus === 'connected' ? 'chat.live' : 'chat.reconnecting')}</span>
                  </span>
                </header>

                <div ref={scrollRef} onScroll={handleScroll} className="relative flex-1 space-y-3 overflow-y-auto px-3 py-5 sm:px-5">
                  {spaceSharesLoading && messages.length === 0 && spaceShares.length === 0 && (
                    <div className="flex justify-center py-2" role="status"><Spinner className="size-4 text-brand-500" /></div>
                  )}
                  {spaceSharesError && (
                    <div className="flex items-center gap-2">
                      <Alert tone="error" className="flex-1">{t('chat.share.error.events')}</Alert>
                      <Button size="sm" variant="secondary" onClick={() => setSpaceSharesRefreshKey((value) => value + 1)}>{t('chat.share.retry')}</Button>
                    </div>
                  )}
                  {spaceShareActionFailed && <Alert tone="error">{t('chat.share.error.response')}</Alert>}
                  {spaceShares.map((share) => {
                    const incoming = share.recipient_user_id === userId;
                    const sender = share.shared_by === userId ? t('chat.share.you') : displayName;
                    const recipient = share.recipient_user_id === userId ? t('chat.share.you') : displayName;
                    const pendingInvite = incoming && share.invite_status === 'pending';
                    return (
                      <article key={`share-${share.id}`} className="mx-auto w-full max-w-xl rounded-2xl border border-brand-200 bg-brand-50/80 p-4 text-ink-800 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-ink-100">
                        <div className="flex items-start gap-3">
                          <Share2 className="mt-0.5 size-4 shrink-0 text-brand-600 dark:text-brand-300" />
                          <div className="min-w-0 flex-1 space-y-1 text-sm">
                            <p className="font-semibold">{t('chat.share.eventTitle')}</p>
                            <p className="break-words">{share.workspace_name}</p>
                            <p className="text-xs text-ink-600 dark:text-ink-300">{t('chat.share.participants', { sender, recipient })}</p>
                            <p className="text-xs text-ink-600 dark:text-ink-300">{t('chat.share.eventPermission', { permission: t(share.role === 'share_only' ? 'chat.share.shareOnly' : share.role === 'editor' ? 'chat.share.editor' : 'chat.share.viewer') })}</p>
                            {share.role === 'share_only' && <p className="text-xs text-ink-600 dark:text-ink-300">{t('chat.share.eventShareOnly')}</p>}
                            <p className="text-xs font-medium">{t(`chat.share.status.${share.invite_status}`)}</p>
                          </div>
                        </div>
                        {pendingInvite && (
                          <div className="mt-3 flex justify-end gap-2">
                            <Button size="sm" variant="secondary" loading={respondingInviteId === share.invite_id} disabled={Boolean(respondingInviteId)} onClick={() => void respondToShareInvite(share, false)}>{t('chat.share.decline')}</Button>
                            <Button size="sm" loading={respondingInviteId === share.invite_id} disabled={Boolean(respondingInviteId)} onClick={() => void respondToShareInvite(share, true)}>{t('chat.share.accept')}</Button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                  {messages.length === 0 && spaceShares.length === 0 ? (
                    <div className="grid h-full place-items-center">
                      <EmptyState icon={MessageCircle} title={t('chat.noMessages')} description={t('chat.firstMessage')} />
                    </div>
                  ) : messages.map((message) => {
                    const mine = message.sender_id === userId;
                    return (
                      <div key={message.id} className={cn('ms-item-in flex', mine ? 'justify-end' : 'justify-start')}>
                        <div className={cn(
                          'max-w-[88%] rounded-xl px-3.5 py-2.5 sm:max-w-[70%]',
                          mine
                            ? 'bg-brand-500/12 text-ink-900 dark:bg-brand-500/25 dark:text-white'
                            : 'bg-ink-100 text-ink-800 dark:bg-ink-850 dark:text-ink-100',
                        )}>
                          <p className="break-words whitespace-pre-wrap text-sm leading-relaxed">{message.body}</p>
                          <div className={cn('mt-1 flex items-center justify-end gap-1.5 text-[10px]', mine ? 'text-ink-500 dark:text-ink-300' : 'text-ink-400')}>
                            <time dateTime={message.created_at}>{timeLabel(message.created_at, locale)}</time>
                            {mine && message.delivery === 'sending' && <Spinner className="size-3" />}
                            {mine && message.delivery === 'sent' && <CheckCheck className="size-3" aria-label={t('chat.sent')} />}
                            {mine && message.delivery === 'failed' && (
                              <button type="button" className="font-semibold underline disabled:cursor-not-allowed disabled:opacity-50" disabled={canSend !== true} onClick={() => void sendExisting(message)}>
                                {t('chat.retry')}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {newWhileAway > 0 && !atLatest && (
                  <div className="flex justify-center border-t border-ink-100 p-2 dark:border-ink-800">
                    <Button size="sm" variant="soft" onClick={() => {
                      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
                      atLatestRef.current = true;
                      setAtLatest(true);
                      setNewWhileAway(0);
                      queueMarkRead(conversationId);
                    }}>{t('chat.newMessages', { count: newWhileAway })}</Button>
                  </div>
                )}

                {canSend === false && (
                  <div className="border-t border-ink-100 px-4 py-3 dark:border-ink-800">
                    <p className="text-center text-sm text-ink-500 dark:text-ink-400">{t('chat.contactRemoved')}</p>
                  </div>
                )}
                {contactCheckFailed && (
                  <div className="flex flex-col items-center gap-2 border-t border-ink-100 px-4 py-3 dark:border-ink-800 sm:flex-row sm:justify-center">
                    <Alert tone="error">{t('chat.contactCheckFailed')}</Alert>
                    <Button size="sm" variant="secondary" onClick={() => void contactCheckRef.current?.(true)}>
                      {t('chat.retryCheck')}
                    </Button>
                  </div>
                )}
                {canSend === null && !contactCheckFailed && (
                  <p className="border-t border-ink-100 px-4 py-2 text-center text-xs text-ink-500 dark:border-ink-800 dark:text-ink-400" role="status">
                    {t('chat.checkingContact')}
                  </p>
                )}
                {canSend !== false && (
                  <form className="px-3 pt-2 pb-3 sm:px-4" onSubmit={(event) => { event.preventDefault(); void submitMessage(); }}>
                    <div className="flex items-end gap-2 rounded-xl border border-ink-200 bg-white p-2 transition focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-500/10 dark:border-ink-700 dark:bg-ink-850">
                    <textarea
                      rows={1}
                      maxLength={4000}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          void submitMessage();
                        }
                      }}
                      placeholder={t('chat.messagePlaceholder')}
                      aria-label={t('chat.messagePlaceholder')}
                      className="max-h-32 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[13.5px] text-ink-800 placeholder:text-ink-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-ink-100"
                      disabled={canSend !== true || sending}
                    />
                    <Button type="submit" icon={Send} loading={sending} disabled={!draft.trim() || canSend !== true} aria-label={t('chat.send')} className="size-9 px-0 rtl:[&>svg]:-scale-x-100" />
                    </div>
                    <p className="mt-1.5 px-1 text-[11px] text-ink-500">{t('chat.composerHint')}</p>
                  </form>
                )}
              </>
            )}
          </section>
          <aside className="hidden min-h-0 flex-col border-s border-ink-200 p-4 xl:flex dark:border-ink-800" aria-label={t('chat.details')}>
            <h2 className="text-base font-semibold text-ink-900 dark:text-white">{t('chat.details')}</h2>
            {showChat && conversation ? (
              <>
                <div className="mt-5 flex flex-col items-center text-center">
                  <Avatar name={displayName} src={conversation?.profile?.avatar_url || ''} size="lg" />
                  <p className="mt-3 max-w-full truncate text-[15px] font-semibold text-ink-900 dark:text-white">{displayName}</p>
                  <p className="text-xs text-ink-500 dark:text-ink-400">{t('chat.privateConversation')}</p>
                  <span className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-ink-100 px-2 py-0.5 text-[11px] text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                    {connectionStatus === 'connected' ? <Wifi className="size-3 text-mint-500" /> : <WifiOff className="size-3" />}
                    {t(connectionStatus === 'connected' ? 'chat.live' : 'chat.reconnecting')}
                  </span>
                </div>
                <div className="mt-5 space-y-2 border-t border-ink-200 pt-4 dark:border-ink-800">
                  {canSend === true && (
                    <Button variant="secondary" icon={Share2} className="w-full" onClick={() => setShareModalOpen(true)}>{t('chat.share.action')}</Button>
                  )}
                  <Button variant="ghost" icon={ContactRound} className="w-full" onClick={() => navigate('/app/contacts')}>{t('chat.openContacts')}</Button>
                </div>
              </>
            ) : (
              <p className="mt-4 text-xs text-ink-500 dark:text-ink-400">{t('chat.chooseDescription')}</p>
            )}
          </aside>
        </div>
      </Card>
      )}
      <ShareSpaceModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        conversationId={conversationId}
        recipientUserId={otherUserId}
        userId={userId}
        t={t}
        onShared={() => setSpaceSharesRefreshKey((value) => value + 1)}
      />
    </div>
  );
}
