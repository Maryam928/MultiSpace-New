/**
 * MultiSpace · Educational CPU Scheduling Simulation Engine
 * ---------------------------------------------------------
 * Pure JavaScript implementation of classic CPU scheduling algorithms:
 *  1. FCFS (First-Come, First-Served) - Non-preemptive
 *  2. SJF (Shortest Job First) - Non-preemptive
 *  3. Priority Scheduling - Non-preemptive (smaller number = higher priority)
 *  4. Round Robin - Preemptive with configurable Time Quantum
 *
 * Design Principles:
 *  - Pure, functional JavaScript without side-effects.
 *  - Never mutates input tasks.
 *  - Preserves original task IDs and metadata.
 *  - Correctly handles variable arrival times and CPU idle gaps.
 *  - Consistent, documented tie-breaking rules.
 *  - Handles empty arrays and invalid input gracefully.
 */

/**
 * Normalizes an array of tasks into well-formed task objects.
 * Accepts both raw task objects and Supabase rows (estimated_minutes, arrival_at, priority).
 *
 * @param {Array<Object>} rawTasks
 * @param {Object} [options]
 * @param {boolean} [options.normalizeFromTimestamps=false]
 * @returns {Array<Object>}
 */
export function normalizeTasks(rawTasks, options = {}) {
  if (!Array.isArray(rawTasks) || rawTasks.length === 0) return [];

  // If timestamp normalization is desired, find earliest timestamp
  let minTimestamp = Infinity;
  if (options.normalizeFromTimestamps) {
    for (const t of rawTasks) {
      if (t?.arrival_at) {
        const time = new Date(t.arrival_at).getTime();
        if (!isNaN(time) && time < minTimestamp) minTimestamp = time;
      }
    }
  }

  return rawTasks
    .filter((t) => t && typeof t === 'object')
    .map((t, index) => {
      // 1. Burst time: must be positive integer >= 1
      const rawBurst = t.burstTime ?? t.estimated_minutes ?? t.duration ?? 1;
      const burstNum = Number(rawBurst);
      const burstTime = isNaN(burstNum) || burstNum <= 0 ? 1 : Math.round(burstNum);

      // 2. Arrival time: non-negative integer >= 0
      let arrivalTime = 0;
      if (t.arrivalTime !== undefined && t.arrivalTime !== null && !isNaN(Number(t.arrivalTime))) {
        arrivalTime = Math.max(0, Math.round(Number(t.arrivalTime)));
      } else if (minTimestamp !== Infinity && t.arrival_at) {
        const time = new Date(t.arrival_at).getTime();
        if (!isNaN(time)) {
          // Difference in minutes rounded to integer
          arrivalTime = Math.max(0, Math.round((time - minTimestamp) / 60000));
        }
      }

      // 3. Priority: integer >= 1 (1 = Highest priority, smaller number = higher priority)
      let priority = 3;
      if (t.priority !== undefined && t.priority !== null && !isNaN(Number(t.priority))) {
        priority = Math.max(1, Math.round(Number(t.priority)));
      }

      // 4. Safe ID & title
      const id = t.id !== undefined && t.id !== null ? String(t.id) : `P${index + 1}`;
      const title = (t.title || `Task ${index + 1}`).trim();

      return {
        id,
        title,
        burstTime,
        arrivalTime,
        priority,
        originalIndex: index,
        raw: t,
      };
    });
}

/**
 * Merges consecutive idle blocks in a Gantt chart timeline.
 */
function cleanGanttChart(segments) {
  const result = [];
  for (const seg of segments) {
    if (seg.start >= seg.end) continue;
    const prev = result[result.length - 1];
    if (prev && prev.isIdle && seg.isIdle && prev.end === seg.start) {
      prev.end = seg.end;
      prev.duration = prev.end - prev.start;
    } else {
      result.push({ ...seg, duration: seg.end - seg.start });
    }
  }
  return result;
}

/**
 * Computes aggregate summary metrics from completed task stats and Gantt timeline.
 */
function computeSummaryMetrics(tasks, ganttChart) {
  const n = tasks.length;
  if (n === 0) {
    return {
      totalTasks: 0,
      averageWaitingTime: 0,
      averageTurnaroundTime: 0,
      averageResponseTime: 0,
      totalDuration: 0,
      busyTime: 0,
      idleTime: 0,
      cpuUtilization: 0,
      throughput: 0,
    };
  }

  const totalWaiting = tasks.reduce((sum, t) => sum + t.waitingTime, 0);
  const totalTurnaround = tasks.reduce((sum, t) => sum + t.turnaroundTime, 0);
  const totalResponse = tasks.reduce((sum, t) => sum + t.responseTime, 0);
  const totalBusy = tasks.reduce((sum, t) => sum + t.burstTime, 0);

  const totalDuration = ganttChart.length > 0 ? ganttChart[ganttChart.length - 1].end : 0;
  const idleTime = ganttChart.filter((g) => g.isIdle).reduce((sum, g) => sum + g.duration, 0);

  const cpuUtilization = totalDuration > 0
    ? Number(((totalBusy / totalDuration) * 100).toFixed(2))
    : 100;

  const throughput = totalDuration > 0
    ? Number((n / totalDuration).toFixed(4))
    : 0;

  return {
    totalTasks: n,
    averageWaitingTime: Number((totalWaiting / n).toFixed(2)),
    averageTurnaroundTime: Number((totalTurnaround / n).toFixed(2)),
    averageResponseTime: Number((totalResponse / n).toFixed(2)),
    totalDuration,
    busyTime: totalBusy,
    idleTime,
    cpuUtilization,
    throughput,
  };
}

/**
 * 1. FCFS (First-Come, First-Served) - Non-preemptive
 *
 * Algorithm description:
 * - Executes tasks strictly in the order they arrive in the ready queue.
 * - Non-preemptive: once a task starts, it executes until completion.
 * - Tie-breaking rule: if arrival times are identical, original input order (index) is used.
 */
export function scheduleFCFS(rawTasks, options = {}) {
  const taskList = normalizeTasks(rawTasks, options);
  if (taskList.length === 0) {
    return emptyScheduleResult('FCFS', 'First-Come, First-Served');
  }

  // Sort by arrival time ascending, then by original index
  const sorted = [...taskList].sort((a, b) => {
    if (a.arrivalTime !== b.arrivalTime) return a.arrivalTime - b.arrivalTime;
    return a.originalIndex - b.originalIndex;
  });

  let currentTime = 0;
  const ganttChart = [];
  const completedTasks = [];

  for (const task of sorted) {
    // If CPU is idle before task arrives
    if (currentTime < task.arrivalTime) {
      ganttChart.push({
        taskId: null,
        title: 'Idle',
        start: currentTime,
        end: task.arrivalTime,
        isIdle: true,
      });
      currentTime = task.arrivalTime;
    }

    const startTime = currentTime;
    const completionTime = startTime + task.burstTime;
    const turnaroundTime = completionTime - task.arrivalTime;
    const waitingTime = turnaroundTime - task.burstTime;
    const responseTime = startTime - task.arrivalTime;

    ganttChart.push({
      taskId: task.id,
      title: task.title,
      start: startTime,
      end: completionTime,
      isIdle: false,
    });

    completedTasks.push({
      id: task.id,
      title: task.title,
      arrivalTime: task.arrivalTime,
      burstTime: task.burstTime,
      priority: task.priority,
      startTime,
      completionTime,
      turnaroundTime,
      waitingTime,
      responseTime,
      raw: task.raw,
    });

    currentTime = completionTime;
  }

  const cleanGantt = cleanGanttChart(ganttChart);
  const metrics = computeSummaryMetrics(completedTasks, cleanGantt);

  return {
    algorithm: 'FCFS',
    algorithmName: 'First-Come, First-Served',
    isPreemptive: false,
    timeQuantum: null,
    tasks: completedTasks,
    executionOrder: completedTasks.map((t) => ({ taskId: t.id, title: t.title, startTime: t.startTime, completionTime: t.completionTime })),
    ganttChart: cleanGantt,
    metrics,
    assumptions: [
      'Non-preemptive: tasks run to completion without interruption.',
      'Single core CPU simulation.',
      'Zero context-switch overhead.',
    ],
    tieBreakingRules: [
      'When arrival times are equal, tasks run in original queue / input creation order.',
    ],
  };
}

/**
 * 2. SJF (Shortest Job First) - Non-preemptive
 *
 * Algorithm description:
 * - Among all arrived tasks, selects the one with the smallest burst time.
 * - Non-preemptive: once selected, the task runs to completion.
 * - Tie-breaking rule: if burst times are equal, the task with the earlier arrival time is chosen;
 *   if arrival times are also equal, original input index is used.
 */
export function scheduleSJF(rawTasks, options = {}) {
  const taskList = normalizeTasks(rawTasks, options);
  if (taskList.length === 0) {
    return emptyScheduleResult('SJF', 'Shortest Job First (Non-preemptive)');
  }

  let uncompleted = [...taskList];
  let currentTime = 0;
  const ganttChart = [];
  const completedTasks = [];

  while (uncompleted.length > 0) {
    // Arrived tasks ready for execution
    const ready = uncompleted.filter((t) => t.arrivalTime <= currentTime);

    if (ready.length === 0) {
      // Find earliest arrival time among remaining tasks
      const nextArrival = Math.min(...uncompleted.map((t) => t.arrivalTime));
      ganttChart.push({
        taskId: null,
        title: 'Idle',
        start: currentTime,
        end: nextArrival,
        isIdle: true,
      });
      currentTime = nextArrival;
      continue;
    }

    // Pick task with shortest burst time; tie-break on earliest arrival, then original index
    ready.sort((a, b) => {
      if (a.burstTime !== b.burstTime) return a.burstTime - b.burstTime;
      if (a.arrivalTime !== b.arrivalTime) return a.arrivalTime - b.arrivalTime;
      return a.originalIndex - b.originalIndex;
    });

    const chosen = ready[0];
    const startTime = currentTime;
    const completionTime = startTime + chosen.burstTime;
    const turnaroundTime = completionTime - chosen.arrivalTime;
    const waitingTime = turnaroundTime - chosen.burstTime;
    const responseTime = startTime - chosen.arrivalTime;

    ganttChart.push({
      taskId: chosen.id,
      title: chosen.title,
      start: startTime,
      end: completionTime,
      isIdle: false,
    });

    completedTasks.push({
      id: chosen.id,
      title: chosen.title,
      arrivalTime: chosen.arrivalTime,
      burstTime: chosen.burstTime,
      priority: chosen.priority,
      startTime,
      completionTime,
      turnaroundTime,
      waitingTime,
      responseTime,
      raw: chosen.raw,
    });

    currentTime = completionTime;
    uncompleted = uncompleted.filter((t) => t.id !== chosen.id);
  }

  const cleanGantt = cleanGanttChart(ganttChart);
  const metrics = computeSummaryMetrics(completedTasks, cleanGantt);

  return {
    algorithm: 'SJF',
    algorithmName: 'Shortest Job First (Non-preemptive)',
    isPreemptive: false,
    timeQuantum: null,
    tasks: completedTasks,
    executionOrder: completedTasks.map((t) => ({ taskId: t.id, title: t.title, startTime: t.startTime, completionTime: t.completionTime })),
    ganttChart: cleanGantt,
    metrics,
    assumptions: [
      'Non-preemptive: shortest available job runs to full completion once started.',
      'Burst times are known ahead of time.',
      'Single core CPU simulation.',
    ],
    tieBreakingRules: [
      'If two ready tasks have equal burst time, the one with earlier arrival time runs first (FCFS tie-break).',
      'If arrival times are also equal, the original input order is preserved.',
    ],
  };
}

/**
 * 3. Priority Scheduling - Non-preemptive
 *
 * Algorithm description:
 * - Among all arrived tasks, selects the one with highest priority.
 * - Rule: Smaller priority number means higher priority (e.g. 1 is highest, 5 is lowest).
 * - Non-preemptive: once running, task completes without interruption.
 * - Tie-breaking rule: if priorities are equal, earlier arrival time is chosen;
 *   if arrival times are also equal, original input index is used.
 */
export function schedulePriority(rawTasks, options = {}) {
  const taskList = normalizeTasks(rawTasks, options);
  if (taskList.length === 0) {
    return emptyScheduleResult('Priority', 'Priority Scheduling (Non-preemptive)');
  }

  let uncompleted = [...taskList];
  let currentTime = 0;
  const ganttChart = [];
  const completedTasks = [];

  while (uncompleted.length > 0) {
    const ready = uncompleted.filter((t) => t.arrivalTime <= currentTime);

    if (ready.length === 0) {
      const nextArrival = Math.min(...uncompleted.map((t) => t.arrivalTime));
      ganttChart.push({
        taskId: null,
        title: 'Idle',
        start: currentTime,
        end: nextArrival,
        isIdle: true,
      });
      currentTime = nextArrival;
      continue;
    }

    // Pick task with smallest priority number; tie-break on earliest arrival, then original index
    ready.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.arrivalTime !== b.arrivalTime) return a.arrivalTime - b.arrivalTime;
      return a.originalIndex - b.originalIndex;
    });

    const chosen = ready[0];
    const startTime = currentTime;
    const completionTime = startTime + chosen.burstTime;
    const turnaroundTime = completionTime - chosen.arrivalTime;
    const waitingTime = turnaroundTime - chosen.burstTime;
    const responseTime = startTime - chosen.arrivalTime;

    ganttChart.push({
      taskId: chosen.id,
      title: chosen.title,
      start: startTime,
      end: completionTime,
      isIdle: false,
    });

    completedTasks.push({
      id: chosen.id,
      title: chosen.title,
      arrivalTime: chosen.arrivalTime,
      burstTime: chosen.burstTime,
      priority: chosen.priority,
      startTime,
      completionTime,
      turnaroundTime,
      waitingTime,
      responseTime,
      raw: chosen.raw,
    });

    currentTime = completionTime;
    uncompleted = uncompleted.filter((t) => t.id !== chosen.id);
  }

  const cleanGantt = cleanGanttChart(ganttChart);
  const metrics = computeSummaryMetrics(completedTasks, cleanGantt);

  return {
    algorithm: 'Priority',
    algorithmName: 'Priority Scheduling (Non-preemptive)',
    isPreemptive: false,
    timeQuantum: null,
    tasks: completedTasks,
    executionOrder: completedTasks.map((t) => ({ taskId: t.id, title: t.title, startTime: t.startTime, completionTime: t.completionTime })),
    ganttChart: cleanGantt,
    metrics,
    assumptions: [
      'Non-preemptive: highest priority task runs to completion once dispatched.',
      'Priority convention: Smaller number = Higher priority (1 > 2 > 3 > 4 > 5).',
      'Single core CPU simulation.',
    ],
    tieBreakingRules: [
      'If two ready tasks have the same priority level, the earlier arrived task runs first (FCFS tie-break).',
      'If arrival times are also identical, original input order is preserved.',
    ],
  };
}

/**
 * 4. Round Robin (RR) - Preemptive
 *
 * Algorithm description:
 * - Each arrived process is given a fixed time slice (Time Quantum).
 * - If not finished within the quantum, it is preempted and put back at the tail of the ready queue.
 * - Standard FIFO ready queue with accurate arrival handling:
 *   When a process finishes its slice at time t_slice, any processes that arrived during
 *   or at (previous_time, t_slice] are admitted to the ready queue BEFORE the preempted process is re-added.
 * - Tie-breaking rule for simultaneous arrivals: ordered by original input index.
 *
 * @param {Array<Object>} rawTasks
 * @param {number} [timeQuantum=2]
 * @param {Object} [options]
 */
export function scheduleRoundRobin(rawTasks, timeQuantum = 2, options = {}) {
  const taskList = normalizeTasks(rawTasks, options);
  const tq = Math.max(1, Math.round(Number(timeQuantum) || 2));

  if (taskList.length === 0) {
    const res = emptyScheduleResult('Round Robin', 'Round Robin (Preemptive)');
    res.timeQuantum = tq;
    return res;
  }

  // Deep copy tracking state
  const pool = taskList.map((t) => ({
    ...t,
    remainingBurst: t.burstTime,
    firstStartTime: null,
    completionTime: 0,
    hasArrived: false,
  }));

  // Pool of unarrived tasks sorted by arrivalTime, then originalIndex
  pool.sort((a, b) => {
    if (a.arrivalTime !== b.arrivalTime) return a.arrivalTime - b.arrivalTime;
    return a.originalIndex - b.originalIndex;
  });

  const readyQueue = [];
  const ganttChart = [];
  const executionOrder = [];
  let currentTime = 0;
  let completedCount = 0;
  const n = pool.length;

  // Enqueue initial tasks that arrived at currentTime = 0
  for (const t of pool) {
    if (t.arrivalTime <= currentTime && !t.hasArrived) {
      t.hasArrived = true;
      readyQueue.push(t);
    }
  }

  while (completedCount < n) {
    if (readyQueue.length === 0) {
      // CPU Idle: find next arriving task
      const unarrived = pool.filter((t) => !t.hasArrived);
      if (unarrived.length === 0) break;

      const nextArrival = Math.min(...unarrived.map((t) => t.arrivalTime));
      ganttChart.push({
        taskId: null,
        title: 'Idle',
        start: currentTime,
        end: nextArrival,
        isIdle: true,
      });
      currentTime = nextArrival;

      // Admit all tasks arriving at currentTime
      for (const t of pool) {
        if (t.arrivalTime <= currentTime && !t.hasArrived) {
          t.hasArrived = true;
          readyQueue.push(t);
        }
      }
      continue;
    }

    // Pop next task from ready queue
    const currentTask = readyQueue.shift();

    if (currentTask.firstStartTime === null) {
      currentTask.firstStartTime = currentTime;
    }

    const slice = Math.min(currentTask.remainingBurst, tq);
    const sliceStart = currentTime;
    const sliceEnd = currentTime + slice;

    ganttChart.push({
      taskId: currentTask.id,
      title: currentTask.title,
      start: sliceStart,
      end: sliceEnd,
      isIdle: false,
    });

    executionOrder.push({
      taskId: currentTask.id,
      title: currentTask.title,
      startTime: sliceStart,
      completionTime: sliceEnd,
    });

    currentTime = sliceEnd;
    currentTask.remainingBurst -= slice;

    // Admit any new tasks that arrived during (sliceStart, currentTime]
    for (const t of pool) {
      if (t.arrivalTime <= currentTime && !t.hasArrived) {
        t.hasArrived = true;
        readyQueue.push(t);
      }
    }

    // Now either complete or re-queue the current task
    if (currentTask.remainingBurst === 0) {
      currentTask.completionTime = currentTime;
      completedCount++;
    } else {
      readyQueue.push(currentTask);
    }
  }

  // Compute final task metrics
  const completedTasks = pool.map((t) => {
    const turnaroundTime = t.completionTime - t.arrivalTime;
    const waitingTime = turnaroundTime - t.burstTime;
    const responseTime = (t.firstStartTime ?? t.arrivalTime) - t.arrivalTime;

    return {
      id: t.id,
      title: t.title,
      arrivalTime: t.arrivalTime,
      burstTime: t.burstTime,
      priority: t.priority,
      startTime: t.firstStartTime ?? t.arrivalTime,
      completionTime: t.completionTime,
      turnaroundTime,
      waitingTime,
      responseTime,
      raw: t.raw,
    };
  });

  const cleanGantt = cleanGanttChart(ganttChart);
  const metrics = computeSummaryMetrics(completedTasks, cleanGantt);

  return {
    algorithm: 'Round Robin',
    algorithmName: `Round Robin (Quantum = ${tq})`,
    isPreemptive: true,
    timeQuantum: tq,
    tasks: completedTasks,
    executionOrder,
    ganttChart: cleanGantt,
    metrics,
    assumptions: [
      'Preemptive: tasks yield the CPU after the time quantum expires.',
      `Time Quantum is set to ${tq} time units.`,
      'New arrivals occurring during a time slice are enqueued before the preempted task is re-enqueued.',
      'Zero context-switch overhead.',
    ],
    tieBreakingRules: [
      'Newly arriving processes are queued in order of their arrival time and original input sequence.',
      'Preempted tasks are placed behind all tasks that arrived during their execution slice.',
    ],
  };
}

/**
 * Runs all 4 algorithms on the exact same task set and produces a comparative evaluation.
 *
 * @param {Array<Object>} rawTasks
 * @param {number} [timeQuantum=2]
 * @param {Object} [options]
 */
export function compareAlgorithms(rawTasks, timeQuantum = 2, options = {}) {
  const fcfs = scheduleFCFS(rawTasks, options);
  const sjf = scheduleSJF(rawTasks, options);
  const priority = schedulePriority(rawTasks, options);
  const roundRobin = scheduleRoundRobin(rawTasks, timeQuantum, options);

  const results = [fcfs, sjf, priority, roundRobin];

  // Identify best algorithm for average waiting time. When several rules tie,
  // do not arbitrarily crown the first one as "best" — that is exactly the
  // confusing case beginners ask about.
  let minWait = Infinity;

  results.forEach((r) => {
    if (r.tasks.length > 0 && r.metrics.averageWaitingTime < minWait) {
      minWait = r.metrics.averageWaitingTime;
    }
  });

  const bestAlgorithms = minWait === Infinity
    ? []
    : results
        .filter((r) => r.tasks.length > 0 && r.metrics.averageWaitingTime === minWait)
        .map((r) => r.algorithm);
  const tiedForWaitingTime = bestAlgorithms.length > 1;

  return {
    results,
    bestAlgorithms,
    tiedForWaitingTime,
    bestForWaitingTime: tiedForWaitingTime ? null : bestAlgorithms[0] || null,
    comparison: results.map((r) => ({
      algorithm: r.algorithm,
      algorithmName: r.algorithmName,
      isPreemptive: r.isPreemptive,
      timeQuantum: r.timeQuantum,
      averageWaitingTime: r.metrics.averageWaitingTime,
      averageTurnaroundTime: r.metrics.averageTurnaroundTime,
      averageResponseTime: r.metrics.averageResponseTime,
      totalDuration: r.metrics.totalDuration,
      cpuUtilization: r.metrics.cpuUtilization,
      throughput: r.metrics.throughput,
      idleTime: r.metrics.idleTime,
    })),
    minAverageWaitingTime: minWait === Infinity ? 0 : minWait,
  };
}

/**
 * Plain-language diagnostics for the teaching UI.
 *
 * Beginners often think the algorithms are broken because their own tasks all
 * have the same burst/priority, so every rule produces the same line-up. This
 * helper detects that case and returns a stable reason code the UI can
 * translate, plus the short execution order of every algorithm.
 *
 * @param {Array<Object>} rawTasks
 * @param {number} [timeQuantum=2]
 * @param {Object} [options]
 */
export function buildSchedulerExplanation(rawTasks, timeQuantum = 2, options = {}) {
  const normalized = normalizeTasks(rawTasks, options);
  const comparison = compareAlgorithms(rawTasks, timeQuantum, options);

  if (normalized.length === 0) {
    return {
      allSame: false,
      reason: null,
      orders: [],
      comparison,
    };
  }

  const orders = comparison.results.map((result) => ({
    algorithm: result.algorithm,
    order: result.ganttChart
      .filter((segment) => !segment.isIdle)
      .map((segment) => segment.taskId),
  }));

  const signatures = orders.map((entry) => entry.order.join('→'));
  const waits = comparison.results.map((result) => result.metrics.averageWaitingTime);
  const allSame =
    signatures.every((signature) => signature === signatures[0]) &&
    waits.every((wait) => wait === waits[0]);

  let reason = null;
  if (allSame) {
    const bursts = normalized.map((task) => task.burstTime);
    const priorities = normalized.map((task) => task.priority);
    const allBurstsEqual = bursts.every((burst) => burst === bursts[0]);
    const allPrioritiesEqual = priorities.every((priority) => priority === priorities[0]);
    const tq = Math.max(1, Math.round(Number(timeQuantum) || 2));

    if (allBurstsEqual && allPrioritiesEqual) {
      reason = 'similar';
    } else if (allBurstsEqual) {
      reason = 'burst';
    } else if (allPrioritiesEqual) {
      reason = 'priority';
    } else if (Math.max(...bursts) <= tq) {
      reason = 'quantum';
    } else {
      reason = 'similar';
    }
  }

  return {
    allSame,
    reason,
    orders,
    comparison,
  };
}

/**
 * Educational presets / benchmarks for testing and demonstration in the UI.
 */
export const SCHEDULER_PRESETS = [
  // Kept first on purpose: this is the example shown to a first-time user.
  // Every rule gives a visibly different order, which answers the common
  // question "why do all algorithms look the same?".
  {
    id: 'learn-compare',
    name: 'Compare me (start here)',
    nameKey: 'schedulerSim.preset.learn.name',
    description: 'Four tasks with different lengths and priorities. Watch all four rules choose differently.',
    descriptionKey: 'schedulerSim.preset.learn.desc',
    tasks: [
      { id: 'A', title: 'Long upload', burstTime: 8, arrivalTime: 0, priority: 3 },
      { id: 'B', title: 'Quick click', burstTime: 2, arrivalTime: 0, priority: 1 },
      { id: 'C', title: 'Medium report', burstTime: 4, arrivalTime: 0, priority: 4 },
      { id: 'D', title: 'Important sync', burstTime: 6, arrivalTime: 0, priority: 2 },
    ],
    defaultQuantum: 2,
  },
  {
    id: 'textbook-classic',
    name: 'Classic OS Textbook (P1–P4)',
    nameKey: 'schedulerSim.preset.textbook.name',
    description: '4 processes with varied arrival and burst times demonstrating convoy effects and SJF efficiency.',
    descriptionKey: 'schedulerSim.preset.textbook.desc',
    tasks: [
      { id: 'P1', title: 'Compile Kernel (P1)', burstTime: 6, arrivalTime: 0, priority: 2 },
      { id: 'P2', title: 'Database Query (P2)', burstTime: 8, arrivalTime: 1, priority: 1 },
      { id: 'P3', title: 'HTTP Request (P3)', burstTime: 3, arrivalTime: 2, priority: 4 },
      { id: 'P4', title: 'Log Rotation (P4)', burstTime: 4, arrivalTime: 4, priority: 3 },
    ],
    defaultQuantum: 2,
  },
  {
    id: 'idle-cpu-gap',
    name: 'Idle CPU Gap Test',
    nameKey: 'schedulerSim.preset.idle.name',
    description: 'Demonstrates scheduling behavior when CPU becomes idle waiting for future process arrival.',
    descriptionKey: 'schedulerSim.preset.idle.desc',
    tasks: [
      { id: 'P1', title: 'Initial Bootstrap', burstTime: 3, arrivalTime: 0, priority: 1 },
      { id: 'P2', title: 'Delayed Webhook', burstTime: 4, arrivalTime: 6, priority: 2 },
      { id: 'P3', title: 'Async Worker', burstTime: 2, arrivalTime: 7, priority: 1 },
    ],
    defaultQuantum: 2,
  },
  {
    id: 'priority-test',
    name: 'Priority Inversion / Hierarchy',
    nameKey: 'schedulerSim.preset.priority.name',
    description: 'Tests strict priority scheduling where smaller number represents higher urgency.',
    descriptionKey: 'schedulerSim.preset.priority.desc',
    tasks: [
      { id: 'T1', title: 'Background Indexing', burstTime: 5, arrivalTime: 0, priority: 4 },
      { id: 'T2', title: 'Security Patch (Critical)', burstTime: 3, arrivalTime: 1, priority: 1 },
      { id: 'T3', title: 'User Input Handler', burstTime: 2, arrivalTime: 1, priority: 2 },
      { id: 'T4', title: 'Analytics Sync', burstTime: 4, arrivalTime: 2, priority: 3 },
    ],
    defaultQuantum: 2,
  },
  {
    id: 'round-robin-stress',
    name: 'Round Robin Time Slicing',
    nameKey: 'schedulerSim.preset.rr.name',
    description: 'Identical arrival times with varied bursts to observe round robin fairness.',
    descriptionKey: 'schedulerSim.preset.rr.desc',
    tasks: [
      { id: 'Job-A', title: 'Render Video Chunk A', burstTime: 5, arrivalTime: 0, priority: 2 },
      { id: 'Job-B', title: 'Encode Audio Stream', burstTime: 3, arrivalTime: 0, priority: 2 },
      { id: 'Job-C', title: 'Compress Thumbnail', burstTime: 1, arrivalTime: 0, priority: 3 },
      { id: 'Job-D', title: 'Sync Subtitles', burstTime: 4, arrivalTime: 0, priority: 1 },
    ],
    defaultQuantum: 2,
  },
];

/**
 * Educational information and descriptions for UI explanations.
 */
export const ALGORITHM_INFO = {
  FCFS: {
    name: 'First-Come, First-Served',
    shortName: 'FCFS',
    type: 'Non-preemptive',
    tagline: 'Simple FIFO queue where processes execute in arrival order.',
    howItWorks:
      'Processes are dispatched in the exact chronological order of their arrival. Once a process gets the CPU, it runs uninterrupted until it finishes.',
    pros: [
      'Extremely simple and easy to implement.',
      'Fair in terms of arrival order.',
      'No process starvation (every process will eventually run).',
    ],
    cons: [
      'Suffers from the Convoy Effect: short processes get stuck waiting behind long-running processes.',
      'High average waiting time compared to SJF.',
      'Not suitable for interactive or time-sharing systems.',
    ],
    analogy: 'Like people waiting in line at a single grocery checkout counter.',
  },
  SJF: {
    name: 'Shortest Job First',
    shortName: 'SJF',
    type: 'Non-preemptive',
    tagline: 'Selects the ready process with the smallest execution burst time.',
    howItWorks:
      'When the CPU becomes available, it inspects all currently arrived processes and executes the one with the shortest burst time to full completion.',
    pros: [
      'Provably optimal for minimizing average waiting time in non-preemptive systems.',
      'Maximizes process throughput for short bursts.',
    ],
    cons: [
      'Prone to starvation: long tasks may never run if short tasks keep arriving.',
      'In real operating systems, predicting future burst time accurately is difficult.',
    ],
    analogy: 'Like an express lane at the bank prioritizing customers with just one quick deposit.',
  },
  Priority: {
    name: 'Priority Scheduling',
    shortName: 'Priority',
    type: 'Non-preemptive',
    tagline: 'Dispatches processes according to priority rank (1 = highest).',
    howItWorks:
      'Each task has an assigned priority value. When the CPU is ready, it selects the process with the highest priority (lowest integer value). In this system, 1 represents the highest urgency.',
    pros: [
      'Critical system tasks and high-priority workloads get handled before low-urgency background tasks.',
      'Directly reflects business and operational importance.',
    ],
    cons: [
      'Low-priority processes can suffer from starvation (indefinite blocking).',
      'Requires tie-breaking rules for processes with equal priority.',
    ],
    analogy: 'Like an emergency room triage prioritizing critical patients regardless of arrival time.',
  },
  'Round Robin': {
    name: 'Round Robin',
    shortName: 'Round Robin',
    type: 'Preemptive',
    tagline: 'Time-sharing scheduling with cyclic dispatching across a fixed quantum.',
    howItWorks:
      'Each ready process is given a small slice of CPU time called a Time Quantum. If the process does not finish within this quantum, it is preempted and rotated to the back of the queue.',
    pros: [
      'Fair and starvation-free: every process gets a predictable slice of CPU time.',
      'Excellent response time for interactive environments and user interfaces.',
    ],
    cons: [
      'Performance heavily depends on Time Quantum size: too small causes excessive context switching; too large degrades into FCFS.',
      'Average waiting time can be higher than SJF.',
    ],
    analogy: 'Like a chess clock where players take turns moving within their allotted time.',
  },
};

function emptyScheduleResult(algorithm, algorithmName) {
  return {
    algorithm,
    algorithmName,
    isPreemptive: algorithm === 'Round Robin',
    timeQuantum: null,
    tasks: [],
    executionOrder: [],
    ganttChart: [],
    metrics: computeSummaryMetrics([], []),
    assumptions: ['No tasks provided.'],
    tieBreakingRules: [],
  };
}
