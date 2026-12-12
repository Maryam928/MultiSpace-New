import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  AlertTriangle,
  RefreshCw,
  Globe,
  ShieldAlert,
} from 'lucide-react';
import Spinner from '../../../components/ui/Spinner';
import { checkEmbedCompatibility } from '../../../services/appCompatibility.service';
import BrandAppIcon from './BrandAppIcon';
import { useT } from '../../../contexts/LanguageContext';
import { cn } from '../../../utils/cn';

const LOAD_TIMEOUT_MS = 9000;

/**
 * Universal live iframe viewer for MultiSpace App Windows.
 * - Loads real websites in an iframe whenever permitted.
 * - Uses compatibility rules + load/about:blank checks + timeout + manual fallback
 *   when cross-origin embedding status is uncertain.
 */
export default function AppIframeView({
  app,
  url,
  refreshKey = 0,
  workspaceName = '',
}) {
  const { lang } = useT();
  const isAr = lang === 'ar';

  const appName = app?.app_name || app?.name || 'Application';
  const appUrl = url || app?.app_url || app?.url || '';

  const compat = useMemo(() => checkEmbedCompatibility(appUrl), [appUrl]);
  const compatStatus = compat.status;
  const targetSrc = compat.embedUrl || appUrl;

  // View state:
  // 'loading' | 'loaded' | 'uncertain_loaded' | 'blocked' | 'timeout' | 'unavailable' | 'external_protocol' | 'invalid'
  const [viewState, setViewState] = useState(() => {
    if (compatStatus === 'blocked') return 'blocked';
    if (compatStatus === 'external_protocol') return 'external_protocol';
    if (compatStatus === 'invalid') return 'invalid';
    return 'loading';
  });

  const [manualOverride, setManualOverride] = useState(false);
  const iframeRef = useRef(null);
  const timeoutRef = useRef(null);

  useEffect(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setManualOverride(false);

    if (compatStatus === 'blocked') {
      setViewState('blocked');
      return undefined;
    }
    if (compatStatus === 'external_protocol') {
      setViewState('external_protocol');
      return undefined;
    }
    if (compatStatus === 'invalid') {
      setViewState('invalid');
      return undefined;
    }

    setViewState('loading');
    timeoutRef.current = setTimeout(() => {
      setViewState((prev) => (prev === 'loading' ? 'timeout' : prev));
    }, LOAD_TIMEOUT_MS);

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [compatStatus, appUrl, refreshKey]);

  const handleIframeLoad = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    // Check if the frame remained on about:blank (same-origin readable)
    try {
      const frameHref = iframeRef.current?.contentWindow?.location?.href;
      if (frameHref === 'about:blank') {
        setViewState('unavailable');
        return;
      }
    } catch {
      // Cross-origin access throws SecurityError — expected when an external site loads
      // (or when browser replaces it with an internal blocked frame).
    }

    if (compatStatus === 'embeddable') {
      setViewState('loaded');
    } else {
      // For unknown hosts (or manual override), JS cannot definitively prove
      // whether a cross-origin frame painted content or a browser refuse notice.
      setViewState('uncertain_loaded');
    }
  };

  const handleIframeError = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setViewState('unavailable');
  };

  const handleOpenNewWindow = () => {
    if (!appUrl || compatStatus === 'invalid') return;
    window.open(appUrl, '_blank', 'noopener,noreferrer');
  };

  const handleTryEmbedding = () => {
    if (compatStatus === 'invalid' || compatStatus === 'external_protocol') return;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setManualOverride(true);
    setViewState('loading');
    timeoutRef.current = setTimeout(() => {
      setViewState((prev) => (prev === 'loading' ? 'timeout' : prev));
    }, LOAD_TIMEOUT_MS);
  };

  const showIframe =
    viewState === 'loading' ||
    viewState === 'loaded' ||
    viewState === 'uncertain_loaded';

  const showFallback = !showIframe;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-white dark:bg-ink-950">
      {/* Manual fallback bar when cross-origin embedding result is uncertain */}
      {viewState === 'uncertain_loaded' && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-ink-200/80 bg-ink-50/95 px-3.5 py-2 text-xs dark:border-ink-800 dark:bg-ink-900/95">
          <div className="flex items-center gap-2 text-ink-600 dark:text-ink-300">
            <ShieldAlert className="size-3.5 shrink-0 text-amber-500" />
            <span>
              {isAr
                ? 'إذا لم يظهر الموقع أو ظهرت رسالة رفض الاتصال، يمكنك فتحه في نافذة جديدة.'
                : 'If this site appears blank or refused to connect, open it in a separate window.'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewState('unavailable')}
              className="rounded-lg border border-ink-200 bg-white px-2.5 py-1 font-medium text-ink-600 transition hover:bg-ink-100 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700"
            >
              {isAr ? 'عرض البديل' : 'Show Fallback'}
            </button>
            <button
              type="button"
              onClick={handleOpenNewWindow}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1 font-semibold text-white transition hover:bg-brand-700"
            >
              <ExternalLink className="size-3" />
              {isAr ? 'فتح في نافذة جديدة' : 'Open in New Window'}
            </button>
          </div>
        </div>
      )}

      {/* Loading overlay while iframe is connecting */}
      {viewState === 'loading' && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/95 dark:bg-ink-950/95">
          <div className="relative">
            <BrandAppIcon
              url={appUrl}
              name={appName}
              iconKey={app?.icon}
              className="size-14 opacity-90"
            />
            <span className="absolute -bottom-1 -end-1 flex size-5 items-center justify-center rounded-full bg-white shadow dark:bg-ink-800">
              <Spinner className="size-3.5 text-brand-500" />
            </span>
          </div>
          <p className="text-sm font-semibold text-ink-700 dark:text-ink-200">
            {isAr ? `جارٍ تحميل ${appName}…` : `Loading ${appName}…`}
          </p>
          <p className="text-xs text-ink-400 dark:text-ink-500">
            {isAr
              ? 'جارٍ التحقق من إمكانية العرض داخل MultiSpace'
              : 'Checking embedded display compatibility'}
          </p>
          <button
            type="button"
            onClick={handleOpenNewWindow}
            className="mt-1 inline-flex items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-600 transition hover:bg-ink-50 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-300 dark:hover:bg-ink-800"
          >
            <ExternalLink className="size-3.5" />
            {isAr ? 'فتح في نافذة جديدة' : 'Open in New Window'}
          </button>
        </div>
      )}

      {/* Real Application Iframe */}
      {showIframe && (
        <iframe
          ref={iframeRef}
          key={`${targetSrc}::${refreshKey}::${manualOverride ? 'override' : 'auto'}`}
          src={targetSrc}
          title={appName}
          className={cn(
            'w-full flex-1 border-0 bg-white dark:bg-ink-950',
            viewState === 'loading' ? 'opacity-0 pointer-events-none' : 'opacity-100',
          )}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          onLoad={handleIframeLoad}
          onError={handleIframeError}
        />
      )}

      {/* Professional Fallback View */}
      {showFallback && (
        <div className="flex h-full w-full flex-col items-center justify-center gap-5 px-6 py-10 text-center">
          <div className="relative">
            <div className="flex size-20 items-center justify-center rounded-3xl border border-ink-200/80 bg-ink-50 shadow-soft dark:border-ink-700 dark:bg-ink-800">
              <BrandAppIcon
                url={appUrl}
                name={appName}
                iconKey={app?.icon}
                className="size-10"
              />
            </div>
            <span className="absolute -bottom-1.5 -end-1.5 flex size-7 items-center justify-center rounded-full border border-white bg-amber-100 shadow-xs dark:border-ink-900 dark:bg-amber-900/70">
              <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
            </span>
          </div>

          <div className="max-w-md space-y-2">
            <h2 className="text-lg font-bold text-ink-900 dark:text-white">
              {isAr
                ? 'تعذّر عرض هذا التطبيق داخل MultiSpace'
                : 'Unable to display this application inside MultiSpace'}
            </h2>
            <p className="text-sm leading-relaxed text-ink-500 dark:text-ink-400">
              {viewState === 'external_protocol' &&
                (isAr
                  ? 'هذا الرابط مخصص لفتح تطبيق سطح مكتب خارجي ولا يمكن عرضه داخل نافذة ويب.'
                  : 'This link launches an external desktop application and cannot be embedded inside a web window.')}
              {viewState === 'invalid' &&
                (isAr
                  ? 'رابط التطبيق غير صالح أو غير مدعوم للعرض المضمّن.'
                  : 'This application URL is invalid or unsupported for embedded display.')}
              {viewState === 'timeout' &&
                (isAr
                  ? 'استغرق الموقع وقتاً طويلاً للاستجابة أو أنه قد يقيّد العرض المضمّن داخل نافذة أخرى.'
                  : 'The application took too long to respond or may restrict embedded access inside an iframe.')}
              {(viewState === 'blocked' || viewState === 'unavailable') &&
                (isAr
                  ? 'هذا الموقع يقيّد العرض المضمّن لأسباب أمنية أو سياسات التضمين (X-Frame-Options / CSP).'
                  : 'This website restricts embedded access due to its security policy (X-Frame-Options / Content Security Policy).')}
            </p>
            {workspaceName && (
              <p className="text-xs font-medium text-ink-400 dark:text-ink-500">
                {isAr ? `المساحة المرتبطة: ${workspaceName}` : `Space: ${workspaceName}`}
              </p>
            )}
          </div>

          {compatStatus !== 'invalid' && (
            <button
              type="button"
              onClick={handleOpenNewWindow}
              className="inline-flex items-center gap-2 rounded-2xl bg-brand-600 px-6 py-3 text-sm font-bold text-white shadow-soft transition hover:bg-brand-700 active:scale-95"
            >
              <ExternalLink className="size-4" />
              {isAr ? 'فتح في نافذة جديدة' : 'Open in New Window'}
            </button>
          )}

          {(viewState === 'timeout' || viewState === 'unavailable' || viewState === 'blocked') && (
            <button
              type="button"
              onClick={handleTryEmbedding}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-400 underline underline-offset-4 transition hover:text-ink-700 dark:text-ink-500 dark:hover:text-ink-200"
            >
              <RefreshCw className="size-3.5" />
              {isAr ? 'محاولة التحميل داخل النافذة على أي حال' : 'Try loading inside window anyway'}
            </button>
          )}

          {appUrl && (
            <div className="flex max-w-full items-center gap-1.5 rounded-full border border-ink-200 bg-ink-50 px-3 py-1 dark:border-ink-700 dark:bg-ink-800/60">
              <Globe className="size-3 shrink-0 text-ink-400" />
              <span
                className="truncate font-mono text-[11px] text-ink-500 dark:text-ink-400 max-w-[280px] sm:max-w-[380px]"
                dir="ltr"
              >
                {appUrl}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
