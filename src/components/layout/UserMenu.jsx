import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ellipsis, LogOut, Settings, User, Keyboard, MonitorDown, Palette, Languages, ShieldCheck, FileText, Mail } from 'lucide-react';
import ThemeSelectorModal from './ThemeSelectorModal';
import { canInstall, isInstalled, onInstallAvailability, promptInstall } from '../../lib/pwa';
import { OPEN_SHORTCUTS_EVENT } from './KeyboardShortcuts';
import Dropdown, { DropdownItem } from '../ui/Dropdown';
import Avatar from '../ui/Avatar';
import Spinner from '../ui/Spinner';
import { useAuth } from '../../contexts/AuthContext';
import { useFocus } from '../../contexts/FocusContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useT } from '../../contexts/LanguageContext';
import { friendlyAuthError } from '../../lib/authErrors';

/**
 * Account menu. `variant="sidebar"` renders the profile row pinned to the bottom of the sidebar
 * (opens upward); `compact` hides the text when the rail is collapsed.
 */
export default function UserMenu({ variant = 'topbar', compact = false }) {
  const navigate = useNavigate();
  const { preset, presets } = useTheme();
  const currentPreset = presets.find((p) => p.id === preset);
  const [themesOpen, setThemesOpen] = useState(false);
  const { toast } = useToast();
  const { user, displayName, avatarUrl, signOut } = useAuth();
  const { prepareSignOut } = useFocus();
  const { t, lang, setLang } = useT();
  // "Install app" appears only when the browser offers installation (and it isn't installed yet).
  const [installable, setInstallable] = useState(() => canInstall() && !isInstalled());
  useEffect(() => onInstallAvailability((ok) => setInstallable(ok && !isInstalled())), []);
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut(close) {
    if (signingOut) return;
    setSigningOut(true);
    // Stop and save a running focus session for this account before the session ends,
    // so it can never continue under (or be saved for) the next account.
    const focus = await prepareSignOut();
    const { error } = await signOut();
    setSigningOut(false);
    close();
    if (error) {
      toast({ type: 'error', title: t('menu.couldntSignOut'), description: friendlyAuthError(error) });
      return;
    }
    navigate('/login', { replace: true });
    // The running focus session could not be saved before signing out: say so once.
    if (focus?.hadSession && !focus.saved) {
      toast({ type: 'error', title: t('menu.focusNotSaved'), description: t('menu.focusNotSavedHint') });
    }
  }

  return (
    <>
    <Dropdown
      width="w-64"
      side={variant === 'sidebar' ? 'top' : 'bottom'}
      align={variant === 'sidebar' ? 'start' : 'end'}
      block={variant === 'sidebar'}
      trigger={({ toggle, open }) => variant === 'sidebar' ? (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={t('menu.profile')}
          title={compact ? displayName : undefined}
          className="flex w-full items-center gap-2.5 overflow-hidden rounded-xl px-[7px] py-2 text-start transition hover:bg-ink-100 dark:hover:bg-ink-800"
        >
          <Avatar name={displayName} src={avatarUrl} size="sm" />
          <span className={compact ? 'pointer-events-none min-w-0 flex-1 opacity-0' : 'min-w-0 flex-1 opacity-100 transition-opacity delay-100 duration-200'}>
            <span className="block truncate text-[13px] font-semibold text-ink-900 dark:text-white">{displayName}</span>
            <span className="block truncate text-[11px] text-ink-500 dark:text-ink-400">{user?.email}</span>
          </span>
          <Ellipsis className={compact ? 'hidden' : 'size-4 shrink-0 text-ink-400'} />
        </button>
      ) : (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={t('menu.profile')}
          title={displayName}
          className="flex items-center rounded-full p-0.5 ring-2 ring-transparent transition hover:ring-brand-200 dark:hover:ring-brand-500/40"
        >
          <Avatar name={displayName} src={avatarUrl} size="sm" />
        </button>
      )}
    >
      {({ close }) => {
        const go = (to) => { close(); navigate(to); };
        return (
          <div>
            <div className="flex items-center gap-3 border-b border-ink-100 px-4 py-4 dark:border-ink-800">
              <Avatar name={displayName} src={avatarUrl} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-900 dark:text-white">{displayName}</p>
                <p className="truncate text-xs text-ink-500">{user?.email}</p>
              </div>
            </div>
            <div className="py-1">
              <DropdownItem icon={User} onClick={() => go('/app/settings')}>
                {t('menu.profile')}
              </DropdownItem>
              <DropdownItem icon={Settings} onClick={() => go('/app/settings')}>
                {t('menu.settings')}
              </DropdownItem>
            </div>
            {/* Look & language live here, so the top bar keeps only what is used every day. */}
            {/* Phones only: on wider screens the top bar already has language and colours. */}
            <div className="border-t border-ink-100 py-1 md:hidden dark:border-ink-800">
              <DropdownItem icon={Palette} onClick={() => { close(); setThemesOpen(true); }}>
                <span className="flex flex-1 items-center justify-between gap-3">
                  {t('theme.styles')}
                  {currentPreset && <span className="size-3 rounded-full ring-1 ring-black/10 dark:ring-white/20" style={{ backgroundColor: currentPreset.primaryColor }} />}
                </span>
              </DropdownItem>
              <DropdownItem icon={Languages} onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
                <span className="flex flex-1 items-center justify-between gap-3">
                  {lang === 'ar' ? 'اللغة' : 'Language'}
                  <span className="text-xs text-ink-400">{lang === 'ar' ? 'English' : 'عربي'}</span>
                </span>
              </DropdownItem>
            </div>
            <div className="border-t border-ink-100 py-1 dark:border-ink-800">
              <DropdownItem icon={Keyboard} onClick={() => { close(); window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT)); }}>
                <span className="flex flex-1 items-center justify-between gap-3">{lang === 'ar' ? 'اختصارات الكيبورد' : 'Keyboard shortcuts'}<kbd className="ms-kbd">?</kbd></span>
              </DropdownItem>
              <DropdownItem icon={ShieldCheck} onClick={() => go('/privacy')}>
                {lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy Policy'}
              </DropdownItem>
              <DropdownItem icon={FileText} onClick={() => go('/terms')}>
                {lang === 'ar' ? 'شروط الاستخدام' : 'Terms of Use'}
              </DropdownItem>
              <DropdownItem icon={Mail} onClick={() => go('/contact')}>
                {lang === 'ar' ? 'التواصل معنا' : 'Contact us'}
              </DropdownItem>
              {installable && (
                <DropdownItem icon={MonitorDown} onClick={() => { close(); promptInstall(); }}>
                  {lang === 'ar' ? 'تثبيت MultiSpace كتطبيق' : 'Install MultiSpace app'}
                </DropdownItem>
              )}
            </div>
            <div className="border-t border-ink-100 py-1 dark:border-ink-800">
              <DropdownItem
                icon={LogOut}
                danger
                trailing={signingOut ? <Spinner /> : null}
                onClick={() => handleSignOut(close)}
              >
                {signingOut ? t('menu.signingOut') : t('menu.signOut')}
              </DropdownItem>
            </div>
          </div>
        );
      }}
    </Dropdown>
    <ThemeSelectorModal open={themesOpen} onClose={() => setThemesOpen(false)} />
    </>
  );
}
