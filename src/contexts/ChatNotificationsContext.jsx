import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { useT } from './LanguageContext';
import { getRelatedProfiles, getUnreadMessageCounts, subscribeToIncomingMessages } from '../services/chat.service';
import { cn } from '../utils/cn';

const ChatNotificationsContext = createContext(null);

function currentConversationFromPath(pathname) {
  return pathname.match(/^\/app\/chat\/([^/]+)\/?$/)?.[1] ?? null;
}

export function ChatNotificationsProvider({ children }) {
  const { user } = useAuth();
  const { t } = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const userId = user?.id ?? null;
  const [unreadByConversation, setUnreadByConversation] = useState({});
  const [notifications, setNotifications] = useState([]);
  const requestRef = useRef(null);
  const userIdRef = useRef(userId);
  const routeRef = useRef(location.pathname);
  const translationRef = useRef(t);
  const seenMessageIdsRef = useRef(new Set());
  const seenMessageOrderRef = useRef([]);
  const profileCacheRef = useRef(new Map());
  const notificationTimersRef = useRef(new Map());

  userIdRef.current = userId;
  routeRef.current = location.pathname;
  translationRef.current = t;

  const refreshUnreadCount = useCallback(() => {
    if (!userId) {
      setUnreadByConversation({});
      return Promise.resolve();
    }

    const activeRequest = requestRef.current;
    if (activeRequest?.userId === userId) {
      activeRequest.queued = true;
      return activeRequest.promise;
    }

    const request = { userId, active: true, queued: false, promise: null };
    request.promise = (async () => {
      do {
        request.queued = false;
        let result;
        try {
          result = await getUnreadMessageCounts(userId);
        } catch {
          result = { data: null, error: true };
        }
        if (!request.active || userIdRef.current !== userId) break;
        if (!result.error) setUnreadByConversation(result.data ?? {});
      } while (request.queued && request.active && userIdRef.current === userId);
    })().finally(() => {
      if (requestRef.current === request) requestRef.current = null;
    });
    requestRef.current = request;
    return request.promise;
  }, [userId]);

  const dismissNotification = useCallback((messageId) => {
    const timer = notificationTimersRef.current.get(messageId);
    if (timer) window.clearTimeout(timer);
    notificationTimersRef.current.delete(messageId);
    setNotifications((current) => current.filter((item) => item.id !== messageId));
  }, []);

  useEffect(() => {
    const previousRequest = requestRef.current;
    if (previousRequest) previousRequest.active = false;
    requestRef.current = null;
    setUnreadByConversation({});
    setNotifications([]);
    seenMessageIdsRef.current.clear();
    seenMessageOrderRef.current = [];
    profileCacheRef.current.clear();
    notificationTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    notificationTimersRef.current.clear();

    if (!userId) return undefined;

    let active = true;
    let subscribedOnce = false;
    void refreshUnreadCount();

    const showIncomingMessage = async (message) => {
      if (!active || userIdRef.current !== userId || !message || message.sender_id === userId) return;
      const messageId = message.id || message.client_message_id;
      if (!messageId || seenMessageIdsRef.current.has(messageId)) return;
      seenMessageIdsRef.current.add(messageId);
      seenMessageOrderRef.current.push(messageId);
      if (seenMessageOrderRef.current.length > 500) {
        const expired = seenMessageOrderRef.current.shift();
        seenMessageIdsRef.current.delete(expired);
      }

      void refreshUnreadCount();
      if (currentConversationFromPath(routeRef.current) === message.conversation_id) return;

      let senderName = profileCacheRef.current.get(message.sender_id);
      if (!senderName) {
        try {
          const { data, error } = await getRelatedProfiles([message.sender_id]);
          if (!error && data?.[0]?.display_name) {
            senderName = data[0].display_name;
            profileCacheRef.current.set(message.sender_id, senderName);
          }
        } catch {
          // Keep the localized fallback when safe profile lookup is unavailable.
        }
      }

      if (!active || userIdRef.current !== userId
        || currentConversationFromPath(routeRef.current) === message.conversation_id) return;

      setNotifications((current) => [
        ...current.slice(-2),
        {
          id: messageId,
          conversationId: message.conversation_id,
          title: translationRef.current('chat.notification.title', {
            sender: senderName || translationRef.current('chat.unknownUser'),
          }),
          preview: String(message.body ?? '').trim().slice(0, 120),
        },
      ]);
      const timer = window.setTimeout(() => dismissNotification(messageId), 7000);
      notificationTimersRef.current.set(messageId, timer);
    };

    const unsubscribe = subscribeToIncomingMessages(userId, showIncomingMessage, (status) => {
      if (!active || userIdRef.current !== userId || status !== 'SUBSCRIBED') return;
      if (subscribedOnce) void refreshUnreadCount();
      subscribedOnce = true;
    });

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshUnreadCount();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      notificationTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      notificationTimersRef.current.clear();
    };
  }, [userId, refreshUnreadCount, dismissNotification]);

  const unreadCount = useMemo(
    () => Object.values(unreadByConversation).reduce((total, count) => total + count, 0),
    [unreadByConversation],
  );

  const value = useMemo(() => ({ unreadCount, refreshUnreadCount }), [unreadCount, refreshUnreadCount]);

  return (
    <ChatNotificationsContext.Provider value={value}>
      {children}
      {notifications.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:end-4 sm:items-end">
          {notifications.map((notification) => (
            <article key={notification.id} role="status" className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-ink-200 bg-white p-3 shadow-lift dark:border-ink-700 dark:bg-ink-850">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink-900 dark:text-white">{notification.title}</p>
                {notification.preview && <p className="mt-0.5 break-words text-sm text-ink-500 dark:text-ink-400">{notification.preview}</p>}
                <button
                  type="button"
                  onClick={() => {
                    navigate(`/app/chat/${notification.conversationId}`);
                    dismissNotification(notification.id);
                  }}
                  className="mt-2 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
                >
                  {t('chat.notification.open')}
                </button>
              </div>
              <button
                type="button"
                onClick={() => dismissNotification(notification.id)}
                className={cn('rounded-lg px-2 py-1 text-xs text-ink-400 transition hover:bg-ink-100 dark:hover:bg-ink-700')}
                aria-label={t('chat.notification.dismiss')}
              >
                {t('chat.notification.dismiss')}
              </button>
            </article>
          ))}
        </div>
      )}
    </ChatNotificationsContext.Provider>
  );
}

export function useChatNotifications() {
  const context = useContext(ChatNotificationsContext);
  if (!context) throw new Error('useChatNotifications must be used within ChatNotificationsProvider');
  return context;
}
