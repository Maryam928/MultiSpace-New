import { useState, useMemo } from 'react';
import {
  HardDrive,
  RotateCcw,
  BarChart2,
  Sliders,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
  ArrowRight,
  TrendingDown,
  Info,
} from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import {
  scheduleDiskFCFS,
  scheduleDiskSSTF,
  compareDiskScheduling,
  parseTrackRequests,
  DISK_PRESETS,
} from '../../../lib/scheduling/diskScheduling';
import { cn } from '../../../utils/cn';

export default function DiskScheduler() {
  const [initialHeadInput, setInitialHeadInput] = useState('53');
  const [requestsInput, setRequestsInput] = useState('98, 183, 37, 122, 14, 124, 65, 67');
  const [activeTab, setActiveTab] = useState('Compare'); // 'Compare' | 'FCFS' | 'SSTF'

  // Parse input
  const initialHead = Math.max(0, Number(initialHeadInput) || 0);
  const requests = useMemo(() => parseTrackRequests(requestsInput, 199), [requestsInput]);

  // Compute algorithms
  const fcfsResult = useMemo(() => scheduleDiskFCFS(requests, initialHead), [requests, initialHead]);
  const sstfResult = useMemo(() => scheduleDiskSSTF(requests, initialHead), [requests, initialHead]);
  const comparison = useMemo(() => compareDiskScheduling(requests, initialHead), [requests, initialHead]);

  const handleSelectPreset = (preset) => {
    setInitialHeadInput(String(preset.initialHead));
    setRequestsInput(preset.requests.join(', '));
  };

  const activeResult = activeTab === 'FCFS' ? fcfsResult : activeTab === 'SSTF' ? sstfResult : sstfResult;

  // Max track for chart axis
  const maxTrack = useMemo(() => {
    const all = [initialHead, ...requests];
    return Math.max(199, ...all);
  }, [initialHead, requests]);

  return (
    <div className="space-y-6">
      {/* Educational Notice Banner */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        <Info className="size-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
        <div>
          <p className="font-bold">Educational Disk Scheduling Simulation</p>
          <p className="mt-0.5 opacity-90 leading-relaxed">
            This module simulates operating system secondary storage I/O request queues and calculates read/write head seek movements (FCFS vs. SSTF) in pure JavaScript. It is strictly an educational simulation and does not access, control, or benchmark physical storage hardware.
          </p>
        </div>
      </div>

      {/* Control & Configuration Panel */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
                <HardDrive className="size-4" />
              </span>
              <h3 className="text-base font-bold text-ink-900 dark:text-white">
                Secondary Storage & I/O Queue Simulation
              </h3>
            </div>
            <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
              Configure track cylinders and initial disk head position to evaluate head seek efficiency.
            </p>
          </div>

          {/* Benchmark Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-ink-500 me-1">Presets:</span>
            {DISK_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p)}
                className="rounded-xl bg-ink-100 px-2.5 py-1 text-xs font-medium text-ink-700 hover:bg-ink-200 dark:bg-ink-850 dark:text-ink-300 dark:hover:bg-ink-800 transition"
              >
                {p.name.split(' (')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-ink-100 dark:border-ink-800">
          <div>
            <label className="block text-xs font-semibold text-ink-700 dark:text-ink-200 mb-1">
              Initial Head Position (Cylinder #)
            </label>
            <input
              type="number"
              min="0"
              max="1000"
              value={initialHeadInput}
              onChange={(e) => setInitialHeadInput(e.target.value)}
              className="h-9 w-full rounded-xl border border-ink-200 bg-white px-3 text-xs font-mono font-semibold text-ink-900 dark:border-ink-700 dark:bg-ink-850 dark:text-white focus:border-brand-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-ink-700 dark:text-ink-200 mb-1">
              Track Cylinder Request Queue (Comma or Space separated)
            </label>
            <input
              type="text"
              value={requestsInput}
              onChange={(e) => setRequestsInput(e.target.value)}
              placeholder="e.g. 98, 183, 37, 122, 14, 124, 65, 67"
              className="h-9 w-full rounded-xl border border-ink-200 bg-white px-3 text-xs font-mono text-ink-900 dark:border-ink-700 dark:bg-ink-850 dark:text-white focus:border-brand-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Algorithm Tabs */}
        <div className="flex items-center gap-1.5 pt-2">
          {['Compare', 'FCFS', 'SSTF'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={cn(
                'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                activeTab === tab
                  ? 'bg-brand-500 text-white shadow-glow'
                  : 'bg-ink-100 text-ink-700 hover:bg-ink-200 dark:bg-ink-850 dark:text-ink-300 dark:hover:bg-ink-800',
              )}
            >
              {tab === 'Compare' ? 'Side-by-Side Comparison' : tab}
            </button>
          ))}
          <span className="ms-auto text-xs font-mono text-ink-400">
            {requests.length} pending cylinder requests
          </span>
        </div>
      </div>

      {/* KPI Comparison Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
          <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
            FCFS Total Movement
          </span>
          <p className="mt-1 text-2xl font-mono font-bold text-ink-800 dark:text-ink-100">
            {comparison.comparison.fcfsMovement}{' '}
            <span className="text-xs font-normal text-ink-400">cylinders</span>
          </p>
          <span className="text-[10px] text-ink-400">
            Avg seek: {fcfsResult.averageSeekDistance} cyl/req
          </span>
        </div>

        <div className="rounded-2xl border border-mint-200 bg-mint-50/40 p-4 shadow-soft dark:border-mint-500/20 dark:bg-mint-500/5">
          <span className="text-[11px] font-medium text-mint-700 dark:text-mint-300">
            SSTF Total Movement
          </span>
          <p className="mt-1 text-2xl font-mono font-bold text-mint-700 dark:text-mint-300">
            {comparison.comparison.sstfMovement}{' '}
            <span className="text-xs font-normal text-ink-400">cylinders</span>
          </p>
          <span className="text-[10px] text-ink-400">
            Avg seek: {sstfResult.averageSeekDistance} cyl/req
          </span>
        </div>

        <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
          <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
            Cylinders Saved
          </span>
          <p className="mt-1 text-2xl font-mono font-bold text-brand-600 dark:text-brand-400">
            {comparison.comparison.movementSaved}{' '}
            <span className="text-xs font-normal text-ink-400">cylinders</span>
          </p>
          <span className="text-[10px] text-ink-400">Head travel reduced</span>
        </div>

        <div className="rounded-2xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900">
          <span className="text-[11px] font-medium text-ink-500 dark:text-ink-400">
            Seek Optimization %
          </span>
          <p className="mt-1 text-2xl font-mono font-bold text-mint-600 dark:text-mint-400">
            {comparison.comparison.reductionPercent}%
          </p>
          <span className="text-[10px] text-ink-400">SSTF vs. FCFS baseline</span>
        </div>
      </div>

      {/* Visual Seek Path Diagram (SVG Trajectory) */}
      <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-ink-900 dark:text-white">
            Disk Head Seek Trajectory Graph
          </h4>
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-ink-600 dark:text-ink-300">
              <span className="size-2.5 rounded-full bg-brand-500" />
              <span>FCFS (Baseline)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-mint-600 dark:text-mint-400">
              <span className="size-2.5 rounded-full bg-mint-500" />
              <span>SSTF (Optimized)</span>
            </span>
          </div>
        </div>

        {/* SVG Diagram */}
        <div className="overflow-x-auto pt-2">
          <div className="min-w-[600px] h-64 relative bg-ink-50/60 dark:bg-ink-950/40 rounded-2xl p-4 border border-ink-100 dark:border-ink-800">
            {/* Horizontal Cylinder Track Axis */}
            <div className="relative w-full border-b border-ink-300 dark:border-ink-700 pb-1 mb-2 text-[10px] font-mono text-ink-400 flex justify-between">
              <span>0 (Inner Cylinder)</span>
              <span>{Math.round(maxTrack / 2)}</span>
              <span>{maxTrack} (Outer Cylinder)</span>
            </div>

            <svg className="w-full h-48 overflow-visible">
              {/* Vertical grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => (
                <line
                  key={i}
                  x1={`${pct * 100}%`}
                  y1="0"
                  x2={`${pct * 100}%`}
                  y2="100%"
                  stroke="currentColor"
                  className="text-ink-200 dark:text-ink-800"
                  strokeDasharray="4 4"
                />
              ))}

              {/* FCFS Path (dashed purple/brand) */}
              {(activeTab === 'Compare' || activeTab === 'FCFS') && (
                <polyline
                  fill="none"
                  stroke="#8b5cf6"
                  strokeWidth="2.5"
                  strokeDasharray={activeTab === 'Compare' ? '4 4' : 'none'}
                  opacity={activeTab === 'Compare' ? 0.6 : 1}
                  points={fcfsResult.sequence
                    .map((cyl, idx) => {
                      const x = (cyl / maxTrack) * 100;
                      const y = (idx / (fcfsResult.sequence.length - 1 || 1)) * 170 + 10;
                      return `${x}%,${y}`;
                    })
                    .join(' ')}
                />
              )}

              {/* SSTF Path (solid mint green) */}
              {(activeTab === 'Compare' || activeTab === 'SSTF') && (
                <polyline
                  fill="none"
                  stroke="#22ad80"
                  strokeWidth="3"
                  points={sstfResult.sequence
                    .map((cyl, idx) => {
                      const x = (cyl / maxTrack) * 100;
                      const y = (idx / (sstfResult.sequence.length - 1 || 1)) * 170 + 10;
                      return `${x}%,${y}`;
                    })
                    .join(' ')}
                />
              )}

              {/* Nodes for SSTF */}
              {(activeTab === 'Compare' || activeTab === 'SSTF') &&
                sstfResult.sequence.map((cyl, idx) => {
                  const x = `${(cyl / maxTrack) * 100}%`;
                  const y = (idx / (sstfResult.sequence.length - 1 || 1)) * 170 + 10;
                  return (
                    <g key={`sstf-node-${idx}`}>
                      <circle cx={x} cy={y} r="4.5" fill="#22ad80" className="shadow-sm" />
                      <text
                        x={x}
                        y={y - 7}
                        textAnchor="middle"
                        fontSize="9"
                        fill="currentColor"
                        className="font-mono font-bold text-ink-700 dark:text-ink-200"
                      >
                        {cyl}
                      </text>
                    </g>
                  );
                })}
            </svg>
          </div>
        </div>
      </div>

      {/* Seek Step-by-Step Traversal Table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* FCFS Sequence Table */}
        <div className="rounded-3xl border border-ink-200/80 bg-white p-4 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-3">
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-bold text-ink-900 dark:text-white flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-brand-500" />
              <span>FCFS Service Order ({fcfsResult.totalHeadMovement} cyl)</span>
            </h5>
            <span className="text-[11px] font-mono text-ink-400">Order: [53 → ...]</span>
          </div>

          <div className="overflow-x-auto max-h-56">
            <table className="w-full text-xs font-mono text-start">
              <thead className="border-b border-ink-100 bg-ink-50 text-[10px] text-ink-500 dark:border-ink-800 dark:bg-ink-850">
                <tr>
                  <th className="px-2.5 py-1.5 text-start">Step</th>
                  <th className="px-2.5 py-1.5 text-center">Movement</th>
                  <th className="px-2.5 py-1.5 text-end">Distance</th>
                  <th className="px-2.5 py-1.5 text-end">Cumulative</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
                {fcfsResult.steps.map((s) => (
                  <tr key={s.step} className="hover:bg-brand-50/20 dark:hover:bg-brand-500/5">
                    <td className="px-2.5 py-1.5 text-start text-ink-500">#{s.step}</td>
                    <td className="px-2.5 py-1.5 text-center text-ink-800 dark:text-ink-200">
                      {s.from} → <span className="font-bold">{s.to}</span>
                    </td>
                    <td className="px-2.5 py-1.5 text-end text-brand-600 dark:text-brand-400 font-bold">
                      {s.distance}
                    </td>
                    <td className="px-2.5 py-1.5 text-end text-ink-500">
                      {s.cumulativeMovement}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* SSTF Sequence Table */}
        <div className="rounded-3xl border border-mint-200/80 bg-white p-4 shadow-soft dark:border-mint-500/30 dark:bg-ink-900 space-y-3">
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-bold text-mint-800 dark:text-mint-300 flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-mint-500" />
              <span>SSTF Service Order ({sstfResult.totalHeadMovement} cyl)</span>
            </h5>
            <span className="text-[11px] font-mono text-ink-400">Order: [53 → ...]</span>
          </div>

          <div className="overflow-x-auto max-h-56">
            <table className="w-full text-xs font-mono text-start">
              <thead className="border-b border-mint-100 bg-mint-50/50 text-[10px] text-mint-700 dark:border-mint-900/40 dark:bg-mint-500/10 dark:text-mint-300">
                <tr>
                  <th className="px-2.5 py-1.5 text-start">Step</th>
                  <th className="px-2.5 py-1.5 text-center">Movement</th>
                  <th className="px-2.5 py-1.5 text-end">Distance</th>
                  <th className="px-2.5 py-1.5 text-end">Cumulative</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100 dark:divide-ink-800">
                {sstfResult.steps.map((s) => (
                  <tr key={s.step} className="hover:bg-mint-50/30 dark:hover:bg-mint-500/5">
                    <td className="px-2.5 py-1.5 text-start text-ink-500">#{s.step}</td>
                    <td className="px-2.5 py-1.5 text-center text-ink-800 dark:text-ink-200">
                      {s.from} → <span className="font-bold text-mint-700 dark:text-mint-300">{s.to}</span>
                    </td>
                    <td className="px-2.5 py-1.5 text-end text-mint-600 dark:text-mint-400 font-bold">
                      {s.distance}
                    </td>
                    <td className="px-2.5 py-1.5 text-end text-ink-500">
                      {s.cumulativeMovement}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Educational Concept Guide */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-2">
          <h5 className="font-bold text-sm text-ink-900 dark:text-white flex items-center gap-2">
            <Lightbulb className="size-4 text-brand-500" />
            <span>FCFS (First-Come, First-Served)</span>
          </h5>
          <p className="text-xs text-ink-600 dark:text-ink-300 leading-relaxed">
            Requests are addressed sequentially without reordering. While fair and immune to starvation, it causes frequent large swings across disk cylinders, resulting in high seek latency.
          </p>
        </div>

        <div className="rounded-3xl border border-ink-200/80 bg-white p-5 shadow-soft dark:border-ink-800 dark:bg-ink-900 space-y-2">
          <h5 className="font-bold text-sm text-ink-900 dark:text-white flex items-center gap-2">
            <TrendingDown className="size-4 text-mint-500" />
            <span>SSTF (Shortest Seek Time First)</span>
          </h5>
          <p className="text-xs text-ink-600 dark:text-ink-300 leading-relaxed">
            Greedily dispatches the request closest to the current head position. It dramatically slashes total seek distance, but distant tracks can experience starvation if requests cluster nearby.
          </p>
        </div>
      </div>
    </div>
  );
}
