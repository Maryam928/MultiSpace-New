import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  MapPin,
  Video,
  PlayCircle,
  ExternalLink,
  FileText,
  GitPullRequest,
  CircleDot,
  Lock,
  LogIn,
  Mail,
  MailOpen,
  RefreshCw,
  ShieldCheck,
  Star,
  Tag,
} from 'lucide-react';
import Spinner from '../../../components/ui/Spinner';
import Button from '../../../components/ui/Button';
import BrandAppIcon from './BrandAppIcon';
import { INTEGRATIONS } from '../../../services/integrations.service';
import { useT } from '../../../contexts/LanguageContext';
import { formatRelative } from '../../../utils/format';
import { cn } from '../../../utils/cn';

function openExternal(url) {
  if (url && /^https:\/\//.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
}

/** What each integration may read — shown before the user signs in. */
const READ_SCOPE = {
  gmail: { en: 'Read-only: inbox subjects, senders and unread count. We can never send or delete mail.', ar: 'قراءة فقط: عناوين الرسائل والمرسلين وعدد غير المقروء. لا يمكننا إرسال أو حذف أي رسالة.' },
  github: { en: 'Read-only: your notifications and profile. No access to change your code.', ar: 'قراءة فقط: تنبيهاتك وملفك الشخصي. لا يوجد أي صلاحية لتعديل الكود.' },
  'google-drive': { en: 'Read-only: file names and who changed them. File contents stay private.', ar: 'قراءة فقط: أسماء الملفات ومن عدّلها. محتوى الملفات لا نقرأه.' },
  'google-calendar': { en: 'Read-only: your upcoming events. We can never create, change or delete an event.', ar: 'قراءة فقط: مواعيدك الجاية. لا يمكننا إضافة أو تعديل أو حذف أي ميعاد.' },
  youtube: { en: 'Read-only: your subscriptions and their new videos. We can never like, comment or upload.', ar: 'قراءة فقط: اشتراكاتك والفيديوهات الجديدة. لا يمكننا عمل لايك أو تعليق أو رفع أي فيديو.' },
};

// ── Sign-in / problem states ────────────────────────────────────────────────
export function ConnectPrompt({ appId, account, onConnect, setupMissing, error }) {
  const { lang } = useT();
  const isAr = lang === 'ar';
  const integ = INTEGRATIONS[appId];
  const expired = account && account.connection_status !== 'active';
  const providerName = integ.provider === 'google' ? 'Google' : 'GitHub';

  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-6 py-10 text-center">
      <div className="grid size-20 place-items-center rounded-3xl border border-ink-200/80 bg-ink-50 shadow-soft dark:border-ink-700 dark:bg-ink-800">
        <BrandAppIcon url={integ.siteUrl} name={integ.label} className="size-10" />
      </div>
      <div className="max-w-md space-y-2">
        <h2 className="text-lg font-bold text-ink-900 dark:text-white">
          {expired
            ? isAr ? `انتهت صلاحية ربط ${integ.label}` : `${integ.label} needs to be reconnected`
            : isAr ? `اربط حساب ${integ.label} لعرض بياناتك الحقيقية` : `Connect ${integ.label} to see your real data`}
        </h2>
        <p className="text-sm leading-relaxed text-ink-500 dark:text-ink-400">
          {isAr
            ? `${integ.label} لا يسمح بعرض موقعه داخل مواقع أخرى، لذلك نعرض هنا بياناتك الحقيقية مباشرة من ${providerName} بعد تسجيل الدخول.`
            : `${integ.label} does not allow its site inside other websites, so after you sign in with ${providerName} this window shows your real data straight from its API.`}
        </p>
        <p className="flex items-start justify-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          <span>{READ_SCOPE[appId][isAr ? 'ar' : 'en']}</span>
        </p>
      </div>

      {setupMissing ? (
        <div className="max-w-md rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          {isAr
            ? 'الربط الحقيقي لم يتم إعداده بعد على Supabase. شغّل ملف الـ migration الخاص بالحسابات وانشر الـ Edge Functions (راجع SUPABASE_SETUP.md، قسم 2e).'
            : 'Real connections are not set up on Supabase yet. Run the connected-accounts migration and deploy the Edge Functions (see SUPABASE_SETUP.md, section 2e).'}
        </div>
      ) : (
        <Button icon={LogIn} size="lg" onClick={onConnect}>
          {expired
            ? isAr ? 'إعادة تسجيل الدخول' : 'Sign in again'
            : isAr ? `تسجيل الدخول بـ ${providerName}` : `Sign in with ${providerName}`}
        </Button>
      )}

      {error && error.code !== 'reconnect' && (
        <p className="max-w-md text-xs text-rose-600 dark:text-rose-300">{error.message}</p>
      )}

      <button
        type="button"
        onClick={() => openExternal(integ.siteUrl)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-400 underline underline-offset-4 hover:text-ink-700 dark:hover:text-ink-200"
      >
        <ExternalLink className="size-3.5" />
        {isAr ? `فتح ${integ.label} في تبويب جديد` : `Open ${integ.label} in a new tab`}
      </button>
    </div>
  );
}

function FeedLoading({ label }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-ink-500 dark:text-ink-400">
      <Spinner className="size-6 text-brand-500" />
      {label}
    </div>
  );
}

function FeedError({ error, onRetry }) {
  const { lang } = useT();
  const isAr = lang === 'ar';
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
      <AlertTriangle className="size-7 text-amber-500" />
      <p className="max-w-sm text-sm text-ink-600 dark:text-ink-300">{error.message}</p>
      <Button size="sm" variant="secondary" icon={RefreshCw} onClick={onRetry}>
        {isAr ? 'إعادة المحاولة' : 'Try again'}
      </Button>
    </div>
  );
}

/** Account strip shown at the top of every real view. */
function AccountBar({ account, fetchedAt, loading, onRefresh, children }) {
  const { lang } = useT();
  const isAr = lang === 'ar';
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-ink-100 bg-ink-50/70 px-4 py-2.5 dark:border-ink-800 dark:bg-ink-900/60">
      <div className="flex min-w-0 items-center gap-2.5">
        {account?.account_avatar_url ? (
          <img src={account.account_avatar_url} alt="" className="size-7 rounded-full" referrerPolicy="no-referrer" />
        ) : (
          <span className="grid size-7 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700 dark:bg-brand-900 dark:text-brand-200">
            {(account?.account_name || account?.account_email || '?').slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-ink-900 dark:text-white">
            {account?.account_name || account?.account_email}
          </p>
          <p className="truncate text-[11px] text-ink-500 dark:text-ink-400" dir="ltr">
            {account?.account_email || ''}
          </p>
        </div>
        {children}
      </div>
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-500 transition hover:bg-ink-100 hover:text-ink-800 disabled:opacity-60 dark:text-ink-400 dark:hover:bg-ink-800 dark:hover:text-ink-100"
      >
        <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
        {fetchedAt
          ? isAr ? `آخر تحديث ${formatRelative(new Date(fetchedAt))}` : `Updated ${formatRelative(new Date(fetchedAt))}`
          : isAr ? 'تحديث' : 'Refresh'}
      </button>
    </div>
  );
}

function Row({ onClick, unread, children }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'flex w-full gap-3 px-4 py-3 text-start transition hover:bg-ink-50 dark:hover:bg-ink-800/60',
          unread && 'bg-brand-50/40 dark:bg-brand-950/20',
        )}
      >
        {children}
      </button>
    </li>
  );
}

function Empty({ children }) {
  return <p className="px-4 py-10 text-center text-sm text-ink-400">{children}</p>;
}

// ── Gmail ───────────────────────────────────────────────────────────────────
function GmailView({ view, isAr }) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-4 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
          <Mail className="size-4 text-rose-500" /> {isAr ? 'البريد الوارد' : 'Inbox'}
        </div>
        <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
          {view.unreadCount} {isAr ? 'غير مقروءة' : 'unread'}
        </span>
        <span className="text-xs text-ink-400">
          {view.totalCount} {isAr ? 'إجمالي' : 'total'}
        </span>
      </div>
      {view.messages.length === 0 ? (
        <Empty>{isAr ? 'البريد الوارد فارغ.' : 'Your inbox is empty.'}</Empty>
      ) : (
        <ul className="divide-y divide-ink-100 dark:divide-ink-800">
          {view.messages.map((m) => (
            <Row key={m.id} unread={m.unread} onClick={() => openExternal(m.url)}>
              {m.unread ? <Mail className="mt-0.5 size-4 shrink-0 text-brand-500" /> : <MailOpen className="mt-0.5 size-4 shrink-0 text-ink-300" />}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className={cn('truncate text-sm', m.unread ? 'font-bold text-ink-900 dark:text-white' : 'text-ink-700 dark:text-ink-200')}>
                    {m.from}
                  </span>
                  <span className="shrink-0 text-[11px] text-ink-400">{formatRelative(new Date(m.date))}</span>
                </span>
                <span className={cn('block truncate text-sm', m.unread ? 'font-semibold text-ink-800 dark:text-ink-100' : 'text-ink-600 dark:text-ink-300')}>
                  {m.subject}
                </span>
                <span className="block truncate text-xs text-ink-400">{m.snippet}</span>
              </span>
            </Row>
          ))}
        </ul>
      )}
    </>
  );
}

// ── GitHub ──────────────────────────────────────────────────────────────────
const GH_TYPE_ICON = { PullRequest: GitPullRequest, Issue: CircleDot, Release: Tag };

function GitHubView({ view, isAr }) {
  return (
    <>
      <div className="px-4 pt-3 pb-1 text-xs font-bold uppercase tracking-wide text-ink-400">
        {isAr ? 'التنبيهات' : 'Notifications'} · {view.unreadCount}
      </div>
      {view.notifications.length === 0 ? (
        <Empty>{isAr ? 'لا توجد تنبيهات جديدة على GitHub.' : 'No new GitHub notifications.'}</Empty>
      ) : (
        <ul className="divide-y divide-ink-100 dark:divide-ink-800">
          {view.notifications.map((n) => {
            const Icon = GH_TYPE_ICON[n.type] || CircleDot;
            return (
              <Row key={n.id} unread={n.unread} onClick={() => openExternal(n.url)}>
                <Icon className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink-900 dark:text-white">{n.title}</span>
                  <span className="block truncate text-xs text-ink-500 dark:text-ink-400" dir="ltr">
                    {n.repo} · {n.reason.replace(/_/g, ' ')} · {formatRelative(new Date(n.updatedAt))}
                  </span>
                </span>
              </Row>
            );
          })}
        </ul>
      )}

      <div className="px-4 pt-5 pb-1 text-xs font-bold uppercase tracking-wide text-ink-400">
        {isAr ? 'آخر المستودعات' : 'Recent repositories'}
      </div>
      {view.repos.length === 0 ? (
        <Empty>{isAr ? 'لا توجد مستودعات.' : 'No repositories.'}</Empty>
      ) : (
        <ul className="divide-y divide-ink-100 dark:divide-ink-800">
          {view.repos.map((r) => (
            <Row key={r.id} onClick={() => openExternal(r.url)}>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-900 dark:text-white" dir="ltr">
                  <span className="truncate">{r.name}</span>
                  {r.isPrivate && <Lock className="size-3 shrink-0 text-ink-400" />}
                </span>
                {r.description && <span className="block truncate text-xs text-ink-500 dark:text-ink-400">{r.description}</span>}
                <span className="mt-0.5 flex items-center gap-3 text-[11px] text-ink-400">
                  {r.language && <span>{r.language}</span>}
                  <span className="inline-flex items-center gap-0.5"><Star className="size-3" /> {r.stars}</span>
                  <span>{formatRelative(new Date(r.updatedAt))}</span>
                </span>
              </span>
            </Row>
          ))}
        </ul>
      )}
    </>
  );
}

// ── Google Drive ────────────────────────────────────────────────────────────
function DriveView({ view, isAr }) {
  return (
    <>
      <div className="px-4 pt-3 pb-1 text-xs font-bold uppercase tracking-wide text-ink-400">
        {isAr ? 'آخر الملفات المعدّلة' : 'Recently modified'}
      </div>
      {view.files.length === 0 ? (
        <Empty>{isAr ? 'لا توجد ملفات.' : 'No files.'}</Empty>
      ) : (
        <ul className="divide-y divide-ink-100 dark:divide-ink-800">
          {view.files.map((f) => (
            <Row key={f.id} onClick={() => openExternal(f.url)}>
              {f.iconLink ? (
                <img src={f.iconLink} alt="" className="mt-0.5 size-4 shrink-0" referrerPolicy="no-referrer" />
              ) : (
                <FileText className="mt-0.5 size-4 shrink-0 text-ink-400" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink-900 dark:text-white">{f.name}</span>
                <span className="block truncate text-xs text-ink-500 dark:text-ink-400">
                  {f.modifiedByMe ? (isAr ? 'عدّلته أنت' : 'You edited') : f.modifiedBy} · {formatRelative(new Date(f.modifiedAt))}
                </span>
              </span>
            </Row>
          ))}
        </ul>
      )}
    </>
  );
}

// ── YouTube ─────────────────────────────────────────────────────────────────
/** Videos from subscriptions; clicking one plays it right here through YouTube's embed player. */
function YouTubeView({ view, isAr }) {
  const [playing, setPlaying] = useState(null);

  if (playing) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-2">
          <button
            type="button"
            onClick={() => setPlaying(null)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-ink-600 hover:bg-ink-100 dark:text-ink-300 dark:hover:bg-ink-800"
          >
            <ArrowLeft className="size-3.5 rtl:-scale-x-100" /> {isAr ? 'رجوع للفيديوهات' : 'Back to videos'}
          </button>
          <button
            type="button"
            onClick={() => openExternal(playing.url)}
            className="inline-flex items-center gap-1 text-xs text-ink-400 hover:text-ink-700 dark:hover:text-ink-200"
          >
            <ExternalLink className="size-3.5" /> YouTube
          </button>
        </div>
        <div className="px-4">
          <div className="aspect-video w-full overflow-hidden rounded-2xl bg-black">
            <iframe
              title={playing.title}
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(playing.id)}?autoplay=1&rel=0`}
              className="size-full border-0"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
          <p className="mt-3 text-sm font-bold text-ink-900 dark:text-white">{playing.title}</p>
          <p className="text-xs text-ink-500 dark:text-ink-400">
            {playing.channel} · {formatRelative(new Date(playing.publishedAt))}
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="px-4 pt-3 pb-2 text-xs font-bold uppercase tracking-wide text-ink-400">
        {isAr ? 'جديد من اشتراكاتك' : 'New from your subscriptions'} · {view.subscriptionCount}{' '}
        {isAr ? 'قناة' : 'channels'}
      </div>
      {view.videos.length === 0 ? (
        <Empty>{isAr ? 'لا توجد فيديوهات جديدة من اشتراكاتك.' : 'No new videos from your subscriptions.'}</Empty>
      ) : (
        <ul className="grid grid-cols-1 gap-3 px-4 sm:grid-cols-2">
          {view.videos.map((v) => (
            <li key={v.id}>
              <button type="button" onClick={() => setPlaying(v)} className="group w-full text-start">
                <span className="relative block aspect-video overflow-hidden rounded-xl bg-ink-100 dark:bg-ink-800">
                  {v.thumbnail && (
                    <img src={v.thumbnail} alt="" className="size-full object-cover transition group-hover:scale-105" referrerPolicy="no-referrer" />
                  )}
                  <span className="absolute inset-0 grid place-items-center bg-black/0 transition group-hover:bg-black/30">
                    <PlayCircle className="size-10 text-white opacity-0 drop-shadow transition group-hover:opacity-100" />
                  </span>
                </span>
                <span className="mt-1.5 block line-clamp-2 text-sm font-semibold leading-snug text-ink-900 dark:text-white">{v.title}</span>
                <span className="block truncate text-xs text-ink-500 dark:text-ink-400">
                  {v.channel} · {formatRelative(new Date(v.publishedAt))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ── Google Calendar ─────────────────────────────────────────────────────────
function CalendarView({ view, isAr }) {
  const locale = isAr ? 'ar-EG' : undefined;
  const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const timeFmt = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  const dayKey = (e) => (e.allDay ? e.start : new Date(e.start).toDateString());
  const dayDate = (e) => (e.allDay ? new Date(`${e.start}T00:00:00`) : new Date(e.start));
  const today = new Date().toDateString();
  const tomorrow = new Date(Date.now() + 86400000).toDateString();

  const groups = [];
  view.events.forEach((e) => {
    const key = dayKey(e);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.events.push(e);
    else groups.push({ key, date: dayDate(e), events: [e] });
  });

  const label = (d) => {
    const s = d.toDateString();
    if (s === today) return isAr ? 'النهارده' : 'Today';
    if (s === tomorrow) return isAr ? 'بكرة' : 'Tomorrow';
    return dayFmt.format(d);
  };

  return (
    <>
      <div className="flex items-center gap-2 px-4 pt-3 pb-1 text-xs font-bold uppercase tracking-wide text-ink-400">
        <CalendarDays className="size-3.5" /> {isAr ? 'مواعيدك في الأسبوعين الجايين' : 'Next two weeks'}
      </div>
      {groups.length === 0 ? (
        <Empty>{isAr ? 'مفيش مواعيد في الأسبوعين الجايين.' : 'No events in the next two weeks.'}</Empty>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="pt-2">
            <h3 className="px-4 pb-1 text-xs font-bold text-brand-600 dark:text-brand-300">{label(g.date)}</h3>
            <ul className="divide-y divide-ink-100 dark:divide-ink-800">
              {g.events.map((e) => (
                <Row key={`${e.id}:${e.start}`} onClick={() => openExternal(e.url)}>
                  <span className="w-16 shrink-0 pt-0.5 text-xs font-semibold text-ink-500 dark:text-ink-400">
                    {e.allDay ? (isAr ? 'طول اليوم' : 'All day') : timeFmt.format(new Date(e.start))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink-900 dark:text-white">{e.title}</span>
                    {e.location && (
                      <span className="flex items-center gap-1 truncate text-xs text-ink-500 dark:text-ink-400">
                        <MapPin className="size-3 shrink-0" /> {e.location}
                      </span>
                    )}
                  </span>
                  {e.meetUrl && (
                    <span
                      role="link"
                      tabIndex={0}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        openExternal(e.meetUrl);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 self-center rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300"
                    >
                      <Video className="size-3.5" /> Meet
                    </span>
                  )}
                </Row>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

const VIEWS = { gmail: GmailView, github: GitHubView, 'google-drive': DriveView, youtube: YouTubeView, 'google-calendar': CalendarView };

/** The live, real-data body of the mini window for an integrated app. */
export function RealAppView({ appId, account, feed, onRefresh }) {
  const { lang } = useT();
  const isAr = lang === 'ar';
  const View = VIEWS[appId];

  if (!feed?.data) {
    if (feed?.error) return <FeedError error={feed.error} onRetry={onRefresh} />;
    return <FeedLoading label={isAr ? 'جاري تحميل بياناتك…' : 'Loading your data…'} />;
  }

  return (
    <div className="flex h-full flex-col">
      <AccountBar account={feed.data.account || account} fetchedAt={feed.fetchedAt} loading={feed.loading} onRefresh={onRefresh} />
      {feed.error && (
        <p className="shrink-0 border-b border-amber-100 bg-amber-50 px-4 py-1.5 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
          {feed.error.message}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <View view={feed.data.view} isAr={isAr} />
      </div>
    </div>
  );
}
