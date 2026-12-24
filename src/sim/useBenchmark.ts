import { useEffect, useState } from 'react';
import type { BenchmarkResult, ScenarioId } from '../engine/types';
import type { BenchmarkState } from './contract';

const cache = new Map<string, BenchmarkResult>();
const pending = new Set<string>();
const failed = new Set<string>();
const listeners = new Set<() => void>();
let worker: Worker | null = null;

const notify = () => listeners.forEach((listener) => listener());

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./benchmark.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<{ key: string; result: BenchmarkResult }>) => {
    cache.set(event.data.key, event.data.result);
    pending.delete(event.data.key);
    notify();
  };
  worker.onerror = () => {
    pending.forEach((key) => failed.add(key));
    pending.clear();
    worker?.terminate();
    worker = null;
    notify();
  };
  return worker;
}

/** Cached per scenario and traffic level. `result` is null until that combination is ready. */
export function useBenchmark(scenarioId: ScenarioId, demand: number): BenchmarkState {
  const key = `${scenarioId}:${demand}`;
  const [, setVersion] = useState(0);

  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    if (!cache.has(key) && !pending.has(key)) {
      failed.delete(key);
      pending.add(key);
      getWorker().postMessage({ key, scenarioId, demand });
    }
    listener();
    return () => {
      listeners.delete(listener);
    };
  }, [key, scenarioId, demand]);

  const result = cache.get(key) ?? null;
  return { result, running: !result && !failed.has(key) };
}
