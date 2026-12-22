import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFinalizedFocusToTask,
  applyFocusCheckpointToTask,
  completeFocusPhase,
  computeTaskFocusMetrics,
  createInitialFocusState,
  formatFocusDuration,
  getUnsavedCheckpointSeconds,
  pauseFocusTimer,
  resetFocusTimer,
  restoreFocusState,
  selectFocusTask,
  skipFocusPhase,
  startFocusForTask,
  startFocusTimer,
  stopFocusTimer,
} from '../src/features/focus/focusTracking.js';
import {
  prepareSchedulingDataset,
  runSingleSchedule,
} from '../src/features/scheduler/schedulerHelpers.js';

const T0 = Date.parse('2026-12-01T20:00:00.000Z');
const min = (n) => T0 + n * 60 * 1000;

function simulateDispatch(tasksById, processedKeys, result) {
  if (result.finalizedFocus) {
    const t = tasksById.get(result.finalizedFocus.taskId);
    if (!t) return { deleted: true };
    const applied = applyFinalizedFocusToTask(t, result.finalizedFocus, processedKeys);
    tasksById.set(t.id, applied.task);
    return applied;
  }
  if (result.pauseCheckpoint) {
    const t = tasksById.get(result.pauseCheckpoint.taskId);
    if (!t) return { deleted: true };
    const updated = applyFocusCheckpointToTask(t, result.pauseCheckpoint.deltaSeconds);
    tasksById.set(t.id, updated);
    return { task: updated };
  }
  if (result.statusTransition) {
    const t = tasksById.get(result.statusTransition.taskId);
    if (!t) return { deleted: true };
    if (t.status !== 'done' && t.status !== 'cancelled') {
      tasksById.set(t.id, { ...t, status: result.statusTransition.status });
    }
  }
  return null;
}

describe('Focus Timer, Task Lifecycle & Smart Scheduling Integration (Tests 1-8)', () => {
  it('Test 1 – Partial Completion: 30m task focused for 10m -> 20m current duration and status To Do', () => {
    const task = {
      id: 't1',
      workspace_id: 'ws-1',
      title: 'Read OS Chapter',
      status: 'todo',
      priority: 2,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const store = new Map([[task.id, task]]);
    const keys = new Set();

    // Linking alone MUST NOT change status from 'todo'
    let state = createInitialFocusState({ preset: 'pomodoro' }); // 25m
    let res = selectFocusTask(state, task, T0);
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t1').status, 'todo');

    // Start -> status becomes 'in_progress'
    res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t1').status, 'in_progress');

    // Stop after 10 minutes -> deduct 10m (20m remaining), status returns to 'todo'
    res = stopFocusTimer(state, min(10));
    state = res.state;
    simulateDispatch(store, keys, res);

    const updated = store.get('t1');
    assert.equal(updated.original_estimated_minutes, 30);
    assert.equal(updated.estimated_minutes, 20);
    assert.equal(updated.focus_seconds, 600);
    assert.equal(updated.status, 'todo');
  });

  it('Test 2 – Multiple Sessions: 30m initial, 10m then 15m -> 5m remaining, 25m spent, original 30m preserved', () => {
    const task = {
      id: 't2',
      workspace_id: 'ws-1',
      title: 'Implement REST Endpoints',
      status: 'todo',
      priority: 1,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const store = new Map([[task.id, task]]);
    const keys = new Set();

    let state = createInitialFocusState({ preset: 'pomodoro' });
    ({ state } = selectFocusTask(state, task, T0));

    // Session 1: Start -> 10m -> Stop
    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);

    res = stopFocusTimer(state, min(10));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t2').estimated_minutes, 20);
    assert.equal(store.get('t2').status, 'todo');

    // Session 2: Start -> 15m -> Stop (or Skip)
    res = startFocusTimer(state, min(20));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t2').status, 'in_progress');

    res = stopFocusTimer(state, min(35));
    state = res.state;
    simulateDispatch(store, keys, res);

    const finalTask = store.get('t2');
    assert.equal(finalTask.original_estimated_minutes, 30);
    assert.equal(finalTask.estimated_minutes, 5);
    assert.equal(finalTask.focus_seconds, 1500); // 25 minutes
    assert.equal(finalTask.status, 'todo');
  });

  it('Test 3 – Full Completion: 30m initial, 30m focused -> 0m current duration and status Completed', () => {
    const task = {
      id: 't3',
      workspace_id: 'ws-1',
      title: 'Finish Lab Report',
      status: 'todo',
      priority: 1,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const store = new Map([[task.id, task]]);
    const keys = new Set();

    let state = createInitialFocusState({ preset: 'custom', customMinutes: 30 });
    ({ state } = selectFocusTask(state, task, T0));

    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);

    res = completeFocusPhase(state, min(30));
    state = res.state;
    simulateDispatch(store, keys, res);

    const updated = store.get('t3');
    assert.equal(updated.original_estimated_minutes, 30);
    assert.equal(updated.estimated_minutes, 0);
    assert.equal(updated.focus_seconds, 1800);
    assert.equal(updated.status, 'done');
    assert.ok(updated.completed_at);

    // Completing the break phase must never modify the task
    res = startFocusTimer(state, min(30));
    state = res.state;
    const breakRes = completeFocusPhase(state, min(35));
    assert.equal(breakRes.finalizedFocus, null);
    assert.equal(store.get('t3').focus_seconds, 1800);
  });

  it('Test 4 – Exceeding Estimate: 30m initial, 35m focused -> 0m remaining, Completed, 35m total spent', () => {
    const task = {
      id: 't4',
      workspace_id: 'ws-1',
      title: 'Debug Memory Leak',
      status: 'todo',
      priority: 1,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const store = new Map([[task.id, task]]);
    const keys = new Set();

    let state = createInitialFocusState({ preset: 'custom', customMinutes: 35 });
    ({ state } = selectFocusTask(state, task, T0));

    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);

    res = completeFocusPhase(state, min(35));
    simulateDispatch(store, keys, res);

    const updated = store.get('t4');
    assert.equal(updated.original_estimated_minutes, 30);
    assert.equal(updated.estimated_minutes, 0); // never negative
    assert.equal(updated.focus_seconds, 2100); // 35m
    assert.equal(updated.status, 'done');

    const metrics = computeTaskFocusMetrics(updated);
    assert.equal(metrics.remainingSeconds, 0);
    // The planned time is worked + left: 35m, nothing "over".
    assert.equal(metrics.plannedSeconds, 2100);
    assert.equal(metrics.progressPct, 100);
  });

  it('Planned time = worked + left, and stays the same while a session runs', () => {
    // 20m worked earlier, 40m left; a session has run 5m, 2m of it already saved by checkpoint.
    const task = { id: 'tp', status: 'in_progress', estimated_minutes: 40, original_estimated_minutes: 30, focus_seconds: 20 * 60 + 120 };
    const m = computeTaskFocusMetrics(task, 180, 300);
    assert.equal(m.totalSpentSeconds, 25 * 60);
    assert.equal(m.remainingSeconds, 35 * 60);
    assert.equal(m.plannedSeconds, 60 * 60);
    // A finished task has nothing left, even with minutes on it.
    assert.equal(computeTaskFocusMetrics({ ...task, status: 'done' }).remainingSeconds, 0);
  });

  it('Test 5 – Pause and Resume: 5m focus -> 10m pause -> 5m resume -> 10m total, Pause keeps in_progress without deducting yet', () => {
    const task = {
      id: 't5',
      workspace_id: 'ws-1',
      title: 'Write Integration Tests',
      status: 'todo',
      priority: 2,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const store = new Map([[task.id, task]]);
    const keys = new Set();

    let state = createInitialFocusState({ preset: 'pomodoro' }); // 25m
    ({ state } = selectFocusTask(state, task, T0));

    // Start -> 5m -> Pause
    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t5').status, 'in_progress');

    res = pauseFocusTimer(state, min(5));
    state = res.state;
    simulateDispatch(store, keys, res);

    // Pause checkpoint saved 300s, task stays in_progress, estimated_minutes NOT deducted yet!
    assert.equal(store.get('t5').focus_seconds, 300);
    assert.equal(store.get('t5').estimated_minutes, 30);
    assert.equal(store.get('t5').status, 'in_progress');

    // Idle while paused for 10m -> unsaved must be 0
    assert.equal(getUnsavedCheckpointSeconds(state, min(15)), 0);

    // Resume for 5m -> Stop (t = 20m wall clock, 10m actual focus)
    res = startFocusTimer(state, min(15));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t5').status, 'in_progress');

    res = stopFocusTimer(state, min(20));
    state = res.state;
    simulateDispatch(store, keys, res);

    const updated = store.get('t5');
    assert.equal(updated.focus_seconds, 600); // 10m, NOT 20m
    assert.equal(updated.estimated_minutes, 20); // deducted once on Stop
    assert.equal(updated.status, 'todo');
  });

  it('Test 6 – Timer Reset: preserves previously deducted 10m and finalizes active elapsed time if Reset pressed mid-session', () => {
    const task = {
      id: 't6',
      workspace_id: 'ws-1',
      title: 'Architecture Review',
      status: 'todo',
      priority: 2,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const store = new Map([[task.id, task]]);
    const keys = new Set();

    let state = createInitialFocusState({ preset: 'pomodoro' });
    ({ state } = selectFocusTask(state, task, T0));

    // Session 1: focus 10m -> Stop (20m remaining, todo)
    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);
    res = stopFocusTimer(state, min(10));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t6').estimated_minutes, 20);
    assert.equal(store.get('t6').focus_seconds, 600);

    // Reset on idle timer preserves previously deducted 10m
    res = resetFocusTimer(state, min(11));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t6').estimated_minutes, 20);
    assert.equal(store.get('t6').focus_seconds, 600);

    // Session 2: run 4m then press Reset mid-focus -> must NOT discard the 4m elapsed!
    res = startFocusTimer(state, min(12));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t6').status, 'in_progress');

    res = resetFocusTimer(state, min(16));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('t6').estimated_minutes, 16);
    assert.equal(store.get('t6').focus_seconds, 840); // 14m total
    assert.equal(store.get('t6').status, 'todo');
  });

  it('Test 7 – Page Refresh: recovers elapsed focus session once without duplicate deduction', () => {
    const task = {
      id: 't7',
      workspace_id: 'ws-1',
      title: 'Refactor Storage Layer',
      status: 'todo',
      priority: 2,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const store = new Map([[task.id, task]]);
    const keys = new Set();

    let state = createInitialFocusState({ preset: 'sprint' }); // 15m focus
    ({ state } = selectFocusTask(state, task, T0));

    // Start, run 5m, pause (saves 300s checkpoint), resume at min(6)
    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);

    res = pauseFocusTimer(state, min(5));
    state = res.state;
    simulateDispatch(store, keys, res);

    res = startFocusTimer(state, min(6));
    state = res.state;
    simulateDispatch(store, keys, res);

    // Page reloads mid-run at min(10) (4m into resumed slice, 9m total elapsed) -> stays running accurately
    const midRestore = restoreFocusState(JSON.parse(JSON.stringify(state)), min(10));
    assert.equal(midRestore.finalizedFocus, null);
    assert.equal(midRestore.state.running, true);
    assert.equal(midRestore.state.secondsLeft, 360); // 15 - 9 = 6m left

    // Page reloads after session completes offline at min(30) -> finalizes full 15m once!
    const doneRestore = restoreFocusState(JSON.parse(JSON.stringify(midRestore.state)), min(30));
    simulateDispatch(store, keys, doneRestore);
    assert.equal(store.get('t7').focus_seconds, 900);
    assert.equal(store.get('t7').estimated_minutes, 15);
    assert.equal(store.get('t7').status, 'todo');

    // Second refresh or duplicate dispatch with same sessionKey must NOT deduct again
    const dupApply = applyFinalizedFocusToTask(store.get('t7'), doneRestore.finalizedFocus, keys);
    assert.equal(dupApply.duplicate, true);
    assert.equal(store.get('t7').estimated_minutes, 15);
    assert.equal(store.get('t7').focus_seconds, 900);
  });

  it('Test 8 – Smart Scheduling uses updated current estimated_minutes, defers the running focus task, excludes Done, includes returned To Do', () => {
    const taskA = {
      id: 'sched-a',
      workspace_id: 'ws-1',
      title: 'Task A',
      status: 'todo',
      priority: 2,
      estimated_minutes: 30,
      original_estimated_minutes: 30,
      focus_seconds: 0,
    };
    const taskB = {
      id: 'sched-b',
      workspace_id: 'ws-1',
      title: 'Task B',
      status: 'todo',
      priority: 1,
      estimated_minutes: 20,
      original_estimated_minutes: 20,
      focus_seconds: 0,
    };
    const store = new Map([
      [taskA.id, taskA],
      [taskB.id, taskB],
    ]);
    const keys = new Set();

    let state = createInitialFocusState({ preset: 'pomodoro' });
    ({ state } = selectFocusTask(state, taskA, T0));

    // Start Task A -> becomes 'in_progress'. While its session is running (unfinalized),
    // the remaining estimate is stale, so Smart Scheduling defers it (as CpuScheduler does).
    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);

    const dsWhileRunning = prepareSchedulingDataset(Array.from(store.values()), {
      scoped: true,
      workspaceId: 'ws-1',
      unfinalizedFocusSession: true,
      unfinalizedFocusTaskId: 'sched-a',
    });
    assert.deepEqual(dsWhileRunning.snapshot.map((t) => t.id), ['sched-b']);
    assert.deepEqual(dsWhileRunning.activeFocusDeferredTasks.map((t) => t.id), ['sched-a']);

    // Focus 10m on Task A and Stop -> returns to 'todo' with CURRENT estimated_minutes = 20
    res = stopFocusTimer(state, min(10));
    state = res.state;
    simulateDispatch(store, keys, res);

    const dsAfterStop = prepareSchedulingDataset(Array.from(store.values()), {
      scoped: true,
      workspaceId: 'ws-1',
    });
    assert.equal(dsAfterStop.eligibleCount, 2);
    const snapA = dsAfterStop.snapshot.find((t) => t.id === 'sched-a');
    assert.equal(snapA.burstTime, 20); // uses CURRENT 20m, not original 30m!
    const fcfs = runSingleSchedule(dsAfterStop, 'FCFS');
    assert.equal(fcfs.metrics.totalDuration, 40); // 20 + 20 = 40m

    // Finish Task B (20m) -> automatically marked 'done' -> excluded from Smart Scheduling!
    ({ state } = selectFocusTask(state, store.get('sched-b'), min(15)));
    res = startFocusTimer(state, min(15));
    state = res.state;
    simulateDispatch(store, keys, res);
    res = stopFocusTimer(state, min(35));
    simulateDispatch(store, keys, res);
    assert.equal(store.get('sched-b').status, 'done');

    const dsFinal = prepareSchedulingDataset(Array.from(store.values()), {
      scoped: true,
      workspaceId: 'ws-1',
    });
    assert.deepEqual(dsFinal.snapshot.map((t) => t.id), ['sched-a']);
  });

  it('Edge Cases: Skip saves only actual elapsed time (break skip saves 0), Task Switch finalizes previous, Deleted Task safe, Manual Done preserved', () => {
    const taskA = { id: 'edge-a', workspace_id: 'ws-1', title: 'Alpha', status: 'todo', estimated_minutes: 30, original_estimated_minutes: 30, focus_seconds: 0 };
    const taskB = { id: 'edge-b', workspace_id: 'ws-1', title: 'Beta', status: 'todo', estimated_minutes: 25, original_estimated_minutes: 25, focus_seconds: 0 };
    const manualDone = { id: 'edge-done', workspace_id: 'ws-1', title: 'Manually Completed', status: 'done', estimated_minutes: 10, original_estimated_minutes: 10, focus_seconds: 0 };
    const store = new Map([
      [taskA.id, taskA],
      [taskB.id, taskB],
      [manualDone.id, manualDone],
    ]);
    const keys = new Set();

    // Skip focus after 7m of 25m Pomodoro -> deducts only 7m (23m left), NOT 25m
    let state = createInitialFocusState({ preset: 'pomodoro' });
    ({ state } = selectFocusTask(state, taskA, T0));
    let res = startFocusTimer(state, T0);
    state = res.state;
    simulateDispatch(store, keys, res);

    res = skipFocusPhase(state, min(7));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(state.phase, 'break');
    assert.equal(store.get('edge-a').estimated_minutes, 23);
    assert.equal(store.get('edge-a').focus_seconds, 420);
    assert.equal(store.get('edge-a').status, 'todo');

    // Skip break -> 0 deducted
    res = skipFocusPhase(state, min(9));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(state.phase, 'focus');
    assert.equal(store.get('edge-a').estimated_minutes, 23);

    // Switch tasks while active on A (after 3m) -> finalizes A (20m left, todo) & keeps B todo
    res = startFocusTimer(state, min(10));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('edge-a').status, 'in_progress');

    res = selectFocusTask(state, store.get('edge-b'), min(13));
    state = res.state;
    simulateDispatch(store, keys, res);
    assert.equal(store.get('edge-a').estimated_minutes, 20);
    assert.equal(store.get('edge-a').status, 'todo');
    assert.equal(store.get('edge-b').status, 'todo'); // linking B did NOT start B!

    // Deleted task mid-session -> handles gracefully with deleted: true
    res = startFocusForTask(state, store.get('edge-b'), min(15));
    state = res.state;
    simulateDispatch(store, keys, res);
    store.delete('edge-b'); // simulate task deletion
    res = stopFocusTimer(state, min(20));
    const deletedOut = simulateDispatch(store, keys, res);
    assert.equal(deletedOut.deleted, true);

    // Manual Done task -> never silently reopened by finalizeFocusSession
    const preserved = applyFinalizedFocusToTask(
      manualDone,
      {
        taskId: 'edge-done',
        sessionElapsedSeconds: 60,
        unsavedFocusSeconds: 60,
        checkpointSeconds: 0,
        clientSessionKey: 'manual-done-key',
      },
      keys,
    );
    assert.equal(preserved.task.status, 'done');
    assert.equal(formatFocusDuration(300, 'en'), '5m');
  });
});
