import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CalendarClock, HardDrive, Sparkles, CheckCheck, AlertTriangle, UserPlus } from 'lucide-react';
import Dropdown from '../ui/Dropdown';
import IconButton from '../ui/IconButton';
import { useAccountPreferences } from '../../contexts/AccountPreferences';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { useIntegrations } from '../../contexts/IntegrationsContext';
import { INTEGRATIONS } from '../../services/integrations.service';
import BrandAppIcon from '../../features/shortcuts/components/BrandAppIcon';
import { useT } from '../../contexts/LanguageContext';
import { STORAGE_QUOTA_BYTES } from '../../lib/constants';
import { formatRelative } from '../../utils/format';
import { cn } from '../../utils/cn';
import { useScheduleAlerts } from '../../features/scheduler/useScheduleAlerts';
import WorkspaceIcon from '../../features/workspaces/components/WorkspaceIcon';

const READ_KEY = 'ms-read-notifications';

function readIds() {
  try {
    const raw = localStorage.getItem(READ_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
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
  const { workspaces, tasks, planningTasks, planningExcludedIds, files, incomingInvites } = useWorkspaces();
  const { notifications: appNotifications, markRead: markAppRead } = useIntegrations();
  const { lang, t } = useT();
  const isAr = lang === 'ar';
  const navigate = useNavigate();

  const [readSet, setReadSet] = useState(readIds);
  const { notifications: prefs } = useAccountPreferences();
  const deadlinePrefOn = prefs.deadlines;
  // Schedule alerts (Important Event preparation, impossible deadlines, conflicts,
  // work that no longer fits) follow the same "deadline reminders" preference.
  // Planning alerts follow the global plan: no isolated or suspended Spaces.
  const scheduleAlerts = useScheduleAlerts(planningTasks, t, lang, deadlinePrefOn, planningExcludedIds);

  const spaceMap = useMemo(() => new Map(workspaces.map((w) => [w.id, w.name])), [workspaces]);
  const spaceById = useMemo(() => new Map(workspaces.map((w) => [String(w.id), w])), [workspaces]);

  const items = useMemo(() => {
    const list = [];
    const now = new Date();
    const todayStr = now.toDateString();

    // A suspended Space is frozen (nothing can be done there), so its due /
    // overdue reminders wait until it is resumed. Isolated Spaces keep them.
    const suspendedSpaceIds = new Set(workspaces.filter((w) => w.is_suspended).map((w) => String(w.id)));

    if (prefs.deadlines) {
      tasks.forEach((tk) => {
        if (tk.status === 'done' || tk.status === 'cancelled') return;
        if (tk.workspace_id && suspendedSpaceIds.has(String(tk.workspace_id))) return;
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
      title: t(invite.role === 'share_only' ? 'invites.banner.item.shareOnly' : 'invites.banner.item', {
        name: invite.inviter_name || t('invites.someone'),
        space: invite.space_name || '',
      }),
      workspace_id: null,
      to: '/app/spaces',
      created_at: invite.created_at,
    }));

    // Real notifications from connected accounts (Gmail, GitHub, Drive). Read state lives in the DB.
    const fromApps = appNotifications.map((n) => {
      // MultiSpace's own task notifications (assigned / everyone finished): translated here.
      if (n.app_id === 'multispace' && n.source_metadata?.kind === 'invite_accepted') {
        const meta = n.source_metadata;
        return {
          id: `app-${n.id}`,
          appNotificationId: n.id,
          type: 'app',
          title: t(meta.role === 'share_only' ? 'invites.notif.acceptedCopy' : 'invites.notif.accepted', {
            name: meta.accepted_name || t('invites.someone'),
            space: meta.space_name || '',
          }),
          body: null,
          app_name: 'MultiSpace',
          app_url: '',
          externalUrl: null,
          isRead: n.is_read,
          workspace_id: meta.workspace_id || null,
          to: meta.workspace_id ? `/app/w/${meta.workspace_id}` : '/app/spaces',
          created_at: n.created_at,
        };
      }
      if (n.app_id === 'multispace' && (n.source_metadata?.kind === 'space_suspended' || n.source_metadata?.kind === 'space_resumed')) {
        const meta = n.source_metadata;
        const suspended = meta.kind === 'space_suspended';
        return {
          id: `app-${n.id}`,
          appNotificationId: n.id,
          type: 'app',
          title: t(suspended ? 'spacePrefs.notif.suspended' : 'spacePrefs.notif.resumed', {
            space: meta.space_name || '',
            name: meta.owner_name || t('invites.someone'),
          }),
          body: null,
          app_name: 'MultiSpace',
          app_url: '',
          externalUrl: null,
          isRead: n.is_read,
          workspace_id: meta.workspace_id || null,
          to: meta.workspace_id ? `/app/w/${meta.workspace_id}` : '/app/spaces',
          created_at: n.created_at,
        };
      }
      if (n.app_id === 'multispace' && n.source_metadata?.kind === 'share_update') {
        const meta = n.source_metadata;
        return {
          id: `app-${n.id}`,
          appNotificationId: n.id,
          type: 'app',
          title: t('share.notif.update', { space: meta.space_name || '' }),
          body: null,
          app_name: 'MultiSpace',
          app_url: '',
          externalUrl: null,
          isRead: n.is_read,
          workspace_id: meta.workspace_id || null,
          to: meta.workspace_id ? `/app/w/${meta.workspace_id}` : '/app/spaces',
          created_at: n.created_at,
        };
      }
      if (n.app_id === 'multispace') {
        const meta = n.source_metadata || {};
        const key = meta.kind === 'task_completed'
          ? 'tasks.assignees.notif.completed'
          : meta.kind === 'task_part_done'
            ? 'tasks.assignees.notif.partDone'
            : 'tasks.assignees.notif.assigned';
        return {
          id: `app-${n.id}`,
          appNotificationId: n.id,
          type: 'app',
          title: t(key, { title: meta.task_title || n.title, name: meta.person_name || t('tasks.assignees.unknownMember') }),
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
        fromConnectedApp: true,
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

    // MultiSpace's own notifications and those from connected apps live in separate tabs.
    const byDate = (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0);
    const site = [...invites, ...fromApps.filter((n) => !n.fromConnectedApp), ...list, ...scheduleAlerts].sort(byDate).slice(0, 15);
    const apps = fromApps.filter((n) => n.fromConnectedApp).sort(byDate).slice(0, 15);
    return { site, apps };
  }, [tasks, workspaces, files, incomingInvites, appNotifications, t, isAr, scheduleAlerts]);

  const isItemRead = (n) => (n.type === 'app' ? n.isRead : readSet.has(n.id));
  const siteUnread = items.site.filter((n) => !isItemRead(n)).length;
  const appsUnread = items.apps.filter((n) => !isItemRead(n)).length;
  const [tab, setTab] = useState('site');
  const shown = tab === 'apps' ? items.apps : items.site;
  const unread = tab === 'apps' ? appsUnread : siteUnread;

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

  // Marks only the open tab as read.
  function markAllRead() {
    const next = new Set(readSet);
    shown.forEach((n) => n.type !== 'app' && next.add(n.id));
    persistRead(next);
    const ids = shown.filter((n) => n.type === 'app' && !n.isRead).map((n) => n.appNotificationId);
    if (ids.length) markAppRead(ids);
  }

  // Opens on MultiSpace, unless only the apps tab has something new.
  function openMenu(toggle) {
    setTab(siteUnread === 0 && appsUnread > 0 ? 'apps' : 'site');
    toggle();
  }

  return (
    <Dropdown
      width="w-[22rem] max-w-[calc(100vw-2rem)]"
      // Phones: pin the menu to the screen edges so it never spills off-screen.
      className="max-sm:fixed max-sm:start-3 max-sm:end-3 max-sm:top-20 max-sm:w-auto max-sm:max-w-none"
      trigger={({ toggle }) => (
        // The number counts MultiSpace only; new app notifications show as a small dot.
        <span className="relative inline-flex">
          <IconButton icon={Bell} label={t('topbar.notifications')} badge={siteUnread} onClick={() => openMenu(toggle)} />
          {siteUnread === 0 && appsUnread > 0 && (
            <span
              className="pointer-events-none absolute end-1.5 top-1.5 size-2 rounded-full bg-brand-500 ring-2 ring-white dark:ring-ink-900"
              title={t('notif.apps.newDot')}
              aria-label={t('notif.apps.newDot')}
            />
          )}
        </span>
      )}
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
          <div role="tablist" aria-label={t('notif.tabs.label')} className="flex gap-1 border-b border-ink-100 px-3 py-2 dark:border-ink-800">
            {[
              { id: 'site', label: t('notif.tabs.site'), count: siteUnread },
              { id: 'apps', label: t('notif.tabs.apps'), count: appsUnread },
            ].map((option) => {
              const active = tab === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(option.id)}
                  className={cn(
                    'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                    active
                      ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200'
                      : 'text-ink-500 hover:bg-ink-50 hover:text-ink-700 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-200',
                  )}
                >
                  {option.label}
                  {option.count > 0 && (
                    <span
                      className={cn('min-w-4 rounded-full px-1 text-[10px] leading-4', active ? 'bg-brand-600 text-on-brand' : 'bg-ink-200 text-ink-700 dark:bg-ink-700 dark:text-ink-100')}
                      aria-label={t('notif.tabs.unread', { n: option.count })}
                    >
                      {option.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <div className="px-4 py-8 text-center" role="tabpanel">
              <Sparkles className="mx-auto mb-2 size-6 text-brand-400" />
              <p className="text-sm font-medium text-ink-700 dark:text-ink-200">
                {tab === 'apps' ? t('notif.apps.empty') : (isAr ? 'كل شيء على ما يرام!' : 'All caught up!')}
              </p>
              <p className="mt-0.5 text-xs text-ink-400">
                {tab === 'apps' ? t('notif.apps.emptyHint') : (isAr ? 'لا توجد مهام متأخرة أو تنبيهات تخزين.' : 'No overdue deadlines or storage alerts.')}
              </p>
            </div>
          ) : (
            <ul className="max-h-96 overflow-y-auto py-1" role="tabpanel">
              {shown.map((n) => {
                const isRead = isItemRead(n);
                const style = TYPE_STYLE[n.type] || TYPE_STYLE.info;
                const Icon = style.icon;
                const space = !n.fromConnectedApp && n.workspace_id ? spaceById.get(String(n.workspace_id)) : null;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => open(n, close)}
                      className="flex w-full gap-3 px-4 py-3 text-start transition hover:bg-ink-50 dark:hover:bg-ink-800"
                    >
                      {space ? (
                        // A notice about a Space wears that Space's own icon and color; overdue /
                        // due-today notices keep a small mark so their urgency still shows.
                        <span className="relative shrink-0">
                          <WorkspaceIcon workspace={space} size="md" className="size-9 rounded-xl [&>svg]:size-4" />
                          {(n.type === 'overdue' || n.type === 'deadline') && (
                            <span className={cn('absolute -bottom-1 -end-1 grid size-4 place-items-center rounded-full ring-2 ring-white dark:ring-ink-900', style.className)}>
                              <Icon className="size-2.5" />
                            </span>
                          )}
                        </span>
                      ) : n.type === 'app' && !n.fromConnectedApp ? (
                        <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', TYPE_STYLE.info.className)}>
                          <Sparkles className="size-4" />
                        </span>
                      ) : n.type === 'app' ? (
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
                        {(n.subtitle || n.body) && (
                          <span className="mt-0.5 line-clamp-1 block text-xs text-ink-500 dark:text-ink-400">
                            {n.subtitle || n.body}
                          </span>
                        )}
                        <span className="mt-0.5 block text-[11px] text-ink-400">
                          {n.workspace_id ? `${spaceMap.get(n.workspace_id) || 'Space'} · ` : ''}
                          {formatRelative(n.created_at)}
                        </span>
                      </span>
                      {!isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500" aria-label={t('ui.unread')} />}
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
