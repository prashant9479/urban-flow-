import { describe, expect, it } from 'vitest';
import { DT } from '../../engine/simulation';
import { Butterfly, BUTTERFLY_TICKS } from '../butterfly';

const finish = (butterfly: Butterfly) => {
  butterfly.step(BUTTERFLY_TICKS);
  return butterfly;
};
const tweak = { nodeId: 'I-05', axis: 'EW' as const, greenSec: 45 };

describe('butterfly effect', () => {
  it('shows exactly no difference when nothing is changed', () => {
    const run = finish(new Butterfly(1, null));
    expect(run.change().every((v) => v === 0)).toBe(true);
    expect(run.totals().before).toBeGreaterThan(0);
  });

  it('shows exactly no difference for a "change" to the usual 30 seconds', () => {
    const run = finish(new Butterfly(1, { ...tweak, greenSec: 30 }));
    expect(run.change().every((v) => v === 0)).toBe(true);
  });

  it('gives the chosen street the longer green, every time', () => {
    const run = new Butterfly(1, tweak);
    const node = run.after.graph.intersections[tweak.nodeId];
    const greens: number[] = [];
    let phase = node.currentPhase;
    let since: number | null = null;
    for (let tick = 1; tick <= BUTTERFLY_TICKS; tick++) {
      run.step(1);
      if (node.currentPhase === phase) continue;
      if (phase === 'EW_GREEN' && since !== null) greens.push((tick - since) * DT);
      phase = node.currentPhase;
      since = tick;
    }
    expect(greens.length).toBeGreaterThan(0);
    for (const seconds of greens) expect(seconds).toBeCloseTo(45);
  });

  it('changes something, and the same way however it is stepped', () => {
    const once = finish(new Butterfly(1, tweak));
    const chunks = new Butterfly(1, tweak);
    while (!chunks.done) chunks.step(7);
    expect(chunks.change()).toEqual(once.change());
    expect(once.change().some((v) => v !== 0)).toBe(true);
    expect(once.streets).toHaveLength(40);
  });
});
