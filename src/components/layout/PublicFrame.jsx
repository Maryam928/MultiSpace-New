import { useLayoutEffect } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from './Logo';
import ThemeToggle from './ThemeToggle';
import { LanguageSwitch } from '../../features/auth/components/AuthLayout';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { useTheme } from '../../contexts/ThemeContext';

/** Shared link styles for the public pages (landing, privacy, terms). */
export const PUBLIC_BTN = {
  primary: 'inline-flex h-10 shrink-0 items-center whitespace-nowrap justify-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-on-brand transition hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
  secondary: 'inline-flex h-10 shrink-0 items-center whitespace-nowrap justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 text-sm font-semibold text-ink-800 transition hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-100 dark:hover:bg-ink-800',
  light: 'inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-white px-5 text-sm font-semibold text-ink-950 transition hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  ghostDark: 'inline-flex h-11 items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
};

/**
 * Header + footer for the public pages. Signed-in people see "Open MultiSpace"
 * instead of the log-in / sign-up buttons.
 */
export default function PublicFrame({ children, sectionLinks = false }) {
  const { lang, isRTL } = useLanguage();
  const { session } = useAuth();
  const ar = lang === 'ar';
  const { lockPreset } = useTheme();
  // Shown in violet whatever theme was picked inside the app; that choice comes back on leaving.
  useLayoutEffect(() => {
    lockPreset('lavender-haze');
    return () => lockPreset(null);
  }, [lockPreset]);

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="flex min-h-[calc(100svh*var(--zoom-fix,1))] flex-col bg-[color-mix(in_srgb,var(--color-brand-500)_4%,var(--color-ink-50))] text-ink-900 dark:bg-ink-950 dark:text-white">
      <header className="sticky top-0 z-30 border-b border-ink-200/70 bg-white/85 backdrop-blur-lg dark:border-ink-800 dark:bg-ink-950/85">
        <div className="mx-auto flex h-16 max-w-[1160px] items-center gap-2 px-4 sm:gap-3 sm:px-8">
          <Logo to="/welcome" />
          <nav className="ms-6 hidden items-center gap-6 text-sm font-medium text-ink-600 md:flex dark:text-ink-300" aria-label={ar ? 'روابط الصفحة' : 'Page links'}>
            {sectionLinks ? (
              <>
                <a href="#features" className="transition hover:text-ink-950 dark:hover:text-white">{ar ? 'المميزات' : 'Features'}</a>
                <a href="#how" className="transition hover:text-ink-950 dark:hover:text-white">{ar ? 'طريقة الاستخدام' : 'How it works'}</a>
              </>
            ) : (
              <Link to="/welcome" className="transition hover:text-ink-950 dark:hover:text-white">{ar ? 'عن MultiSpace' : 'About MultiSpace'}</Link>
            )}
            <Link to="/privacy" className="transition hover:text-ink-950 dark:hover:text-white">{ar ? 'الخصوصية' : 'Privacy'}</Link>
            <Link to="/contact" className="transition hover:text-ink-950 dark:hover:text-white">{ar ? 'التواصل' : 'Contact'}</Link>
          </nav>
          <div className="ms-auto flex items-center gap-1.5 sm:gap-2">
            <div className="hidden sm:block"><LanguageSwitch /></div>
            {/* Public pages are always violet: only light/dark here, no theme picker. */}
            <ThemeToggle compact />
            {session ? (
              <Link to="/app" className={PUBLIC_BTN.primary}>{ar ? 'افتح MultiSpace' : 'Open MultiSpace'}</Link>
            ) : (
              <>
                <Link to="/login" className={PUBLIC_BTN.secondary.replace('inline-flex', 'hidden sm:inline-flex')}>{ar ? 'تسجيل الدخول' : 'Log in'}</Link>
                <Link to="/register" className={PUBLIC_BTN.primary}>
                  {ar ? 'إنشاء حساب' : (<><span className="sm:hidden">Sign up</span><span className="hidden sm:inline">Create account</span></>)}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {children}

      <footer className="mt-auto border-t border-ink-200/70 bg-white dark:border-ink-800 dark:bg-ink-900">
        <div className="mx-auto flex max-w-[1160px] flex-col gap-4 px-5 py-8 text-sm text-ink-500 sm:flex-row sm:items-center sm:justify-between sm:px-8 dark:text-ink-400">
          <div className="flex items-center gap-3">
            <Logo to="/welcome" />
          </div>
          <nav className="flex flex-wrap items-center gap-x-6 gap-y-2" aria-label={ar ? 'روابط قانونية' : 'Legal links'}>
            <Link to="/privacy" className="transition hover:text-ink-900 dark:hover:text-white">{ar ? 'سياسة الخصوصية' : 'Privacy Policy'}</Link>
            <Link to="/terms" className="transition hover:text-ink-900 dark:hover:text-white">{ar ? 'شروط الاستخدام' : 'Terms of Use'}</Link>
            <Link to="/contact" className="transition hover:text-ink-900 dark:hover:text-white">{ar ? 'التواصل معنا' : 'Contact us'}</Link>
            <span>© {new Date().getFullYear()} MultiSpace</span>
          </nav>
        </div>
      </footer>
    </div>
  );
}
