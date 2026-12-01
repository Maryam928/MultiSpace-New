import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareSchedulingDataset,
  runSingleSchedule,
  runAlgorithmComparison,
  suggestDefaultQuantum,
  formatDurationLabel,
  formatTimelineTime,
} from '../src/features/scheduler/schedulerHelpers.js';

const SPACES = new Map([
  ['ws-study', { id: 'ws-study', name: 'Study', color: 'sky' }],
  ['ws-coding', { id: 'ws-coding', name: 'Coding', color: 'violet' }],
  ['ws-work', { id: 'ws-work', name: 'Work', color: 'peach' }],
]);
const getSpace = (id) => SPACES.get(id) || null;

// Reference "now" for deterministic test runs.
const NOW = Date.parse('2026-12-01T18:00:00.000Z');
const isoOffsetMinutes = (deltaMinutes) => new Date(NOW + deltaMinutes * 60000).toISOString();

// Realistic Supabase tasks created 17 hours apart (past calendar timestamps) across 3 workspaces.
const REALISTIC_MULTI_WORKSPACE_TASKS = [
  {
    id: 'task-4',
    workspace_id: 'ws-work',
    title: 'Client status report',
    status: 'todo',
    priority: 4,
    estimated_minutes: 20,
    arrival_at: isoOffsetMinutes(-5),
    created_at: isoOffsetMinutes(-5),
    deadline: isoOffsetMinutes(240),
  },
  {
    id: 'task-3',
    workspace_id: 'ws-coding',
    title: 'Refactor auth guard',
    status: 'in_progress',
    priority: 1,
    estimated_minutes: 15,
    arrival_at: isoOffsetMinutes(-120),
    created_at: isoOffsetMinutes(-120),
    deadline: isoOffsetMinutes(180),
  },
  {
    id: 'task-2',
    workspace_id: 'ws-study',
    title: 'Quick flashcard review',
    status: 'todo',
    priority: 2,
    estimated_minutes: 10,
    arrival_at: isoOffsetMinutes(-600),
    created_at: isoOffsetMinutes(-600),
  },
  {
    id: 'task-1',
    workspace_id: 'ws-coding',
    title: 'Build scheduling timeline',
    status: 'todo',
    priority: 3,
    estimated_minutes: 45,
    // 17 hours earlier! Must NOT produce a 17-hour idle gap.
    arrival_at: isoOffsetMinutes(-1020),
    created_at: isoOffsetMinutes(-1020),
  },
  {
    id: 'task-done',
    workspace_id: 'ws-study',
    title: 'Completed lecture summary',
    status: 'done',
    priority: 1,
    estimated_minutes: 30,
    arrival_at: isoOffsetMinutes(-1100),
    created_at: isoOffsetMinutes(-1100),
  },
  {
    id: 'task-cancelled',
    workspace_id: 'ws-work',
    title: 'Cancelled sync',
    status: 'cancelled',
    priority: 2,
    estimated_minutes: 25,
    arrival_at: isoOffsetMinutes(-900),
    created_at: isoOffsetMinutes(-900),
  },
];

describe('Smart Scheduling Time Semantics, Scopes & Visual Data', () => {
  it('starts simulation at zero without inventing 17-hour idle gaps from historical task timestamps', () => {
    const dataset = prepareSchedulingDataset(REALISTIC_MULTI_WORKSPACE_TASKS, {
      scoped: false,
      getSpace,
      referenceNow: NOW,
    });

    assert.equal(dataset.totalCount, 6);
    assert.equal(dataset.excludedCount, 3);
    assert.equal(dataset.inProgressCount, 1);
    assert.equal(dataset.completedOrCancelledCount, 2);
    assert.equal(dataset.eligibleCount, 3);
    assert.equal(dataset.workspacesInDataset.length, 3);
    assert.equal(dataset.hasDelayedArrivals, false);

    // Every already-available To Do task must have arrivalTime = 0 (never 1020 minutes!).
    for (const item of dataset.snapshot) {
      assert.equal(item.arrivalTime, 0, `${item.id} must be available at t=0`);
    }

    // All 4 algorithms must run continuously on the 3 eligible To Do tasks (45 + 10 + 20 = 75m).
    for (const algo of ['FCFS', 'SJF', 'Priority', 'Round Robin']) {
      const res = runSingleSchedule(dataset, algo, 15);
      assert.equal(res.metrics.idleTime, 0, `${algo} must have 0 idle time when all tasks are ready`);
      assert.equal(res.metrics.totalDuration, 75);
      assert.equal(res.metrics.totalTasks, 3);
      assert.equal(res.metrics.cpuUtilization, 100);
      assert.equal(res.ganttChart[0].start, 0);
    }
  });

  it('never uses created_at or deadline as Arrival Time when arrival_at is absent', () => {
    const legacyTasks = [
      {
        id: 'legacy-1',
        workspace_id: 'ws-study',
        title: 'Legacy A',
        status: 'todo',
        priority: 2,
        estimated_minutes: 30,
        created_at: isoOffsetMinutes(-2000),
        deadline: isoOffsetMinutes(500),
      },
      {
        id: 'legacy-2',
        workspace_id: 'ws-study',
        title: 'Legacy B',
        status: 'todo',
        priority: 1,
        estimated_minutes: 20,
        created_at: isoOffsetMinutes(500), // even if created_at/deadline were future, ignore them
        deadline: isoOffsetMinutes(1000),
      },
    ];

    const dataset = prepareSchedulingDataset(legacyTasks, {
      scoped: true,
      workspaceId: 'ws-study',
      getSpace,
      referenceNow: NOW,
    });

    assert.equal(dataset.snapshot[0].arrivalTime, 0);
    assert.equal(dataset.snapshot[1].arrivalTime, 0);
    const res = runSingleSchedule(dataset, 'FCFS');
    assert.equal(res.metrics.idleTime, 0);
    assert.equal(res.metrics.totalDuration, 50);
  });

  it('strictly isolates Workspace Scheduling and never leaks tasks from other workspaces', () => {
    const dataset = prepareSchedulingDataset(REALISTIC_MULTI_WORKSPACE_TASKS, {
      scoped: true,
      workspaceId: 'ws-coding',
      getSpace,
      referenceNow: NOW,
    });

    assert.equal(dataset.eligibleCount, 1);
    assert.deepEqual(
      dataset.snapshot.map((t) => t.id),
      ['task-1'],
    );
    assert.equal(dataset.inProgressCount, 1);
    assert.equal(dataset.inProgressTasks[0].id, 'task-3');
    assert.equal(dataset.workspacesInDataset.length, 1);
    assert.equal(dataset.workspacesInDataset[0].id, 'ws-coding');
  });

  it('produces genuinely distinct timelines when switching between FCFS, SJF, Priority, and Round Robin', () => {
    const dataset = prepareSchedulingDataset(REALISTIC_MULTI_WORKSPACE_TASKS, {
      scoped: false,
      getSpace,
      referenceNow: NOW,
    });

    // FCFS: arrival order across To Do tasks (task-1 -> task-2 -> task-4)
    const fcfs = runSingleSchedule(dataset, 'FCFS');
    assert.deepEqual(
      fcfs.ganttChart.map((g) => g.taskId),
      ['task-1', 'task-2', 'task-4'],
    );

    // SJF: shortest duration first (task-2: 10m -> task-4: 20m -> task-1: 45m)
    const sjf = runSingleSchedule(dataset, 'SJF');
    assert.deepEqual(
      sjf.ganttChart.map((g) => g.taskId),
      ['task-2', 'task-4', 'task-1'],
    );

    // Priority: lowest priority number first (task-2: P2 -> task-1: P3 -> task-4: P4)
    const prio = runSingleSchedule(dataset, 'Priority');
    assert.deepEqual(
      prio.ganttChart.map((g) => g.taskId),
      ['task-2', 'task-1', 'task-4'],
    );

    // Round Robin (quantum = 15): slices task-1 (45m) and task-4 (20m) across turns
    const rr = runSingleSchedule(dataset, 'Round Robin', 15);
    assert.deepEqual(
      rr.ganttChart.map((g) => `${g.taskId}:${g.start}-${g.end}`),
      [
        'task-1:0-15',
        'task-2:15-25',
        'task-4:25-40',
        'task-1:40-55',
        'task-4:55-60',
        'task-1:60-75',
      ],
    );

    // Comparison uses exact same dataset for all 4 algorithms
    const comp = runAlgorithmComparison(dataset, 15);
    assert.equal(comp.results.length, 4);
    assert.deepEqual(
      comp.results.map((r) => r.algorithm),
      ['FCFS', 'SJF', 'Priority', 'Round Robin'],
    );
  });

  it('respects explicit future availability timestamps and renders legitimate idle gaps', () => {
    const delayedTasks = [
      {
        id: 'now-task',
        workspace_id: 'ws-work',
        title: 'Immediate task',
        status: 'todo',
        priority: 2,
        estimated_minutes: 15,
        arrival_at: isoOffsetMinutes(-10),
      },
      {
        id: 'future-task',
        workspace_id: 'ws-work',
        title: 'Scheduled release task',
        status: 'todo',
        priority: 1,
        estimated_minutes: 30,
        arrival_at: isoOffsetMinutes(45), // genuinely available 45m from now
      },
    ];

    const dataset = prepareSchedulingDataset(delayedTasks, {
      scoped: true,
      workspaceId: 'ws-work',
      getSpace,
      referenceNow: NOW,
    });

    assert.equal(dataset.hasDelayedArrivals, true);
    assert.equal(dataset.taskMetaById.get('now-task').arrivalTime, 0);
    assert.equal(dataset.taskMetaById.get('future-task').arrivalTime, 45);

    const res = runSingleSchedule(dataset, 'FCFS');
    const idleSeg = res.ganttChart.find((g) => g.isIdle);
    assert.ok(idleSeg, 'Legitimate availability gap must produce an Idle segment');
    assert.equal(idleSeg.start, 15);
    assert.equal(idleSeg.end, 45);
    assert.equal(idleSeg.duration, 30);
    assert.equal(res.metrics.totalDuration, 75);
  });

  it('returns clean empty state without substituting demo tasks for empty or all-completed scopes', () => {
    const emptyDataset = prepareSchedulingDataset([], {
      scoped: true,
      workspaceId: 'ws-empty',
      getSpace,
      referenceNow: NOW,
    });
    assert.equal(emptyDataset.eligibleCount, 0);
    assert.equal(emptyDataset.emptyReason, 'no_tasks');

    const completedOnly = REALISTIC_MULTI_WORKSPACE_TASKS.filter(
      (t) => t.status === 'done' || t.status === 'cancelled',
    );
    const doneDataset = prepareSchedulingDataset(completedOnly, {
      scoped: false,
      getSpace,
      referenceNow: NOW,
    });
    assert.equal(doneDataset.eligibleCount, 0);
    assert.equal(doneDataset.excludedCount, 2);
    assert.equal(doneDataset.emptyReason, 'no_active_tasks');
  });

  it('never mutates original task records or timestamps during simulation', () => {
    const snapshotBefore = JSON.stringify(REALISTIC_MULTI_WORKSPACE_TASKS);
    const dataset = prepareSchedulingDataset(REALISTIC_MULTI_WORKSPACE_TASKS, {
      scoped: false,
      getSpace,
      referenceNow: NOW,
    });

    runSingleSchedule(dataset, 'FCFS');
    runSingleSchedule(dataset, 'SJF');
    runSingleSchedule(dataset, 'Priority');
    runSingleSchedule(dataset, 'Round Robin', 15);
    runAlgorithmComparison(dataset, 15);

    assert.equal(JSON.stringify(REALISTIC_MULTI_WORKSPACE_TASKS), snapshotBefore);
  });

  it('formats durations cleanly in EN and AR without raw decimals', () => {
    assert.equal(formatDurationLabel(0, 'en'), '0m');
    assert.equal(formatDurationLabel(5, 'en'), '5m');
    assert.equal(formatDurationLabel(30, 'en'), '30m');
    assert.equal(formatDurationLabel(60, 'en'), '1h');
    assert.equal(formatDurationLabel(90, 'en'), '1h 30m');
    assert.equal(formatDurationLabel(125, 'en'), '2h 5m');
    assert.equal(formatDurationLabel(37.3, 'en'), '37m');

    assert.equal(formatDurationLabel(5, 'ar'), '5 د');
    assert.equal(formatDurationLabel(90, 'ar'), '1 س 30 د');
    assert.equal(formatTimelineTime(0, 'en', 'Start'), 'Start');
    assert.equal(formatTimelineTime(0, 'ar', 'البداية'), 'البداية');

    assert.equal(suggestDefaultQuantum([{ estimated_minutes: 45 }, { estimated_minutes: 60 }]), 15);
    assert.equal(suggestDefaultQuantum([{ estimated_minutes: 6 }, { estimated_minutes: 5 }]), 3);
  });
});

describe('Smart Scheduling Task Status Eligibility Scenarios (A-E)', () => {
  it('Scenario A: schedules 3 To Do tasks, lists 2 In Progress separately, excludes Done & Cancelled from metrics', () => {
    const tasks = [
      { id: 't1', workspace_id: 'ws-study', title: 'To Do A', status: 'todo', priority: 2, estimated_minutes: 20 },
      { id: 't2', workspace_id: 'ws-coding', title: 'To Do B', status: 'todo', priority: 1, estimated_minutes: 10 },
      { id: 't3', workspace_id: 'ws-work', title: 'To Do C', status: 'todo', priority: 3, estimated_minutes: 30 },
      { id: 'ip1', workspace_id: 'ws-coding', title: 'In Progress 1', status: 'in_progress', priority: 1, estimated_minutes: 50 },
      { id: 'ip2', workspace_id: 'ws-study', title: 'In Progress 2', status: 'in_progress', priority: 2, estimated_minutes: 40 },
      { id: 'd1', workspace_id: 'ws-work', title: 'Done Task', status: 'done', priority: 1, estimated_minutes: 100 },
      { id: 'c1', workspace_id: 'ws-work', title: 'Cancelled Task', status: 'cancelled', priority: 1, estimated_minutes: 80 },
    ];
    const beforeStatuses = tasks.map((t) => ({ id: t.id, status: t.status }));

    const dataset = prepareSchedulingDataset(tasks, { scoped: false, getSpace, referenceNow: NOW });

    assert.equal(dataset.eligibleCount, 3);
    assert.equal(dataset.inProgressCount, 2);
    assert.equal(dataset.completedCount, 1);
    assert.equal(dataset.cancelledCount, 1);
    assert.equal(dataset.completedOrCancelledCount, 2);
    assert.equal(dataset.excludedCount, 4);
    assert.deepEqual(dataset.snapshot.map((t) => t.id), ['t1', 't2', 't3']);
    assert.deepEqual(dataset.inProgressTasks.map((t) => t.id), ['ip1', 'ip2']);

    // FCFS metrics use ONLY the 3 To Do tasks (20m, 10m, 30m):
    // Wait times: t1=0, t2=20, t3=30 -> avg = 50/3 = 16.67; Turnaround: 20, 30, 60 -> avg = 110/3 = 36.67; Total = 60m.
    const fcfs = runSingleSchedule(dataset, 'FCFS');
    assert.equal(fcfs.tasks.length, 3);
    assert.equal(fcfs.metrics.totalTasks, 3);
    assert.equal(fcfs.metrics.totalDuration, 60);
    assert.equal(fcfs.metrics.averageWaitingTime, 16.67);
    assert.equal(fcfs.metrics.averageTurnaroundTime, 36.67);
    assert.equal(fcfs.metrics.cpuUtilization, 100);
    assert.equal(fcfs.ganttChart.some((g) => g.taskId === 'ip1' || g.taskId === 'd1' || g.taskId === 'c1'), false);

    // Original task statuses remain untouched.
    assert.deepEqual(tasks.map((t) => ({ id: t.id, status: t.status })), beforeStatuses);
  });

  it('Scenario B: produces empty schedule when all tasks are In Progress while keeping them visible', () => {
    const tasks = [
      { id: 'ip-1', workspace_id: 'ws-coding', title: 'Active coding', status: 'in_progress', priority: 1, estimated_minutes: 45 },
      { id: 'ip-2', workspace_id: 'ws-study', title: 'Active reading', status: 'in_progress', priority: 2, estimated_minutes: 25 },
    ];

    const dataset = prepareSchedulingDataset(tasks, { scoped: false, getSpace, referenceNow: NOW });

    assert.equal(dataset.eligibleCount, 0);
    assert.equal(dataset.inProgressCount, 2);
    assert.equal(dataset.emptyReason, 'all_in_progress');
    assert.deepEqual(dataset.inProgressTasks.map((t) => t.id), ['ip-1', 'ip-2']);

    const res = runSingleSchedule(dataset, 'FCFS');
    assert.equal(res.ganttChart.length, 0);
    assert.equal(res.metrics.totalTasks, 0);
    assert.equal(tasks.every((t) => t.status === 'in_progress'), true);
  });

  it('Scenario C: produces empty schedule when all tasks are Completed or Cancelled (including legacy canceled)', () => {
    const tasks = [
      { id: 'done-1', workspace_id: 'ws-study', title: 'Done 1', status: 'done', priority: 1, estimated_minutes: 30 },
      { id: 'can-1', workspace_id: 'ws-work', title: 'Cancelled 1', status: 'cancelled', priority: 2, estimated_minutes: 20 },
      { id: 'can-2', workspace_id: 'ws-work', title: 'Canceled legacy', status: 'canceled', priority: 3, estimated_minutes: 15 },
    ];

    const dataset = prepareSchedulingDataset(tasks, { scoped: false, getSpace, referenceNow: NOW });

    assert.equal(dataset.eligibleCount, 0);
    assert.equal(dataset.inProgressCount, 0);
    assert.equal(dataset.completedCount, 1);
    assert.equal(dataset.cancelledCount, 2);
    assert.equal(dataset.completedOrCancelledCount, 3);
    assert.equal(dataset.emptyReason, 'no_active_tasks');

    const res = runSingleSchedule(dataset, 'SJF');
    assert.equal(res.ganttChart.length, 0);
  });

  it('Scenario D: includes an In Progress task on the next run once manually changed to To Do', () => {
    const initialTasks = [
      { id: 't1', workspace_id: 'ws-coding', title: 'API route', status: 'todo', priority: 2, estimated_minutes: 20 },
      { id: 't2', workspace_id: 'ws-coding', title: 'UI polish', status: 'in_progress', priority: 1, estimated_minutes: 15 },
    ];

    const firstDataset = prepareSchedulingDataset(initialTasks, { scoped: true, workspaceId: 'ws-coding', getSpace, referenceNow: NOW });
    assert.equal(firstDataset.eligibleCount, 1);
    assert.equal(firstDataset.inProgressCount, 1);
    assert.equal(runSingleSchedule(firstDataset, 'Priority').metrics.totalDuration, 20);

    // Simulate manual status change in Task Manager: 'in_progress' -> 'todo'
    const updatedTasks = initialTasks.map((t) => (t.id === 't2' ? { ...t, status: 'todo' } : t));

    const secondDataset = prepareSchedulingDataset(updatedTasks, { scoped: true, workspaceId: 'ws-coding', getSpace, referenceNow: NOW });
    assert.equal(secondDataset.eligibleCount, 2);
    assert.equal(secondDataset.inProgressCount, 0);

    const nextPriority = runSingleSchedule(secondDataset, 'Priority');
    assert.equal(nextPriority.metrics.totalDuration, 35);
    assert.deepEqual(nextPriority.ganttChart.map((g) => g.taskId), ['t2', 't1']);
  });

  it('Scenario E: all four algorithms (FCFS, SJF, Priority, Round Robin) receive only eligible To Do tasks', () => {
    const tasks = [
      { id: 'a', workspace_id: 'ws-work', title: 'Alpha', status: 'todo', priority: 3, estimated_minutes: 30 },
      { id: 'b', workspace_id: 'ws-work', title: 'Beta', status: 'todo', priority: 1, estimated_minutes: 10 },
      { id: 'c', workspace_id: 'ws-work', title: 'Gamma', status: 'todo', priority: 2, estimated_minutes: 20 },
      { id: 'ip', workspace_id: 'ws-work', title: 'Active In Progress', status: 'in_progress', priority: 1, estimated_minutes: 5 },
      { id: 'dn', workspace_id: 'ws-work', title: 'Finished', status: 'done', priority: 1, estimated_minutes: 5 },
      { id: 'cn', workspace_id: 'ws-work', title: 'Dropped', status: 'cancelled', priority: 1, estimated_minutes: 5 },
    ];

    const dataset = prepareSchedulingDataset(tasks, { scoped: true, workspaceId: 'ws-work', getSpace, referenceNow: NOW });
    const eligibleIds = new Set(['a', 'b', 'c']);

    for (const algo of ['FCFS', 'SJF', 'Priority', 'Round Robin']) {
      const res = runSingleSchedule(dataset, algo, 10);
      assert.equal(res.tasks.length, 3, `${algo} must schedule only 3 eligible tasks`);
      assert.equal(res.metrics.totalDuration, 60, `${algo} must exclude all non-To-Do durations`);
      for (const seg of res.ganttChart) {
        assert.ok(eligibleIds.has(seg.taskId), `${algo} leaked non-eligible task ${seg.taskId}`);
      }
    }

    const comp = runAlgorithmComparison(dataset, 10);
    for (const res of comp.results) {
      assert.equal(res.metrics.totalTasks, 3);
      assert.equal(res.metrics.totalDuration, 60);
    }
  });
});
