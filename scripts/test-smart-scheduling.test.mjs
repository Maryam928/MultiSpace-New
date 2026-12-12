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

    // In Progress tasks are scheduled with their remaining estimate (estimated_minutes);
    // only Done and Cancelled are excluded.
    assert.equal(dataset.totalCount, 6);
    assert.equal(dataset.excludedCount, 2);
    assert.equal(dataset.inProgressCount, 1);
    assert.equal(dataset.inProgressScheduledCount, 1);
    assert.equal(dataset.completedOrCancelledCount, 2);
    assert.equal(dataset.eligibleCount, 4);
    assert.equal(dataset.workspacesInDataset.length, 3);
    assert.equal(dataset.hasDelayedArrivals, false);

    // Every already-available task must have arrivalTime = 0 (never 1020 minutes!).
    for (const item of dataset.snapshot) {
      assert.equal(item.arrivalTime, 0, `${item.id} must be available at t=0`);
    }

    // All 4 algorithms must run continuously on the 4 eligible tasks (45 + 10 + 15 + 20 = 90m).
    for (const algo of ['FCFS', 'SJF', 'Priority', 'Round Robin']) {
      const res = runSingleSchedule(dataset, algo, 15);
      assert.equal(res.metrics.idleTime, 0, `${algo} must have 0 idle time when all tasks are ready`);
      assert.equal(res.metrics.totalDuration, 90);
      assert.equal(res.metrics.totalTasks, 4);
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

    // Only ws-coding tasks: the To Do task-1 and the In Progress task-3 (remaining estimate).
    assert.equal(dataset.eligibleCount, 2);
    assert.deepEqual(
      dataset.snapshot.map((t) => t.id),
      ['task-1', 'task-3'],
    );
    assert.equal(dataset.inProgressCount, 1);
    assert.equal(dataset.inProgressScheduledCount, 1);
    assert.equal(dataset.workspacesInDataset.length, 1);
    assert.equal(dataset.workspacesInDataset[0].id, 'ws-coding');
  });

  it('produces genuinely distinct timelines when switching between FCFS, SJF, Priority, and Round Robin', () => {
    const dataset = prepareSchedulingDataset(REALISTIC_MULTI_WORKSPACE_TASKS, {
      scoped: false,
      getSpace,
      referenceNow: NOW,
    });

    // FCFS: arrival order (task-1 -> task-2 -> task-3 -> task-4)
    const fcfs = runSingleSchedule(dataset, 'FCFS');
    assert.deepEqual(
      fcfs.ganttChart.map((g) => g.taskId),
      ['task-1', 'task-2', 'task-3', 'task-4'],
    );

    // SJF: shortest remaining duration first (task-2: 10m -> task-3: 15m -> task-4: 20m -> task-1: 45m)
    const sjf = runSingleSchedule(dataset, 'SJF');
    assert.deepEqual(
      sjf.ganttChart.map((g) => g.taskId),
      ['task-2', 'task-3', 'task-4', 'task-1'],
    );

    // Priority: lowest priority number first (task-3: P1 -> task-2: P2 -> task-1: P3 -> task-4: P4)
    const prio = runSingleSchedule(dataset, 'Priority');
    assert.deepEqual(
      prio.ganttChart.map((g) => g.taskId),
      ['task-3', 'task-2', 'task-1', 'task-4'],
    );

    // Round Robin (quantum = 15): slices task-1 (45m) and task-4 (20m) across turns
    const rr = runSingleSchedule(dataset, 'Round Robin', 15);
    assert.deepEqual(
      rr.ganttChart.map((g) => `${g.taskId}:${g.start}-${g.end}`),
      [
        'task-1:0-15',
        'task-2:15-25',
        'task-3:25-40',
        'task-4:40-55',
        'task-1:55-70',
        'task-4:70-75',
        'task-1:75-90',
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
  it('Scenario A: schedules To Do and In Progress tasks (remaining estimate), excludes Done & Cancelled from metrics', () => {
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

    assert.equal(dataset.eligibleCount, 5);
    assert.equal(dataset.inProgressCount, 2);
    assert.equal(dataset.inProgressScheduledCount, 2);
    assert.equal(dataset.completedCount, 1);
    assert.equal(dataset.cancelledCount, 1);
    assert.equal(dataset.completedOrCancelledCount, 2);
    assert.equal(dataset.excludedCount, 2);
    assert.deepEqual([...dataset.snapshot.map((t) => t.id)].sort(), ['ip1', 'ip2', 't1', 't2', 't3']);

    // FCFS runs the 5 open tasks (50 + 40 + 20 + 10 + 30 = 150m); Done and Cancelled never appear.
    const fcfs = runSingleSchedule(dataset, 'FCFS');
    assert.equal(fcfs.tasks.length, 5);
    assert.equal(fcfs.metrics.totalTasks, 5);
    assert.equal(fcfs.metrics.totalDuration, 150);
    assert.equal(fcfs.metrics.cpuUtilization, 100);
    assert.equal(fcfs.ganttChart.some((g) => g.taskId === 'd1' || g.taskId === 'c1'), false);

    // Original task statuses remain untouched.
    assert.deepEqual(tasks.map((t) => ({ id: t.id, status: t.status })), beforeStatuses);
  });

  it('Scenario B: schedules In Progress tasks with their remaining estimate when no To Do tasks exist', () => {
    const tasks = [
      { id: 'ip-1', workspace_id: 'ws-coding', title: 'Active coding', status: 'in_progress', priority: 1, estimated_minutes: 45, focus_seconds: 900 },
      { id: 'ip-2', workspace_id: 'ws-study', title: 'Active reading', status: 'in_progress', priority: 2, estimated_minutes: 25 },
    ];

    const dataset = prepareSchedulingDataset(tasks, { scoped: false, getSpace, referenceNow: NOW });

    assert.equal(dataset.eligibleCount, 2);
    assert.equal(dataset.inProgressCount, 2);
    assert.equal(dataset.emptyReason ?? null, null);

    // estimated_minutes is already the remaining estimate; focus_seconds is never deducted again.
    const res = runSingleSchedule(dataset, 'FCFS');
    assert.equal(res.metrics.totalTasks, 2);
    assert.equal(res.metrics.totalDuration, 70);
    assert.equal(tasks.every((t) => t.status === 'in_progress'), true);
    assert.equal(tasks[0].focus_seconds, 900);
  });

  it('Scenario B2: open tasks without a usable estimate are listed, never scheduled as 1 minute', () => {
    const tasks = [
      { id: 'm1', workspace_id: 'ws-work', title: 'No estimate', status: 'todo', priority: 1, estimated_minutes: 0 },
      { id: 'm2', workspace_id: 'ws-work', title: 'Nothing left', status: 'in_progress', priority: 2, estimated_minutes: 0 },
    ];

    const dataset = prepareSchedulingDataset(tasks, { scoped: false, getSpace, referenceNow: NOW });

    assert.equal(dataset.eligibleCount, 0);
    assert.equal(dataset.needsEstimateCount, 2);
    assert.deepEqual(dataset.needsEstimateTasks.map((t) => t.id).sort(), ['m1', 'm2']);
    assert.equal(dataset.emptyReason, 'missing_estimates');
    assert.equal(runSingleSchedule(dataset, 'FCFS').ganttChart.length, 0);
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

  it('Scenario D: an In Progress task with a running focus session is deferred, then scheduled once it ends', () => {
    const tasks = [
      { id: 't1', workspace_id: 'ws-coding', title: 'API route', status: 'todo', priority: 2, estimated_minutes: 20 },
      { id: 't2', workspace_id: 'ws-coding', title: 'UI polish', status: 'in_progress', priority: 1, estimated_minutes: 15 },
    ];

    // While t2's focus session is still running, its remaining estimate is stale: defer it.
    const during = prepareSchedulingDataset(tasks, {
      scoped: true, workspaceId: 'ws-coding', getSpace, referenceNow: NOW,
      unfinalizedFocusSession: true, unfinalizedFocusTaskId: 't2',
    });
    assert.equal(during.eligibleCount, 1);
    assert.equal(during.activeFocusDeferredCount, 1);
    assert.deepEqual(during.activeFocusDeferredTasks.map((t) => t.id), ['t2']);
    assert.equal(runSingleSchedule(during, 'Priority').metrics.totalDuration, 20);

    // After the session is finalized, t2 is scheduled again with its remaining estimate.
    const after = prepareSchedulingDataset(tasks, { scoped: true, workspaceId: 'ws-coding', getSpace, referenceNow: NOW });
    assert.equal(after.eligibleCount, 2);
    const nextPriority = runSingleSchedule(after, 'Priority');
    assert.equal(nextPriority.metrics.totalDuration, 35);
    assert.deepEqual(nextPriority.ganttChart.map((g) => g.taskId), ['t2', 't1']);
  });

  it('Scenario E: all four algorithms (FCFS, SJF, Priority, Round Robin) receive only open tasks', () => {
    const tasks = [
      { id: 'a', workspace_id: 'ws-work', title: 'Alpha', status: 'todo', priority: 3, estimated_minutes: 30 },
      { id: 'b', workspace_id: 'ws-work', title: 'Beta', status: 'todo', priority: 1, estimated_minutes: 10 },
      { id: 'c', workspace_id: 'ws-work', title: 'Gamma', status: 'todo', priority: 2, estimated_minutes: 20 },
      { id: 'ip', workspace_id: 'ws-work', title: 'Active In Progress', status: 'in_progress', priority: 1, estimated_minutes: 5 },
      { id: 'dn', workspace_id: 'ws-work', title: 'Finished', status: 'done', priority: 1, estimated_minutes: 5 },
      { id: 'cn', workspace_id: 'ws-work', title: 'Dropped', status: 'cancelled', priority: 1, estimated_minutes: 5 },
    ];

    const dataset = prepareSchedulingDataset(tasks, { scoped: true, workspaceId: 'ws-work', getSpace, referenceNow: NOW });
    const eligibleIds = new Set(['a', 'b', 'c', 'ip']);

    for (const algo of ['FCFS', 'SJF', 'Priority', 'Round Robin']) {
      const res = runSingleSchedule(dataset, algo, 10);
      assert.equal(res.tasks.length, 4, `${algo} must schedule only the 4 open tasks`);
      assert.equal(res.metrics.totalDuration, 65, `${algo} must exclude Done and Cancelled durations`);
      for (const seg of res.ganttChart) {
        assert.ok(eligibleIds.has(seg.taskId), `${algo} leaked non-eligible task ${seg.taskId}`);
      }
    }

    const comp = runAlgorithmComparison(dataset, 10);
    for (const res of comp.results) {
      assert.equal(res.metrics.totalTasks, 4);
      assert.equal(res.metrics.totalDuration, 65);
    }
  });
});
