import { Plus, Check, ExternalLink, Sparkles } from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import { getSuggestionsForSpaceType } from '../../../services/connectedApps.service';
import { APP_ICONS_MAP } from './IconPicker';
import BrandAppIcon from './BrandAppIcon';
import { ACCENTS } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

/**
 * Suggested Applications quick-add component.
 * Surfaces curated tool recommendations tailored to the space category
 * (Work, Coding, Study, Personal) with one-click connect capability.
 */
export default function SuggestedAppsBar({
  spaceType,
  existingApps = [],
  onSelectSuggestion,
}) {
  const suggestions = getSuggestionsForSpaceType(spaceType);

  const isAlreadyAdded = (s) =>
    existingApps.some(
      (a) =>
        (a.app_name || a.name || '').toLowerCase() === s.name.toLowerCase() ||
        (a.app_url || a.url || '').toLowerCase() === s.url.toLowerCase(),
    );

  return (
    <div className="mb-6 overflow-hidden rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="grid size-7 place-items-center rounded-lg bg-brand-100 text-brand-600 dark:bg-brand-950 dark:text-brand-300">
            <Sparkles className="size-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-ink-900 dark:text-white">
              Suggested Apps for this Space
            </h3>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              Popular web applications and tools curated for{' '}
              <span className="capitalize font-medium text-ink-700 dark:text-ink-200">
                {spaceType || 'all'}
              </span>{' '}
              spaces.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {suggestions.map((item) => {
          const added = isAlreadyAdded(item);
          const IconComp = APP_ICONS_MAP[item.icon] || APP_ICONS_MAP.globe;
          const accent = ACCENTS[item.color] || ACCENTS.sky;

          return (
            <div
              key={item.name}
              className={cn(
                'flex items-center justify-between gap-3 rounded-2xl border p-3 transition-all',
                added
                  ? 'border-mint-200 bg-mint-50/30 opacity-80 dark:border-mint-900/40 dark:bg-mint-950/20'
                  : 'border-ink-100 bg-ink-50/50 hover:border-brand-200 hover:bg-white dark:border-ink-800 dark:bg-ink-850/50 dark:hover:bg-ink-800',
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-xl bg-white shadow-soft ring-1 ring-ink-100 p-1.5 dark:bg-ink-800 dark:ring-ink-700/60',
                  )}
                >
                  <BrandAppIcon
                    url={item.url}
                    name={item.name}
                    iconKey={item.icon}
                    fallbackIcon={IconComp}
                    className="size-5"
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-ink-900 dark:text-white">
                    {item.name}
                  </p>
                  <p className="truncate text-[11px] text-ink-500 dark:text-ink-400">
                    {item.description}
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                {added ? (
                  <Badge tone="mint" icon={Check} className="text-[10px] py-0.5">
                    Added
                  </Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Plus}
                    onClick={() => onSelectSuggestion(item)}
                    className="text-xs h-7 px-2.5"
                  >
                    Add
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
