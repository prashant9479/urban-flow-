import React from 'react';
import {
  CheckCircle2,
  Download,
  FileJson,
  PlayCircle,
} from 'lucide-react';
import { benchmarkToCsv } from '../engine/benchmark';
import { computeRealWorldImpact } from '../engine/realWorldStats';
import { SCENARIO_LIST } from '../engine/scenarios';
import type {
  BenchmarkResult,
  ScenarioId,
  TimelinePoint,
} from '../engine/types';

interface BenchmarkViewProps {
  scenarioId: ScenarioId;
  demandMultiplier: number;
  result: BenchmarkResult;
  onSelectScenario: (id: ScenarioId) => void;
  onChangeDemandMultiplier: (val: number) => void;
  onRunBenchmark: () => void;
}

interface TrendChartProps {
  title: string;
  unit: string;
  fixedData: TimelinePoint[];
  adaptiveData: TimelinePoint[];
  accessor: (p: TimelinePoint) => number;
}

const TrendChart: React.FC<TrendChartProps> = ({
  title,
  unit,
  fixedData,
  adaptiveData,
  accessor,
}) => {
  const width = 520;
  const height = 185;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = [
    ...fixedData.map(accessor),
    ...adaptiveData.map(accessor),
    0.1,
  ];
  const maxVal = Math.max(...allVals) * 1.12;
  const maxTime = Math.max(
    180,
    fixedData[fixedData.length - 1]?.time ?? 180,
    adaptiveData[adaptiveData.length - 1]?.time ?? 180
  );

  const toPath = (pts: TimelinePoint[]) => {
    if (pts.length === 0) return '';
    return pts
      .map((p, idx) => {
        const x = padL + (p.time / maxTime) * plotW;
        const y = padT + plotH - (accessor(p) / maxVal) * plotH;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const yTicks = [0, 0.5, 1].map((f) => ({
    val: (maxVal * f).toFixed(maxVal >= 10 ? 0 : 2),
    y: padT + plotH - f * plotH,
  }));

  const xTicks = [0, 60, 120, 180];

  return (
    <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-4">
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#1C1B18]">
          {title}
        </h4>
        <div className="flex items-center gap-3 text-[11px] text-[#615D54]">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-[#615D54]" />
            Standard Timers ({unit})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#2D5A4C]" />
            UrbanFlow Smart ({unit})
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={title}
      >
        {yTicks.map((t, i) => (
          <g key={i}>
            <line
              x1={padL}
              y1={t.y}
              x2={padL + plotW}
              y2={t.y}
              stroke="#E4DDD0"
              strokeWidth="1"
            />
            <text
              x={padL - 6}
              y={t.y + 3}
              textAnchor="end"
              className="fill-[#615D54] font-mono text-[10px]"
            >
              {t.val}
            </text>
          </g>
        ))}

        {xTicks.map((sec) => {
          const x = padL + (sec / maxTime) * plotW;
          return (
            <text
              key={sec}
              x={x}
              y={height - 6}
              textAnchor="middle"
              className="fill-[#615D54] font-mono text-[10px]"
            >
              {sec}s
            </text>
          );
        })}

        <path
          d={toPath(fixedData)}
          fill="none"
          stroke="#615D54"
          strokeWidth="1.8"
          strokeDasharray="4 3"
        />
        <path
          d={toPath(adaptiveData)}
          fill="none"
          stroke="#2D5A4C"
          strokeWidth="2.4"
        />
      </svg>
    </div>
  );
};

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const BenchmarkView: React.FC<BenchmarkViewProps> = ({
  scenarioId,
  demandMultiplier,
  result,
  onSelectScenario,
  onChangeDemandMultiplier,
  onRunBenchmark,
}) => {
  const { fixed, adaptive, deltas, scenario } = result;
  const realWorld = computeRealWorldImpact(
    adaptive.throughputPerMin,
    adaptive.avgQueuePerApproach,
    result
  );

  const rows = [
    {
      metric: 'Average Trip Time',
      fixed: `${fixed.avgJourneyTime.toFixed(1)} s`,
      adaptive: `${adaptive.avgJourneyTime.toFixed(1)} s`,
      delta: `${deltas.journeyTimePct > 0 ? '+' : ''}${deltas.journeyTimePct.toFixed(1)}%`,
      good: deltas.journeyTimePct < 0,
    },
    {
      metric: 'Average Waiting Cars per Road',
      fixed: `${fixed.avgQueuePerApproach.toFixed(2)} cars`,
      adaptive: `${adaptive.avgQueuePerApproach.toFixed(2)} cars`,
      delta: `${deltas.avgQueuePct > 0 ? '+' : ''}${deltas.avgQueuePct.toFixed(1)}%`,
      good: deltas.avgQueuePct < 0,
    },
    {
      metric: 'Longest Line of Cars',
      fixed: `${fixed.peakQueuePerApproach} cars`,
      adaptive: `${adaptive.peakQueuePerApproach} cars`,
      delta: `${deltas.peakQueuePct > 0 ? '+' : ''}${deltas.peakQueuePct.toFixed(1)}%`,
      good: deltas.peakQueuePct <= 0,
    },
    {
      metric: 'Cars Finishing per Minute',
      fixed: `${fixed.throughputPerMin.toFixed(1)} cars/min`,
      adaptive: `${adaptive.throughputPerMin.toFixed(1)} cars/min`,
      delta: `${deltas.throughputPct > 0 ? '+' : ''}${deltas.throughputPct.toFixed(1)}%`,
      good: deltas.throughputPct > 0,
    },
    {
      metric: 'Total Trips Finished (3 min)',
      fixed: `${fixed.completedVehicles}`,
      adaptive: `${adaptive.completedVehicles}`,
      delta: `${
        fixed.completedVehicles > 0
          ? `${
              adaptive.completedVehicles >= fixed.completedVehicles ? '+' : ''
            }${(
              ((adaptive.completedVehicles - fixed.completedVehicles) /
                fixed.completedVehicles) *
              100
            ).toFixed(1)}`
          : '0.0'
      }%`,
      good: adaptive.completedVehicles >= fixed.completedVehicles,
    },
    {
      metric: 'Ambulance Trip Time',
      fixed:
        fixed.evTravelTime !== null ? `${fixed.evTravelTime.toFixed(1)} s` : 'N/A',
      adaptive:
        adaptive.evTravelTime !== null
          ? `${adaptive.evTravelTime.toFixed(1)} s`
          : 'N/A',
      delta:
        deltas.evTravelTimePct !== null
          ? `${deltas.evTravelTimePct.toFixed(1)}% (${deltas.evSecondsSaved?.toFixed(1)}s faster)`
          : 'No ambulance in scenario',
      good: (deltas.evTravelTimePct ?? 0) < 0,
    },
    {
      metric: 'Longest Wait at Any Signal',
      fixed: `${fixed.maxObservedWaitTime.toFixed(1)} s`,
      adaptive: `${adaptive.maxObservedWaitTime.toFixed(1)} s`,
      delta: `${fixed.maxObservedWaitTime > 0 ? (((adaptive.maxObservedWaitTime - fixed.maxObservedWaitTime) / fixed.maxObservedWaitTime) * 100).toFixed(1) : '0.0'}%`,
      good: adaptive.maxObservedWaitTime <= fixed.maxObservedWaitTime,
    },
    {
      metric: 'Gridlock Entry Rejections',
      fixed: `${fixed.droppedSpawns}`,
      adaptive: `${adaptive.droppedSpawns}`,
      delta:
        fixed.droppedSpawns > 0
          ? `${(((adaptive.droppedSpawns - fixed.droppedSpawns) / fixed.droppedSpawns) * 100).toFixed(1)}%`
          : adaptive.droppedSpawns === 0
            ? '0'
            : `+${adaptive.droppedSpawns}`,
      good: adaptive.droppedSpawns <= fixed.droppedSpawns,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Benchmark Controls Header */}
      <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-[#2D5A4C] font-semibold">
            3-Seed Average • {fixed.warmupSeconds}s Warmup + {fixed.durationSeconds}s Test (Seeds {result.seeds.join(', ')})
          </span>
          <h2 className="font-serif text-3xl text-[#1C1B18] mt-0.5">
            {scenario.name}
          </h2>
          <p className="text-xs text-[#615D54] mt-1 max-w-2xl">
            Warms up traffic for 30s, then sends identical demand across 3 independent random seeds through{' '}
            <strong className="text-[#1C1B18]">Standard 30s Timers</strong> and{' '}
            <strong className="text-[#1C1B18]">UrbanFlow Smart Signals</strong>{' '}
            for 3 minutes. Click <strong>Run New 3-Seed Trial</strong> to test a fresh seed batch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={scenarioId}
            onChange={(e) => onSelectScenario(e.target.value as ScenarioId)}
            aria-label="Test Scenario"
            className="bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg px-3 py-2 text-xs font-medium text-[#1C1B18] cursor-pointer"
          >
            {SCENARIO_LIST.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2 bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg px-3 py-1.5 text-xs">
            <span className="text-[#615D54]">Traffic:</span>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={demandMultiplier}
              onChange={(e) =>
                onChangeDemandMultiplier(parseFloat(e.target.value))
              }
              aria-label="Traffic Volume Multiplier"
              className="w-20 editorial-range"
            />
            <span className="font-mono tabular-nums font-semibold">
              {demandMultiplier.toFixed(1)}x
            </span>
          </div>

          <button
            type="button"
            onClick={onRunBenchmark}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C84B31] text-[#FFFFFF] text-xs font-semibold hover:bg-[#B23F27] transition-colors cursor-pointer"
          >
            <PlayCircle className="w-4 h-4" />
            <span>Run New 3-Seed Trial</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(
                `urbanflow-${scenario.id}-${scenario.seed}.csv`,
                benchmarkToCsv(result),
                'text/csv'
              )
            }
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4DDD0] bg-[#FFFFFF] text-[#1C1B18] text-xs font-medium hover:bg-[#F6F3EC] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(
                `urbanflow-${scenario.id}-${scenario.seed}.json`,
                JSON.stringify(result, null, 2),
                'application/json'
              )
            }
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4DDD0] bg-[#FFFFFF] text-[#1C1B18] text-xs font-medium hover:bg-[#F6F3EC] transition-colors cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {/* Expected Result Banner */}
      <div className="bg-[#2D5A4C]/8 border border-[#2D5A4C]/25 rounded-xl px-4 py-3 flex items-start gap-3">
        <CheckCircle2 className="w-4 h-4 text-[#2D5A4C] mt-0.5 shrink-0" />
        <div className="text-xs text-[#1C1B18]">
          <span className="font-semibold text-[#2D5A4C]">Goal:</span>{' '}
          {scenario.expectedOutcome}
        </div>
      </div>

      {/* Real-World City & Climate Impact Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#615D54] font-semibold">
            Idle Fuel Saved
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-[#2D5A4C] mt-1">
            {realWorld.benchmarkFuelSavedLitersPerHr.toFixed(1)} L/hr
          </div>
          <div className="text-[11px] text-[#615D54] mt-0.5">
            {realWorld.benchmarkFuelSavedLiters3Min.toFixed(2)} L saved in 3-min test
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#615D54] font-semibold">
            CO₂ Emissions Avoided
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-[#2D5A4C] mt-1">
            {realWorld.benchmarkCo2SavedKgPerHr.toFixed(1)} kg/hr
          </div>
          <div className="text-[11px] text-[#615D54] mt-0.5">
            {realWorld.benchmarkCo2SavedKg3Min.toFixed(2)} kg avoided in 3-min test
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#615D54] font-semibold">
            Extra Commuters Served
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-[#1C1B18] mt-1">
            {realWorld.benchmarkExtraCommuters3Min >= 0 ? '+' : ''}
            {realWorld.benchmarkExtraCommuters3Min} people
          </div>
          <div className="text-[11px] text-[#615D54] mt-0.5">
            At 1.4 riders/car avg occupancy
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#615D54] font-semibold">
            Emergency Time Saved
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-[#C84B31] mt-1">
            {deltas.evSecondsSaved !== null
              ? `${deltas.evSecondsSaved.toFixed(1)}s`
              : '—'}
          </div>
          <div className="text-[11px] text-[#615D54] mt-0.5">
            {deltas.evSecondsSaved !== null
              ? `${adaptive.evIntersectionsPreempted} lights preempted`
              : 'Run Emergency scenario to measure'}
          </div>
        </div>
      </div>

      {/* Side-by-Side Comparison Table */}
      <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E4DDD0] bg-[#F6F3EC]/60 text-[11px] uppercase tracking-wider text-[#615D54]">
              <th className="py-3 px-4 font-semibold">What We Measured</th>
              <th className="py-3 px-4 font-semibold">Standard 30s Timers</th>
              <th className="py-3 px-4 font-semibold">UrbanFlow Smart</th>
              <th className="py-3 px-4 font-semibold">Difference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4DDD0] text-xs">
            {rows.map((r) => (
              <tr key={r.metric} className="hover:bg-[#F6F3EC]/40">
                <td className="py-3 px-4 font-medium text-[#1C1B18]">
                  {r.metric}
                </td>
                <td className="py-3 px-4 font-mono tabular-nums text-[#615D54]">
                  {r.fixed}
                </td>
                <td className="py-3 px-4 font-mono tabular-nums font-semibold text-[#1C1B18]">
                  {r.adaptive}
                </td>
                <td className="py-3 px-4 font-mono tabular-nums font-semibold">
                  <span
                    className={`inline-block px-2 py-0.5 rounded ${
                      r.good
                        ? 'bg-[#2D5A4C]/12 text-[#2D5A4C]'
                        : 'bg-[#F6F3EC] text-[#615D54]'
                    }`}
                  >
                    {r.delta}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Trend Sparkline Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TrendChart
          title="Waiting Cars Over Time"
          unit="cars/road"
          fixedData={fixed.timeline}
          adaptiveData={adaptive.timeline}
          accessor={(p) => p.avgQueue}
        />
        <TrendChart
          title="Cars Finishing per Minute Over Time"
          unit="cars/min"
          fixedData={fixed.timeline}
          adaptiveData={adaptive.timeline}
          accessor={(p) => p.throughput}
        />
      </div>
    </div>
  );
};
