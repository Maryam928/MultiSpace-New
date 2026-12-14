import Card, { CardHeader } from '../ui/Card';

/** Card wrapper that gives a chart a title and a fixed height. */
export default function ChartCard({ title, subtitle, icon, action, height = 260, children, footer, className, plainIcon = false }) {
  return (
    <Card className={className}>
      <CardHeader title={title} subtitle={subtitle} icon={icon} action={action} plainIcon={plainIcon} />
      <div style={{ height }} className="w-full" dir="ltr">
        {children}
      </div>
      {footer && <div className="mt-4">{footer}</div>}
    </Card>
  );
}

/** Simple legend row: [{ label, color }] */
export function ChartLegend({ items }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-2 text-xs font-medium text-ink-600 dark:text-ink-300">
          <span className="size-2.5 rounded-full" style={{ background: it.color }} />
          {it.label}
          {it.value !== undefined && <span className="text-ink-400">{it.value}</span>}
        </span>
      ))}
    </div>
  );
}
