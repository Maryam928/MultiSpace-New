/**
 * MultiSpace · Educational I/O Disk Scheduling Simulation Engine
 * -------------------------------------------------------------
 * Pure JavaScript implementation of classic secondary storage / disk head scheduling:
 *  1. FCFS (First-Come, First-Served) Disk Scheduling
 *  2. SSTF (Shortest Seek Time First) Disk Scheduling
 *
 * IMPORTANT NOTE:
 *  This is an educational simulation of OS disk head algorithms.
 *  It does NOT perform direct physical hardware control or low-level drive operations.
 */

/**
 * Parses and sanitizes a string or array of track requests.
 * @param {string|number[]} input
 * @param {number} [maxCylinder=199]
 * @returns {number[]}
 */
export function parseTrackRequests(input, maxCylinder = 199) {
  if (Array.isArray(input)) {
    return input
      .map((n) => Math.round(Number(n)))
      .filter((n) => !isNaN(n) && n >= 0 && (maxCylinder ? n <= maxCylinder : true));
  }

  if (typeof input !== 'string') return [];

  return input
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Math.round(Number(s)))
    .filter((n) => !isNaN(n) && n >= 0 && (maxCylinder ? n <= maxCylinder : true));
}

/**
 * 1. FCFS (First-Come, First-Served) Disk Scheduling
 *
 * Service requests strictly in the order they arrive in the I/O request queue.
 *
 * @param {number[]} requests
 * @param {number} initialHead
 * @returns {Object}
 */
export function scheduleDiskFCFS(requests, initialHead = 53) {
  const reqs = Array.isArray(requests) ? [...requests] : [];
  const head = Math.max(0, Math.round(Number(initialHead) || 0));

  if (reqs.length === 0) {
    return emptyDiskResult('FCFS', 'First-Come, First-Served', head);
  }

  let currentHead = head;
  let totalHeadMovement = 0;
  const steps = [];
  const sequence = [head];

  reqs.forEach((track, index) => {
    const distance = Math.abs(track - currentHead);
    totalHeadMovement += distance;
    steps.push({
      step: index + 1,
      from: currentHead,
      to: track,
      distance,
      cumulativeMovement: totalHeadMovement,
    });
    sequence.push(track);
    currentHead = track;
  });

  const averageSeekDistance = Number((totalHeadMovement / reqs.length).toFixed(2));

  return {
    algorithm: 'FCFS',
    algorithmName: 'First-Come, First-Served Disk Scheduling',
    initialHead: head,
    requests: reqs,
    sequence,
    steps,
    totalHeadMovement,
    averageSeekDistance,
    assumptions: [
      'Single read/write head moving across concentric disk cylinders.',
      'Requests are served in strict FIFO order without reordering.',
      'Seek time is assumed proportional to cylinder distance traversed.',
    ],
    tradeoffs: {
      pros: ['Completely fair: zero starvation for any track request.', 'No computational overhead to reorder requests.'],
      cons: ['Suffers from wild head swings across distant tracks.', 'High total seek time and poor I/O throughput.'],
    },
  };
}

/**
 * 2. SSTF (Shortest Seek Time First) Disk Scheduling
 *
 * Greedily selects the pending request with the minimum seek distance from the current head position.
 * Tie-breaking rule: if two requests are equidistant, the one with the smaller track number is chosen.
 *
 * @param {number[]} requests
 * @param {number} initialHead
 * @returns {Object}
 */
export function scheduleDiskSSTF(requests, initialHead = 53) {
  const reqs = Array.isArray(requests) ? [...requests] : [];
  const head = Math.max(0, Math.round(Number(initialHead) || 0));

  if (reqs.length === 0) {
    return emptyDiskResult('SSTF', 'Shortest Seek Time First', head);
  }

  let unvisited = reqs.map((track, originalIndex) => ({ track, originalIndex }));
  let currentHead = head;
  let totalHeadMovement = 0;
  const steps = [];
  const sequence = [head];
  let stepCount = 0;

  while (unvisited.length > 0) {
    stepCount++;
    // Find request with minimal distance from currentHead
    let bestIndex = 0;
    let minDistance = Math.abs(unvisited[0].track - currentHead);

    for (let i = 1; i < unvisited.length; i++) {
      const dist = Math.abs(unvisited[i].track - currentHead);
      if (dist < minDistance) {
        minDistance = dist;
        bestIndex = i;
      } else if (dist === minDistance) {
        // Tie-breaker: smaller track cylinder, then earlier arrival index
        if (unvisited[i].track < unvisited[bestIndex].track) {
          bestIndex = i;
        } else if (
          unvisited[i].track === unvisited[bestIndex].track &&
          unvisited[i].originalIndex < unvisited[bestIndex].originalIndex
        ) {
          bestIndex = i;
        }
      }
    }

    const chosen = unvisited[bestIndex];
    totalHeadMovement += minDistance;

    steps.push({
      step: stepCount,
      from: currentHead,
      to: chosen.track,
      distance: minDistance,
      cumulativeMovement: totalHeadMovement,
    });

    sequence.push(chosen.track);
    currentHead = chosen.track;
    unvisited.splice(bestIndex, 1);
  }

  const averageSeekDistance = Number((totalHeadMovement / reqs.length).toFixed(2));

  return {
    algorithm: 'SSTF',
    algorithmName: 'Shortest Seek Time First Disk Scheduling',
    initialHead: head,
    requests: reqs,
    sequence,
    steps,
    totalHeadMovement,
    averageSeekDistance,
    assumptions: [
      'Greedy choice: head moves to the nearest pending cylinder request.',
      'Equidistant tie-breaker: picks the lower cylinder track number.',
      'Rotational latency and transfer time are not modeled in seek distance.',
    ],
    tradeoffs: {
      pros: ['Substantially minimizes total head travel distance.', 'Improves aggregate I/O throughput.'],
      cons: [
        'Starvation danger: requests at far edges may wait indefinitely if local requests keep arriving.',
        'Greedy algorithm does not guarantee the global mathematical minimum in all scenarios.',
      ],
    },
  };
}

/**
 * Compares FCFS and SSTF disk scheduling algorithms on the same request set.
 *
 * @param {number[]} requests
 * @param {number} [initialHead=53]
 * @returns {Object}
 */
export function compareDiskScheduling(requests, initialHead = 53) {
  const fcfs = scheduleDiskFCFS(requests, initialHead);
  const sstf = scheduleDiskSSTF(requests, initialHead);

  const difference = fcfs.totalHeadMovement - sstf.totalHeadMovement;
  const reductionPercent =
    fcfs.totalHeadMovement > 0
      ? Number(((difference / fcfs.totalHeadMovement) * 100).toFixed(2))
      : 0;

  return {
    fcfs,
    sstf,
    initialHead,
    requests: fcfs.requests,
    comparison: {
      fcfsMovement: fcfs.totalHeadMovement,
      sstfMovement: sstf.totalHeadMovement,
      movementSaved: Math.max(0, difference),
      reductionPercent: Math.max(0, reductionPercent),
      moreEfficient: sstf.totalHeadMovement <= fcfs.totalHeadMovement ? 'SSTF' : 'FCFS',
    },
  };
}

/**
 * Standard benchmark presets for educational demonstration.
 */
export const DISK_PRESETS = [
  {
    id: 'silberschatz-classic',
    name: 'Textbook Benchmark (Silberschatz)',
    description: 'Classic OS exam case: requests [98, 183, 37, 122, 14, 124, 65, 67] starting at cylinder 53.',
    initialHead: 53,
    requests: [98, 183, 37, 122, 14, 124, 65, 67],
    maxCylinder: 199,
  },
  {
    id: 'clustered-locality',
    name: 'Spatial Locality Cluster',
    description: 'Requests heavily clustered around inner and outer tracks to showcase SSTF grouping efficiency.',
    initialHead: 100,
    requests: [95, 105, 90, 110, 15, 20, 180, 185],
    maxCylinder: 199,
  },
  {
    id: 'alternating-extremes',
    name: 'Alternating Extremes (Worst-case FCFS)',
    description: 'Requests bouncing across opposite ends of the platter.',
    initialHead: 50,
    requests: [10, 190, 15, 185, 20, 180],
    maxCylinder: 199,
  },
];

function emptyDiskResult(algorithm, algorithmName, initialHead) {
  return {
    algorithm,
    algorithmName,
    initialHead,
    requests: [],
    sequence: [initialHead],
    steps: [],
    totalHeadMovement: 0,
    averageSeekDistance: 0,
    assumptions: ['No disk requests provided.'],
    tradeoffs: { pros: [], cons: [] },
  };
}
