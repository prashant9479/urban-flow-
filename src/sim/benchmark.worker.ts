/** Runs the 3-minute side-by-side test off the main thread. */
import { runSeededABBenchmark } from '../engine/benchmark';
import type { ScenarioId } from '../engine/types';

self.onmessage = (event: MessageEvent<{ key: string; scenarioId: ScenarioId; demand: number }>) => {
  const { key, scenarioId, demand } = event.data;
  self.postMessage({ key, result: runSeededABBenchmark(scenarioId, 180, demand) });
};
