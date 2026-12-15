import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  Gauge,
  Layers,
  ListChecks,
  Play,
  SlidersHorizontal,
  Sparkles,
  Timer,
} from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge, { PriorityBadge } from '../../../components/ui/Badge';
import EmptyState from '../../../components/ui/EmptyState';
import GanttChart from './GanttChart';
import { useT } from '../../../contexts/LanguageContext';
import { useFocus } from '../../../contexts/FocusContext';
import { useWorkspaces } from '../../../contexts/WorkspaceContext';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';
import {
  QUANTUM_PRESETS,
  SCHEDULING_ALGORITHMS,
  formatDurationLabel,
  formatTimelineTime,
  prepareSchedulingDataset,
  runAlgorithmComparison,
  runSingleSchedule,
  suggestDefaultQuantum,
} from '../schedulerHelpers';

const ALGO_META = {
  FCFS: { key: 'FCFS' },
  SJF: { key: 'SJF' },
  Priority: { key: 'Priority' },
  'Round Robin': { key: 'RR' },
};

function clampQuantum(value) {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.min(1440, parsed));
}

export default function CpuScheduler({
  spaceTasks = [],
  workspaceName = '',
  scoped = false,
  workspace = null,
  workspaceId = null,
  getSpace = null,
  onSelectTask = null,
  onBackToTasks = null,
  onCreateTask = null,
}) {
  const { t, lang } = useT();
  const { getSpace: ctxGetSpace } = useWorkspaces();
  const { activeTask, phase, running, unfinalizedSessionSeconds } = useFocus();
  const resolveSpace = getSpace || ctxGetSpace;

  const hasUnfinalizedFocusSession = Boolean(
    phase === 'focus' && activeTask?.id != null && (running || unfinalizedSessionSeconds > 0),
  );

  const activeWorkspaceId = workspaceId || workspace?.id || null;
  const displaySpaceName = workspace?.name || workspaceName || '';
  const startLabel = t('smartScheduler.timeline.start');

  const dataset = useMemo(
    () =>
      prepareSchedulingDataset(spaceTasks, {
        scoped,
        workspaceId: activeWorkspaceId,
        getSpace: resolveSpace,
        unfinalizedFocusTaskId: hasUnfinalizedFocusSession ? activeTask.id : null,
        unfinalizedFocusSession: hasUnfinalizedFocusSession,
      }),
    [spaceTasks, scoped, activeWorkspaceId, resolveSpace, hasUnfinalizedFocusSession, activeTask?.id],
  );

  const [selectedAlgorithm, setSelectedAlgorithm] = useState('FCFS');
  const [timeQuantum, setTimeQuantum] = useState(() =>
    suggestDefaultQuantum(dataset.snapshot, workspace),
  );
  const userEditedQuantumRef = useRef(false);

  const [hasRun, setHasRun] = useState(false);
  const [executedAlgorithm, setExecutedAlgorithm] = useState('FCFS');
  const [executedQuantum, setExecutedQuantum] = useState(() =>
    suggestDefaultQuantum(dataset.snapshot, workspace),
  );

  const [showComparison, setShowComparison] = useState(false);
  const [showDetailsTable, setShowDetailsTable] = useState(false);

  // Reset simulation view when switching between Global and Workspace scopes or different workspaces.
  useEffect(() => {
    userEditedQuantumRef.current = false;
    setHasRun(false);
    setShowComparison(false);
    setShowDetailsTable(false);
  }, [activeWorkspaceId, scoped]);

  // Sync suggested initial quantum when dataset changes, unless user manually adjusted it.
  useEffect(() => {
    if (!userEditedQuantumRef.current) {
      const next = suggestDefaultQuantum(dataset.snapshot, workspace);
      setTimeQuantum(next);
      setExecutedQuantum(next);
    }
  }, [activeWorkspaceId, scoped, dataset.eligibleCount, workspace]);

  const safeQuantum = clampQuantum(timeQuantum);
  const isQuantumDirty =
    hasRun && executedAlgorithm === 'Round Robin' && safeQuantum !== executedQuantum;

  const scheduleResult = useMemo(() => {
    if (!hasRun || dataset.eligibleCount === 0) return null;
    return runSingleSchedule(dataset, executedAlgorithm, executedQuantum);
  }, [hasRun, dataset, executedAlgorithm, executedQuantum]);

  const comparisonResult = useMemo(() => {
    if (!showComparison || dataset.eligibleCount === 0) return null;
    return runAlgorithmComparison(dataset, safeQuantum);
  }, [showComparison, dataset, safeQuantum]);

  const handleQuantumChange = (nextVal) => {
    userEditedQuantumRef.current = true;
    setTimeQuantum(clampQuantum(nextVal));
  };

  const handleSelectAlgorithm = (algo) => {
    setSelectedAlgorithm(algo);
    if (hasRun) {
      setExecutedAlgorithm(algo);
      setExecutedQuantum(safeQuantum);
    }
  };

  const handleRunScheduling = () => {
    setExecutedAlgorithm(selectedAlgorithm);
    setExecutedQuantum(safeQuantum);
    setHasRun(true);
  };

  const handleToggleCompare = () => {
    setShowComparison((prev) => !prev);
  };

  const handleSelectFromComparison = (algo) => {
    setSelectedAlgorithm(algo);
    setExecutedAlgorithm(algo);
    setExecutedQuantum(safeQuantum);
    setHasRun(true);
  };

  const workspaceAccent = workspace ? getAccent(workspace.color) : getAccent('violet');
  const scopeBadgeLabel = scoped
    ? t('smartScheduler.scope.workspace', { space: displaySpaceName })
    : t('smartScheduler.scope.global');

  const excludedHintText = formatExcludedHint(dataset, t);

  // Empty state: never silently substitute demo tasks.
  if (dataset.eligibleCount === 0) {
    const isNoTasks = dataset.emptyReason === 'no_tasks';
    const hasMissingEstimates = dataset.needsEstimateCount > 0;
    const hasDeferredFocusSession = dataset.activeFocusDeferredCount > 0;
    const emptyTitle = isNoTasks
      ? t('smartScheduler.empty.noTasks.title')
      : hasMissingEstimates
        ? t('smartScheduler.empty.missingEstimate.title')
      : hasDeferredFocusSession
        ? t('smartScheduler.activeFocus.title')
        : t('smartScheduler.empty.noActive.title');
    const emptyDescription = isNoTasks
      ? scoped
        ? t('smartScheduler.empty.noTasks.descSpace', { space: displaySpaceName })
        : t('smartScheduler.empty.noTasks.descGlobal')
      : hasMissingEstimates
        ? t('smartScheduler.empty.missingEstimate.desc', { n: dataset.needsEstimateCount })
      : hasDeferredFocusSession
        ? t('smartScheduler.activeFocus.desc')
        : t('smartScheduler.empty.noActive.desc', { n: dataset.totalCount });

    return (
      <div className="space-y-5">
        <ScopeHeader
          scoped={scoped}
          workspaceAccent={workspaceAccent}
          scopeBadgeLabel={scopeBadgeLabel}
          spaceName={displaySpaceName}
          dataset={dataset}
          t={t}
        />
        <EmptyState
          icon={CalendarClock}
          title={emptyTitle}
          description={emptyDescription}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onCreateTask && (
                <Button onClick={onCreateTask}>{t('smartScheduler.empty.createTask')}</Button>
              )}
              {onBackToTasks && (
                <Button variant="secondary" onClick={onBackToTasks}>
                  {t('smartScheduler.empty.viewTasks')}
                </Button>
              )}
            </div>
          }
        />
        {hasDeferredFocusSession && (
          <CurrentlyInProgressSection
            items={dataset.activeFocusDeferredTasks}
            scoped={scoped}
            lang={lang}
            t={t}
            onSelectTask={onSelectTask}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Scope & Active Dataset Header */}
      <ScopeHeader
        scoped={scoped}
        workspaceAccent={workspaceAccent}
        scopeBadgeLabel={scopeBadgeLabel}
        spaceName={displaySpaceName}
        dataset={dataset}
        t={t}
      />

      {/* Scheduling Controls */}
      <section className="rounded-2xl border border-ink-200/80 bg-white p-4 dark:border-ink-800 dark:bg-ink-900 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-brand-500" />
            <h3 className="text-sm font-semibold text-ink-900 dark:text-white">
              {t('smartScheduler.step.algorithm')}
            </h3>
          </div>
          {excludedHintText && (
            <span className="text-xs text-ink-400 dark:text-ink-500">
              {excludedHintText}
            </span>
          )}
        </div>

        {/* 4 Clean Algorithm Selector Cards */}
        <div
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4"
          role="radiogroup"
          aria-label={t('smartScheduler.step.algorithm')}
        >
          {SCHEDULING_ALGORITHMS.map((algo) => {
            const key = ALGO_META[algo].key;
            const active = selectedAlgorithm === algo;
            return (
              <button
                key={algo}
                type="button"
                role="radio"
                aria-checked={active}
                title={t(`smartScheduler.algo.${key}.desc`)}
                aria-label={`${t(`smartScheduler.algo.${key}.name`)}: ${t(`smartScheduler.algo.${key}.desc`)}`}
                onClick={() => handleSelectAlgorithm(algo)}
                className={cn(
                  'flex flex-col justify-between rounded-2xl border p-3.5 text-start transition-all',
                  active
                    ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-500/25 dark:border-brand-400 dark:bg-brand-500/12'
                    : 'border-ink-200/80 bg-white hover:border-brand-200 hover:bg-ink-50/60 dark:border-ink-800 dark:bg-ink-850/50 dark:hover:border-ink-700 dark:hover:bg-ink-850',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      'text-sm font-semibold',
                      active ? 'text-brand-700 dark:text-brand-200' : 'text-ink-900 dark:text-white',
                    )}
                  >
                    {t(`smartScheduler.algo.${key}.label`)}
                  </span>
                  <span
                    className={cn(
                      'size-2 rounded-full transition-colors',
                      active ? 'bg-brand-500' : 'bg-ink-200 dark:bg-ink-700',
                    )}
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-500 dark:text-ink-400">
                  {t(`smartScheduler.algo.${key}.desc`)}
                </p>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] leading-relaxed text-ink-400 dark:text-ink-500">
          {t('smartScheduler.deadlineNote')}
        </p>

        {/* Conditional Time Quantum + Action Bar */}
        <div className="flex flex-col gap-3 border-t border-ink-100 pt-4 lg:flex-row lg:items-center lg:justify-between dark:border-ink-800">
          {selectedAlgorithm === 'Round Robin' || showComparison ? (
            <div className="flex flex-wrap items-center gap-2.5 rounded-2xl bg-ink-50/80 px-3.5 py-2 dark:bg-ink-850/70">
              <div className="flex items-center gap-1.5">
                <Timer className="size-4 text-brand-500" />
                <label
                  htmlFor="smart-scheduler-quantum"
                  className="text-xs font-semibold text-ink-700 dark:text-ink-200"
                >
                  {t('smartScheduler.quantum.label')}:
                </label>
              </div>

              <div className="flex items-center gap-1" dir="ltr">
                <button
                  type="button"
                  onClick={() => handleQuantumChange(safeQuantum - 1)}
                  className="grid size-7 place-items-center rounded-lg bg-white text-xs font-bold text-ink-700 ring-1 ring-ink-200 transition hover:bg-brand-50 hover:text-brand-600 dark:bg-ink-900 dark:text-ink-200 dark:ring-ink-700"
                  aria-label={t('ui.decrease_quantum')}
                >
                  -
                </button>
                <input
                  id="smart-scheduler-quantum"
                  type="number"
                  min={1}
                  max={1440}
                  value={safeQuantum}
                  onChange={(e) => handleQuantumChange(e.target.value)}
                  className="h-7 w-14 rounded-lg border border-ink-200 bg-white px-2 text-center font-mono text-xs font-bold text-ink-900 focus:border-brand-400 focus:outline-none dark:border-ink-700 dark:bg-ink-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => handleQuantumChange(safeQuantum + 1)}
                  className="grid size-7 place-items-center rounded-lg bg-white text-xs font-bold text-ink-700 ring-1 ring-ink-200 transition hover:bg-brand-50 hover:text-brand-600 dark:bg-ink-900 dark:text-ink-200 dark:ring-ink-700"
                  aria-label={t('ui.increase_quantum')}
                >
                  +
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {QUANTUM_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleQuantumChange(preset)}
                    className={cn(
                      'rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition',
                      safeQuantum === preset
                        ? 'bg-brand-500 text-white'
                        : 'bg-white text-ink-600 ring-1 ring-ink-200/80 hover:bg-brand-50 dark:bg-ink-900 dark:text-ink-300 dark:ring-ink-700',
                    )}
                  >
                    {formatDurationLabel(preset, lang)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs text-ink-500 dark:text-ink-400">
              {t(`smartScheduler.algo.${ALGO_META[selectedAlgorithm].key}.name`)}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" icon={BarChart3} onClick={handleToggleCompare}>
              {showComparison ? t('smartScheduler.hideCompare') : t('smartScheduler.compare')}
            </Button>
            <Button icon={Play} onClick={handleRunScheduling}>
              {isQuantumDirty ? t('smartScheduler.rerun') : t('smartScheduler.run')}
            </Button>
          </div>
        </div>

        {isQuantumDirty && (
          <div className="rounded-xl border border-brand-200/80 bg-brand-50/70 px-3.5 py-2 text-xs font-medium text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-200">
            {t('smartScheduler.staleBanner')}
          </div>
        )}
      </section>

      {/* Pre-Run Calm Prompt */}
      {!hasRun && !showComparison && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white/70 px-6 py-10 text-center dark:border-ink-800 dark:bg-ink-900/60">
          <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
            <Sparkles className="size-5" />
          </span>
          <h4 className="text-base font-semibold text-ink-900 dark:text-white">
            {t('smartScheduler.readyPrompt.title')}
          </h4>
          <p className="mt-1 max-w-md text-sm text-ink-500 dark:text-ink-400">
            {t('smartScheduler.readyPrompt.desc')}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Button icon={Play} onClick={handleRunScheduling}>
              {t('smartScheduler.run')}
            </Button>
            <Button variant="secondary" icon={BarChart3} onClick={handleToggleCompare}>
              {t('smartScheduler.compare')}
            </Button>
          </div>
        </div>
      )}

      {/* Algorithm Comparison Panel */}
      {showComparison && comparisonResult && (
        <section className="rounded-2xl border border-ink-200/80 bg-white p-4 dark:border-ink-800 dark:bg-ink-900 sm:p-5 space-y-4">
          <div>
            <h4 className="flex items-center gap-2 text-sm font-semibold text-ink-900 dark:text-white">
              <BarChart3 className="size-4 text-brand-500" />
              <span>{t('smartScheduler.compare.title')}</span>
            </h4>
            <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
              {t('smartScheduler.compare.subtitle', { n: dataset.eligibleCount })}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {comparisonResult.results.map((res) => {
              const key = ALGO_META[res.algorithm]?.key || 'FCFS';
              const isActive = hasRun && executedAlgorithm === res.algorithm;
              const previewSteps = res.ganttChart
                .filter((seg) => !seg.isIdle)
                .slice(0, 3)
                .map((seg) => seg.title);
              const totalSteps = res.ganttChart.filter((seg) => !seg.isIdle).length;

              return (
                <div
                  key={res.algorithm}
                  className={cn(
                    'flex flex-col justify-between rounded-2xl border p-4 transition-all',
                    isActive
                      ? 'border-brand-500 bg-brand-50/50 ring-1 ring-brand-500/20 dark:border-brand-400 dark:bg-brand-500/10'
                      : 'border-ink-200/80 bg-ink-50/40 dark:border-ink-800 dark:bg-ink-850/40',
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink-900 dark:text-white">
                        {t(`smartScheduler.algo.${key}.label`)}
                        {res.algorithm === 'Round Robin' && (
                          <span className="ms-1.5 font-mono text-xs font-normal text-ink-400">
                            ({formatDurationLabel(res.timeQuantum, lang)})
                          </span>
                        )}
                      </span>
                      {isActive && (
                        <Badge tone="brand" className="text-[10px]">
                          {t('smartScheduler.compare.active')}
                        </Badge>
                      )}
                    </div>

                    <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
                      {t(`smartScheduler.algo.${key}.desc`)}
                    </p>

                    <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-white p-2.5 ring-1 ring-ink-100 dark:bg-ink-900 dark:ring-ink-800">
                        <dt className="text-[11px] text-ink-400">
                          {t('smartScheduler.compare.col.wait')}
                        </dt>
                        <dd className="mt-0.5 font-mono text-sm font-bold text-brand-600 dark:text-brand-300">
                          {formatDurationLabel(res.metrics.averageWaitingTime, lang)}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-white p-2.5 ring-1 ring-ink-100 dark:bg-ink-900 dark:ring-ink-800">
                        <dt className="text-[11px] text-ink-400">
                          {t('smartScheduler.compare.col.turnaround')}
                        </dt>
                        <dd className="mt-0.5 font-mono text-sm font-bold text-ink-800 dark:text-ink-100">
                          {formatDurationLabel(res.metrics.averageTurnaroundTime, lang)}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-white p-2.5 ring-1 ring-ink-100 dark:bg-ink-900 dark:ring-ink-800">
                        <dt className="text-[11px] text-ink-400">
                          {t('smartScheduler.compare.col.duration')}
                        </dt>
                        <dd className="mt-0.5 font-mono text-sm font-bold text-ink-800 dark:text-ink-100">
                          {formatDurationLabel(res.metrics.totalDuration, lang)}
                        </dd>
                      </div>
                      <div className="rounded-xl bg-white p-2.5 ring-1 ring-ink-100 dark:bg-ink-900 dark:ring-ink-800">
                        <dt className="text-[11px] text-ink-400">
                          {t('smartScheduler.compare.col.util')}
                        </dt>
                        <dd className="mt-0.5 font-mono text-sm font-bold text-ink-800 dark:text-ink-100">
                          {Math.round(res.metrics.cpuUtilization)}%
                        </dd>
                      </div>
                    </dl>

                    <p className="mt-2.5 truncate text-[11px] text-ink-500 dark:text-ink-400">
                      {previewSteps.join(' → ')}
                      {totalSteps > previewSteps.length ? ' → …' : ''}
                    </p>
                  </div>

                  <Button
                    size="sm"
                    variant={isActive ? 'primary' : 'secondary'}
                    className="mt-3 w-full"
                    onClick={() => handleSelectFromComparison(res.algorithm)}
                  >
                    {t('smartScheduler.compare.viewTimeline')}
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Visual Schedule Results */}
      {scheduleResult && (
        <section className="rounded-2xl border border-ink-200/80 bg-white p-4 dark:border-ink-800 dark:bg-ink-900 sm:p-5 space-y-5">
          {/* Header + Key Summary Strip */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-base font-semibold text-ink-900 dark:text-white">
                  {t('smartScheduler.timeline.title')}
                </h4>
                <Badge tone="brand">
                  {t(`smartScheduler.algo.${ALGO_META[scheduleResult.algorithm]?.key || 'FCFS'}.label`)}
                  {scheduleResult.algorithm === 'Round Robin'
                    ? ` · ${formatDurationLabel(scheduleResult.timeQuantum, lang)}`
                    : ''}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">
                {t(`smartScheduler.algo.${ALGO_META[scheduleResult.algorithm]?.key || 'FCFS'}.desc`)}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-ink-500 dark:text-ink-400">
                <Badge tone="neutral">
                  {t('smartScheduler.summary.scheduled', { n: scheduleResult.tasks.length })}
                </Badge>
                {dataset.inProgressScheduledCount > 0 && (
                  <Badge tone="sky">
                    {t('smartScheduler.summary.inProgressIncluded', { n: dataset.inProgressScheduledCount })}
                  </Badge>
                )}
                {dataset.activeFocusDeferredCount > 0 && (
                  <Badge tone="peach">
                    {t('smartScheduler.summary.activeFocusExcluded', { n: dataset.activeFocusDeferredCount })}
                  </Badge>
                )}
                {dataset.completedOrCancelledCount > 0 && (
                  <Badge tone="neutral">
                    {t('smartScheduler.summary.closedExcluded', { n: dataset.completedOrCancelledCount })}
                  </Badge>
                )}
                {dataset.needsEstimateCount > 0 && (
                  <Badge tone="peach">
                    {t('smartScheduler.summary.needsEstimate', { n: dataset.needsEstimateCount })}
                  </Badge>
                )}
              </div>
            </div>

            {/* Clean Streamlined Summary Metrics */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <MetricChip
                icon={CalendarClock}
                label={t('smartScheduler.metrics.totalDuration')}
                value={formatDurationLabel(scheduleResult.metrics.totalDuration, lang)}
                hint={
                  scheduleResult.metrics.idleTime > 0
                    ? t('smartScheduler.metrics.busyIdle', {
                        busy: formatDurationLabel(scheduleResult.metrics.busyTime, lang),
                        idle: formatDurationLabel(scheduleResult.metrics.idleTime, lang),
                      })
                    : null
                }
              />
              <MetricChip
                icon={Clock}
                label={t('smartScheduler.metrics.avgWait')}
                value={formatDurationLabel(scheduleResult.metrics.averageWaitingTime, lang)}
                accent
              />
              <MetricChip
                icon={Timer}
                label={t('smartScheduler.metrics.avgTurnaround')}
                value={formatDurationLabel(scheduleResult.metrics.averageTurnaroundTime, lang)}
              />
              <MetricChip
                icon={Gauge}
                label={t('smartScheduler.metrics.utilization')}
                value={`${Math.round(scheduleResult.metrics.cpuUtilization)}%`}
              />
            </div>
          </div>

          {/* Interactive Proportional Gantt Timeline */}
          <div className="rounded-2xl border border-ink-100 bg-ink-50/50 p-4 dark:border-ink-800 dark:bg-ink-950/40">
            <GanttChart
              ganttChart={scheduleResult.ganttChart}
              totalDuration={scheduleResult.metrics.totalDuration}
              taskMetaById={dataset.taskMetaById}
              showWorkspace={!scoped}
              workspacesInDataset={dataset.workspacesInDataset}
              onSelectTask={onSelectTask}
            />
          </div>

          {/* Compact Execution Order */}
          <div className="space-y-2">
            <h5 className="flex items-center gap-1.5 text-xs font-semibold text-ink-500 dark:text-ink-400">
              <ListChecks className="size-3.5 text-brand-500" />
              <span>{t('smartScheduler.order.title')}</span>
            </h5>
            <div className="flex flex-wrap items-center gap-2">
              {(() => {
                let stepNum = 0;
                return scheduleResult.ganttChart.map((seg, idx) => {
                  if (seg.isIdle) {
                    return (
                      <span
                        key={`order-idle-${seg.start}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-ink-300 bg-ink-100/70 px-2.5 py-1 text-xs text-ink-500 dark:border-ink-700 dark:bg-ink-800/50 dark:text-ink-400"
                      >
                        <span>{t('smartScheduler.timeline.idle')}</span>
                        <span className="font-mono text-[11px]">
                          {formatDurationLabel(seg.duration, lang)}
                        </span>
                      </span>
                    );
                  }
                  stepNum += 1;
                  const meta = dataset.taskMetaById.get(seg.taskId);
                  const space = meta?.space;
                  const accent = space ? getAccent(space.color) : null;
                  const clickable = Boolean(onSelectTask && meta?.rawTask);
                  const startStr = formatTimelineTime(seg.start, lang, startLabel);
                  const endStr = formatTimelineTime(seg.end, lang, startLabel);

                  return (
                    <button
                      key={`order-${seg.taskId}-${seg.start}-${idx}`}
                      type="button"
                      disabled={!clickable}
                      onClick={() => clickable && onSelectTask(meta.rawTask)}
                      className={cn(
                        'inline-flex items-center gap-2 rounded-xl border border-ink-200/80 bg-white px-2.5 py-1 text-xs transition dark:border-ink-800 dark:bg-ink-850',
                        clickable
                          ? 'cursor-pointer hover:border-brand-300 hover:bg-brand-50/30 dark:hover:border-brand-500/40'
                          : 'cursor-default',
                      )}
                    >
                      <span className="grid size-5 place-items-center rounded-md bg-brand-50 font-mono text-[11px] font-bold text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                        {stepNum}
                      </span>
                      {!scoped && space && accent && (
                        <span
                          className={cn('size-2 rounded-full shrink-0', accent.solid)}
                          title={space.name}
                        />
                      )}
                      <span className="max-w-[170px] truncate font-medium text-ink-800 dark:text-ink-100">
                        {seg.title}
                      </span>
                      <span className="font-mono text-[11px] text-ink-400" dir="ltr">
                        {startStr} → {endStr}
                      </span>
                    </button>
                  );
                });
              })()}
            </div>
          </div>

          {/* Progressive Disclosure: Optional Technical Breakdown */}
          <div className="border-t border-ink-100 pt-3 dark:border-ink-800">
            <button
              type="button"
              onClick={() => setShowDetailsTable((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 transition hover:text-brand-700 dark:text-brand-300"
            >
              {showDetailsTable ? (
                <ChevronUp className="size-3.5" />
              ) : (
                <ChevronDown className="size-3.5" />
              )}
              <span>
                {showDetailsTable
                  ? t('smartScheduler.details.hide')
                  : t('smartScheduler.details.show')}
              </span>
            </button>

            {showDetailsTable && (
              <div className="mt-3 overflow-x-auto rounded-2xl border border-ink-100 dark:border-ink-800">
                <table className="w-full min-w-[660px] text-xs">
                  <thead className="border-b border-ink-100 bg-ink-50/75 text-[11px] font-semibold text-ink-500 dark:border-ink-800 dark:bg-ink-850 dark:text-ink-400">
                    <tr>
                      <th className="px-3 py-2.5 text-start">{t('smartScheduler.details.col.task')}</th>
                      {!scoped && (
                        <th className="px-3 py-2.5 text-start">{t('smartScheduler.details.col.space')}</th>
                      )}
                      <th className="px-3 py-2.5 text-center">{t('smartScheduler.details.col.arrival')}</th>
                      <th className="px-3 py-2.5 text-center">{t('smartScheduler.details.col.duration')}</th>
                      <th className="px-3 py-2.5 text-center">{t('smartScheduler.details.col.priority')}</th>
                      <th className="px-3 py-2.5 text-center">{t('smartScheduler.details.col.start')}</th>
                      <th className="px-3 py-2.5 text-center">{t('smartScheduler.details.col.finish')}</th>
                      <th className="px-3 py-2.5 text-center">{t('smartScheduler.details.col.wait')}</th>
                      <th className="px-3 py-2.5 text-center">{t('smartScheduler.details.col.turnaround')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
                    {scheduleResult.tasks.map((task) => {
                      const meta = dataset.taskMetaById.get(task.id);
                      const space = meta?.space;
                      const accent = space ? getAccent(space.color) : null;
                      return (
                        <tr
                          key={task.id}
                          className="hover:bg-brand-50/30 dark:hover:bg-brand-500/5"
                        >
                          <td className="px-3 py-2 font-medium text-ink-900 dark:text-white">
                            {onSelectTask && meta?.rawTask ? (
                              <button
                                type="button"
                                onClick={() => onSelectTask(meta.rawTask)}
                                className="max-w-[200px] truncate text-start font-semibold hover:text-brand-600 hover:underline dark:hover:text-brand-300"
                              >
                                {task.title}
                              </button>
                            ) : (
                              <span className="block max-w-[200px] truncate">{task.title}</span>
                            )}
                          </td>
                          {!scoped && (
                            <td className="px-3 py-2">
                              {space && accent ? (
                                <span className="inline-flex items-center gap-1.5 text-ink-600 dark:text-ink-300">
                                  <span className={cn('size-2 rounded-full', accent.solid)} />
                                  <span className="max-w-[120px] truncate">{space.name}</span>
                                </span>
                              ) : (
                                <span className="text-ink-400">—</span>
                              )}
                            </td>
                          )}
                          <td className="px-3 py-2 text-center font-mono text-ink-600 dark:text-ink-300">
                            {formatTimelineTime(task.arrivalTime, lang, startLabel)}
                          </td>
                          <td className="px-3 py-2 text-center font-mono text-ink-600 dark:text-ink-300">
                            {formatDurationLabel(task.burstTime, lang)}
                          </td>
                          <td className="px-3 py-2 text-center">
                            <PriorityBadge priority={task.priority} compact />
                          </td>
                          <td className="px-3 py-2 text-center font-mono text-ink-600 dark:text-ink-300">
                            {formatTimelineTime(task.startTime, lang, startLabel)}
                          </td>
                          <td className="px-3 py-2 text-center font-mono text-ink-600 dark:text-ink-300">
                            {formatTimelineTime(task.completionTime, lang, startLabel)}
                          </td>
                          <td className="px-3 py-2 text-center font-mono font-semibold text-brand-600 dark:text-brand-300">
                            {formatDurationLabel(task.waitingTime, lang)}
                          </td>
                          <td className="px-3 py-2 text-center font-mono font-semibold text-ink-700 dark:text-ink-200">
                            {formatDurationLabel(task.turnaroundTime, lang)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
      {/* A local, unfinalized Focus session is temporarily omitted to avoid stale estimates. */}
      {dataset.activeFocusDeferredCount > 0 && (
        <CurrentlyInProgressSection
          items={dataset.activeFocusDeferredTasks}
          scoped={scoped}
          lang={lang}
          t={t}
          onSelectTask={onSelectTask}
        />
      )}
    </div>
  );
}

function formatExcludedHint(dataset, t) {
  if (!dataset || dataset.excludedCount === 0) return null;
  const hints = [];
  if (dataset.activeFocusDeferredCount > 0) hints.push(t('smartScheduler.summary.activeFocusExcluded', { n: dataset.activeFocusDeferredCount }));
  if (dataset.completedOrCancelledCount > 0) hints.push(t('smartScheduler.excluded.closedOnly', { n: dataset.completedOrCancelledCount }));
  if (dataset.needsEstimateCount > 0) hints.push(t('smartScheduler.excluded.needsEstimate', { n: dataset.needsEstimateCount }));
  return hints.join(' · ');
}

function ScopeHeader({
  scoped,
  workspaceAccent,
  scopeBadgeLabel,
  spaceName = '',
  dataset,
  t,
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-200/80 bg-white px-4 py-3.5 dark:border-ink-800 dark:bg-ink-900 sm:px-5">
      <div className="flex items-center gap-3 min-w-0">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-ink-900 dark:text-white">
              {t('smartScheduler.title')}
            </h3>
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                scoped
                  ? cn(workspaceAccent.soft, workspaceAccent.text)
                  : 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
              )}
            >
              {scoped ? (
                <span className={cn('size-2 rounded-full', workspaceAccent.solid)} />
              ) : (
                <Layers className="size-3" />
              )}
              <span>{scopeBadgeLabel}</span>
            </span>
          </div>
          <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">
            {scoped
              ? t('smartScheduler.subtitle.workspace', { space: spaceName })
              : t('smartScheduler.subtitle.global')}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {dataset.inProgressScheduledCount > 0 && (
          <Badge tone="sky" dot>
            {t('smartScheduler.scope.inProgressBadge', { n: dataset.inProgressScheduledCount })}
          </Badge>
        )}
        {dataset.activeFocusDeferredCount > 0 && (
          <Badge tone="peach">{t('smartScheduler.summary.activeFocusExcluded', { n: dataset.activeFocusDeferredCount })}</Badge>
        )}
        {dataset.needsEstimateCount > 0 && (
          <Badge tone="peach">
            {t('smartScheduler.summary.needsEstimate', { n: dataset.needsEstimateCount })}
          </Badge>
        )}
        <Badge tone="neutral">
          {t('smartScheduler.tasksReady', { n: dataset.eligibleCount })}
        </Badge>
      </div>
    </div>
  );
}

function CurrentlyInProgressSection({ items, scoped, lang, t, onSelectTask }) {
  if (!items || items.length === 0) return null;

  return (
    <section className="rounded-2xl border border-ink-200/80 bg-ink-50/70 p-4 dark:border-ink-800 dark:bg-ink-900/60 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-sky-500 shrink-0" aria-hidden="true" />
          <h4 className="text-sm font-semibold text-ink-900 dark:text-white">
            {t('smartScheduler.activeFocus.title')}
          </h4>
          <Badge tone="sky">{items.length}</Badge>
        </div>
        <span className="text-xs font-medium text-ink-500 dark:text-ink-400">
          {t('smartScheduler.summary.activeFocusExcluded', { n: items.length })}
        </span>
      </div>

      <p className="text-xs leading-relaxed text-ink-500 dark:text-ink-400">
        {t('smartScheduler.activeFocus.desc')}
      </p>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((item) => {
          const accent = item.space ? getAccent(item.space.color) : null;
          const clickable = Boolean(onSelectTask && item.rawTask);

          return (
            <button
              key={item.id}
              type="button"
              disabled={!clickable}
              onClick={() => clickable && onSelectTask(item.rawTask)}
              className={cn(
                'flex items-center justify-between gap-3 rounded-2xl border border-ink-200/80 bg-white/90 px-3.5 py-2.5 text-start transition dark:border-ink-800 dark:bg-ink-900/90',
                clickable
                  ? 'cursor-pointer hover:border-sky-300 hover:bg-white dark:hover:border-sky-500/40'
                  : 'cursor-default',
              )}
            >
              <div className="min-w-0 flex-1">
                <p
                  dir="auto"
                  className="truncate text-xs font-semibold text-ink-800 dark:text-ink-100"
                >
                  {item.title}
                </p>
                {!scoped && item.space && accent && (
                  <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-ink-500 dark:text-ink-400">
                    <span className={cn('size-2 rounded-full shrink-0', accent.solid)} />
                    <span className="truncate max-w-[140px]">{item.space.name}</span>
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {item.estimatedMinutes && (
                  <span className="font-mono text-[11px] text-ink-500 dark:text-ink-400">
                    {formatDurationLabel(item.estimatedMinutes, lang)}
                  </span>
                )}
                <PriorityBadge priority={item.priority} compact />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function MetricChip({ icon: Icon, label, value, hint, accent = false }) {
  return (
    <div className="rounded-2xl border border-ink-200/70 bg-ink-50/50 px-3 py-2 dark:border-ink-800 dark:bg-ink-850/60">
      <div className="flex items-center gap-1.5">
        <Icon className={cn('size-3.5', accent ? 'text-brand-500' : 'text-ink-400')} />
        <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">{label}</span>
      </div>
      <p
        className={cn(
          'mt-0.5 font-mono text-sm font-bold',
          accent ? 'text-brand-600 dark:text-brand-300' : 'text-ink-900 dark:text-white',
        )}
      >
        {value}
      </p>
      {hint && <p className="text-[10px] text-ink-400">{hint}</p>}
    </div>
  );
}
