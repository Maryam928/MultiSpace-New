import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  scheduleDiskFCFS,
  scheduleDiskSSTF,
  compareDiskScheduling,
  parseTrackRequests,
} from '../src/lib/scheduling/diskScheduling.js';

describe('Educational I/O Disk Scheduling Engine', () => {
  // Classic Silberschatz textbook benchmark
  const textbookRequests = [98, 183, 37, 122, 14, 124, 65, 67];
  const initialHead = 53;

  describe('FCFS Disk Scheduling', () => {
    it('calculates exact textbook sequence and total head movement (640 cylinders)', () => {
      const res = scheduleDiskFCFS(textbookRequests, initialHead);

      assert.equal(res.algorithm, 'FCFS');
      assert.equal(res.totalHeadMovement, 640);
      assert.equal(res.averageSeekDistance, 80); // 640 / 8 = 80
      assert.deepEqual(res.sequence, [53, 98, 183, 37, 122, 14, 124, 65, 67]);
      assert.equal(res.steps.length, 8);

      // Verify individual steps
      assert.equal(res.steps[0].from, 53);
      assert.equal(res.steps[0].to, 98);
      assert.equal(res.steps[0].distance, 45);

      assert.equal(res.steps[1].from, 98);
      assert.equal(res.steps[1].to, 183);
      assert.equal(res.steps[1].distance, 85);
    });

    it('handles empty input and single track request', () => {
      const emptyRes = scheduleDiskFCFS([], 50);
      assert.equal(emptyRes.totalHeadMovement, 0);
      assert.deepEqual(emptyRes.sequence, [50]);

      const singleRes = scheduleDiskFCFS([75], 50);
      assert.equal(singleRes.totalHeadMovement, 25);
      assert.deepEqual(singleRes.sequence, [50, 75]);
    });
  });

  describe('SSTF Disk Scheduling', () => {
    it('calculates greedy shortest seek sequence and total movement (236 cylinders)', () => {
      const res = scheduleDiskSSTF(textbookRequests, initialHead);

      assert.equal(res.algorithm, 'SSTF');
      assert.equal(res.totalHeadMovement, 236);
      assert.equal(res.averageSeekDistance, 29.5); // 236 / 8 = 29.5
      assert.deepEqual(res.sequence, [53, 65, 67, 37, 14, 98, 122, 124, 183]);
    });

    it('tie-breaks on smaller track cylinder when distances are equal', () => {
      // Head at 50, requests at 40 and 60 (both distance 10).
      // Smaller cylinder 40 should be serviced first.
      const tieRequests = [60, 40];
      const res = scheduleDiskSSTF(tieRequests, 50);

      assert.deepEqual(res.sequence, [50, 40, 60]);
      assert.equal(res.totalHeadMovement, 30); // 50->40 (10) + 40->60 (20) = 30
    });
  });

  describe('Comparison & Parsing Utility', () => {
    it('compares FCFS vs SSTF and measures head movement reduction', () => {
      const comp = compareDiskScheduling(textbookRequests, initialHead);

      assert.equal(comp.comparison.fcfsMovement, 640);
      assert.equal(comp.comparison.sstfMovement, 236);
      assert.equal(comp.comparison.movementSaved, 404);
      assert.equal(comp.comparison.reductionPercent, 63.13);
      assert.equal(comp.comparison.moreEfficient, 'SSTF');
    });

    it('parses comma, space, and mixed string inputs correctly', () => {
      const parsed = parseTrackRequests('98, 183, 37 122,  14,124 65 67');
      assert.deepEqual(parsed, textbookRequests);

      // Filters negative or NaN values
      const dirty = parseTrackRequests('50, invalid, -10, 80, 250', 200);
      assert.deepEqual(dirty, [50, 80]);
    });
  });
});
