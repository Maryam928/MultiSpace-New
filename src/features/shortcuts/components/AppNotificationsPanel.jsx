import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { useIntegrations } from '../../../contexts/IntegrationsContext';
import { INTEGRATIONS } from '../../../services/integrations.service';
import { useT } from '../../../contexts/LanguageContext';
import { formatRelative } from '../../../utils/format';
import { cn } from '../../../utils/cn';

/**
 * Real notifications for one app (rows from public.app_notifications).
 * `appId` null → the app has no integration, so we say so instead of inventing any.
 */
export default function AppNotificationsPanel({ appId, appName, connected, compact = false }) {
  const { notifications, markRead } = useIntegrations();
  const { lang } = useT();
  const isAr = lang === 'ar';

  const list = appId ? notifications.filter((n) => n.app_id === appId) : [];
  const unread = list.filter((n) => !n.is_read);

  function open(n) {
    if (!n.is_read) markRead([n.id]);
    if (n.destination_url && /^https:\/\//.test(n.destination_url)) {
      window.open(n.destination_url, '_blank', 'noopener,noreferrer');
    }
  }

  let emptyText = null;
  if (!appId) {
    emptyText = isAr
      ? `${appName} لا يوفّر تنبيهات يمكن قراءتها من خارجه. التنبيهات الحقيقية متاحة حالياً لـ ${Object.values(INTEGRATIONS).map((i) => i.label).join('، ')}.`
      : `${appName} doesn't offer notifications that other sites can read. Real notifications are available for ${Object.values(INTEGRATIONS).map((i) => i.label).join(', ')}.`;
  } else if (!connected) {
    emptyText = isAr ? 'اربط الحساب لتظهر تنبيهاته الحقيقية هنا.' : 'Connect the account to see its real notifications here.';
  } else if (list.length === 0) {
    emptyText = isAr ? 'لا توجد تنبيهات جديدة.' : 'No new notifications.';
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-100 px-4 py-2.5 dark:border-ink-800">
        <p className="flex items-center gap-1.5 text-xs font-bold text-ink-900 dark:text-white">
          <Bell className="size-3.5 text-brand-500" />
          {isAr ? 'التنبيهات' : 'Notifications'}
          {unread.length > 0 && (
            <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{unread.length}</span>
          )}
        </p>
        <button
          type="button"
          disabled={unread.length === 0}
          onClick={() => markRead(unread.map((n) => n.id))}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:text-brand-700 disabled:opacity-40 dark:text-brand-300"
        >
          <CheckCheck className="size-3.5" /> {isAr ? 'قراءة الكل' : 'Mark all read'}
        </button>
      </div>

      {emptyText ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-8 text-center">
          <BellOff className="size-6 text-ink-300 dark:text-ink-600" />
          <p className="text-xs leading-relaxed text-ink-500 dark:text-ink-400">{emptyText}</p>
        </div>
      ) : (
        <ul className={cn('min-h-0 flex-1 divide-y divide-ink-100 overflow-y-auto dark:divide-ink-800', compact && 'max-h-64')}>
          {list.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => open(n)}
                className="flex w-full gap-2.5 px-4 py-3 text-start transition hover:bg-ink-50 dark:hover:bg-ink-800/60"
              >
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.is_read ? 'bg-transparent' : 'bg-brand-500')} />
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-xs leading-snug', n.is_read ? 'text-ink-600 dark:text-ink-300' : 'font-bold text-ink-900 dark:text-white')}>
                    {n.title}
                  </span>
                  {n.body && <span className="mt-0.5 block line-clamp-2 text-[11px] text-ink-500 dark:text-ink-400">{n.body}</span>}
                  <span className="mt-1 block text-[10px] text-ink-400">{formatRelative(new Date(n.created_at))}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
