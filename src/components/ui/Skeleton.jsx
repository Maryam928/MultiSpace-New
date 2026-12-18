import { cn } from '../../utils/cn';
import { useT } from '../../contexts/LanguageContext';

/** One grey placeholder bar that gently pulses. */
export function Bone({ className }) {
  return <span aria-hidden="true" className={cn('block animate-pulse rounded-md bg-ink-100 dark:bg-ink-800', className)} />;
}

function CardBones() {
  return (
    <div className="rounded-xl border border-ink-200 bg-white p-4 dark:border-ink-800 dark:bg-ink-900">
      <div className="flex items-center gap-3">
        <Bone className="size-9 rounded-lg" />
        <div className="flex-1 space-y-2"><Bone className="h-3.5 w-2/5" /><Bone className="h-3 w-3/5" /></div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3"><Bone className="h-6" /><Bone className="h-6" /><Bone className="h-6" /></div>
      <Bone className="mt-4 h-1.5 w-full rounded-full" />
    </div>
  );
}

function RowBones({ rows }) {
  return (
    <div className="divide-y divide-ink-100 rounded-xl border border-ink-200 bg-white dark:divide-ink-800 dark:border-ink-800 dark:bg-ink-900">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <Bone className="size-5 rounded-full" />
          <Bone className={cn('h-3.5', i % 3 === 0 ? 'w-2/5' : i % 3 === 1 ? 'w-1/2' : 'w-1/3')} />
          <Bone className="ms-auto h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

/**
 * Page-shaped placeholder shown while data loads, instead of a spinner and a sentence.
 * - `cards`: a grid of cards (spaces, apps)
 * - `list`: rows (tasks, files, notes)
 * - `page`: a whole page (header, a stats strip, then cards), used while a page's code loads
 */
export default function Skeleton({ variant = 'list', rows = 6, count = 6, label, className }) {
  const { lang } = useT();
  if (!label) label = lang === 'ar' ? 'جارٍ التحميل' : 'Loading';
  return (
    <div role="status" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {variant === 'cards' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
          {Array.from({ length: count }, (_, i) => <CardBones key={i} />)}
        </div>
      )}
      {variant === 'list' && <RowBones rows={rows} />}
      {variant === 'page' && (
        <div className="space-y-5">
          <div className="space-y-2"><Bone className="h-6 w-48" /><Bone className="h-3.5 w-72 max-w-full" /></div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => <Bone key={i} className="h-20 rounded-xl" />)}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(320px,1fr))]">
            {Array.from({ length: 3 }, (_, i) => <CardBones key={i} />)}
          </div>
        </div>
      )}
    </div>
  );
}
