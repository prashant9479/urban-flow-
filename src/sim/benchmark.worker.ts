/** Runs the 3-minute side-by-side test (3 traffic patterns, averaged) off the main thread. */
import { runMultiSeedABBenchmark } from '../engine/benchmark';
import type { ScenarioId } from '../engine/types';

self.onmessage = (event: MessageEvent<{ key: string; scenarioId: ScenarioId; demand: number }>) => {
  const { key, scenarioId, demand } = event.data;
  self.postMessage({ key, result: runMultiSeedABBenchmark(scenarioId, 180, demand) });
};
