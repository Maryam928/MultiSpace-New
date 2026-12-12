import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CalendarClock, HardDrive, Sparkles, CheckCheck, AlertTriangle, UserPlus } from 'lucide-react';
import Dropdown from '../ui/Dropdown';
import IconButton from '../ui/IconButton';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { useIntegrations } from '../../contexts/IntegrationsContext';
import { INTEGRATIONS } from '../../services/integrations.service';
import BrandAppIcon from '../../features/shortcuts/components/BrandAppIcon';
import { useT } from '../../contexts/LanguageContext';
import { STORAGE_QUOTA_BYTES } from '../../lib/constants';
import { formatRelative } from '../../utils/format';
import { cn } from '../../utils/cn';
import { useScheduleAlerts } from '../../features/scheduler/useScheduleAlerts';

const READ_KEY = 'ms-read-notifications';
const NOTIF_PREFS_KEY = 'ms-notifications';

function readIds() {
  try {
    const raw = localStorage.getItem(READ_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

function readPrefs() {
  try {
    const raw = localStorage.getItem(NOTIF_PREFS_KEY);
    return raw ? { deadlines: true, storage: true, weekly: false, ...JSON.parse(raw) } : { deadlines: true, storage: true, weekly: false };
  } catch {
    return { deadlines: true, storage: true, weekly: false };
  }
}

const TYPE_STYLE = {
  overdue:  { icon: AlertTriangle, className: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300' },
  deadline: { icon: CalendarClock, className: 'bg-peach-50 text-peach-600 dark:bg-peach-500/15 dark:text-peach-300' },
  storage:  { icon: HardDrive,     className: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300' },
  info:     { icon: Sparkles,      className: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300' },
  invite:   { icon: UserPlus,      className: 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300' },
};

/**
 * Real Smart Notifications generated from live Supabase workspaces, tasks, deadlines, and storage usage.
 */
export default function NotificationsMenu() {
  const { workspaces, tasks, files, incomingInvites } = useWorkspaces();
  const { notifications: appNotifications, markRead: markAppRead } = useIntegrations();
  const { lang, t } = useT();
  const isAr = lang === 'ar';
  const navigate = useNavigate();

  const [readSet, setReadSet] = useState(readIds);
  const [deadlinePrefOn] = useState(() => readPrefs().deadlines);
  // Schedule alerts (Important Event preparation, impossible deadlines, conflicts,
  // work that no longer fits) follow the same "deadline reminders" preference.
  const scheduleAlerts = useScheduleAlerts(tasks, t, lang, deadlinePrefOn);

  const spaceMap = useMemo(() => new Map(workspaces.map((w) => [w.id, w.name])), [workspaces]);

  const items = useMemo(() => {
    const prefs = readPrefs();
    const list = [];
    const now = new Date();
    const todayStr = now.toDateString();

    if (prefs.deadlines) {
      tasks.forEach((tk) => {
        if (tk.status === 'done' || tk.status === 'cancelled') return;
        const due = tk.deadline || tk.due_at;
        if (!due) return;
        const d = new Date(due);
        if (Number.isNaN(d.getTime())) return;

        if (d.toDateString() === todayStr) {
          list.push({
            id: `due-today-${tk.id}`,
            type: 'deadline',
            title: isAr ? `تستحق اليوم: ${tk.title}` : `Due today: ${tk.title}`,
            workspace_id: tk.workspace_id,
            to: tk.workspace_id ? `/app/w/${tk.workspace_id}/tasks` : '/app/tasks',
            created_at: due,
          });
        } else if (d < now) {
          list.push({
            id: `overdue-${tk.id}`,
            type: 'overdue',
            title: isAr ? `مهمة متأخرة: ${tk.title}` : `Overdue: ${tk.title}`,
            workspace_id: tk.workspace_id,
            to: tk.workspace_id ? `/app/w/${tk.workspace_id}/tasks` : '/app/tasks',
            created_at: due,
          });
        }
      });
    }

    if (prefs.storage) {
      const usedBytes = files.reduce((s, f) => s + (f.file_size || 0), 0);
      const pct = (usedBytes / STORAGE_QUOTA_BYTES) * 100;
      if (pct >= 80) {
        list.push({
          id: `storage-80-${Math.floor(pct)}`,
          type: 'storage',
          title: isAr
            ? `تنبيه التخزين: تم استخدام ${Math.round(pct)}% من المساحة`
            : `Storage alert: ${Math.round(pct)}% of quota used`,
          workspace_id: null,
          to: '/app/resources',
          created_at: now.toISOString(),
        });
      }
    }

    const invites = incomingInvites.map((invite) => ({
      id: `invite-${invite.id}`,
      type: 'invite',
      title: t('invites.banner.item', {
        name: invite.inviter_name || t('invites.someone'),
        space: invite.space_name || '',
      }),
      workspace_id: null,
      to: '/app/spaces',
      created_at: invite.created_at,
    }));

    // Real notifications from connected accounts (Gmail, GitHub, Drive). Read state lives in the DB.
    const fromApps = appNotifications.slice(0, 20).map((n) => {
      // MultiSpace's own task notifications (assigned / everyone finished): translated here.
      if (n.app_id === 'multispace') {
        const meta = n.source_metadata || {};
        const key = meta.kind === 'task_completed' ? 'tasks.assignees.notif.completed' : 'tasks.assignees.notif.assigned';
        return {
          id: `app-${n.id}`,
          appNotificationId: n.id,
          type: 'app',
          title: t(key, { title: meta.task_title || n.title }),
          body: null,
          app_name: 'MultiSpace',
          app_url: '',
          externalUrl: null,
          isRead: n.is_read,
          workspace_id: meta.workspace_id || null,
          to: meta.workspace_id ? `/app/w/${meta.workspace_id}/tasks` : '/app/tasks',
          created_at: n.created_at,
        };
      }
      return {
        id: `app-${n.id}`,
        appNotificationId: n.id,
        type: 'app',
        title: n.title,
        body: n.body,
        app_name: INTEGRATIONS[n.app_id]?.label || n.app_id,
        app_url: INTEGRATIONS[n.app_id]?.siteUrl || '',
        externalUrl: n.destination_url,
        isRead: n.is_read,
        workspace_id: null,
        created_at: n.created_at,
      };
    });

    const combined = [...invites, ...fromApps, ...list, ...scheduleAlerts];
    combined.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    return combined.slice(0, 15);
  }, [tasks, files, incomingInvites, appNotifications, t, isAr, scheduleAlerts]);

  const isItemRead = (n) => (n.type === 'app' ? n.isRead : readSet.has(n.id));
  const unread = items.filter((n) => !isItemRead(n)).length;

  function persistRead(nextSet) {
    setReadSet(nextSet);
    try {
      localStorage.setItem(READ_KEY, JSON.stringify([...nextSet]));
    } catch {}
  }

  function open(item, close) {
    if (item.type === 'app') {
      if (!item.isRead) markAppRead([item.appNotificationId]);
      close();
      if (item.externalUrl && /^https:\/\//.test(item.externalUrl)) {
        window.open(item.externalUrl, '_blank', 'noopener,noreferrer');
      } else if (item.to) {
        navigate(item.to);
      }
      return;
    }
    const next = new Set(readSet);
    next.add(item.id);
    persistRead(next);
    close();
    navigate(item.to || '/app');
  }

  function markAllRead() {
    const next = new Set(readSet);
    items.forEach((n) => n.type !== 'app' && next.add(n.id));
    persistRead(next);
    markAppRead(items.filter((n) => n.type === 'app' && !n.isRead).map((n) => n.appNotificationId));
  }

  return (
    <Dropdown
      width="w-[22rem] max-w-[calc(100vw-2rem)]"
      trigger={({ toggle }) => <IconButton icon={Bell} label={t('topbar.notifications')} badge={unread} onClick={toggle} />}
    >
      {({ close }) => (
        <div>
          <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3 dark:border-ink-800">
            <p className="text-sm font-semibold text-ink-900 dark:text-white">{t('topbar.notifications')}</p>
            <button
              type="button"
              disabled={unread === 0}
              onClick={markAllRead}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 disabled:opacity-40 dark:text-brand-300"
            >
              <CheckCheck className="size-3.5" /> {isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}
            </button>
          </div>
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <Sparkles className="mx-auto mb-2 size-6 text-brand-400" />
              <p className="text-sm font-medium text-ink-700 dark:text-ink-200">
                {isAr ? 'كل شيء على ما يرام!' : 'All caught up!'}
              </p>
              <p className="mt-0.5 text-xs text-ink-400">
                {isAr ? 'لا توجد مهام متأخرة أو تنبيهات تخزين.' : 'No overdue deadlines or storage alerts.'}
              </p>
            </div>
          ) : (
            <ul className="max-h-96 overflow-y-auto py-1">
              {items.map((n) => {
                const isRead = isItemRead(n);
                const style = TYPE_STYLE[n.type] || TYPE_STYLE.info;
                const Icon = style.icon;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => open(n, close)}
                      className="flex w-full gap-3 px-4 py-3 text-start transition hover:bg-ink-50 dark:hover:bg-ink-800"
                    >
                      {n.type === 'app' ? (
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white p-1.5 shadow-xs ring-1 ring-ink-100 dark:bg-ink-800 dark:ring-ink-700">
                          <BrandAppIcon url={n.app_url} name={n.app_name} iconKey={n.app_icon} className="size-5" />
                        </span>
                      ) : (
                        <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', style.className)}>
                          <Icon className="size-4" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className={cn('block text-sm leading-tight', isRead ? 'text-ink-600 dark:text-ink-300' : 'font-semibold text-ink-900 dark:text-white')}>
                          {n.title}
                        </span>
                        {n.subtitle && (
                          <span className="mt-0.5 line-clamp-1 block text-xs text-ink-500 dark:text-ink-400">
                            {n.subtitle}
                          </span>
                        )}
                        <span className="mt-0.5 block text-[11px] text-ink-400">
                          {n.workspace_id ? `${spaceMap.get(n.workspace_id) || 'Space'} · ` : ''}
                          {formatRelative(n.created_at)}
                        </span>
                      </span>
                      {!isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" aria-label="Unread" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Dropdown>
  );
}
