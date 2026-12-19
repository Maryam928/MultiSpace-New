import { useLayoutEffect, useRef } from 'react';
import { CalendarClock, Layers, Sparkles } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Logo } from '../../../components/layout/Logo';
import ThemeToggle from '../../../components/layout/ThemeToggle';
import Card from '../../../components/ui/Card';
import { useLanguage, useT } from '../../../contexts/LanguageContext';
import { cn } from '../../../utils/cn';

const HIGHLIGHTS = [
  { icon: Layers, key: 'spaces' },
  { icon: CalendarClock, key: 'planning' },
  { icon: Sparkles, key: 'mia' },
];

export function LanguageSwitch() {
  const { lang, setLang, isRTL } = useLanguage();
  const { t } = useT();

  return (
    <div
      role="group"
      aria-label={t('auth.language')}
      dir={isRTL ? 'rtl' : 'ltr'}
      className="inline-flex items-center rounded-full border border-ink-200 bg-white/80 p-1 shadow-sm backdrop-blur dark:border-ink-700 dark:bg-ink-900/80"
    >
      {[
        { value: 'en', label: 'EN', aria: t('auth.language.english') },
        { value: 'ar', label: 'عربي', aria: t('auth.language.arabic') },
      ].map((option) => {
        const selected = lang === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-label={option.aria}
            aria-pressed={selected}
            onClick={() => setLang(option.value)}
            className={cn(
              'min-w-10 rounded-full px-3 py-1.5 text-xs font-bold transition',
              selected
                ? 'bg-brand-600 text-on-brand shadow-sm dark:bg-brand-500'
                : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Shared frame for the public authentication pages. */
export default function AuthLayout({ title, subtitle, children, footer }) {
  const { t, lang } = useT();
  const { isRTL } = useLanguage();
  const location = useLocation();
  const contentDir = isRTL ? 'rtl' : 'ltr';
  const showAuthTabs = ['/login', '/register'].includes(location.pathname);
  const brandTitle = t('auth.brand.title').trim().split(/\s+/);
  const brandTitleAccent = brandTitle.pop();
  const brandPanelRef = useRef(null);
  const formPanelRef = useRef(null);
  const previousLayoutRef = useRef(null);
  const panelAnimationsRef = useRef([]);

  useLayoutEffect(() => {
    const panels = [brandPanelRef.current, formPanelRef.current];
    if (panels.some((panel) => !panel)) return;

    const viewportWidth = window.innerWidth;
    const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nextRects = panels.map((panel) => {
      const rect = panel.getBoundingClientRect();
      return { left: rect.left, width: rect.width };
    });
    const previous = previousLayoutRef.current;

    panelAnimationsRef.current.forEach((animation) => animation.cancel());
    panelAnimationsRef.current = [];

    if (
      previous &&
      isDesktop &&
      previous.isDesktop &&
      previous.viewportWidth === viewportWidth &&
      !reducedMotion
    ) {
      panels.forEach((panel, index) => {
        const distance = previous.rects[index].left - nextRects[index].left;
        if (Math.abs(distance) < 2 || typeof panel.animate !== 'function') return;
        panelAnimationsRef.current.push(
          panel.animate(
            [{ transform: `translateX(${distance}px)` }, { transform: 'none' }],
            { duration: 760, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          ),
        );
      });
    }

    previousLayoutRef.current = { rects: nextRects, viewportWidth, isDesktop };
  }, [lang]);

  return (
    <div dir="ltr" className="relative flex min-h-[calc(100svh*var(--zoom-fix,1))] flex-col overflow-hidden bg-[#faf9fd] text-ink-900 transition-colors dark:bg-[#111018] dark:text-white">
      <div className="pointer-events-none absolute -bottom-72 left-1/2 size-[38rem] -translate-x-1/2 rounded-full bg-brand-300/20 blur-[110px] dark:bg-brand-600/20" />

      <header className="relative z-20 mx-auto flex w-full max-w-[1120px] items-center justify-between gap-4 px-5 pt-5 sm:px-8 lg:pt-6">
        <Logo to="/login" />
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          <ThemeToggle />
        </div>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-[1040px] flex-1 content-center items-center gap-5 px-4 py-5 sm:px-8 sm:py-8 lg:min-h-[calc(100vh*var(--zoom-fix,1)-116px)] lg:grid-cols-[1.18fr_0.92fr] lg:content-center lg:gap-16 lg:py-8">
        <div dir={contentDir} className="order-1 mx-auto w-full max-w-[400px] text-center lg:hidden">
          <h2 className={cn('text-[25px] leading-tight font-bold tracking-[-0.035em] text-ink-950 dark:text-white', isRTL && 'text-[23px]')}>
            {brandTitle.join(' ')} <span className="text-brand-500 dark:text-brand-400">{brandTitleAccent}</span>
          </h2>
        </div>
        <aside
          ref={brandPanelRef}
          dir={contentDir}
          className={cn('relative order-3 hidden py-2 lg:order-1 lg:block lg:py-0', isRTL && 'lg:order-2')}
        >
          <div key={lang} className={cn('relative max-w-[500px]', isRTL ? 'auth-copy-pull-left' : 'auth-copy-pull-right')}>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-ink-200/70 bg-white/65 px-3 py-1 text-[11px] font-medium text-ink-500 shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/5 dark:text-ink-300">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              {t('auth.brand.eyebrow')}
            </span>
            <h2 className={cn('mt-4 text-[32px] leading-[1.15] font-bold tracking-[-0.04em] text-ink-950 dark:text-white sm:text-[38px]', isRTL && 'whitespace-nowrap text-[27px] sm:text-[30px]')}>
              {brandTitle.join(' ')} <span className="text-brand-500 dark:text-brand-400">{brandTitleAccent}</span>
            </h2>
            <p className="mt-4 max-w-[470px] text-sm leading-6 text-ink-500 dark:text-ink-300 sm:text-[15px]">
              {t('auth.brand.description')}
            </p>
            <div className="mt-7 max-w-[490px] border-t border-ink-200/70 pt-5 dark:border-white/10">
              {HIGHLIGHTS.map(({ icon: HighlightIcon, key }) => (
                <div key={key} className="flex items-start gap-3 py-2.5">
                  <HighlightIcon className="mt-0.5 size-4 shrink-0 text-brand-500 dark:text-brand-400" aria-hidden="true" />
                  <p className="text-[13px] leading-5 text-ink-500 dark:text-ink-300">
                    <span className="font-semibold text-ink-800 dark:text-ink-100">{t(`auth.brand.features.${key}.title`)}</span>
                    <span> — {t(`auth.brand.features.${key}.description`)}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <section ref={formPanelRef} dir={contentDir} className={cn('relative order-2 mx-auto w-full max-w-[400px] lg:order-2', isRTL && 'lg:order-1')}>
          <div className="auth-orbit pointer-events-none absolute left-1/2 top-1/2 z-0 size-[min(125vw,520px)] -translate-x-1/2 -translate-y-1/2 lg:size-[min(68vw,620px)]" aria-hidden="true">
            <div className="absolute inset-[3%] rounded-full border border-brand-500/35 dark:border-brand-400/30" />
            <div className="absolute inset-[16%] rounded-full border border-dashed border-brand-500/30 dark:border-brand-400/25" />
            <div className="auth-orbit__ring--dot absolute inset-[4%] rounded-full" />
            <div className="auth-particles absolute inset-0 overflow-visible">
              <span className="auth-particle auth-particle--dot" />
              <span className="auth-particle auth-particle--dot" />
              <span className="auth-particle auth-particle--dot" />
              <span className="auth-particle auth-particle--dot" />
              <span className="auth-star-orbit auth-star-orbit--one"><span className="auth-particle auth-particle--star" /></span>
              <span className="auth-star-orbit auth-star-orbit--two"><span className="auth-particle auth-particle--star" /></span>
              <span className="auth-star-orbit auth-star-orbit--three"><span className="auth-particle auth-particle--star" /></span>
            </div>
          </div>
          <Card className="relative z-10 animate-pop-in rounded-[22px] border border-ink-200/70 bg-white/65 p-6 shadow-[0_18px_60px_rgba(48,35,84,0.10)] backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#17151f]/72 dark:shadow-[0_22px_70px_rgba(0,0,0,0.3)] sm:p-[30px]">
            {showAuthTabs && (
              <nav aria-label={t('auth.createAccount')} className="mb-6 grid grid-cols-2 rounded-xl bg-ink-50/80 p-1 dark:bg-black/15">
                <Link to="/login" aria-current={location.pathname === '/login' ? 'page' : undefined} className={cn('rounded-lg px-3 py-2 text-center text-xs font-semibold transition', location.pathname === '/login' ? 'bg-white text-ink-800 shadow-sm dark:bg-white/10 dark:text-white' : 'text-ink-500 hover:text-ink-800 dark:text-ink-400 dark:hover:text-white')}>
                  {t('auth.login')}
                </Link>
                <Link to="/register" aria-current={location.pathname === '/register' ? 'page' : undefined} className={cn('rounded-lg px-3 py-2 text-center text-xs font-semibold transition', location.pathname === '/register' ? 'bg-white text-ink-800 shadow-sm dark:bg-white/10 dark:text-white' : 'text-ink-500 hover:text-ink-800 dark:text-ink-400 dark:hover:text-white')}>
                  {t('auth.createAccount')}
                </Link>
              </nav>
            )}
            <div className="mb-6">
              <h1 className="text-[23px] leading-tight font-bold tracking-tight text-ink-950 dark:text-white">{title}</h1>
              {subtitle && <p className="mt-1.5 text-xs leading-5 text-ink-500 dark:text-ink-400">{subtitle}</p>}
            </div>
            {children}
          </Card>
          {!showAuthTabs && footer && <div className="mt-6 text-center text-sm text-ink-500 dark:text-ink-400">{footer}</div>}
        </section>
      </main>

      <footer dir={contentDir} className="relative z-10 mx-auto flex w-full max-w-[1040px] items-center justify-between px-5 pb-5 text-[10px] font-medium text-ink-400 sm:px-8 dark:text-ink-500">
        <span>{t('auth.brand.footer')}</span>
        <nav className="flex items-center gap-4" aria-label={lang === 'ar' ? 'روابط' : 'Links'}>
          <Link to="/welcome" className="transition hover:text-ink-700 dark:hover:text-ink-200">{lang === 'ar' ? 'عن MultiSpace' : 'About'}</Link>
          <Link to="/privacy" className="transition hover:text-ink-700 dark:hover:text-ink-200">{lang === 'ar' ? 'الخصوصية' : 'Privacy'}</Link>
          <Link to="/terms" className="transition hover:text-ink-700 dark:hover:text-ink-200">{lang === 'ar' ? 'الشروط' : 'Terms'}</Link>
        </nav>
      </footer>
    </div>
  );
}
