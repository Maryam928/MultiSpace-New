import { useMemo, useState } from 'react';
import { Clock, Layers, MousePointerClick, Pause } from 'lucide-react';
import { cn } from '../../../utils/cn';
import { getAccent } from '../../../lib/constants';
import { PriorityBadge } from '../../../components/ui/Badge';
import { useT } from '../../../contexts/LanguageContext';
import { formatDurationLabel, formatTimelineTime } from '../schedulerHelpers';

// Subtle coordinated shades anchored to the active MultiSpace theme (`brand`) and neutral `ink`.
const COORDINATED_SHADES = [
  {
    surface: 'bg-brand-50/90 border-brand-200/90 dark:bg-brand-500/15 dark:border-brand-500/35',
    bar: 'bg-brand-500',
    dot: 'bg-brand-500',
  },
  {
    surface: 'bg-white border-ink-200/90 dark:bg-ink-850 dark:border-ink-700',
    bar: 'bg-brand-400',
    dot: 'bg-brand-400',
  },
  {
    surface: 'bg-brand-100/65 border-brand-300/80 dark:bg-brand-500/22 dark:border-brand-400/40',
    bar: 'bg-brand-600',
    dot: 'bg-brand-600',
  },
];

export default function GanttChart({
  ganttChart = [],
  totalDuration = 0,
  taskMetaById = null,
  showWorkspace = false,
  workspacesInDataset = [],
  onSelectTask = null,
}) {
  const { t, lang } = useT();
  const [hoveredTaskId, setHoveredTaskId] = useState(null);
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const startLabel = t('smartScheduler.timeline.start');

  // Assign consistent coordinated shades in Workspace mode or subtle workspace indicators in Global mode.
  const taskStyleMap = useMemo(() => {
    const map = new Map();
    let idx = 0;

    for (const seg of ganttChart) {
      if (seg.isIdle || !seg.taskId || map.has(seg.taskId)) continue;
      const meta = taskMetaById?.get(seg.taskId);
      const space = meta?.space || null;

      if (showWorkspace && space) {
        const accent = getAccent(space.color);
        map.set(seg.taskId, {
          surface: 'bg-white border-ink-200/90 dark:bg-ink-850 dark:border-ink-700',
          bar: accent.solid,
          dot: accent.solid,
          spaceText: accent.text,
          space,
        });
      } else {
        const shade = COORDINATED_SHADES[idx % COORDINATED_SHADES.length];
        idx += 1;
        map.set(seg.taskId, {
          surface: shade.surface,
          bar: shade.bar,
          dot: shade.dot,
          spaceText: null,
          space,
        });
      }
    }
    return map;
  }, [ganttChart, taskMetaById, showWorkspace]);

  // Compute proportional canvas minimum width so even short segments stay legible without distorting ratios.
  const { canvasMinWidthPx, axisTicks } = useMemo(() => {
    if (!ganttChart.length || totalDuration <= 0) {
      return { canvasMinWidthPx: 640, axisTicks: [] };
    }

    const minSeg = Math.min(...ganttChart.map((s) => Math.max(1, s.duration)));
    const minPx = Math.max(640, Math.min(2200, Math.round((totalDuration / minSeg) * 88)));

    // Build non-overlapping axis ticks: always include Start (0) and totalDuration, plus well-spaced boundaries.
    const rawBoundaries = [0, ...ganttChart.map((s) => s.end)];
    const uniqueSorted = Array.from(new Set(rawBoundaries)).sort((a, b) => a - b);

    const filtered = [0];
    let lastPx = 0;
    const minGapPx = 62;

    for (let i = 1; i < uniqueSorted.length - 1; i += 1) {
      const val = uniqueSorted[i];
      const posPx = (val / totalDuration) * minPx;
      const distFromEndPx = ((totalDuration - val) / totalDuration) * minPx;
      if (posPx - lastPx >= minGapPx && distFromEndPx >= minGapPx) {
        filtered.push(val);
        lastPx = posPx;
      }
    }
    if (totalDuration > 0) filtered.push(totalDuration);

    return { canvasMinWidthPx: minPx, axisTicks: filtered };
  }, [ganttChart, totalDuration]);

  if (!ganttChart || ganttChart.length === 0 || totalDuration === 0) {
    return (
      <div className="flex h-32 items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-ink-50/50 p-4 text-center text-xs text-ink-400 dark:border-ink-800 dark:bg-ink-900/40">
        {t('smartScheduler.empty.noActive.title')}
      </div>
    );
  }

  const hoveredSeg = hoveredIdx !== null ? ganttChart[hoveredIdx] : null;
  const hoveredMeta = hoveredSeg && !hoveredSeg.isIdle ? taskMetaById?.get(hoveredSeg.taskId) : null;
  const hoveredStyle = hoveredSeg && !hoveredSeg.isIdle ? taskStyleMap.get(hoveredSeg.taskId) : null;

  // For legitimate idle periods, identify the next task waiting to arrive so we can explain why it's idle.
  const nextAfterIdle = hoveredSeg?.isIdle
    ? ganttChart.slice(hoveredIdx + 1).find((s) => !s.isIdle)
    : null;

  return (
    <div className="space-y-3.5">
      {/* Live segment inspector */}
      <div className="min-h-[42px] rounded-xl border border-ink-200/70 bg-white px-3.5 py-2 dark:border-ink-800 dark:bg-ink-900">
        {hoveredSeg ? (
          hoveredSeg.isIdle ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-ink-600 dark:text-ink-300">
                <Pause className="size-3.5 text-ink-400" />
                <span className="font-semibold">{t('smartScheduler.timeline.idle')}</span>
                <span className="text-ink-500 dark:text-ink-400">
                  ·{' '}
                  {nextAfterIdle
                    ? t('smartScheduler.timeline.idleWaitingFor', {
                        task: nextAfterIdle.title,
                        time: formatTimelineTime(hoveredSeg.end, lang, startLabel),
                      })
                    : t('smartScheduler.timeline.idleDesc')}
                </span>
              </div>
              <span className="font-mono font-semibold text-ink-700 dark:text-ink-200" dir="ltr">
                {formatTimelineTime(hoveredSeg.start, lang, startLabel)} →{' '}
                {formatTimelineTime(hoveredSeg.end, lang, startLabel)} (
                {formatDurationLabel(hoveredSeg.duration, lang)})
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {hoveredStyle?.space && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-50 px-2 py-0.5 text-[11px] font-semibold text-ink-700 ring-1 ring-ink-200/80 dark:bg-ink-850 dark:text-ink-200 dark:ring-ink-700">
                    <span className={cn('size-2 rounded-full', hoveredStyle.dot)} />
                    <span>{hoveredStyle.space.name}</span>
                  </span>
                )}
                <span className="truncate font-semibold text-ink-900 dark:text-white">
                  {hoveredSeg.title}
                </span>
                {hoveredMeta?.priority && <PriorityBadge priority={hoveredMeta.priority} compact />}
                {hoveredMeta && hoveredMeta.arrivalTime > 0 && (
                  <span className="text-[11px] text-ink-500 dark:text-ink-400">
                    · {t('smartScheduler.timeline.availableAt', {
                      t: formatDurationLabel(hoveredMeta.arrivalTime, lang),
                    })}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <span className="font-mono font-semibold text-brand-600 dark:text-brand-300" dir="ltr">
                  {formatTimelineTime(hoveredSeg.start, lang, startLabel)} →{' '}
                  {formatTimelineTime(hoveredSeg.end, lang, startLabel)} (
                  {formatDurationLabel(hoveredSeg.duration, lang)})
                </span>
                {onSelectTask && hoveredMeta?.rawTask && (
                  <span className="hidden items-center gap-1 text-[11px] text-ink-400 sm:inline-flex">
                    <MousePointerClick className="size-3" />
                    {t('smartScheduler.timeline.clickHint')}
                  </span>
                )}
              </div>
            </div>
          )
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-ink-500 dark:text-ink-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5 text-brand-500" />
              <span>{t('smartScheduler.timeline.subtitle')}</span>
            </span>
            <span className="hidden font-mono text-[11px] sm:inline" dir="ltr">
              {startLabel} → {formatDurationLabel(totalDuration, lang)}
            </span>
          </div>
        )}
      </div>

      {/* Horizontally scrollable proportional timeline (LTR chronological axis) */}
      <div className="overflow-x-auto pb-1" dir="ltr">
        <div
          className="px-5 pt-1"
          style={{ minWidth: `${canvasMinWidthPx}px` }}
        >
          {/* Proportional blocks track */}
          <div className="flex w-full items-stretch">
            {ganttChart.map((seg, idx) => {
              const widthPct = (seg.duration / totalDuration) * 100;
              const style = !seg.isIdle ? taskStyleMap.get(seg.taskId) : null;
              const meta = !seg.isIdle ? taskMetaById?.get(seg.taskId) : null;
              const isClickable = Boolean(!seg.isIdle && onSelectTask && meta?.rawTask);
              const isSameTaskHighlighted =
                !seg.isIdle && hoveredTaskId !== null && hoveredTaskId === seg.taskId;
              const isDimmed =
                hoveredTaskId !== null && !seg.isIdle && hoveredTaskId !== seg.taskId;

              const startText = formatTimelineTime(seg.start, lang, startLabel);
              const endText = formatTimelineTime(seg.end, lang, startLabel);
              const durationText = formatDurationLabel(seg.duration, lang);

              const nativeTitle = seg.isIdle
                ? `${t('smartScheduler.timeline.idle')}: ${startText} → ${endText} (${durationText})`
                : `${seg.title}${style?.space ? ` · ${style.space.name}` : ''} · ${startText} → ${endText} (${durationText})`;

              return (
                <div
                  key={`${seg.taskId || 'idle'}-${seg.start}-${seg.end}-${idx}`}
                  style={{ width: `${widthPct}%`, animationDelay: `${Math.min(idx, 10) * 35}ms` }}
                  className="ms-item-in px-0.5"
                >
                  {seg.isIdle ? (
                    <div
                      tabIndex={0}
                      title={nativeTitle}
                      onMouseEnter={() => {
                        setHoveredIdx(idx);
                        setHoveredTaskId(null);
                      }}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onFocus={() => {
                        setHoveredIdx(idx);
                        setHoveredTaskId(null);
                      }}
                      onBlur={() => setHoveredIdx(null)}
                      className={cn(
                        'flex h-[74px] w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-ink-300/90 bg-ink-100/80 px-1.5 text-center text-ink-500 transition dark:border-ink-700 dark:bg-ink-800/50 dark:text-ink-400',
                        hoveredIdx === idx && 'border-ink-400 bg-ink-100 dark:border-ink-500',
                      )}
                    >
                      <span className="truncate text-[11px] font-medium">
                        {t('smartScheduler.timeline.idle')}
                      </span>
                      <span className="truncate font-mono text-[10px] opacity-85">
                        {durationText}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      title={nativeTitle}
                      onClick={() => isClickable && onSelectTask(meta.rawTask)}
                      onMouseEnter={() => {
                        setHoveredIdx(idx);
                        setHoveredTaskId(seg.taskId);
                      }}
                      onMouseLeave={() => {
                        setHoveredIdx(null);
                        setHoveredTaskId(null);
                      }}
                      onFocus={() => {
                        setHoveredIdx(idx);
                        setHoveredTaskId(seg.taskId);
                      }}
                      onBlur={() => {
                        setHoveredIdx(null);
                        setHoveredTaskId(null);
                      }}
                      className={cn(
                        'group relative flex h-[74px] w-full flex-col justify-between overflow-hidden rounded-xl border px-2.5 pb-2 pt-2.5 text-start transition-all',
                        style?.surface,
                        isClickable ? 'cursor-pointer hover:border-brand-400 dark:hover:border-brand-400' : 'cursor-default',
                        isSameTaskHighlighted && 'ring-2 ring-brand-500/40 border-brand-500 dark:border-brand-400',
                        isDimmed && 'opacity-70',
                      )}
                    >
                      {/* Slim coordinated accent indicator bar */}
                      <span
                        className={cn('pointer-events-none absolute inset-x-0 top-0 h-[3px]', style?.bar || 'bg-brand-500')}
                        aria-hidden="true"
                      />

                      {/* Title + subtle workspace indicator */}
                      <div className="flex w-full items-center gap-1.5 min-w-0">
                        {showWorkspace && style?.space && (
                          <span
                            className={cn('size-2 shrink-0 rounded-full', style.dot)}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate text-xs font-semibold text-ink-900 dark:text-white">
                          {seg.title}
                        </span>
                      </div>

                      {/* Start -> Finish & Duration */}
                      <div className="flex w-full items-center justify-between gap-1 text-[10px] font-mono text-ink-500 dark:text-ink-400">
                        <span className="truncate">
                          {startText} → {endText}
                        </span>
                        <span className="shrink-0 rounded-md bg-ink-100 px-1.5 py-px font-semibold text-ink-700 dark:bg-ink-800 dark:text-ink-200">
                          {durationText}
                        </span>
                      </div>
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Aligned Time Axis Markers */}
          <div className="relative mt-2.5 h-6 border-t border-ink-200 dark:border-ink-700 select-none">
            {axisTicks.map((tick) => {
              const leftPct = (tick / totalDuration) * 100;
              return (
                <div
                  key={`tick-${tick}`}
                  style={{ left: `${leftPct}%` }}
                  className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                >
                  <span className="h-1.5 w-px bg-ink-300 dark:bg-ink-600" />
                  <span className="mt-0.5 whitespace-nowrap font-mono text-[11px] font-medium text-ink-500 dark:text-ink-400">
                    {formatTimelineTime(tick, lang, startLabel)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Minimal Legend: only show workspaces in Global mode (with small dots) or Idle indicator */}
      {((showWorkspace && workspacesInDataset.length > 0) || ganttChart.some((s) => s.isIdle)) && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
          {showWorkspace && workspacesInDataset.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1 font-medium text-ink-500 dark:text-ink-400 me-1">
                <Layers className="size-3.5" />
                {t('smartScheduler.timeline.workspaces')}:
              </span>
              {workspacesInDataset.map((ws) => {
                const accent = getAccent(ws.color);
                return (
                  <span
                    key={ws.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-ink-200/80 bg-white px-2.5 py-0.5 text-xs font-medium text-ink-700 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-200"
                  >
                    <span className={cn('size-2 rounded-full', accent.solid)} />
                    <span>{ws.name}</span>
                  </span>
                );
              })}
            </>
          )}

          {ganttChart.some((s) => s.isIdle) && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-ink-300 bg-ink-100/70 px-2.5 py-0.5 text-xs text-ink-500 dark:border-ink-700 dark:bg-ink-800/60 dark:text-ink-400">
              <span className="size-2 rounded-full bg-ink-400" />
              <span>{t('smartScheduler.timeline.idle')}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
