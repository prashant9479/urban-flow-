import { SCENARIOS } from './scenarios';
import { UrbanFlowEngine } from './simulation';
import type {
  BenchmarkResult,
  ControlMode,
  ScenarioId,
  SingleRunSummary,
} from './types';

function runSingleBenchmark(
  mode: ControlMode,
  scenarioId: ScenarioId,
  durationSeconds: number,
  demandMultiplier: number,
  seedOverride?: number,
  warmupSeconds = 30
): SingleRunSummary {
  const scenario = SCENARIOS[scenarioId];
  const seed = seedOverride ?? scenario.seed;
  const engine = new UrbanFlowEngine({
    mode,
    scenarioId,
    seed,
    demandMultiplier,
    warmupSeconds,
  });

  if (warmupSeconds > 0) {
    engine.stepSeconds(warmupSeconds);
    engine.resetMetricsWindow();
  }

  engine.stepSeconds(durationSeconds);
  const snap = engine.getTelemetrySnapshot();

  // If an Emergency Vehicle is still in transit at the end of the window,
  // continue stepping (up to +120s) solely to measure its clearance time
  // while preserving all network KPIs from the measurement window.
  let resolvedEvTime = snap.avgEvTravelTime ?? snap.lastEvTravelTime;
  let resolvedEvPreempted = snap.evIntersectionsPreempted;
  if (resolvedEvTime === null && snap.activeEvCount > 0) {
    for (let extra = 0; extra < 1200; extra++) {
      engine.step();
      const post = engine.getTelemetrySnapshot();
      if (post.avgEvTravelTime !== null || post.lastEvTravelTime !== null) {
        resolvedEvTime = post.avgEvTravelTime ?? post.lastEvTravelTime;
        resolvedEvPreempted = post.evIntersectionsPreempted;
        break;
      }
    }
  }

  return {
    mode,
    scenarioId,
    seed,
    durationSeconds,
    warmupSeconds,
    completedVehicles: snap.completedVehicleCount,
    activeAtEnd: snap.activeVehicleCount,
    droppedSpawns: snap.droppedSpawns,
    avgJourneyTime: snap.avgJourneyTime,
    avgQueuePerApproach: snap.avgQueuePerApproach,
    peakQueuePerApproach: snap.peakQueuePerApproach,
    throughputPerMin: snap.throughputPerMin,
    evTravelTime: resolvedEvTime,
    evIntersectionsPreempted: resolvedEvPreempted,
    totalReroutes: snap.totalReroutes,
    maxObservedWaitTime: snap.maxObservedWaitTime,
    timeline: snap.timeline,
  };
}

function averageSummaries(runs: SingleRunSummary[]): SingleRunSummary {
  const n = runs.length;
  const base = runs[0];
  const avg = (sel: (r: SingleRunSummary) => number) =>
    runs.reduce((acc, r) => acc + sel(r), 0) / n;

  const evRuns = runs.filter((r) => r.evTravelTime !== null);
  const avgEv =
    evRuns.length > 0
      ? Number(
          (
            evRuns.reduce((acc, r) => acc + (r.evTravelTime ?? 0), 0) /
            evRuns.length
          ).toFixed(1)
        )
      : null;

  return {
    ...base,
    completedVehicles: Math.round(avg((r) => r.completedVehicles)),
    activeAtEnd: Math.round(avg((r) => r.activeAtEnd)),
    droppedSpawns: Math.round(avg((r) => r.droppedSpawns)),
    avgJourneyTime: Number(avg((r) => r.avgJourneyTime).toFixed(1)),
    avgQueuePerApproach: Number(avg((r) => r.avgQueuePerApproach).toFixed(2)),
    peakQueuePerApproach: Math.round(avg((r) => r.peakQueuePerApproach)),
    throughputPerMin: Number(avg((r) => r.throughputPerMin).toFixed(1)),
    evTravelTime: avgEv,
    evIntersectionsPreempted: Math.round(avg((r) => r.evIntersectionsPreempted)),
    totalReroutes: Math.round(avg((r) => r.totalReroutes)),
    maxObservedWaitTime: Number(avg((r) => r.maxObservedWaitTime).toFixed(1)),
  };
}

function pctDelta(adaptiveVal: number, fixedVal: number): number {
  if (fixedVal === 0) return 0;
  return Number((((adaptiveVal - fixedVal) / fixedVal) * 100).toFixed(1));
}

function buildResult(
  scenarioId: ScenarioId,
  demandMultiplier: number,
  seeds: number[],
  fixed: SingleRunSummary,
  adaptive: SingleRunSummary
): BenchmarkResult {
  const scenario = SCENARIOS[scenarioId];
  const evTravelTimePct =
    fixed.evTravelTime !== null && adaptive.evTravelTime !== null
      ? pctDelta(adaptive.evTravelTime, fixed.evTravelTime)
      : null;

  const evSecondsSaved =
    fixed.evTravelTime !== null && adaptive.evTravelTime !== null
      ? Number((fixed.evTravelTime - adaptive.evTravelTime).toFixed(1))
      : null;

  return {
    scenario,
    demandMultiplier,
    seeds,
    fixed,
    adaptive,
    deltas: {
      journeyTimePct: pctDelta(adaptive.avgJourneyTime, fixed.avgJourneyTime),
      avgQueuePct: pctDelta(
        adaptive.avgQueuePerApproach,
        fixed.avgQueuePerApproach
      ),
      peakQueuePct: pctDelta(
        adaptive.peakQueuePerApproach,
        fixed.peakQueuePerApproach
      ),
      throughputPct: pctDelta(adaptive.throughputPerMin, fixed.throughputPerMin),
      evTravelTimePct,
      evSecondsSaved,
    },
    executedAtIso: new Date().toISOString(),
  };
}

/**
 * Single-seed Twin-Run A/B Harness (with 30s network warmup by default).
 */
export function runSeededABBenchmark(
  scenarioId: ScenarioId,
  durationSeconds = 180,
  demandMultiplier = 1.0,
  seedOverride?: number,
  warmupSeconds = 30
): BenchmarkResult {
  const scenario = SCENARIOS[scenarioId];
  const seed = seedOverride ?? scenario.seed;
  const fixed = runSingleBenchmark(
    'FIXED_BASELINE',
    scenarioId,
    durationSeconds,
    demandMultiplier,
    seed,
    warmupSeconds
  );
  const adaptive = runSingleBenchmark(
    'ADAPTIVE_COORDINATED',
    scenarioId,
    durationSeconds,
    demandMultiplier,
    seed,
    warmupSeconds
  );

  return buildResult(scenarioId, demandMultiplier, [seed], fixed, adaptive);
}

/**
 * Multi-seed (3-trial) Twin-Run A/B Harness with 30s warmup to eliminate
 * cold-start bias and single-seed variance.
 */
export function runMultiSeedABBenchmark(
  scenarioId: ScenarioId,
  durationSeconds = 180,
  demandMultiplier = 1.0,
  trialOffset = 0,
  warmupSeconds = 30
): BenchmarkResult {
  const scenario = SCENARIOS[scenarioId];
  const baseSeed = scenario.seed + trialOffset * 10;
  const seeds = [baseSeed, baseSeed + 1, baseSeed + 2];

  const fixedRuns = seeds.map((s) =>
    runSingleBenchmark(
      'FIXED_BASELINE',
      scenarioId,
      durationSeconds,
      demandMultiplier,
      s,
      warmupSeconds
    )
  );
  const adaptiveRuns = seeds.map((s) =>
    runSingleBenchmark(
      'ADAPTIVE_COORDINATED',
      scenarioId,
      durationSeconds,
      demandMultiplier,
      s,
      warmupSeconds
    )
  );

  return buildResult(
    scenarioId,
    demandMultiplier,
    seeds,
    averageSummaries(fixedRuns),
    averageSummaries(adaptiveRuns)
  );
}

export function benchmarkToCsv(result: BenchmarkResult): string {
  const headers = [
    'Scenario',
    'Seeds',
    'Warmup_s',
    'Duration_s',
    'DemandMultiplier',
    'Mode',
    'CompletedVehicles',
    'DroppedSpawns',
    'AvgJourneyTime_s',
    'AvgQueuePerApproach',
    'PeakQueuePerApproach',
    'Throughput_veh_per_min',
    'EVTravelTime_s',
    'EVIntersectionsPreempted',
    'TotalReroutes',
    'MaxWaitTime_s',
  ];

  const rowFor = (s: SingleRunSummary) =>
    [
      s.scenarioId,
      result.seeds.join('|'),
      s.warmupSeconds,
      s.durationSeconds,
      result.demandMultiplier,
      s.mode,
      s.completedVehicles,
      s.droppedSpawns,
      s.avgJourneyTime,
      s.avgQueuePerApproach,
      s.peakQueuePerApproach,
      s.throughputPerMin,
      s.evTravelTime ?? '',
      s.evIntersectionsPreempted,
      s.totalReroutes,
      s.maxObservedWaitTime,
    ].join(',');

  return [headers.join(','), rowFor(result.fixed), rowFor(result.adaptive)].join(
    '\n'
  );
}
