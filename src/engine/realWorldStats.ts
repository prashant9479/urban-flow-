import type { BenchmarkResult } from './types';

export const APPROACH_COUNT = 64; // 16 intersections x 4 incoming approaches
export const IDLE_FUEL_L_PER_HR = 0.85; // standard passenger vehicle idle rate
export const CO2_KG_PER_LITER = 2.31; // gasoline tailpipe CO2 factor
export const RIDERS_PER_CAR = 1.4; // average urban occupancy

export interface RealWorldImpact {
  livePeoplePerMin: number;
  liveIdleFuelLPerHr: number;
  liveCo2KgPerHr: number;
  benchmarkFuelSavedLiters3Min: number;
  benchmarkFuelSavedLitersPerHr: number;
  benchmarkCo2SavedKg3Min: number;
  benchmarkCo2SavedKgPerHr: number;
  benchmarkExtraCommuters3Min: number;
}

export function computeRealWorldImpact(
  liveThroughputPerMin: number,
  liveCurrentQueuePerApproach: number,
  benchmark: BenchmarkResult
): RealWorldImpact {
  const livePeoplePerMin = liveThroughputPerMin * RIDERS_PER_CAR;
  // Uses instantaneous current queue per approach (vehicles currently stopped right now)
  const liveIdleFuelLPerHr =
    liveCurrentQueuePerApproach * APPROACH_COUNT * IDLE_FUEL_L_PER_HR;
  const liveCo2KgPerHr = liveIdleFuelLPerHr * CO2_KG_PER_LITER;

  const dur = benchmark.fixed.durationSeconds;
  const fixedFuel3Min =
    ((benchmark.fixed.avgQueuePerApproach * APPROACH_COUNT * dur) / 3600) *
    IDLE_FUEL_L_PER_HR;
  const adaptiveFuel3Min =
    ((benchmark.adaptive.avgQueuePerApproach * APPROACH_COUNT * dur) / 3600) *
    IDLE_FUEL_L_PER_HR;

  const benchmarkFuelSavedLiters3Min = Math.max(
    0,
    fixedFuel3Min - adaptiveFuel3Min
  );
  const benchmarkFuelSavedLitersPerHr =
    benchmarkFuelSavedLiters3Min * (3600 / Math.max(1, dur));
  const benchmarkCo2SavedKg3Min =
    benchmarkFuelSavedLiters3Min * CO2_KG_PER_LITER;
  const benchmarkCo2SavedKgPerHr =
    benchmarkFuelSavedLitersPerHr * CO2_KG_PER_LITER;
  const benchmarkExtraCommuters3Min = Math.round(
    (benchmark.adaptive.completedVehicles - benchmark.fixed.completedVehicles) *
      RIDERS_PER_CAR
  );

  return {
    livePeoplePerMin,
    liveIdleFuelLPerHr,
    liveCo2KgPerHr,
    benchmarkFuelSavedLiters3Min,
    benchmarkFuelSavedLitersPerHr,
    benchmarkCo2SavedKg3Min,
    benchmarkCo2SavedKgPerHr,
    benchmarkExtraCommuters3Min,
  };
}
