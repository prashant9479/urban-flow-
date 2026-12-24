import { useEffect, useMemo, useState } from 'react';
import { stressJobs, type StressResult } from './stress';
import { SAVED_LOST_MINUTES } from './stress.saved';

export interface StressState {
  done: number;
  total: number;
  /** only whole traffic patterns, so every road is compared over the same ones */
  results: StressResult[];
  failed: boolean;
  /** true when the results were computed in advance, not during this visit */
  saved: boolean;
  runAgain: () => void;
}

type Progress = Omit<StressState, 'runAgain'>;
const IDLE: Progress = { done: 0, total: 0, results: [], failed: false, saved: false };

function savedResults(demand: number): Progress | null {
  const jobs = stressJobs();
  const lost = SAVED_LOST_MINUTES[demand];
  if (lost?.length !== jobs.length) return null;
  const results = jobs.map((job, i) => ({ ...job, lostMinutes: lost[i] }));
  return { done: jobs.length, total: jobs.length, results, failed: false, saved: true };
}

/** Shows saved results while `active`, or runs the road-by-road test on a few workers */
export function useStressTest(active: boolean, demand: number): StressState {
  const [state, setState] = useState<Progress>(IDLE);
  /** the traffic level the player asked to compute again */
  const [live, setLive] = useState<{ demand: number } | null>(null);

  useEffect(() => {
    if (!active) {
      setLive(null);
      return;
    }
    const reset = () => setState(IDLE);
    const saved = live?.demand === demand ? null : savedResults(demand);
    if (saved) {
      setState(saved);
      return reset;
    }

    const jobs = stressJobs();
    const results: StressResult[] = [];
    const perPattern = jobs.filter((job) => job.seed === jobs[0].seed).length;
    const size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
    let next = 0;
    setState({ ...IDLE, total: jobs.length });
    const workers = Array.from({ length: size }, () => {
      const worker = new Worker(new URL('./stress.worker.ts', import.meta.url), { type: 'module' });
      const feed = () => {
        if (next < jobs.length) worker.postMessage({ job: jobs[next++], demand });
      };
      worker.onmessage = (event: MessageEvent<StressResult>) => {
        results.push(event.data);
        // jobs finish slightly out of order: publish a pattern only when all of it is in
        const whole = jobs.findIndex((job) => !results.some((r) => r.side === job.side && r.seed === job.seed && r.corridorId === job.corridorId));
        const ready = whole < 0 ? jobs.length : whole - (whole % perPattern);
        setState((s) => ({
          ...s,
          done: results.length,
          results:
            ready === s.results.length
              ? s.results
              : results.filter((r) => jobs.findIndex((job) => job.seed === r.seed) < ready),
        }));
        feed();
      };
      worker.onerror = () => setState((s) => ({ ...s, failed: true }));
      feed();
      return worker;
    });
    return () => {
      workers.forEach((worker) => worker.terminate());
      reset();
    };
  }, [active, demand, live]);

  // one object until something changes: the stage redraws its road colours when this changes
  return useMemo(() => ({ ...state, runAgain: () => setLive({ demand }) }), [state, demand]);
}
