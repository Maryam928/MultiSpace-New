import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  Info,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import GanttChart from './GanttChart';
import {
  buildSchedulerExplanation,
  SCHEDULER_PRESETS,
} from '../../../lib/scheduling';
import { useT } from '../../../contexts/LanguageContext';
import { cn } from '../../../utils/cn';

const DEFAULT_PRESET = SCHEDULER_PRESETS[0];
const ALGO_KEY_BY_ID = {
  FCFS: 'FCFS',
  SJF: 'SJF',
  Priority: 'Priority',
  'Round Robin': 'RR',
};
const TONE_BY_ID = {
  FCFS: 'brand',
  SJF: 'sky',
  Priority: 'peach',
  'Round Robin': 'lavender',
};
const TABS = [
  { id: 'Compare', labelKey: 'schedulerSim.mode.compare' },
  { id: 'FCFS', algoKey: 'FCFS' },
  { id: 'SJF', algoKey: 'SJF' },
  { id: 'Priority', algoKey: 'Priority' },
  { id: 'Round Robin', algoKey: 'RR' },
];

function cloneTasks(tasks) {
  return tasks.map((task) => ({ ...task }));
}

function algorithmLabel(t, algorithm) {
  const key = ALGO_KEY_BY_ID[algorithm] || 'FCFS';
  return t(`schedulerSim.algo.${key}.label`);
}

function shortOrder(order, max = 5) {
  const items = order.filter(Boolean);
  if (items.length === 0) return '—';
  if (items.length <= max) return items.join(' → ');
  return `${items.slice(0, max).join(' → ')} → …`;
}

function clampNumber(value, min) {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) ? Math.max(min, parsed) : min;
}

export default function CpuScheduler({ spaceTasks = [], workspaceName = 'Current Space' }) {
  const { t } = useT();

  const [selectedSource, setSelectedSource] = useState(DEFAULT_PRESET.id);
  const [activeAlgorithm, setActiveAlgorithm] = useState('Compare');
  const [timeQuantum, setTimeQuantum] = useState(DEFAULT_PRESET.defaultQuantum || 2);
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [showTable, setShowTable] = useState(false);

  // The data behind the selected source. Space tasks are only a snapshot for
  // the simulation; editing them below never writes back to the database.
  const sourceTasks = useMemo(() => {
    if (selectedSource === 'space') {
      const filtered = includeCompleted
        ? spaceTasks
        : spaceTasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled');

      if (filtered.length > 0) {
        return filtered.map((task, idx) => ({
          id: `T${idx + 1}`,
          title: task.title || `T${idx + 1}`,
          burstTime: Math.max(1, Math.round(Number(task.estimated_minutes) || 1)),
          arrivalTime: idx,
          priority: Math.max(1, Math.round(Number(task.priority) || 3)),
          raw: task,
        }));
      }
      return cloneTasks(DEFAULT_PRESET.tasks);
    }

    const preset = SCHEDULER_PRESETS.find((item) => item.id === selectedSource);
    return cloneTasks(preset?.tasks || DEFAULT_PRESET.tasks);
  }, [selectedSource, spaceTasks, includeCompleted]);

  const sourceSignature = useMemo(
    () =>
      JSON.stringify(
        sourceTasks.map(({ id, title, burstTime, arrivalTime, priority }) => ({
          id,
          title,
          burstTime,
          arrivalTime,
          priority,
        })),
      ),
    [sourceTasks],
  );
  const sourceTasksRef = useRef(sourceTasks);
  sourceTasksRef.current = sourceTasks;

  const [draftTasks, setDraftTasks] = useState(() => cloneTasks(sourceTasks));

  // Reset the practice numbers only when the underlying dataset changes.
  useEffect(() => {
    setDraftTasks(cloneTasks(sourceTasksRef.current));
  }, [sourceSignature]);

  const tq = Math.max(1, Number(timeQuantum) || 2);
  const explanation = useMemo(
    () => buildSchedulerExplanation(draftTasks, tq),
    [draftTasks, tq],
  );
  const comparison = explanation.comparison;
  const activeResult = useMemo(() => {
    if (activeAlgorithm === 'Compare') {
      return (
        comparison.results.find((result) => result.algorithm === comparison.bestForWaitingTime) ||
        comparison.results[0]
      );
    }
    return (
      comparison.results.find((result) => result.algorithm === activeAlgorithm) ||
      comparison.results[0]
    );
  }, [activeAlgorithm, comparison]);

  const advisor = useMemo(() => {
    if (activeAlgorithm === 'Compare' || !activeResult) return null;
    if (
      comparison.tiedForWaitingTime ||
      comparison.bestForWaitingTime === activeAlgorithm ||
      !comparison.minAverageWaitingTime
    ) {
      return { optimal: true };
    }
    const activeWait = activeResult.metrics.averageWaitingTime;
    const pct = activeWait
      ? Math.round(((activeWait - comparison.minAverageWaitingTime) / activeWait) * 100)
      : 0;
    return {
      optimal: false,
      algorithm: comparison.bestForWaitingTime,
      algo: algorithmLabel(t, comparison.bestForWaitingTime),
      pct,
    };
  }, [activeAlgorithm, activeResult, comparison, t]);

  function handleSelectSource(sourceId) {
    setSelectedSource(sourceId);
    const preset = SCHEDULER_PRESETS.find((item) => item.id === sourceId);
    setTimeQuantum(preset?.defaultQuantum || 2);
    setActiveAlgorithm('Compare');
  }

  function updateTaskValue(index, field, value) {
    const min = field === 'burstTime' || field === 'priority' ? 1 : 0;
    const next = clampNumber(value, min);
    setDraftTasks((current) =>
      current.map((task, taskIndex) => (taskIndex === index ? { ...task, [field]: next } : task)),
    );
  }

  const activeKey = activeResult ? ALGO_KEY_BY_ID[activeResult.algorithm] : 'FCFS';
  const activeOrder = activeResult
    ? explanation.orders.find((entry) => entry.algorithm === activeResult.algorithm)?.order || []
    : [];

  return (
    <div className="space-y-5">
      {/* Header + examples */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
            <Cpu className="size-5" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-ink-900 dark:text-white">
              {t('schedulerSim.title', { space: workspaceName })}
            </h3>
            <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
              {t('schedulerSim.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4 dark:border-ink-800">
          <span className="text-xs font-semibold text-ink-500 dark:text-ink-400">
            {t('schedulerSim.source.label')}:
          </span>
          <button
            type="button"
            onClick={() => handleSelectSource('space')}
            className={cn(
              'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
              selectedSource === 'space'
                ? 'bg-brand-500 text-white shadow-soft'
                : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700',
            )}
          >
            {t('schedulerSim.source.space')} ({spaceTasks.length})
          </button>
          {SCHEDULER_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectSource(preset.id)}
              title={preset.descriptionKey ? t(preset.descriptionKey) : preset.description}
              className={cn(
                'rounded-xl px-3 py-1.5 text-xs font-medium transition',
                selectedSource === preset.id
                  ? 'bg-brand-500 text-white shadow-soft'
                  : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700',
              )}
            >
              {preset.nameKey ? t(preset.nameKey) : preset.name}
            </button>
          ))}
        </div>

        <div className="rounded-2xl border border-brand-100 bg-brand-50/60 p-4 dark:border-brand-500/20 dark:bg-brand-500/10">
          <p className="flex items-center gap-2 text-xs font-bold text-brand-800 dark:text-brand-200">
            <Lightbulb className="size-4" />
            {t('schedulerSim.learn.title')}
          </p>
          <ul className="mt-2 grid gap-1.5 text-xs text-brand-900/80 dark:text-brand-100/80 sm:grid-cols-3">
            <li>1 · {t('schedulerSim.learn.1')}</li>
            <li>2 · {t('schedulerSim.learn.2')}</li>
            <li>3 · {t('schedulerSim.learn.3')}</li>
          </ul>
        </div>
      </div>

      {/* Practice numbers */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-ink-900 dark:text-white">
              {t('schedulerSim.source.label')}
            </h4>
            <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
              {t('schedulerSim.edit.note')}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            icon={RotateCcw}
            onClick={() => setDraftTasks(cloneTasks(sourceTasksRef.current))}
          >
            {t('schedulerSim.reset')}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-xs">
            <thead className="border-b border-ink-100 bg-ink-50/75 text-[11px] font-semibold text-ink-500 dark:border-ink-800 dark:bg-ink-850 dark:text-ink-400">
              <tr>
                <th className="px-3 py-2 text-start">{t('schedulerSim.edit.task')}</th>
                <th className="px-3 py-2 text-center">{t('schedulerSim.edit.arrival')}</th>
                <th className="px-3 py-2 text-center">{t('schedulerSim.edit.burst')}</th>
                <th className="px-3 py-2 text-center">
                  {t('schedulerSim.edit.priority')}
                  <span className="block text-[10px] font-normal">
                    {t('schedulerSim.edit.priority.hint')}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
              {draftTasks.map((task, index) => (
                <tr key={task.id} className="hover:bg-brand-50/30 dark:hover:bg-brand-500/5">
                  <td className="px-3 py-2 font-medium text-ink-800 dark:text-ink-100">
                    <span className="me-2 font-mono font-bold text-brand-600 dark:text-brand-400">
                      {task.id}
                    </span>
                    <span className="text-ink-500 dark:text-ink-400">{task.title}</span>
                  </td>
                  {[
                    ['arrivalTime', t('schedulerSim.edit.arrival')],
                    ['burstTime', t('schedulerSim.edit.burst')],
                    ['priority', t('schedulerSim.edit.priority')],
                  ].map(([field, label]) => (
                    <td key={field} className="px-3 py-2 text-center">
                      <input
                        type="number"
                        dir="ltr"
                        min={field === 'arrivalTime' ? 0 : 1}
                        max="999"
                        value={task[field]}
                        aria-label={`${label} ${task.id}`}
                        onChange={(event) => updateTaskValue(index, field, event.target.value)}
                        className="w-16 rounded-lg border border-ink-200 bg-white px-2 py-1 text-center font-mono text-xs font-bold text-ink-800 focus:border-brand-400 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-ink-50/70 p-3 dark:bg-ink-850/70">
          <span className="text-xs font-semibold text-ink-700 dark:text-ink-200">
            {t('schedulerSim.quantum')}:
          </span>
          <div className="flex items-center gap-1" dir="ltr">
            <button
              type="button"
              onClick={() => setTimeQuantum(Math.max(1, tq - 1))}
              className="flex size-6 items-center justify-center rounded-lg bg-white text-xs font-bold shadow-soft hover:bg-brand-100 dark:bg-ink-800 dark:text-white"
              aria-label="-"
            >
              -
            </button>
            <input
              type="number"
              min="1"
              max="100"
              value={tq}
              onChange={(event) => setTimeQuantum(clampNumber(event.target.value, 1))}
              className="w-12 rounded-lg border border-ink-200 bg-white px-2 py-0.5 text-center text-xs font-bold text-ink-900 focus:outline-none dark:border-ink-700 dark:bg-ink-900 dark:text-white"
            />
            <button
              type="button"
              onClick={() => setTimeQuantum(Math.min(100, tq + 1))}
              className="flex size-6 items-center justify-center rounded-lg bg-white text-xs font-bold shadow-soft hover:bg-brand-100 dark:bg-ink-800 dark:text-white"
              aria-label="+"
            >
              +
            </button>
          </div>
          <span className="text-[11px] text-ink-500 dark:text-ink-400">
            {t('schedulerSim.quantum.hint')}
          </span>
        </div>
      </div>

      {/* Why everything can look identical */}
      {explanation.allSame && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/25 dark:bg-amber-500/10">
          <div className="flex flex-wrap items-start gap-3">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {t('schedulerSim.same.title')}
              </p>
              <p className="mt-1 text-xs text-amber-900/80 dark:text-amber-100/80">
                {t(`schedulerSim.same.reason.${explanation.reason || 'similar'}`)}
              </p>
              {selectedSource !== DEFAULT_PRESET.id && (
                <Button
                  variant="soft"
                  size="sm"
                  className="mt-3"
                  onClick={() => handleSelectSource(DEFAULT_PRESET.id)}
                >
                  {t('schedulerSim.same.action')}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rule tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {TABS.map((tab) => {
          const key = tab.algoKey;
          const selected = activeAlgorithm === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveAlgorithm(tab.id)}
              className={cn(
                'rounded-xl px-3 py-2 text-xs font-semibold transition',
                selected
                  ? 'bg-brand-500 text-white shadow-glow'
                  : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-ink-850 dark:text-ink-300 dark:hover:bg-ink-800',
              )}
            >
              <span>{key ? t(`schedulerSim.algo.${key}.label`) : t(tab.labelKey)}</span>
              {key && (
                <span className="ms-2 hidden font-normal opacity-70 sm:inline">
                  {t(`schedulerSim.algo.${key}.subtitle`)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Advisor reuses the existing i18n keys. */}
      {advisor && (
        <div
          className={cn(
            'flex flex-wrap items-center gap-3 rounded-2xl border p-3 text-xs',
            advisor.optimal
              ? 'border-mint-200 bg-mint-50 text-mint-800 dark:border-mint-500/25 dark:bg-mint-500/10 dark:text-mint-200'
              : 'border-brand-200 bg-brand-50 text-brand-800 dark:border-brand-500/25 dark:bg-brand-500/10 dark:text-brand-200',
          )}
        >
          {advisor.optimal ? (
            <>
              <CheckCircle2 className="size-4" />
              <span className="font-semibold">{t('scheduler.advisor.optimal')}</span>
            </>
          ) : (
            <>
              <Sparkles className="size-4" />
              <span className="flex-1">
                {t('scheduler.advisor.desc', { algo: advisor.algo, pct: advisor.pct })}
              </span>
              <Button
                variant="soft"
                size="sm"
                onClick={() => setActiveAlgorithm(advisor.algorithm)}
              >
                {t('scheduler.advisor.apply', { algo: advisor.algo })}
              </Button>
            </>
          )}
        </div>
      )}

      {/* Side-by-side comparison */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h4 className="flex items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
              <BarChart3 className="size-4 text-brand-500" />
              {t('schedulerSim.compare.title')}
            </h4>
            <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
              {t('schedulerSim.compare.hint')}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-xs">
            <thead className="border-b border-ink-100 bg-ink-50/75 text-[11px] font-semibold text-ink-500 dark:border-ink-800 dark:bg-ink-850 dark:text-ink-400">
              <tr>
                <th className="px-3 py-2.5 text-start">{t('schedulerSim.compare.col.algo')}</th>
                <th className="px-3 py-2.5 text-center">{t('schedulerSim.compare.col.wait')}</th>
                <th className="px-3 py-2.5 text-start">{t('schedulerSim.compare.col.order')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
              {comparison.comparison.map((row) => {
                const isBest =
                  !comparison.tiedForWaitingTime &&
                  row.algorithm === comparison.bestForWaitingTime;
                const isTied =
                  comparison.tiedForWaitingTime &&
                  row.averageWaitingTime === comparison.minAverageWaitingTime;
                const highlighted =
                  activeAlgorithm === row.algorithm ||
                  (activeAlgorithm === 'Compare' && (isBest || isTied));
                const order =
                  explanation.orders.find((entry) => entry.algorithm === row.algorithm)?.order || [];
                return (
                  <tr
                    key={row.algorithm}
                    className={cn(
                      'transition hover:bg-brand-50/40 dark:hover:bg-brand-500/5',
                      highlighted && 'bg-brand-50/40 dark:bg-brand-500/10',
                    )}
                  >
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => setActiveAlgorithm(row.algorithm)}
                        className="font-semibold text-ink-800 hover:text-brand-600 dark:text-ink-100 dark:hover:text-brand-300"
                      >
                        {algorithmLabel(t, row.algorithm)}
                      </button>
                      {isBest && (
                        <Badge tone="mint" className="ms-2 text-[10px]">
                          {t('schedulerSim.compare.best')}
                        </Badge>
                      )}
                      {isTied && (
                        <Badge tone="neutral" className="ms-2 text-[10px]">
                          {t('schedulerSim.compare.tie')}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-bold text-brand-600 dark:text-brand-400">
                      {row.averageWaitingTime}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-ink-600 dark:text-ink-300" dir="ltr">
                      {shortOrder(order)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Chosen algorithm detail */}
      {activeResult && (
        <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink-900 dark:text-white">
                <span>{t('schedulerSim.detail.title', { algo: algorithmLabel(t, activeResult.algorithm) })}</span>
                {activeAlgorithm === 'Compare' && !comparison.tiedForWaitingTime && (
                  <Badge tone="mint" className="text-[10px]">
                    {t('schedulerSim.compare.best')}
                  </Badge>
                )}
              </h4>
              <p className="mt-1 max-w-2xl text-xs text-ink-500 dark:text-ink-400">
                {t(`schedulerSim.algo.${activeKey}.rule`)}
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-ink-50 px-3 py-2 dark:bg-ink-850">
              <span className="text-[11px] font-semibold text-ink-500 dark:text-ink-400">
                {t('schedulerSim.detail.order')}:
              </span>
              <span className="font-mono text-xs font-bold text-ink-800 dark:text-ink-100" dir="ltr">
                {shortOrder(activeOrder, 8)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              icon={Zap}
              label={t('schedulerSim.kpi.wait')}
              value={activeResult.metrics.averageWaitingTime}
              hint={t('schedulerSim.kpi.wait.hint')}
              tone="text-brand-600 dark:text-brand-400"
            />
            <KpiCard
              icon={ArrowRight}
              label={t('schedulerSim.kpi.turn')}
              value={activeResult.metrics.averageTurnaroundTime}
              hint={t('schedulerSim.kpi.turn.hint')}
              tone="text-sky-600 dark:text-sky-400"
            />
            <KpiCard
              icon={BarChart3}
              label={t('schedulerSim.kpi.total')}
              value={activeResult.metrics.totalDuration}
              hint={t('schedulerSim.kpi.total.hint', {
                busy: activeResult.metrics.busyTime,
                idle: activeResult.metrics.idleTime,
              })}
              tone="text-ink-800 dark:text-ink-100"
            />
            <KpiCard
              icon={Cpu}
              label={t('schedulerSim.kpi.util')}
              value={`${activeResult.metrics.cpuUtilization}%`}
              hint={t('schedulerSim.kpi.util.hint', { n: activeResult.metrics.throughput })}
              tone="text-mint-600 dark:text-mint-400"
            />
          </div>

          <div className="space-y-3 rounded-2xl border border-ink-100 p-4 dark:border-ink-800">
            <div>
              <h5 className="text-xs font-bold text-ink-800 dark:text-ink-100">
                {t('schedulerSim.gantt.title')}
              </h5>
              <p className="mt-0.5 text-[11px] text-ink-500 dark:text-ink-400">
                {t('schedulerSim.gantt.hint')}
              </p>
            </div>
            <GanttChart
              ganttChart={activeResult.ganttChart}
              totalDuration={activeResult.metrics.totalDuration}
            />
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowTable((current) => !current)}
              className="inline-flex items-center gap-2 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300"
            >
              <Info className="size-3.5" />
              {showTable ? t('schedulerSim.table.hide') : t('schedulerSim.table.toggle')}
            </button>

            {showTable && (
              <div className="mt-3 space-y-2">
                <p className="text-[11px] text-ink-500 dark:text-ink-400">
                  {t('schedulerSim.table.hint')}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-xs">
                    <thead className="border-b border-ink-100 bg-ink-50/75 text-[11px] font-semibold text-ink-500 dark:border-ink-800 dark:bg-ink-850 dark:text-ink-400">
                      <tr>
                        <th className="px-3 py-2.5 text-start">{t('schedulerSim.table.col.task')}</th>
                        <th className="px-3 py-2.5 text-center">{t('schedulerSim.table.col.arrival')}</th>
                        <th className="px-3 py-2.5 text-center">{t('schedulerSim.table.col.burst')}</th>
                        <th className="px-3 py-2.5 text-center">{t('schedulerSim.table.col.priority')}</th>
                        <th className="px-3 py-2.5 text-center">{t('schedulerSim.table.col.start')}</th>
                        <th className="px-3 py-2.5 text-center">{t('schedulerSim.table.col.finish')}</th>
                        <th className="px-3 py-2.5 text-center font-bold text-brand-600 dark:text-brand-400">
                          {t('schedulerSim.table.col.turn')}
                        </th>
                        <th className="px-3 py-2.5 text-center font-bold text-mint-600 dark:text-mint-400">
                          {t('schedulerSim.table.col.wait')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-100 dark:divide-ink-800 font-mono">
                      {activeResult.tasks.map((task) => (
                        <tr key={task.id} className="hover:bg-brand-50/30 dark:hover:bg-brand-500/5">
                          <td className="px-3 py-2 font-sans font-medium text-ink-800 dark:text-ink-200">
                            <span className="me-2 font-mono font-bold text-brand-600 dark:text-brand-400">
                              {task.id}
                            </span>
                            <span className="truncate">{task.title}</span>
                          </td>
                          <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">{task.arrivalTime}</td>
                          <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">{task.burstTime}</td>
                          <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">P{task.priority}</td>
                          <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">{task.startTime}</td>
                          <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">{task.completionTime}</td>
                          <td className="px-3 py-2 text-center font-bold text-brand-600 dark:text-brand-400">{task.turnaroundTime}</td>
                          <td className="px-3 py-2 text-center font-bold text-mint-600 dark:text-mint-400">{task.waitingTime}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t-2 border-ink-200 bg-ink-50/75 font-mono text-xs font-bold dark:border-ink-700 dark:bg-ink-850">
                      <tr>
                        <td className="px-3 py-2.5 text-start font-sans" colSpan={6}>
                          {t('schedulerSim.table.averages')}
                        </td>
                        <td className="px-3 py-2.5 text-center text-brand-600 dark:text-brand-400">
                          {activeResult.metrics.averageTurnaroundTime}
                        </td>
                        <td className="px-3 py-2.5 text-center text-mint-600 dark:text-mint-400">
                          {activeResult.metrics.averageWaitingTime}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, hint, tone }) {
  return (
    <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
      <div className="flex items-center gap-1.5">
        <Icon className={cn('size-3.5', tone)} />
        <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">{label}</span>
      </div>
      <p className={cn('mt-1 font-mono text-2xl font-bold', tone)}>{value}</p>
      <span className="mt-1 block text-[10px] leading-tight text-ink-400">{hint}</span>
    </div>
  );
}
