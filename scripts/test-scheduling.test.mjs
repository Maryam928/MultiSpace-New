import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  scheduleFCFS,
  scheduleSJF,
  schedulePriority,
  scheduleRoundRobin,
  compareAlgorithms,
  normalizeTasks,
  buildSchedulerExplanation,
  SCHEDULER_PRESETS,
} from '../src/lib/scheduling/index.js';

describe('Educational CPU Scheduling Simulation Engine', () => {
  // Test case 1: Standard textbook process set
  const sampleTasks = [
    { id: 'P1', title: 'Process 1', arrivalTime: 0, burstTime: 6, priority: 3 },
    { id: 'P2', title: 'Process 2', arrivalTime: 2, burstTime: 8, priority: 1 },
    { id: 'P3', title: 'Process 3', arrivalTime: 4, burstTime: 3, priority: 4 },
    { id: 'P4', title: 'Process 4', arrivalTime: 5, burstTime: 4, priority: 2 },
  ];

  describe('FCFS (First-Come, First-Served)', () => {
    it('executes tasks in arrival order without preemption', () => {
      const res = scheduleFCFS(sampleTasks);

      assert.equal(res.algorithm, 'FCFS');
      assert.equal(res.tasks.length, 4);

      // P1 arrives at 0, burst 6 -> runs [0, 6], wait = 0, turnaround = 6
      const p1 = res.tasks.find((t) => t.id === 'P1');
      assert.equal(p1.startTime, 0);
      assert.equal(p1.completionTime, 6);
      assert.equal(p1.waitingTime, 0);
      assert.equal(p1.turnaroundTime, 6);

      // P2 arrives at 2, starts at 6, burst 8 -> runs [6, 14], wait = 4, turnaround = 12
      const p2 = res.tasks.find((t) => t.id === 'P2');
      assert.equal(p2.startTime, 6);
      assert.equal(p2.completionTime, 14);
      assert.equal(p2.waitingTime, 4);
      assert.equal(p2.turnaroundTime, 12);

      // P3 arrives at 4, starts at 14, burst 3 -> runs [14, 17], wait = 10, turnaround = 13
      const p3 = res.tasks.find((t) => t.id === 'P3');
      assert.equal(p3.startTime, 14);
      assert.equal(p3.completionTime, 17);
      assert.equal(p3.waitingTime, 10);
      assert.equal(p3.turnaroundTime, 13);

      // P4 arrives at 5, starts at 17, burst 4 -> runs [17, 21], wait = 12, turnaround = 16
      const p4 = res.tasks.find((t) => t.id === 'P4');
      assert.equal(p4.startTime, 17);
      assert.equal(p4.completionTime, 21);
      assert.equal(p4.waitingTime, 12);
      assert.equal(p4.turnaroundTime, 16);

      // Averages: total wait = 0 + 4 + 10 + 12 = 26 / 4 = 6.5
      assert.equal(res.metrics.averageWaitingTime, 6.5);
      // Total turnaround = 6 + 12 + 13 + 16 = 47 / 4 = 11.75
      assert.equal(res.metrics.averageTurnaroundTime, 11.75);
      assert.equal(res.metrics.totalDuration, 21);
    });

    it('correctly handles CPU idle gap before first task and between tasks', () => {
      const idleTasks = [
        { id: 'T1', burstTime: 3, arrivalTime: 2 },
        { id: 'T2', burstTime: 4, arrivalTime: 8 },
      ];
      const res = scheduleFCFS(idleTasks);

      // Gantt chart: Idle [0, 2], T1 [2, 5], Idle [5, 8], T2 [8, 12]
      assert.equal(res.ganttChart.length, 4);
      assert.equal(res.ganttChart[0].isIdle, true);
      assert.equal(res.ganttChart[0].start, 0);
      assert.equal(res.ganttChart[0].end, 2);

      assert.equal(res.ganttChart[1].taskId, 'T1');
      assert.equal(res.ganttChart[1].start, 2);
      assert.equal(res.ganttChart[1].end, 5);

      assert.equal(res.ganttChart[2].isIdle, true);
      assert.equal(res.ganttChart[2].start, 5);
      assert.equal(res.ganttChart[2].end, 8);

      assert.equal(res.ganttChart[3].taskId, 'T2');
      assert.equal(res.ganttChart[3].start, 8);
      assert.equal(res.ganttChart[3].end, 12);

      assert.equal(res.metrics.idleTime, 5);
      assert.equal(res.metrics.busyTime, 7);
      assert.equal(res.metrics.totalDuration, 12);
    });
  });

  describe('SJF (Shortest Job First - Non-preemptive)', () => {
    it('prioritizes arrived task with smallest burst time', () => {
      // P1 arrives at 0, burst 6 -> runs [0, 6]
      // At time 6, P2 (burst 8), P3 (burst 3), P4 (burst 4) are all ready.
      // Smallest burst is P3 (3), then P4 (4), then P2 (8).
      const res = scheduleSJF(sampleTasks);

      const order = res.ganttChart.filter((g) => !g.isIdle).map((g) => g.taskId);
      assert.deepEqual(order, ['P1', 'P3', 'P4', 'P2']);

      const p3 = res.tasks.find((t) => t.id === 'P3');
      assert.equal(p3.startTime, 6);
      assert.equal(p3.completionTime, 9);
      assert.equal(p3.waitingTime, 2); // arrived at 4, waited till 6 -> 2

      const p4 = res.tasks.find((t) => t.id === 'P4');
      assert.equal(p4.startTime, 9);
      assert.equal(p4.completionTime, 13);
      assert.equal(p4.waitingTime, 4); // arrived at 5, waited till 9 -> 4

      const p2 = res.tasks.find((t) => t.id === 'P2');
      assert.equal(p2.startTime, 13);
      assert.equal(p2.completionTime, 21);
      assert.equal(p2.waitingTime, 11); // arrived at 2, waited till 13 -> 11

      // Total wait = 0 (P1) + 2 (P3) + 4 (P4) + 11 (P2) = 17 / 4 = 4.25
      assert.equal(res.metrics.averageWaitingTime, 4.25);
    });

    it('tie-breaks on arrival time when burst times are equal', () => {
      const tieTasks = [
        { id: 'A', arrivalTime: 0, burstTime: 5 },
        { id: 'B', arrivalTime: 2, burstTime: 3 },
        { id: 'C', arrivalTime: 1, burstTime: 3 },
      ];
      // A runs [0, 5]. At t=5, both B and C are ready with burst 3.
      // C arrived at 1, B arrived at 2. C should run before B.
      const res = scheduleSJF(tieTasks);
      const order = res.ganttChart.map((g) => g.taskId);
      assert.deepEqual(order, ['A', 'C', 'B']);
    });
  });

  describe('Priority Scheduling (Non-preemptive)', () => {
    it('prioritizes smaller priority number (1 = highest urgency)', () => {
      // P1 arrives at 0 (runs [0, 6]).
      // At t=6, ready: P2 (priority 1), P4 (priority 2), P3 (priority 4).
      // Smaller priority number is highest priority: P2 (1) -> P4 (2) -> P3 (4).
      const res = schedulePriority(sampleTasks);

      const order = res.ganttChart.filter((g) => !g.isIdle).map((g) => g.taskId);
      assert.deepEqual(order, ['P1', 'P2', 'P4', 'P3']);

      const p2 = res.tasks.find((t) => t.id === 'P2');
      assert.equal(p2.startTime, 6);
      assert.equal(p2.completionTime, 14);

      const p4 = res.tasks.find((t) => t.id === 'P4');
      assert.equal(p4.startTime, 14);
      assert.equal(p4.completionTime, 18);

      const p3 = res.tasks.find((t) => t.id === 'P3');
      assert.equal(p3.startTime, 18);
      assert.equal(p3.completionTime, 21);
    });

    it('tie-breaks on arrival time when priority numbers are identical', () => {
      const equalPriority = [
        { id: 'J1', arrivalTime: 0, burstTime: 4, priority: 2 },
        { id: 'J2', arrivalTime: 3, burstTime: 2, priority: 1 },
        { id: 'J3', arrivalTime: 2, burstTime: 2, priority: 1 },
      ];
      // J1 runs [0, 4]. At t=4, J2 and J3 both have priority 1.
      // J3 arrived at 2 (earlier than J2 at 3) -> J3 runs first.
      const res = schedulePriority(equalPriority);
      const order = res.ganttChart.map((g) => g.taskId);
      assert.deepEqual(order, ['J1', 'J3', 'J2']);
    });
  });

  describe('Round Robin (Preemptive)', () => {
    it('cycles processes based on Time Quantum', () => {
      const rrTasks = [
        { id: 'P1', arrivalTime: 0, burstTime: 5 },
        { id: 'P2', arrivalTime: 0, burstTime: 3 },
        { id: 'P3', arrivalTime: 0, burstTime: 1 },
      ];
      // Quantum = 2:
      // t=0: Queue: P1, P2, P3
      // P1 runs [0, 2], remaining 3 -> re-queued: Queue: P2, P3, P1
      // P2 runs [2, 4], remaining 1 -> re-queued: Queue: P3, P1, P2
      // P3 runs [4, 5], finished at 5! -> Queue: P1, P2
      // P1 runs [5, 7], remaining 1 -> re-queued: Queue: P2, P1
      // P2 runs [7, 8], finished at 8! -> Queue: P1
      // P1 runs [8, 9], finished at 9!
      const res = scheduleRoundRobin(rrTasks, 2);

      const sequence = res.ganttChart.map((g) => `${g.taskId}:${g.start}-${g.end}`);
      assert.deepEqual(sequence, [
        'P1:0-2',
        'P2:2-4',
        'P3:4-5',
        'P1:5-7',
        'P2:7-8',
        'P1:8-9',
      ]);

      const p3 = res.tasks.find((t) => t.id === 'P3');
      assert.equal(p3.completionTime, 5);
      assert.equal(p3.turnaroundTime, 5);
      assert.equal(p3.waitingTime, 4);

      const p2 = res.tasks.find((t) => t.id === 'P2');
      assert.equal(p2.completionTime, 8);
      assert.equal(p2.turnaroundTime, 8);
      assert.equal(p2.waitingTime, 5); // 8 - 3 = 5

      const p1 = res.tasks.find((t) => t.id === 'P1');
      assert.equal(p1.completionTime, 9);
      assert.equal(p1.turnaroundTime, 9);
      assert.equal(p1.waitingTime, 4); // 9 - 5 = 4
    });

    it('enqueues newly arrived tasks before re-enqueuing preempted task', () => {
      const arriveTasks = [
        { id: 'A', arrivalTime: 0, burstTime: 4 },
        { id: 'B', arrivalTime: 2, burstTime: 2 },
      ];
      // Quantum = 2:
      // t=0: A starts [0, 2]. At t=2, B arrives.
      // B must be enqueued BEFORE A is re-enqueued.
      // Ready queue at t=2: [B, A]
      // Next to run is B [2, 4] -> B finishes.
      // Then A runs [4, 6] -> finishes.
      const res = scheduleRoundRobin(arriveTasks, 2);
      const sequence = res.ganttChart.map((g) => g.taskId);
      assert.deepEqual(sequence, ['A', 'B', 'A']);
    });
  });

  describe('Edge Cases, Immutability & Validation', () => {
    it('handles empty input gracefully', () => {
      const resFCFS = scheduleFCFS([]);
      assert.equal(resFCFS.tasks.length, 0);
      assert.equal(resFCFS.metrics.totalTasks, 0);
      assert.equal(resFCFS.metrics.averageWaitingTime, 0);

      const resRR = scheduleRoundRobin([], 3);
      assert.equal(resRR.tasks.length, 0);
      assert.equal(resRR.timeQuantum, 3);
    });

    it('does not mutate original task objects', () => {
      const original = [
        { id: 'X1', arrivalTime: 0, burstTime: 5, priority: 2 },
        { id: 'X2', arrivalTime: 1, burstTime: 2, priority: 1 },
      ];
      const snapshot = JSON.stringify(original);

      scheduleFCFS(original);
      scheduleSJF(original);
      schedulePriority(original);
      scheduleRoundRobin(original, 2);

      assert.equal(JSON.stringify(original), snapshot, 'Original array/objects must not be modified');
    });

    it('preserves task IDs and handles invalid/missing values safely', () => {
      const messyTasks = [
        { id: 'custom-uuid-1', burstTime: -5, arrivalTime: -2, priority: 0 },
        { title: 'Untitled', estimated_minutes: 10 },
      ];
      const normalized = normalizeTasks(messyTasks);

      // Task 1: burst clamped to 1, arrival to 0, priority clamped to 1
      assert.equal(normalized[0].id, 'custom-uuid-1');
      assert.equal(normalized[0].burstTime, 1);
      assert.equal(normalized[0].arrivalTime, 0);
      assert.equal(normalized[0].priority, 1);

      // Task 2: auto-assigned id, burst 10 from estimated_minutes, priority defaults to 3
      assert.equal(normalized[1].burstTime, 10);
      assert.equal(normalized[1].priority, 3);
    });

    it('compareAlgorithms evaluates all 4 algorithms and detects optimal waiting time', () => {
      const comp = compareAlgorithms(sampleTasks, 2);
      assert.equal(comp.results.length, 4);
      assert.equal(comp.comparison.length, 4);
      // For this sample set, SJF is optimal
      assert.equal(comp.bestForWaitingTime, 'SJF');
      assert.equal(comp.minAverageWaitingTime, 4.25);
    });
  });

  describe('Beginner teaching view', () => {
    it('the default learning example gives four different answers', () => {
      const demo = SCHEDULER_PRESETS.find((preset) => preset.id === 'learn-compare');
      assert.ok(demo, 'learning preset must exist');

      const explanation = buildSchedulerExplanation(demo.tasks, demo.defaultQuantum);
      const waits = explanation.comparison.comparison.map((row) => row.averageWaitingTime);
      const orders = explanation.orders.map((entry) => entry.order.join('→'));

      assert.equal(explanation.allSame, false);
      assert.equal(new Set(waits).size, 4, 'all four algorithms must have different average waits');
      assert.equal(new Set(orders).size, 4, 'all four algorithms must have different run orders');
      assert.equal(explanation.comparison.bestForWaitingTime, 'SJF');
    });

    it('explains why identical tasks make every algorithm look the same', () => {
      const sameTasks = [
        { id: 'A', arrivalTime: 0, burstTime: 2, priority: 2 },
        { id: 'B', arrivalTime: 0, burstTime: 2, priority: 2 },
      ];
      const explanation = buildSchedulerExplanation(sameTasks, 2);

      assert.equal(explanation.allSame, true);
      assert.equal(explanation.reason, 'similar');
      assert.equal(explanation.comparison.tiedForWaitingTime, true);
      assert.equal(explanation.comparison.bestForWaitingTime, null);
    });

    it('explains when a large quantum makes Round Robin match FCFS', () => {
      const shortTasks = [
        { id: 'A', arrivalTime: 0, burstTime: 2, priority: 1 },
        { id: 'B', arrivalTime: 1, burstTime: 1, priority: 2 },
      ];
      const explanation = buildSchedulerExplanation(shortTasks, 5);

      assert.equal(explanation.allSame, true);
      assert.equal(explanation.reason, 'quantum');
    });
  });
});
