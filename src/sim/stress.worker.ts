import { runStressJob, type StressJob } from './stress';

// one job per message, so the page hands them out in order and the first traffic pattern finishes first
self.onmessage = (event: MessageEvent<{ job: StressJob; demand: number }>) => {
  self.postMessage(runStressJob(event.data.job, event.data.demand));
};
