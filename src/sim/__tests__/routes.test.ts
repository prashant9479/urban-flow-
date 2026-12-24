import { describe, expect, it } from 'vitest';
import { UrbanFlowEngine } from '../../engine/simulation';
import { listRoads } from '../names';
import { createRouteMemory, recordRoutes } from '../routes';
import { TwinSim } from '../twin';

const run = (twin: TwinSim, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) twin.advance(0.1);
};

/** blocks the first few roads the city allows */
const block = (twin: TwinSim) => {
  let blocked = 0;
  for (const { id } of listRoads().slice(4)) {
    if (blocked < 3 && twin.toggleRoad(id).ok) blocked++;
  }
};

describe('route changes', () => {
  it('logs a blocked change in the smart city right after a road is blocked, and reset clears it', () => {
    const twin = new TwinSim('SC-01');
    const before = twin.smart.routes!.total;
    block(twin);
    run(twin, 0.2);
    const fresh = twin.smart.routes!.changes.slice(0, twin.smart.routes!.total - before);
    const blocked = fresh.find((c) => c.cause === 'blocked')!;
    expect(blocked.text).toContain('was told early that');
    expect(blocked.text).not.toMatch(/E-\d|—/);

    run(twin, 60);
    for (const c of twin.timer.routes!.changes.filter((c) => c.cause === 'blocked')) {
      expect(c.text).toContain('had to go another way');
    }

    twin.reset();
    expect(twin.smart.routes!.changes.every((c) => c.cause !== 'blocked')).toBe(true);
    expect(twin.smart.routes!.total).toBe(before);
  });

  it('only gives valid causes under heavy demand', () => {
    const twin = new TwinSim('SC-01', 1.8);
    block(twin);
    run(twin, 90);
    expect(twin.smart.routes!.total).toBeGreaterThan(0);
    for (const city of [twin.timer, twin.smart]) {
      for (const c of city.routes!.changes) {
        expect(['blocked', 'queue', 'quicker']).toContain(c.cause);
        expect(c.toEdgeIds).not.toEqual(c.fromEdgeIds);
      }
    }
  });

  it('keeps at most 100 changes but counts them all', () => {
    const engine = new UrbanFlowEngine({ mode: 'ADAPTIVE_COORDINATED', scenarioId: 'SC-01' });
    for (let i = 0; i < 200; i++) engine.step();
    const memory = createRouteMemory();
    recordRoutes(engine, memory);
    for (let i = 0; i < 150; i++) {
      for (const entry of memory.seen.values()) entry.route = [...entry.route, entry.route[0]];
      recordRoutes(engine, memory);
    }
    expect(memory.total).toBeGreaterThan(100);
    expect(memory.changes).toHaveLength(100);
    expect(memory.changes[0].id).toBe(memory.total);
  });

  it('does not change what the engine does', () => {
    const make = () => new UrbanFlowEngine({ mode: 'ADAPTIVE_COORDINATED', scenarioId: 'SC-01', demandMultiplier: 1.8 });
    const watched = make();
    const plain = make();
    const memory = createRouteMemory();
    for (let i = 0; i < 600; i++) {
      if (i === 300) for (const e of [watched, plain]) e.toggleCorridorStatus('E-05');
      watched.step();
      plain.step();
      recordRoutes(watched, memory);
    }
    expect(watched.vehicles).toEqual(plain.vehicles);
  });
});
