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
  seedOverride?: number
): SingleRunSummary {
  const scenario = SCENARIOS[scenarioId];
  const seed = seedOverride ?? scenario.seed;
  const engine = new UrbanFlowEngine({
    mode,
    scenarioId,
    seed,
    demandMultiplier,
  });

  engine.stepSeconds(durationSeconds);
  const snap = engine.getTelemetrySnapshot();

  // If an Emergency Vehicle is still in transit at the end of the 180s window,
  // continue stepping (up to +120s) solely to measure its exact clearance time
  // while preserving all 180s network KPIs above.
  let resolvedEvTime = snap.lastEvTravelTime;
  let resolvedEvPreempted = snap.evIntersectionsPreempted;
  if (resolvedEvTime === null && snap.activeEvCount > 0) {
    for (let extra = 0; extra < 1200; extra++) {
      engine.step();
      const post = engine.getTelemetrySnapshot();
      if (post.lastEvTravelTime !== null) {
        resolvedEvTime = post.lastEvTravelTime;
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
    completedVehicles: snap.completedVehicleCount,
    activeAtEnd: snap.activeVehicleCount,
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

function pctDelta(adaptiveVal: number, fixedVal: number): number {
  if (fixedVal === 0) return 0;
  return Number((((adaptiveVal - fixedVal) / fixedVal) * 100).toFixed(1));
}

/**
 * Deterministic Twin-Run A/B Harness (Section 7.1):
 * Runs mathematically identical traffic demand (same seed) through FIXED_BASELINE
 * and ADAPTIVE_COORDINATED for 180 simulated seconds and computes deltas.
 */
export function runSeededABBenchmark(
  scenarioId: ScenarioId,
  durationSeconds = 180,
  demandMultiplier = 1.0,
  seedOverride?: number
): BenchmarkResult {
  const scenario = SCENARIOS[scenarioId];
  const fixed = runSingleBenchmark(
    'FIXED_BASELINE',
    scenarioId,
    durationSeconds,
    demandMultiplier,
    seedOverride
  );
  const adaptive = runSingleBenchmark(
    'ADAPTIVE_COORDINATED',
    scenarioId,
    durationSeconds,
    demandMultiplier,
    seedOverride
  );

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

export function benchmarkToCsv(result: BenchmarkResult): string {
  const headers = [
    'Scenario',
    'Seed',
    'Duration_s',
    'DemandMultiplier',
    'Mode',
    'CompletedVehicles',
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
      s.seed,
      s.durationSeconds,
      result.demandMultiplier,
      s.mode,
      s.completedVehicles,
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
