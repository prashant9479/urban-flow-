import { describe, expect, it } from 'vitest';
import { canCloseCorridor } from '../../engine/network';
import { createFloodLayer } from '../../scene/floodLayer';
import { createFlood, type Flood } from '../flood';
import { TwinSim } from '../twin';

const setup = () => {
  const twin = new TwinSim('SC-01');
  const flood = createFlood(twin);
  twin.onTick(flood.step);
  return { twin, flood };
};

const run = (twin: TwinSim, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) twin.advance(0.1);
};

const finish = (twin: TwinSim, flood: Flood) => {
  const seen: string[] = [];
  let most = 0;
  while (flood.state.phase !== 'over' && flood.state.seconds < 260) {
    run(twin, 1);
    most = Math.max(most, flood.state.closed.length);
    seen.push(flood.state.line);
    expect(twin.timer.engine.getClosedCorridorIds()).toEqual(twin.smart.engine.getClosedCorridorIds());
  }
  return { seen, most };
};

describe('flood', () => {
  it('closes roads in both cities, gets an ambulance through, then reopens them all', () => {
    const { twin, flood } = setup();
    flood.start();
    const { seen, most } = finish(twin, flood);
    expect(most).toBeGreaterThanOrEqual(6);
    expect(flood.state.phase).toBe('over');
    expect(twin.closedRoads()).toEqual([]);
    expect(flood.state.ambulance!.smart.arrived).toBe(true);
    expect(flood.state.result).toContain('Cars home during the flood');
    expect(seen.join(' ')).not.toMatch(/\b[EI]-\d|—/);
  }, 120_000);

  it('is deterministic', () => {
    const results = [0, 1].map(() => {
      const { twin, flood } = setup();
      flood.start();
      run(twin, 130);
      return [flood.state.closed, flood.state.ambulance, flood.state.carsHome];
    });
    expect(results[0]).toEqual(results[1]);
  }, 120_000);

  it('stop reopens only what the flood closed', () => {
    const { twin, flood } = setup();
    twin.toggleRoad('E-01');
    flood.start();
    run(twin, 40);
    expect(flood.state.closed.length).toBeGreaterThan(2);
    flood.stop();
    expect(twin.closedRoads()).toEqual(['E-01']);
    expect(flood.state.phase).toBe('idle');
  });

  it('leaves a road alone once someone reopens it by hand', () => {
    const { twin, flood } = setup();
    flood.start();
    run(twin, 30);
    const road = flood.state.closed[0];
    twin.toggleRoad(road);
    run(twin, 10);
    expect(twin.closedRoads()).not.toContain(road);
    expect(flood.state.closed).not.toContain(road);
  });

  it('never closes a road that would cut a junction off', () => {
    const { twin, flood } = setup();
    // close roads near the hospital first, so the flood has less room
    for (const road of ['E-12', 'E-09', 'E-20']) twin.toggleRoad(road);
    flood.start();
    run(twin, 55);
    const graph = twin.timer.engine.graph;
    // passes only if every junction can still be reached with all the closed roads left out
    expect(canCloseCorridor(graph, twin.closedRoads()[0])).toBe(true);
  });

  it('goes quiet when the city is reset', () => {
    const { twin, flood } = setup();
    flood.start();
    run(twin, 30);
    twin.reset();
    run(twin, 1);
    expect(flood.state.phase).toBe('idle');
    expect(twin.closedRoads()).toEqual([]);
  });

  it('draws water, and no rain or ripples with reduced motion', () => {
    const { twin, flood } = setup();
    flood.start();
    run(twin, 30);
    const layer = createFloodLayer();
    // order in the group: water, ripples, pond, rain
    const [water, ripples, , rain] = layer.group.children as unknown as { count: number; visible: boolean }[];
    layer.update(flood.state, 1, false);
    expect(layer.group.visible).toBe(true);
    expect(water.count).toBeGreaterThan(0);
    expect(ripples.count).toBeGreaterThan(0);
    expect(rain.visible).toBe(true);
    layer.update(flood.state, 1, true);
    expect(ripples.count).toBe(0);
    expect(rain.visible).toBe(false);
    layer.dispose();
  });
});
