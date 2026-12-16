import { useState } from 'react';
import { X, Link2, LogIn, Unplug, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';
import Button from '../../../components/ui/Button';
import BrandAppIcon from './BrandAppIcon';
import { useIntegrations } from '../../../contexts/IntegrationsContext';
import { INTEGRATIONS } from '../../../services/integrations.service';
import { useT } from '../../../contexts/LanguageContext';
import { formatRelative } from '../../../utils/format';

/**
 * Real account connections. Each "Sign in" goes to the provider's own consent screen (OAuth);
 * MultiSpace never sees the password, and the token stays on the server.
 */
export default function ConnectRealAccountModal({ open, onClose }) {
  const { accounts, setupMissing, connect, disconnect, refreshFeed, feeds } = useIntegrations();
  const { lang } = useT();
  const isAr = lang === 'ar';
  const [busy, setBusy] = useState(null);

  if (!open) return null;

  async function handleConnect(appId) {
    setBusy(appId);
    const { error } = await connect(appId);
    if (error) setBusy(null); // on success the page navigates to the provider
  }

  async function handleDisconnect(appId) {
    setBusy(appId);
    await disconnect(appId);
    setBusy(null);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-ink-950/70 backdrop-blur-md" onClick={onClose} />

      <div className="relative flex w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-ink-200/90 bg-white shadow-2xl animate-pop-in dark:border-ink-700/80 dark:bg-ink-900">
        <div className="flex items-center justify-between border-b border-ink-100 bg-ink-50/90 px-6 py-4 dark:border-ink-800 dark:bg-ink-900">
          <div className="flex items-center gap-2.5">
            <div className="grid size-9 place-items-center rounded-2xl bg-brand-500/15 text-brand-600 dark:text-brand-300">
              <Link2 className="size-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-ink-900 dark:text-white">
                {isAr ? 'ربط حساباتك الحقيقية' : 'Connect your real accounts'}
              </h3>
              <p className="text-xs text-ink-500 dark:text-ink-400">
                {isAr ? 'تسجيل دخول رسمي — بياناتك الحقيقية وتنبيهاتها داخل MultiSpace' : 'Official sign-in — your real data and notifications inside MultiSpace'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="max-h-[65vh] space-y-3 overflow-y-auto p-6">
          {setupMissing && (
            <div className="flex gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                {isAr
                  ? 'الربط الحقيقي لم يتم إعداده بعد على Supabase. التفاصيل في SUPABASE_SETUP.md، قسم 2e.'
                  : 'Real connections are not set up on Supabase yet. See SUPABASE_SETUP.md, section 2e.'}
              </span>
            </div>
          )}

          {Object.values(INTEGRATIONS).map((integ) => {
            const account = accounts[integ.id];
            const active = account?.connection_status === 'active';
            const feedError = feeds[integ.id]?.error;
            return (
              <div
                key={integ.id}
                className="flex items-center gap-3 rounded-2xl border border-ink-200/80 p-3.5 dark:border-ink-800"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white p-2 ring-1 ring-ink-100 dark:bg-ink-800 dark:ring-ink-700">
                  <BrandAppIcon url={integ.siteUrl} name={integ.label} className="size-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-ink-900 dark:text-white">{integ.label}</p>
                  {account ? (
                    <p className="truncate text-xs text-ink-500 dark:text-ink-400" dir="ltr">
                      {account.account_email || account.account_name}
                      {account.last_sync_at && ` · ${formatRelative(new Date(account.last_sync_at))}`}
                    </p>
                  ) : (
                    <p className="text-xs text-ink-400">{isAr ? 'غير متصل' : 'Not connected'}</p>
                  )}
                  {account && !active && (
                    <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      {isAr ? 'انتهت الصلاحية — يلزم تسجيل الدخول مرة أخرى' : 'Expired — sign in again'}
                    </p>
                  )}
                  {active && feedError && feedError.code !== 'reconnect' && (
                    <p className="truncate text-[11px] text-rose-600 dark:text-rose-300">{feedError.message}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {active && (
                    <button
                      type="button"
                      onClick={() => refreshFeed(integ.id)}
                      className="rounded-lg p-2 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-800 dark:hover:text-ink-200"
                      title={isAr ? 'مزامنة الآن' : 'Sync now'}
                    >
                      <RefreshCw className={feeds[integ.id]?.loading ? 'size-4 animate-spin' : 'size-4'} />
                    </button>
                  )}
                  {account && (
                    <Button size="sm" variant="ghost" icon={Unplug} loading={busy === integ.id && active} onClick={() => handleDisconnect(integ.id)}>
                      {isAr ? 'فصل' : 'Disconnect'}
                    </Button>
                  )}
                  {!active && (
                    <Button size="sm" icon={LogIn} disabled={setupMissing} loading={busy === integ.id} onClick={() => handleConnect(integ.id)}>
                      {isAr ? 'تسجيل الدخول' : 'Sign in'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}

          <p className="flex items-start gap-1.5 pt-1 text-[11px] leading-relaxed text-ink-500 dark:text-ink-400">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
            {isAr
              ? 'صلاحيات قراءة فقط. كلمة السر لا تمر علينا أبداً، ورمز الدخول محفوظ مشفّراً على السيرفر ولا يصل للمتصفح. الفصل يمسح الرمز والتنبيهات فوراً.'
              : 'Read-only access. Your password never passes through MultiSpace, and the sign-in token is stored encrypted on the server — never in the browser. Disconnecting deletes the token and notifications immediately.'}
          </p>
        </div>
      </div>
    </div>
  );
}
