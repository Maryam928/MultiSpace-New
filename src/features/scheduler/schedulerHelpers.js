import {
  scheduleFCFS,
  scheduleSJF,
  schedulePriority,
  scheduleRoundRobin,
  compareAlgorithms,
} from '../../lib/scheduling/index.js';

export const SCHEDULING_ALGORITHMS = ['FCFS', 'SJF', 'Priority', 'Round Robin'];

export const QUANTUM_PRESETS = [5, 10, 15, 30, 60];

/**
 * Normalizes a task's status string using the canonical MultiSpace task statuses:
 * 'todo', 'in_progress', 'done', 'cancelled' (mapping legacy 'canceled' -> 'cancelled').
 */
export function normalizeTaskStatus(status) {
  if (status === 'canceled') return 'cancelled';
  if (!status || typeof status !== 'string') return 'todo';
  return status;
}

/**
 * Partitions tasks by scheduling eligibility without mutating source records:
 * - eligible ('todo' and 'in_progress'): included in Smart Scheduling algorithms and timeline
 * - inProgress ('in_progress'): also returned for accurate counts and metadata
 * - completed ('done') & cancelled ('cancelled'): always excluded
 */
export function partitionTasksByEligibility(tasks = []) {
  const eligible = [];
  const inProgress = [];
  const completed = [];
  const cancelled = [];

  for (const task of tasks) {
    const status = normalizeTaskStatus(task?.status);
    if (status === 'in_progress') {
      inProgress.push(task);
      eligible.push(task);
    } else if (status === 'done') {
      completed.push(task);
    } else if (status === 'cancelled') {
      cancelled.push(task);
    } else if (status === 'todo') {
      eligible.push(task);
    }
  }

  return { eligible, inProgress, completed, cancelled };
}

// Tolerance window (60s) so tasks created at "now" never get an accidental +1m delay from clock drift.
const IMMEDIATE_TOLERANCE_MS = 60000;

function parseValidTime(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Formats durations (in minutes) cleanly without decimal clutter.
 * Examples (EN): 0 -> "0m", 5 -> "5m", 60 -> "1h", 90 -> "1h 30m", 125 -> "2h 5m".
 * Examples (AR): 0 -> "0 د", 5 -> "5 د", 60 -> "1 س", 90 -> "1 س 30 د", 125 -> "2 س 5 د".
 */
export function formatDurationLabel(minutes, lang = 'en') {
  const num = Number(minutes);
  const rounded = Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
  const isAr = lang === 'ar';

  if (rounded === 0) return isAr ? '0 د' : '0m';
  if (rounded < 60) return isAr ? `${rounded} د` : `${rounded}m`;

  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (isAr) {
    return m ? `${h} س ${m} د` : `${h} س`;
  }
  return m ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Formats timeline positions relative to simulation start (0).
 * When `startLabel` is provided (e.g. "Start" / "البداية"), time 0 renders that label.
 */
export function formatTimelineTime(minutes, lang = 'en', startLabel = null) {
  const num = Number(minutes);
  const rounded = Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
  if (rounded === 0 && startLabel) return startLabel;
  return formatDurationLabel(rounded, lang);
}

/**
 * Formats axis tick labels cleanly.
 */
export function formatAxisTick(minutes, lang = 'en', startLabel = null) {
  return formatTimelineTime(minutes, lang, startLabel);
}

/**
 * Suggests a sensible initial Round Robin time quantum (in minutes) for a dataset.
 */
export function suggestDefaultQuantum(snapshot = [], workspace = null) {
  const configured = Number(workspace?.settings?.rr_quantum);
  if (Number.isFinite(configured) && configured >= 1) {
    return Math.round(configured);
  }
  if (!Array.isArray(snapshot) || snapshot.length === 0) return 15;

  const bursts = snapshot
    .map((t) => Math.max(1, Math.round(Number(t.burstTime ?? t.estimated_minutes ?? t.duration) || 30)))
    .sort((a, b) => a - b);
  const median = bursts[Math.floor(bursts.length / 2)] || 30;

  if (median >= 30) return 15;
  if (median >= 12) return 10;
  if (median >= 5) return Math.max(2, Math.floor(median / 2));
  return 2;
}

/**
 * Computes simulation arrival time (in minutes from simulation start t=0).
 *
 * Semantics:
 * - Simulation begins at t = 0 ("Start").
 * - Ordinary calendar timestamps in the past (including historical task creation timestamps)
 *   mean the task is already ready now -> arrivalTime = 0.
 * - Never falls back to created_at, deadline, or array index.
 * - Only an explicit future availability timestamp (arrival_at > referenceNow + 60s)
 *   or an explicit numeric arrivalTime produces a positive delay.
 */
function resolveArrivalMinutes(task, referenceNow) {
  if (task.arrivalTime !== undefined && task.arrivalTime !== null && Number.isFinite(Number(task.arrivalTime))) {
    return Math.max(0, Math.round(Number(task.arrivalTime)));
  }

  const arrivalMs = parseValidTime(task.arrival_at);
  if (arrivalMs === null) return 0;

  if (arrivalMs <= referenceNow + IMMEDIATE_TOLERANCE_MS) {
    return 0;
  }

  return Math.max(1, Math.round((arrivalMs - referenceNow) / 60000));
}

/**
 * Builds read-only metadata entries for excluded tasks displayed outside the schedule.
 * Preserves source objects untouched and never fabricates remaining execution time.
 */
function prepareTaskMetadata(tasks = [], getSpace = null) {
  return tasks
    .map((task, idx) => {
      const id = task.id !== undefined && task.id !== null ? String(task.id) : `in-progress-${idx + 1}`;
      const title = (task.title || `Task ${idx + 1}`).trim();
      const rawBurst = getTaskDurationEstimate(task);
      const burstNum = rawBurst !== undefined && rawBurst !== null ? Number(rawBurst) : NaN;
      const estimatedMinutes = Number.isFinite(burstNum) && burstNum > 0 ? Math.round(burstNum) : null;
      const rawPriority = task.priority;
      const priority =
        rawPriority !== undefined && rawPriority !== null && !Number.isNaN(Number(rawPriority))
          ? Math.max(1, Math.round(Number(rawPriority)))
          : 3;
      const space = getSpace && task.workspace_id ? getSpace(task.workspace_id) : null;

      return {
        id,
        title,
        priority,
        estimatedMinutes,
        deadline: task.deadline || null,
        space,
        workspaceId: task.workspace_id || null,
        rawTask: task,
      };
    })
    .sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title));
}

function getTaskDurationEstimate(task) {
  // For in-progress tasks, estimated_minutes is the persisted remaining estimate.
  // focus_seconds is cumulative and must never be deducted here.
  if (normalizeTaskStatus(task?.status) === 'in_progress') return task.estimated_minutes;
  return task?.burstTime ?? task?.estimated_minutes ?? task?.duration;
}

/**
 * Prepares an immutable, scope-isolated in-memory snapshot of real tasks for simulation.
 * 'todo' and 'in_progress' tasks are eligible. Done and cancelled tasks are excluded.
 * Never modifies database records, task statuses, or stored timestamps.
 *
 * @param {Array<Object>} tasks
 * @param {Object} [options]
 * @param {boolean} [options.scoped=false]
 * @param {string|null} [options.workspaceId=null]
 * @param {Function|null} [options.getSpace=null]
 * @param {string|null} [options.unfinalizedFocusTaskId=null]
 * @param {boolean} [options.unfinalizedFocusSession=false]
 * @param {number} [options.referenceNow=Date.now()]
 */
export function prepareSchedulingDataset(tasks = [], options = {}) {
  const {
    scoped = false,
    workspaceId = null,
    getSpace = null,
    unfinalizedFocusTaskId = null,
    unfinalizedFocusSession = false,
    referenceNow = Date.now(),
  } = options;

  const validTasks = Array.isArray(tasks)
    ? tasks.filter((t) => t && typeof t === 'object' && !t.deleted_at)
    : [];

  // Strict scope isolation: in Workspace mode, never include external workspace tasks.
  const scopedTasks =
    scoped && workspaceId
      ? validTasks.filter((t) => t.workspace_id === workspaceId)
      : validTasks;

  const totalCount = scopedTasks.length;
  const { eligible: activeTasks, inProgress, completed, cancelled } = partitionTasksByEligibility(scopedTasks);
  const shouldDeferForFocus = (task) =>
    unfinalizedFocusSession &&
    unfinalizedFocusTaskId !== null &&
    String(task.id) === String(unfinalizedFocusTaskId);
  const activeFocusTasks = activeTasks.filter(shouldDeferForFocus);
  const tasksToSchedule = activeTasks.filter((task) => !shouldDeferForFocus(task));
  const hasKnownDuration = (task) => {
    const value = getTaskDurationEstimate(task);
    const duration = Number(value);
    return Number.isFinite(duration) && duration > 0;
  };
  const eligible = tasksToSchedule.filter(hasKnownDuration);
  const needsEstimate = tasksToSchedule.filter((task) => !hasKnownDuration(task));

  const activeFocusDeferredTasks = prepareTaskMetadata(activeFocusTasks, getSpace);
  const needsEstimateTasks = prepareTaskMetadata(needsEstimate, getSpace);
  const inProgressCount = inProgress.length;
  const inProgressScheduledCount = eligible.filter((task) => normalizeTaskStatus(task.status) === 'in_progress').length;
  const activeFocusDeferredCount = activeFocusDeferredTasks.length;
  const needsEstimateCount = needsEstimateTasks.length;
  const completedCount = completed.length;
  const cancelledCount = cancelled.length;
  const completedOrCancelledCount = completedCount + cancelledCount;
  const excludedCount = activeFocusDeferredCount + completedOrCancelledCount + needsEstimateCount;

  if (eligible.length === 0) {
    return {
      snapshot: [],
      taskMetaById: new Map(),
      workspacesInDataset: [],
      activeFocusDeferredTasks,
      needsEstimateTasks,
      hasDelayedArrivals: false,
      totalCount,
      inProgressCount,
      inProgressScheduledCount,
      activeFocusDeferredCount,
      needsEstimateCount,
      completedCount,
      cancelledCount,
      completedOrCancelledCount,
      excludedCount,
      eligibleCount: 0,
      emptyReason:
        totalCount === 0
          ? 'no_tasks'
          : needsEstimateCount > 0
            ? 'missing_estimates'
          : activeFocusDeferredCount > 0
            ? 'active_focus_session'
            : 'no_active_tasks',
    };
  }

  const preparedItems = eligible.map((task, idx) => {
    const id = task.id !== undefined && task.id !== null ? String(task.id) : `task-${idx + 1}`;
    const title = (task.title || `Task ${idx + 1}`).trim();
    const arrivalTime = resolveArrivalMinutes(task, referenceNow);
    const arrivalMs = parseValidTime(task.arrival_at);

    const rawBurst = getTaskDurationEstimate(task);
    const burstNum = Number(rawBurst);
    const burstTime = Math.max(1, Math.round(burstNum));

    const rawPriority = task.priority;
    const priority =
      rawPriority !== undefined && rawPriority !== null && !Number.isNaN(Number(rawPriority))
        ? Math.max(1, Math.round(Number(rawPriority)))
        : 3;

    const space = getSpace && task.workspace_id ? getSpace(task.workspace_id) : null;

    return {
      task,
      id,
      title,
      arrivalTime,
      arrivalMs,
      burstTime,
      priority,
      space,
    };
  });

  // Deterministic ordering: earliest relative arrival first, then earliest availability timestamp, then ID.
  preparedItems.sort((a, b) => {
    if (a.arrivalTime !== b.arrivalTime) return a.arrivalTime - b.arrivalTime;
    if (a.arrivalMs !== null && b.arrivalMs !== null && a.arrivalMs !== b.arrivalMs) {
      return a.arrivalMs - b.arrivalMs;
    }
    return a.id.localeCompare(b.id);
  });

  const taskMetaById = new Map();
  const workspaceMap = new Map();
  let hasDelayedArrivals = false;

  const snapshot = preparedItems.map((item) => {
    if (item.arrivalTime > 0) hasDelayedArrivals = true;

    taskMetaById.set(item.id, {
      id: item.id,
      title: item.title,
      rawTask: item.task,
      space: item.space,
      workspaceId: item.task.workspace_id || null,
      arrivalTime: item.arrivalTime,
      arrivalAt: item.task.arrival_at || null,
      burstTime: item.burstTime,
      priority: item.priority,
    });

    if (item.task.workspace_id) {
      const wsKey = item.task.workspace_id;
      const existing = workspaceMap.get(wsKey);
      if (existing) {
        existing.count += 1;
        existing.totalMinutes += item.burstTime;
      } else {
        workspaceMap.set(wsKey, {
          id: wsKey,
          name: item.space?.name || 'Workspace',
          color: item.space?.color || 'violet',
          space: item.space,
          count: 1,
          totalMinutes: item.burstTime,
        });
      }
    }

    // Pass clean simulation snapshot (preserving original task metadata without mutating source objects).
    return {
      id: item.id,
      title: item.title,
      arrivalTime: item.arrivalTime,
      burstTime: item.burstTime,
      priority: item.priority,
    };
  });

  const workspacesInDataset = Array.from(workspaceMap.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );

  return {
    snapshot,
    taskMetaById,
    workspacesInDataset,
    activeFocusDeferredTasks,
    needsEstimateTasks,
    hasDelayedArrivals,
    totalCount,
    inProgressCount,
    inProgressScheduledCount,
    activeFocusDeferredCount,
    needsEstimateCount,
    completedCount,
    cancelledCount,
    completedOrCancelledCount,
    excludedCount,
    eligibleCount: snapshot.length,
    emptyReason: null,
  };
}

/**
 * Executes a single scheduling algorithm on a prepared dataset using the existing engine.
 */
export function runSingleSchedule(dataset, algorithm, timeQuantum = 15) {
  const snapshot = dataset?.snapshot || [];
  const tq = Math.max(1, Math.round(Number(timeQuantum) || 15));

  switch (algorithm) {
    case 'SJF':
      return scheduleSJF(snapshot);
    case 'Priority':
      return schedulePriority(snapshot);
    case 'Round Robin':
      return scheduleRoundRobin(snapshot, tq);
    case 'FCFS':
    default:
      return scheduleFCFS(snapshot);
  }
}

/**
 * Evaluates all four scheduling algorithms on the exact same prepared dataset.
 */
export function runAlgorithmComparison(dataset, timeQuantum = 15) {
  const snapshot = dataset?.snapshot || [];
  const tq = Math.max(1, Math.round(Number(timeQuantum) || 15));
  return compareAlgorithms(snapshot, tq);
}
