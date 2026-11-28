import { useState, useMemo } from 'react';
import {
  Cpu,
  Zap,
  Layers,
  Sparkles,
  BarChart3,
  ArrowRight,
} from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import GanttChart from './GanttChart';
import {
  scheduleFCFS,
  scheduleSJF,
  schedulePriority,
  scheduleRoundRobin,
  SCHEDULER_PRESETS,
} from '../../../lib/scheduling';
import { cn } from '../../../utils/cn';

const ALGORITHMS = [
  { id: 'FCFS', label: 'FCFS', subtitle: 'First-Come, First-Served' },
  { id: 'SJF', label: 'SJF', subtitle: 'Shortest Job First' },
  { id: 'Priority', label: 'Priority', subtitle: 'Higher Priority First' },
  { id: 'Round Robin', label: 'Round Robin', subtitle: 'Preemptive Time-Slice' },
];

export default function CpuScheduler({ spaceTasks = [], workspaceName = 'Current Space' }) {
  const [selectedSource, setSelectedSource] = useState('space'); // 'space' | presetId
  const [activeAlgorithm, setActiveAlgorithm] = useState('Round Robin');
  const [timeQuantum, setTimeQuantum] = useState(2);
  const [includeCompleted, setIncludeCompleted] = useState(false);

  // Active task dataset
  const activeTasks = useMemo(() => {
    if (selectedSource === 'space') {
      const filtered = includeCompleted
        ? spaceTasks
        : spaceTasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled');

      // If user has space tasks, convert them for scheduler
      if (filtered.length > 0) {
        return filtered.map((t, idx) => ({
          id: `T${idx + 1}`,
          title: t.title,
          burstTime: Math.max(1, Math.round(Number(t.estimated_minutes) || 1)),
          arrivalTime: idx, // Sequential default offset or relative timestamp
          priority: Math.max(1, Math.round(Number(t.priority) || 3)),
          raw: t,
        }));
      }

      // If no tasks exist in space, fallback to default textbook preset
      return SCHEDULER_PRESETS[0].tasks;
    }

    const preset = SCHEDULER_PRESETS.find((p) => p.id === selectedSource);
    return preset ? preset.tasks : SCHEDULER_PRESETS[0].tasks;
  }, [selectedSource, spaceTasks, includeCompleted]);

  // Compute active simulation result
  const simulationResult = useMemo(() => {
    const tq = Math.max(1, Number(timeQuantum) || 2);
    switch (activeAlgorithm) {
      case 'FCFS':
        return scheduleFCFS(activeTasks);
      case 'SJF':
        return scheduleSJF(activeTasks);
      case 'Priority':
        return schedulePriority(activeTasks);
      case 'Round Robin':
      default:
        return scheduleRoundRobin(activeTasks, tq);
    }
  }, [activeAlgorithm, activeTasks, timeQuantum]);

  const handleSelectPreset = (presetId) => {
    setSelectedSource(presetId);
    const preset = SCHEDULER_PRESETS.find((p) => p.id === presetId);
    if (preset?.defaultQuantum) {
      setTimeQuantum(preset.defaultQuantum);
    }
  };

  return (
    <div className="space-y-6">
      {/* Simulation Control Bar */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                <Cpu className="size-4" />
              </span>
              <h3 className="text-base font-bold text-ink-900 dark:text-white">
                {workspaceName} · Space Execution Scheduler
              </h3>
            </div>
            <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
              Schedule and order tasks inside this isolated space using OS allocation strategies.
            </p>
          </div>

          {/* Dataset Source Picker */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink-500 dark:text-ink-400">Task Source:</span>
            <button
              type="button"
              onClick={() => setSelectedSource('space')}
              className={cn(
                'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                selectedSource === 'space'
                  ? 'bg-brand-500 text-white shadow-soft'
                  : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700',
              )}
            >
              Space Tasks ({spaceTasks.length})
            </button>
            {SCHEDULER_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p.id)}
                className={cn(
                  'rounded-xl px-2.5 py-1.5 text-xs font-medium transition',
                  selectedSource === p.id
                    ? 'bg-brand-500 text-white shadow-soft'
                    : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700',
                )}
              >
                {p.name.split(' (')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Algorithm Tabs + Time Quantum Control */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-ink-100 dark:border-ink-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {ALGORITHMS.map((algo) => (
              <button
                key={algo.id}
                type="button"
                onClick={() => setActiveAlgorithm(algo.id)}
                className={cn(
                  'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                  activeAlgorithm === algo.id
                    ? 'bg-brand-500 text-white shadow-glow'
                    : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-ink-850 dark:text-ink-300 dark:hover:bg-ink-800',
                )}
              >
                {algo.label}
              </button>
            ))}
          </div>

          {/* Time Quantum Input (For Round Robin) */}
          {activeAlgorithm === 'Round Robin' && (
            <div className="flex items-center gap-2 rounded-2xl bg-brand-50/60 px-3 py-1.5 dark:bg-brand-500/10">
              <span className="text-xs font-semibold text-brand-700 dark:text-brand-300">
                Time Quantum:
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTimeQuantum(Math.max(1, timeQuantum - 1))}
                  className="flex size-6 items-center justify-center rounded-lg bg-white text-xs font-bold shadow-soft hover:bg-brand-100 dark:bg-ink-800 dark:text-white"
                >
                  -
                </button>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={timeQuantum}
                  onChange={(e) => setTimeQuantum(Math.max(1, Number(e.target.value) || 1))}
                  className="w-12 rounded-lg border border-brand-200 bg-white px-2 py-0.5 text-center text-xs font-bold text-brand-900 focus:outline-none dark:border-brand-500/30 dark:bg-ink-800 dark:text-brand-200"
                />
                <button
                  type="button"
                  onClick={() => setTimeQuantum(timeQuantum + 1)}
                  className="flex size-6 items-center justify-center rounded-lg bg-white text-xs font-bold shadow-soft hover:bg-brand-100 dark:bg-ink-800 dark:text-white"
                >
                  +
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
            <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
              Avg Waiting Time
            </span>
            <p className="mt-1 text-2xl font-mono font-bold text-brand-600 dark:text-brand-400">
              {simulationResult.metrics.averageWaitingTime}{' '}
              <span className="text-xs font-normal text-ink-400">units</span>
            </p>
            <span className="text-[10px] text-ink-400">Sum(WT) / {simulationResult.metrics.totalTasks} tasks</span>
          </div>

          <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
            <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
              Avg Turnaround Time
            </span>
            <p className="mt-1 text-2xl font-mono font-bold text-sky-600 dark:text-sky-400">
              {simulationResult.metrics.averageTurnaroundTime}{' '}
              <span className="text-xs font-normal text-ink-400">units</span>
            </p>
            <span className="text-[10px] text-ink-400">Completion - Arrival</span>
          </div>

          <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
            <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
              Total Duration (Makespan)
            </span>
            <p className="mt-1 text-2xl font-mono font-bold text-ink-800 dark:text-ink-100">
              {simulationResult.metrics.totalDuration}{' '}
              <span className="text-xs font-normal text-ink-400">units</span>
            </p>
            <span className="text-[10px] text-ink-400">Busy: {simulationResult.metrics.busyTime}u · Idle: {simulationResult.metrics.idleTime}u</span>
          </div>

          <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
            <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
              CPU Utilization
            </span>
            <p className="mt-1 text-2xl font-mono font-bold text-mint-600 dark:text-mint-400">
              {simulationResult.metrics.cpuUtilization}%
            </p>
            <span className="text-[10px] text-ink-400">Throughput: {simulationResult.metrics.throughput} tasks/u</span>
          </div>
        </div>

      {/* Gantt Chart Timeline */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-ink-900 dark:text-white flex items-center gap-2">
            <span>Execution Gantt Chart</span>
            <Badge tone="brand" className="text-[10px]">
              {simulationResult.algorithmName}
            </Badge>
          </h4>
          <span className="text-xs font-mono text-ink-400">
            Timeline: 0 → {simulationResult.metrics.totalDuration} units
          </span>
        </div>

        <GanttChart
          ganttChart={simulationResult.ganttChart}
          totalDuration={simulationResult.metrics.totalDuration}
        />
      </div>

      {/* Task Execution Order & Detailed Metrics Table */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold text-ink-900 dark:text-white">
              Process Scheduling Table
            </h4>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              Turnaround Time = Completion - Arrival · Waiting Time = Turnaround - Burst
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-ink-100 bg-ink-50/75 text-[11px] font-semibold text-ink-500 dark:border-ink-800 dark:bg-ink-850 dark:text-ink-400">
              <tr>
                <th scope="col" className="px-3 py-2.5 text-start">Task / Process</th>
                <th scope="col" className="px-3 py-2.5 text-center">Arrival (AT)</th>
                <th scope="col" className="px-3 py-2.5 text-center">Burst (BT)</th>
                <th scope="col" className="px-3 py-2.5 text-center">Priority</th>
                <th scope="col" className="px-3 py-2.5 text-center">First Start (ST)</th>
                <th scope="col" className="px-3 py-2.5 text-center">Completion (CT)</th>
                <th scope="col" className="px-3 py-2.5 text-center font-bold text-brand-600 dark:text-brand-400">
                  Turnaround (TAT)
                </th>
                <th scope="col" className="px-3 py-2.5 text-center font-bold text-mint-600 dark:text-mint-400">
                  Waiting (WT)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100 dark:divide-ink-800 font-mono">
              {simulationResult.tasks.map((task) => (
                <tr
                  key={task.id}
                  className="transition hover:bg-brand-50/30 dark:hover:bg-brand-500/5"
                >
                  <td className="px-3 py-2 font-sans font-medium text-ink-800 dark:text-ink-200">
                    <span className="font-mono font-bold text-brand-600 dark:text-brand-400 me-2">
                      {task.id}
                    </span>
                    <span className="truncate">{task.title}</span>
                  </td>
                  <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">
                    {task.arrivalTime}
                  </td>
                  <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">
                    {task.burstTime}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className="inline-block rounded-md bg-ink-100 px-1.5 py-0.5 text-[10px] font-bold dark:bg-ink-800">
                      P{task.priority}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">
                    {task.startTime}
                  </td>
                  <td className="px-3 py-2 text-center text-ink-600 dark:text-ink-300">
                    {task.completionTime}
                  </td>
                  <td className="px-3 py-2 text-center font-bold text-brand-600 dark:text-brand-400">
                    {task.turnaroundTime}
                  </td>
                  <td className="px-3 py-2 text-center font-bold text-mint-600 dark:text-mint-400">
                    {task.waitingTime}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-ink-200 bg-ink-50/75 font-mono text-xs font-bold dark:border-ink-700 dark:bg-ink-850">
              <tr>
                <td className="px-3 py-2.5 text-start font-sans" colSpan={6}>
                  Averages:
                </td>
                <td className="px-3 py-2.5 text-center text-brand-600 dark:text-brand-400">
                  {simulationResult.metrics.averageTurnaroundTime}
                </td>
                <td className="px-3 py-2.5 text-center text-mint-600 dark:text-mint-400">
                  {simulationResult.metrics.averageWaitingTime}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}