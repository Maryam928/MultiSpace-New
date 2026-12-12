import { useState } from 'react';
import { Moon, Sun, Palette } from 'lucide-react';
import IconButton from '../ui/IconButton';
import { useTheme } from '../../contexts/ThemeContext';
import ThemeSelectorModal from './ThemeSelectorModal';
import { useT } from '../../contexts/LanguageContext';

/**
 * Switches between light and dark, and opens the theme preset selector.
 * `compact` shows only the light/dark switch (used in the top bar).
 */
export default function ThemeToggle({ compact = false }) {
  const { resolved, toggleTheme, preset, presets } = useTheme();
  const { t } = useT();
  const [modalOpen, setModalOpen] = useState(false);
  const currentPreset = presets.find((p) => p.id === preset);

  return (
    <>
      <div className="flex items-center gap-1">
        {!compact && <div className="relative">
          <IconButton
            icon={Palette}
            label={t('theme.styles')}
            onClick={() => setModalOpen(true)}
            className="text-brand-600 hover:bg-brand-50 hover:text-brand-700 dark:text-brand-400 dark:hover:bg-brand-500/15"
          />
          {currentPreset && (
            <span
              className="pointer-events-none absolute bottom-1.5 end-1.5 size-2 rounded-full ring-1 ring-white dark:ring-ink-900"
              style={{ backgroundColor: currentPreset.primaryColor }}
            />
          )}
        </div>}
        <IconButton
          icon={resolved === 'dark' ? Sun : Moon}
          label={resolved === 'dark' ? t('menu.lightMode') : t('menu.darkMode')}
          onClick={toggleTheme}
        />
      </div>

      <ThemeSelectorModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
