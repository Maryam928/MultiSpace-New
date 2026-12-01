import { useMemo } from 'react';
import { cn } from '../../../utils/cn';
import { useT } from '../../../contexts/LanguageContext';

const BLOCK_COLORS = [
  'bg-brand-500 text-white border-brand-600',
  'bg-sky-500 text-white border-sky-600',
  'bg-mint-500 text-white border-mint-600',
  'bg-peach-500 text-white border-peach-600',
  'bg-lavender-500 text-white border-lavender-600',
  'bg-rose-500 text-white border-rose-600',
  'bg-indigo-500 text-white border-indigo-600',
  'bg-emerald-500 text-white border-emerald-600',
  'bg-amber-500 text-white border-amber-600',
  'bg-cyan-500 text-white border-cyan-600',
];

export default function GanttChart({ ganttChart = [], totalDuration = 0 }) {
  const { t } = useT();

  // Map unique task IDs to distinct color palettes.
  const colorMap = useMemo(() => {
    const map = new Map();
    let idx = 0;
    for (const seg of ganttChart) {
      if (!seg.isIdle && seg.taskId && !map.has(seg.taskId)) {
        map.set(seg.taskId, BLOCK_COLORS[idx % BLOCK_COLORS.length]);
        idx++;
      }
    }
    return map;
  }, [ganttChart]);

  if (!ganttChart || ganttChart.length === 0 || totalDuration === 0) {
    return (
      <div className="flex h-32 items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-ink-50/50 p-4 text-center text-xs text-ink-400 dark:border-ink-800 dark:bg-ink-900/40">
        {t('schedulerSim.gantt.empty')}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto pb-2">
        <div className="min-w-[640px] pt-2" dir="ltr">
          <div className="relative flex h-14 w-full overflow-hidden rounded-xl border border-ink-200/80 bg-ink-100/50 shadow-inner dark:border-ink-700 dark:bg-ink-800/60">
            {ganttChart.map((seg, idx) => {
              const widthPct = (seg.duration / totalDuration) * 100;
              const colorClass = seg.isIdle
                ? 'bg-ink-200/60 dark:bg-ink-700/60 text-ink-500 dark:text-ink-400 border-ink-300 dark:border-ink-600 border-dashed'
                : colorMap.get(seg.taskId) || 'bg-brand-500 text-white border-brand-600';
              const label = seg.isIdle
                ? t('schedulerSim.detail.idle')
                : seg.title || seg.taskId;
              const range = t('schedulerSim.gantt.range', {
                start: seg.start,
                end: seg.end,
                duration: seg.duration,
              });

              return (
                <div
                  key={`${seg.taskId || 'idle'}-${seg.start}-${seg.end}-${idx}`}
                  style={{ width: `${Math.max(widthPct, 2)}%` }}
                  title={`${label}: ${range}`}
                  className={cn(
                    'group relative flex h-full items-center justify-center border-r border-y-0 px-1 text-center transition-all hover:brightness-105 select-none',
                    colorClass,
                  )}
                >
                  <div className="flex flex-col items-center justify-center overflow-hidden leading-tight">
                    <span className="truncate text-xs font-bold">
                      {seg.isIdle ? t('schedulerSim.detail.idle') : seg.taskId}
                    </span>
                    <span className="hidden text-[10px] opacity-80 sm:inline truncate max-w-full">
                      {seg.duration}
                    </span>
                  </div>

                  <div className="pointer-events-none absolute bottom-full mb-1.5 hidden -translate-x-1/2 left-1/2 z-20 whitespace-nowrap rounded-lg bg-ink-900 px-2.5 py-1 text-[11px] font-medium text-white shadow-lift group-hover:block dark:bg-ink-100 dark:text-ink-900">
                    <p className="font-bold">{label}</p>
                    <p className="opacity-90">{range}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="relative mt-1.5 flex w-full text-[11px] font-mono text-ink-500 dark:text-ink-400 select-none">
            <span className="absolute start-0 -translate-x-1/2">0</span>
            {ganttChart.map((seg, idx) => (
              <div
                key={`tick-${seg.end}-${idx}`}
                style={{ left: `${(seg.end / totalDuration) * 100}%` }}
                className="absolute -translate-x-1/2 flex flex-col items-center"
              >
                <div className="h-1.5 w-px bg-ink-300 dark:bg-ink-700 mb-0.5" />
                <span>{seg.end}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
        <span className="font-semibold text-ink-500 dark:text-ink-400 me-1">
          {t('schedulerSim.gantt.processes')}:
        </span>
        {Array.from(colorMap.entries()).map(([taskId, colorClass]) => (
          <div
            key={taskId}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink-200/60 bg-white px-2.5 py-0.5 dark:border-ink-800 dark:bg-ink-900"
          >
            <span className={cn('size-2 rounded-full', colorClass.split(' ')[0])} />
            <span className="font-mono font-medium text-ink-700 dark:text-ink-200">{taskId}</span>
          </div>
        ))}
        {ganttChart.some((s) => s.isIdle) && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-ink-300 bg-ink-100/60 px-2.5 py-0.5 dark:border-ink-700 dark:bg-ink-800/60">
            <span className="size-2 rounded-full bg-ink-400" />
            <span className="text-ink-500 dark:text-ink-400">{t('schedulerSim.gantt.idle')}</span>
          </div>
        )}
      </div>
    </div>
  );
}
