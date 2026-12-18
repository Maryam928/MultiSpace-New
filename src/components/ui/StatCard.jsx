import { cn } from '../../utils/cn';
import Card from './Card';
import CountUp from './CountUp';

// Every stat icon uses the theme color (Pro UI v2): colors are kept for status, not decoration.
// The old tone names are still accepted so existing callers keep working.
const BRAND_TONE = 'bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300';
const TONES = { brand: BRAND_TONE, sky: BRAND_TONE, mint: BRAND_TONE, peach: BRAND_TONE, lavender: BRAND_TONE };

/** A single headline number with an icon, label and optional hint line. */
/** `valueNode` replaces the animated number (e.g. an inline editor). */
export default function StatCard({ icon: Icon, label, value, valueNode, hint, tone = 'brand', className }) {
  return (
    <Card className={cn('group ms-lift flex items-start gap-3 hover:border-brand-200', className)}>
      <span className={cn('ms-icon grid size-8 shrink-0 place-items-center rounded-lg', TONES[tone])}>
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-ink-500 dark:text-ink-400" title={label}>{label}</p>
        <p className="mt-1 text-2xl leading-8 font-semibold tracking-tight text-ink-900 dark:text-white">{valueNode ?? <CountUp value={value} />}</p>
        {hint && <p className="mt-1.5 truncate text-[11px] text-ink-500 dark:text-ink-400" title={typeof hint === 'string' ? hint : undefined}>{hint}</p>}
      </div>
    </Card>
  );
}
