import { Check, Sun, Moon, Monitor } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { useTheme } from '../../contexts/ThemeContext';
import { useT } from '../../contexts/LanguageContext';
import { cn } from '../../utils/cn';

const LIGHT_PAGE = { page: null, card: '#ffffff', line: '#e7e5ee' };
const DARK_PAGE = { page: '#17161c', card: '#24222b', line: '#3a3742' };

/** A tiny picture of the app: sidebar, a header line, two cards and a button. */
function AppPreview({ primary, accent, bg, dark, className }) {
  const tone = dark ? DARK_PAGE : LIGHT_PAGE;
  return (
    <div className={cn('flex h-full w-full overflow-hidden', className)} style={{ backgroundColor: tone.page || bg }} aria-hidden="true">
      <div className="flex w-[22%] flex-col gap-1 p-1.5" style={{ backgroundColor: primary }}>
        <span className="mb-1 h-1.5 w-3/4 rounded-full bg-white/70" />
        <span className="h-1 w-full rounded-full" style={{ backgroundColor: accent, opacity: 0.9 }} />
        <span className="h-1 w-2/3 rounded-full bg-white/35" />
        <span className="h-1 w-3/4 rounded-full bg-white/35" />
        <span className="h-1 w-1/2 rounded-full bg-white/35" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-2">
        <div className="flex items-center justify-between">
          <span className="h-1.5 w-1/3 rounded-full" style={{ backgroundColor: tone.line }} />
          <span className="h-2.5 w-6 rounded" style={{ backgroundColor: primary }} />
        </div>
        <div className="grid flex-1 grid-cols-2 gap-1.5">
          <div className="flex flex-col gap-1 rounded p-1.5" style={{ backgroundColor: tone.card }}>
            <span className="h-1 w-1/2 rounded-full" style={{ backgroundColor: accent }} />
            <span className="h-1 w-full rounded-full" style={{ backgroundColor: tone.line }} />
            <span className="h-1 w-3/4 rounded-full" style={{ backgroundColor: tone.line }} />
          </div>
          <div className="flex flex-col gap-1 rounded p-1.5" style={{ backgroundColor: tone.card }}>
            <span className="h-1 w-1/3 rounded-full" style={{ backgroundColor: primary, opacity: 0.8 }} />
            <span className="h-1 w-full rounded-full" style={{ backgroundColor: tone.line }} />
            <span className="h-1 w-2/3 rounded-full" style={{ backgroundColor: tone.line }} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ThemeSelectorModal({ open, onClose }) {
  const { preset, applyPreset, presets, theme, setTheme, resolved } = useTheme();
  const { lang } = useT();
  const isAr = lang === 'ar';
  const dark = resolved === 'dark';
  const current = presets.find((p) => p.id === preset) || presets[0];

  const modes = [
    { id: 'light', icon: Sun, label: isAr ? 'فاتح' : 'Light' },
    { id: 'dark', icon: Moon, label: isAr ? 'غامق' : 'Dark' },
    { id: 'system', icon: Monitor, label: isAr ? 'زي الجهاز' : 'Match device' },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAr ? 'المظهر' : 'Appearance'}
      description={isAr ? 'ألوان الموقع ووضع العرض. أي تغيير بيظهر على طول.' : 'Colors and display mode. Changes show right away.'}
      size="lg"
      footer={<Button onClick={onClose}>{isAr ? 'تم' : 'Done'}</Button>}
    >
      <div className="space-y-6">
        {/* Display mode */}
        <section>
          <h3 className="mb-2.5 text-xs font-semibold text-ink-700 dark:text-ink-200">{isAr ? 'وضع العرض' : 'Mode'}</h3>
          <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label={isAr ? 'وضع العرض' : 'Mode'}>
            {modes.map(({ id, icon: Icon, label }) => {
              const active = theme === id;
              const previewProps = { primary: current.primaryColor, accent: current.accentColor || current.primaryColor, bg: current.bgColor };
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setTheme(id)}
                  className={cn(
                    'group rounded-xl border p-1.5 text-start transition',
                    active
                      ? 'border-brand-500 ring-2 ring-brand-500/25'
                      : 'border-ink-200 hover:border-ink-300 dark:border-ink-800 dark:hover:border-ink-700',
                  )}
                >
                  <div className="relative h-14 overflow-hidden rounded-lg ring-1 ring-black/5">
                    {id === 'system' ? (
                      <>
                        <AppPreview {...previewProps} dark={false} />
                        <div className="absolute inset-0" style={{ clipPath: 'polygon(55% 0, 100% 0, 100% 100%, 45% 100%)' }}>
                          <AppPreview {...previewProps} dark />
                        </div>
                      </>
                    ) : (
                      <AppPreview {...previewProps} dark={id === 'dark'} />
                    )}
                  </div>
                  <span className={cn('mt-1.5 flex items-center gap-1.5 px-1 text-xs font-medium', active ? 'text-brand-700 dark:text-brand-200' : 'text-ink-700 dark:text-ink-300')}>
                    <Icon className="size-3.5" aria-hidden="true" />
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Themes */}
        <section>
          <h3 className="mb-2.5 text-xs font-semibold text-ink-700 dark:text-ink-200">{isAr ? 'الثيم' : 'Theme'}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup" aria-label={isAr ? 'الثيم' : 'Theme'}>
            {presets.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => applyPreset(p.id)}
                  className="group text-start"
                >
                  <div
                    className={cn(
                      'relative aspect-[4/3] overflow-hidden rounded-xl transition duration-200',
                      active
                        ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-ink-900'
                        : 'ring-1 ring-ink-200 group-hover:-translate-y-0.5 group-hover:shadow-md group-hover:ring-ink-300 dark:ring-ink-700',
                    )}
                    style={active ? { '--tw-ring-color': p.primaryColor } : undefined}
                  >
                    <AppPreview primary={p.primaryColor} accent={p.accentColor || p.primaryColor} bg={p.bgColor} dark={dark} />
                    {active && (
                      <span className="absolute end-1.5 top-1.5 grid size-5 place-items-center rounded-full text-white shadow-sm" style={{ backgroundColor: p.primaryColor }}>
                        <Check className="size-3 stroke-[3]" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <span className="mt-2 flex items-center gap-1.5 px-0.5">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: p.primaryColor }} aria-hidden="true" />
                    <span className={cn('truncate text-xs font-semibold', active ? 'text-ink-900 dark:text-white' : 'text-ink-700 dark:text-ink-300')}>
                      {isAr ? p.nameAr : p.name}
                    </span>
                  </span>
                  <span className="block truncate px-0.5 text-[11px] text-ink-500 dark:text-ink-400">{isAr ? p.taglineAr : p.tagline}</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </Modal>
  );
}
