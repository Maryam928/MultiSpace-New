import { Search, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import { useT } from '../../contexts/LanguageContext';

/** Text input with a search icon and a clear button. Controlled: pass value + onChange(string). */
export default function SearchInput({ value, onChange, placeholder = 'Search…', className, ...rest }) {
  const { t } = useT();
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-[10px] border border-ink-200 bg-white ps-9 pe-9 text-[13px] text-ink-800 placeholder:text-ink-400 transition-[border-color,box-shadow,background-color] duration-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100 [&::-webkit-search-cancel-button]:hidden"
        {...rest}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute end-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700 dark:hover:bg-ink-700 dark:hover:text-white"
          aria-label={t('ui.clear_search')}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
