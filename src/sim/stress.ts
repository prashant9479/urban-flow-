/** Closes one road at a time and measures the extra time cars lose. */
import { canCloseCorridor, createGridNetwork } from '../engine/network';
import { DT, UrbanFlowEngine } from '../engine/simulation';
import type { ControlMode, ScenarioId } from '../engine/types';
import type { Side } from './contract';

const WARM_SEC = 60;
const MEASURE_SEC = 180;
export const STRESS_SEEDS = [202601, 11, 22];

export interface StressJob {
  side: Side;
  seed: number;
  /** null = every road open, the number the others are compared with */
  corridorId: string | null;
}
export interface StressResult extends StressJob {
  lostMinutes: number;
}
export interface RoadDamage {
  corridorId: string;
  /** extra car-minutes lost compared with the road staying open */
  timer: number;
  smart: number;
}

export function stressJobs(): StressJob[] {
  const graph = createGridNetwork();
  const roads = graph.corridorIds.filter((id) => canCloseCorridor(graph, id));
  const jobs: StressJob[] = [];
  for (const seed of STRESS_SEEDS) {
    for (const side of ['timer', 'smart'] as Side[]) {
      for (const corridorId of [null, ...roads]) jobs.push({ side, seed, corridorId });
    }
  }
  return jobs;
}

export function runStressJob(job: StressJob, demand: number, scenarioId: ScenarioId = 'SC-01'): StressResult {
  const mode: ControlMode = job.side === 'timer' ? 'FIXED_BASELINE' : 'ADAPTIVE_COORDINATED';
  const engine = new UrbanFlowEngine({ mode, scenarioId, demandMultiplier: demand, seed: job.seed });
  engine.stepSeconds(WARM_SEC);
  if (job.corridorId) engine.toggleCorridorStatus(job.corridorId);
  let lost = 0;
  for (let i = 0; i < MEASURE_SEC / DT; i++) {
    engine.step();
    for (const id of engine.vehicleOrder) if (engine.vehicles[id].speed < 0.5) lost += DT / 60;
  }
  return { ...job, lostMinutes: lost };
}

/** Roads with results for both cities, worst first (by damage under both kinds of light) */
export function rankRoads(results: StressResult[]): RoadDamage[] {
  const open = new Map<string, number>();
  for (const r of results) if (!r.corridorId) open.set(`${r.side}:${r.seed}`, r.lostMinutes);

  const extra = new Map<string, Record<Side, number[]>>();
  for (const r of results) {
    const base = open.get(`${r.side}:${r.seed}`);
    if (!r.corridorId || base === undefined) continue;
    const entry = extra.get(r.corridorId) ?? { timer: [], smart: [] };
    entry[r.side].push(r.lostMinutes - base);
    extra.set(r.corridorId, entry);
  }

  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return [...extra]
    .filter(([, e]) => e.timer.length && e.smart.length)
    .map(([corridorId, e]) => ({ corridorId, timer: mean(e.timer), smart: mean(e.smart) }))
    .sort((a, b) => b.timer + b.smart - (a.timer + a.smart));
}
