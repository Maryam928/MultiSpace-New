import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  friendlyTaskError,
  normalizeTaskRow,
  normalizeTaskRows,
  shouldRetryCanceledStatus,
} from '../src/services/tasks.helpers.js';

describe('Tasks Service Helpers & Constraint Handling', () => {
  it('normalizes canceled (1 L) rows to canonical cancelled (2 Ls)', () => {
    const row = normalizeTaskRow({ id: 't1', title: 'JS revision', status: 'canceled' });
    assert.equal(row.status, 'cancelled');

    const rows = normalizeTaskRows([
      { id: 't1', status: 'todo' },
      { id: 't2', status: 'canceled' },
      { id: 't3', status: 'cancelled' },
    ]);
    assert.deepEqual(
      rows.map((r) => r.status),
      ['todo', 'cancelled', 'cancelled'],
    );
  });

  it('retries with 1-L canceled only when status check constraint fails on cancelled', () => {
    assert.equal(
      shouldRetryCanceledStatus(
        { code: '23514', message: 'new row for relation "tasks" violates check constraint "tasks_status_check"' },
        'cancelled',
      ),
      true,
    );
    assert.equal(
      shouldRetryCanceledStatus(
        { code: '23514', message: 'new row for relation "tasks" violates check constraint "tasks_title_check"' },
        'cancelled',
      ),
      false,
    );
    assert.equal(
      shouldRetryCanceledStatus(
        { code: '23514', message: 'violates check constraint "tasks_status_check"' },
        'done',
      ),
      false,
    );
  });

  it('maps each Postgres 23514 check constraint to its real cause without misreporting title length', () => {
    const titleErr = friendlyTaskError({
      code: '23514',
      message: 'new row for relation "tasks" violates check constraint "tasks_title_check"',
    });
    assert.equal(titleErr.message, 'Task title must be between 1 and 200 characters.');

    const statusErr = friendlyTaskError({
      code: '23514',
      message: 'new row for relation "tasks" violates check constraint "tasks_status_check"',
    });
    assert.ok(!statusErr.message.includes('title'), 'Status check error must NOT say title must be 1..200 chars');
    assert.ok(statusErr.message.includes('tasks_status_check'));

    const priorityErr = friendlyTaskError({
      code: '23514',
      message: 'violates check constraint "tasks_priority_check"',
    });
    assert.equal(priorityErr.message, 'Task priority must be between 1 and 5.');
  });
});
