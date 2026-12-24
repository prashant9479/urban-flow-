import { describe, expect, it } from 'vitest';
import { readJunction } from '../junction';
import { rankRoads, runStressJob, stressJobs } from '../stress';
import { SAVED_LOST_MINUTES } from '../stress.saved';
import { GAME_TICKS, TwinSim } from '../twin';

const play = (twin: TwinSim, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) twin.advance(0.1);
};

describe('why each light changed', () => {
  it('has reasons from the first second', () => {
    const twin = new TwinSim('SC-01', 1);
    const timer = readJunction(twin.timer.engine, twin.timer.signals!, 'I-05', 'timer')!;
    const smart = readJunction(twin.smart.engine, twin.smart.signals!, 'I-05', 'smart')!;
    expect(timer.approaches).toHaveLength(4);
    expect(timer.changes[0].text).toContain('30 seconds were up');
    expect(smart.changes.length).toBeGreaterThan(0);
  });
});

describe('beat the smart light', () => {
  it('starts both cities identical and holds your light until you press', () => {
    const twin = new TwinSim('SC-01', 1);
    twin.startChallenge('I-05');
    const phase = () => twin.timer.engine.graph.intersections['I-05'].currentPhase;
    expect(twin.smart.engine.vehicleOrder).toEqual(twin.timer.engine.vehicleOrder);
    const before = phase();
    play(twin, 40);
    expect(phase()).toBe(before);
    expect(twin.pressSwitch()).toBe(true);
    play(twin, 4);
    expect(phase()).not.toBe(before);
    expect(phase().endsWith('GREEN')).toBe(true);
  });

  it('stops after a minute and clears on reset', () => {
    const twin = new TwinSim('SC-01', 1);
    twin.startChallenge('I-05');
    play(twin, 75);
    expect(twin.challenge!.ticks).toBe(GAME_TICKS);
    expect(twin.challenge!.score.timer.here).toBeGreaterThan(0);
    twin.reset();
    expect(twin.challenge).toBeNull();
  });
});

describe('road stress test', () => {
  it('gives the same numbers every time', () => {
    const job = stressJobs().find((j) => j.corridorId)!;
    expect(runStressJob(job, 1).lostMinutes).toBe(runStressJob(job, 1).lostMinutes);
  });

  it('has saved results that match a fresh run', () => {
    const jobs = stressJobs();
    for (const [demand, lost] of Object.entries(SAVED_LOST_MINUTES)) {
      expect(lost).toHaveLength(jobs.length);
      for (const i of [1, jobs.length - 1]) expect(lost[i]).toBeCloseTo(runStressJob(jobs[i], Number(demand)).lostMinutes, 1);
    }
  }, 30_000);

  it('ranks roads by extra time lost', () => {
    const r = (side: 'timer' | 'smart', corridorId: string | null, lostMinutes: number) => ({ side, seed: 1, corridorId, lostMinutes });
    const ranked = rankRoads([
      r('timer', null, 10), r('smart', null, 5),
      r('timer', 'E-01', 15), r('smart', 'E-01', 6),
      r('timer', 'E-02', 40), r('smart', 'E-02', 9),
    ]);
    expect(ranked.map((x) => x.corridorId)).toEqual(['E-02', 'E-01']);
    expect(ranked[0].timer).toBe(30);
  });
});
