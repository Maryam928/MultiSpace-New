import { Check, Sparkles, Sun, Moon, Monitor } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { useTheme } from '../../contexts/ThemeContext';
import { useT } from '../../contexts/LanguageContext';

export default function ThemeSelectorModal({ open, onClose }) {
  const { preset, applyPreset, presets, theme, setTheme, resolved } = useTheme();
  const { lang } = useT();
  const isAr = lang === 'ar';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isAr ? 'أنماط وثيمات MultiSpace' : 'MultiSpace Aesthetic Themes'}
      description={
        isAr
          ? 'اختر النمط المظهري المفضل لديك. يتم تطبيق الألوان وتأثيرات الإضاءة والزجاج فوراً.'
          : 'Choose your preferred aesthetic style. Ambient accents, background depth, and glass highlights apply immediately.'
      }
      size="lg"
      footer={
        <Button onClick={onClose}>
          {isAr ? 'تم' : 'Done'}
        </Button>
      }
    >
      <div className="space-y-5">
        {/* Quick Mode Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-200/80 bg-ink-50/70 p-3.5 dark:border-ink-800 dark:bg-ink-850/60">
          <div>
            <span className="text-xs font-bold text-ink-900 dark:text-white">
              {isAr ? 'وضع العرض الأساسي' : 'Display Mode'}
            </span>
            <p className="text-[11px] text-ink-500 dark:text-ink-400">
              {isAr ? 'فاتح، داكن، أو متزامن مع نظامك' : 'Light, Dark, or System synced'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-white p-1 ring-1 ring-ink-200 dark:bg-ink-900 dark:ring-ink-700">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                theme === 'light'
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'text-ink-600 hover:text-ink-900 dark:text-ink-300'
              }`}
            >
              <Sun className="size-3.5" />
              {isAr ? 'فاتح' : 'Light'}
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                theme === 'dark'
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'text-ink-600 hover:text-ink-900 dark:text-ink-300'
              }`}
            >
              <Moon className="size-3.5" />
              {isAr ? 'داكن' : 'Dark'}
            </button>
            <button
              type="button"
              onClick={() => setTheme('system')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                theme === 'system'
                  ? 'bg-brand-500 text-white shadow-sm'
                  : 'text-ink-600 hover:text-ink-900 dark:text-ink-300'
              }`}
            >
              <Monitor className="size-3.5" />
              {isAr ? 'تلقائي' : 'System'}
            </button>
          </div>
        </div>

        {/* Theme Presets Grid */}
        <div>
          <h3 className="mb-3 text-xs font-bold tracking-wide uppercase text-ink-500 dark:text-ink-400">
            {isAr ? `الأنماط الجمالية المصممة (${presets.length} ثيم)` : `Curated Aesthetic Presets (${presets.length} Themes)`}
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {presets.map((p) => {
              const active = preset === p.id;
              const swatchBackground = {
                'cyber-midnight': '#f1edfb',
                'monochrome-luxury': '#f0f0f2',
                aurora: '#eaf5f3',
              }[p.id] ?? p.bgColor;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`group relative flex items-center justify-between rounded-2xl border p-3.5 text-left transition-all duration-200 ${
                    active
                      ? 'border-brand-500 bg-brand-50/80 ring-2 ring-brand-500/30 dark:border-brand-400 dark:bg-brand-500/10'
                      : 'border-ink-200 bg-white hover:border-ink-300 hover:shadow-soft dark:border-ink-800 dark:bg-ink-900 dark:hover:border-ink-700'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Visual Color Swatch */}
                    <div
                      className="relative flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/20 shadow-sm"
                      style={{ backgroundColor: swatchBackground }}
                    >
                      <span
                        className="size-4 rounded-full ring-2 ring-white/50"
                        style={{ backgroundColor: p.primaryColor }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-ink-900 dark:text-white">
                          {isAr ? p.nameAr : p.name}
                        </span>
                        {p.mode === 'light' && (
                          <span className="rounded-md bg-amber-100 px-1 py-0.2 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                            Light
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-ink-500 dark:text-ink-400">
                        {isAr ? p.taglineAr : p.tagline}
                      </p>
                    </div>
                  </div>

                  {active && (
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white shadow-sm">
                      <Check className="size-3.5 stroke-[2.5]" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
