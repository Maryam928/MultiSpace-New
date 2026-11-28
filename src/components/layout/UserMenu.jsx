import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, Settings, User, Gauge, Moon, Sun } from 'lucide-react';
import Dropdown, { DropdownItem } from '../ui/Dropdown';
import Avatar from '../ui/Avatar';
import Spinner from '../ui/Spinner';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { useT } from '../../contexts/LanguageContext';
import { friendlyAuthError } from '../../lib/authErrors';

export default function UserMenu() {
  const navigate = useNavigate();
  const { resolved, toggleTheme } = useTheme();
  const { toast } = useToast();
  const { user, displayName, avatarUrl, signOut } = useAuth();
  const { t } = useT();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut(close) {
    if (signingOut) return;
    setSigningOut(true);
    const { error } = await signOut();
    setSigningOut(false);
    close();
    if (error) {
      toast({ type: 'error', title: t('menu.couldntSignOut'), description: friendlyAuthError(error) });
      return;
    }
    navigate('/login', { replace: true });
  }

  return (
    <Dropdown
      width="w-64"
      trigger={({ toggle, open }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label={t('menu.profile')}
          className="flex items-center gap-2 rounded-xl p-1 pe-2 transition hover:bg-ink-100 dark:hover:bg-ink-800"
        >
          <Avatar name={displayName} src={avatarUrl} size="sm" />
          <span className="hidden max-w-32 truncate text-sm font-semibold text-ink-800 md:block dark:text-ink-100">
            {displayName}
          </span>
          <ChevronDown className="hidden size-4 text-ink-400 md:block" />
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
              <DropdownItem icon={Gauge} onClick={() => go('/app/resources')}>
                {t('menu.usage')}
              </DropdownItem>
              <DropdownItem icon={Settings} onClick={() => go('/app/settings')}>
                {t('menu.settings')}
              </DropdownItem>
              <DropdownItem icon={resolved === 'dark' ? Sun : Moon} onClick={toggleTheme}>
                {resolved === 'dark' ? t('menu.lightMode') : t('menu.darkMode')}
              </DropdownItem>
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
  );
}
