import { describe, expect, it } from 'vitest';
import { UrbanFlowEngine } from '../../engine/simulation';
import type { CityState } from '../contract';
import { CalloutTracker, findEmptyGreen } from '../insights';
import { junctionName, listRoads, roadName } from '../names';
import { TwinSim } from '../twin';

const run = (twin: TwinSim, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) twin.advance(0.1);
};

describe('TwinSim', () => {
  it('scores match an independent engine run of the same mode', () => {
    const twin = new TwinSim('SC-01');
    run(twin, 60);
    for (const [city, mode] of [
      [twin.timer, 'FIXED_BASELINE'],
      [twin.smart, 'ADAPTIVE_COORDINATED'],
    ] as const) {
      const solo = new UrbanFlowEngine({ mode, scenarioId: 'SC-01' });
      let lost = 0;
      for (let i = 0; i < city.engine.tickCount; i++) {
        solo.step();
        lost += solo.vehicleOrder.filter((id) => solo.vehicles[id].speed < 0.5).length * (0.1 / 60);
      }
      expect(city.lostMinutes).toBeCloseTo(lost, 6);
      expect(city.carsHome).toBe(solo.getTelemetrySnapshot().completedVehicleCount);
    }
    expect(twin.timer.engine.tickCount).toBe(1200);
  });

  it('gives both cities every action', () => {
    const twin = new TwinSim('SC-01');
    const cities = () => [twin.timer, twin.smart];

    expect(twin.toggleRoad('E-01').ok).toBe(true);
    const refused = twin.toggleRoad('E-13');
    expect(refused).toEqual({ ok: false, message: 'That would cut off a junction. Reopen another road first.' });
    for (const c of cities()) expect(c.engine.getClosedCorridorIds()).toEqual(['E-01']);

    twin.setDemand(1.8);
    for (const c of cities()) expect(c.engine.demandMultiplier).toBe(1.8);

    twin.sendAmbulance();
    run(twin, 10);
    for (const c of cities()) {
      expect(c.engine.getTelemetrySnapshot().recentEvents.some((e) => e.kind === 'EV')).toBe(true);
    }

    const generation = twin.generation;
    twin.reset('SC-03');
    expect(twin.generation).toBe(generation + 1);
    expect(twin.demand).toBe(1.8);
    for (const c of cities()) expect(c.engine.simTime).toBe(40);
  });

  it('ticks by speed, clamps long frames and stops when paused', () => {
    const twin = new TwinSim('SC-02');
    let ticks = 0;
    const off = twin.onTick(() => ticks++);
    twin.speed = 4;
    twin.advance(5);
    expect(ticks).toBe(4);
    twin.advance(0.0125);
    expect(twin.alpha).toBeCloseTo(0.5, 5);
    twin.playing = false;
    twin.advance(1);
    expect(ticks).toBe(4);
    off();
  });
});

describe('callouts', () => {
  /** A junction showing NS green with no NS cars and `waiting` cars stopped on an EW road */
  function scene(waiting: number): CityState {
    const engine = new UrbanFlowEngine({ mode: 'FIXED_BASELINE', scenarioId: 'SC-01' });
    const node = engine.graph.intersections['I-05'];
    node.currentPhase = 'NS_GREEN';
    const edge = node.incomingEdgeIds
      .map((id) => engine.graph.edges[id])
      .find((e) => e.direction === 'E')!;
    for (let i = 0; i < waiting; i++) {
      const id = `T-${i}`;
      engine.vehicles[id] = {
        id,
        type: 'CIVILIAN',
        originNodeId: edge.fromNodeId,
        destNodeId: edge.toNodeId,
        routeEdgeIds: [edge.id],
        currentEdgeIndex: 0,
        positionOnEdge: edge.length - 2 - i * 8,
        speed: 0,
        spawnTime: 0,
        totalWaitTime: 0,
        currentIntersectionWait: 0,
      rerouteCount: 0,
      };
      edge.vehicleIds.push(id);
    }
    return { side: 'timer', engine, lostMinutes: 0, carsHome: 0, stoppedFor: new Map() };
  }

  it('fires only when 4+ cars wait on an empty green', () => {
    expect(findEmptyGreen(scene(3))).toBeNull();
    expect(findEmptyGreen(scene(5))).toEqual({
      nodeId: 'I-05',
      kind: 'empty-green',
      text: 'Green for nobody. 5 cars are waiting.',
    });
    const red = scene(5);
    red.engine.graph.intersections['I-05'].currentPhase = 'EW_GREEN';
    expect(findEmptyGreen(red)).toBeNull();
  });

  it('holds a callout for 4 s after the moment has passed', () => {
    const timer = scene(5);
    const smart: CityState = { ...scene(0), side: 'smart' };
    const twin = { timer, smart, generation: 0 } as unknown as TwinSim;
    const tracker = new CalloutTracker();
    const first = tracker.update(twin, 1000).timer!;
    timer.engine.graph.intersections['I-05'].currentPhase = 'EW_GREEN';
    expect(tracker.update(twin, 4000).timer?.id).toBe(first.id);
    expect(tracker.update(twin, 5100).timer).toBeNull();
  });

  it('shows callouts in both cities during real runs', () => {
    const twin = new TwinSim('SC-03');
    const tracker = new CalloutTracker();
    const kinds = new Set<string>();
    for (let i = 0; i < 1200; i++) {
      twin.advance(0.1);
      const now = tracker.update(twin, i * 100);
      for (const c of [now.timer, now.smart]) if (c) kinds.add(c.kind);
    }
    expect([...kinds].sort()).toEqual(['ambulance', 'early-change', 'empty-green']);
  });
});

describe('street names', () => {
  it('names every road and junction', () => {
    expect(junctionName('I-05')).toBe('Market Road and 2nd Avenue');
    expect(roadName('E-05')).toBe('Market Road, 2nd to 3rd Avenue');
    expect(roadName('E-13')).toBe('1st Avenue, Station to Market Road');
    expect(roadName('E-24')).toBe('4th Avenue, School to Lake Road');
    expect(new Set(listRoads().map((r) => r.name)).size).toBe(24);
  });
});
