import { describe, expect, it } from 'vitest';
import { aimDriver, createDriverCamera } from '../../scene/driverCamera';
import { TRAFFIC_DEMAND, type Side } from '../contract';
import { pickTrip, tripKey, TripTracker } from '../trip';
import { TwinSim } from '../twin';

const run = (twin: TwinSim, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) twin.advance(0.1);
};

describe('one trip in both cities', () => {
  it('cannot rely on vehicle ids, which drift apart between the engines', () => {
    const twin = new TwinSim('SC-01', TRAFFIC_DEMAND.heavy);
    run(twin, 180);
    const differs = twin.timer.engine.vehicleOrder.filter((id) => {
      const other = twin.smart.engine.vehicles[id];
      return other && tripKey(other) !== tripKey(twin.timer.engine.vehicles[id]);
    });
    expect(differs.length).toBeGreaterThan(0);
  });

  it('picks the same start and destination in both, on the way into town', () => {
    const twin = new TwinSim('SC-01', TRAFFIC_DEMAND.heavy);
    run(twin, 120);
    const trip = pickTrip(twin)!;
    const t = twin.timer.engine.vehicles[trip.ids.timer];
    const s = twin.smart.engine.vehicles[trip.ids.smart];
    expect(tripKey(t)).toBe(tripKey(s));
    expect(t.currentEdgeIndex + s.currentEdgeIndex).toBe(0);
    expect(t.routeEdgeIds.length).toBeGreaterThanOrEqual(4);
    expect(pickTrip(twin, trip.key)!.key).not.toBe(trip.key);
    expect(trip.label).toMatch(/^From the \w+ end of .+ to the \w+ end of /);
  });

  it('follows the car home with exact trip times and plain words', () => {
    const twin = new TwinSim('SC-01');
    const tracker = new TripTracker(twin, pickTrip(twin)!);
    const texts = new Set<string>();
    const gone: Partial<Record<Side, number>> = {};
    twin.onTick(() => {
      const { sides, headline } = tracker.update();
      for (const side of ['timer', 'smart'] as const) {
        texts.add(sides[side].text);
        if (!twin[side].engine.vehicles[tracker.trip.ids[side]]) gone[side] ??= twin[side].engine.simTime;
      }
      texts.add(headline);
    });
    run(twin, 400);

    const { sides, headline } = tracker.update();
    const start = Number(tracker.trip.key.split('|')[0]);
    for (const side of ['timer', 'smart'] as const) {
      expect(sides[side].state).toBe('arrived');
      expect(sides[side].seconds).toBeCloseTo(gone[side]! - start, 5);
    }
    expect(headline).toContain('Home in both cities');
    for (const text of texts) expect(text).not.toMatch(/I-\d|E-\d|P-[NSEW]|—|undefined|null/);
  });

  it('says so when you are home in one city only', () => {
    const twin = new TwinSim('SC-01', TRAFFIC_DEMAND.heavy);
    const lines: string[] = [];
    for (let n = 0; n < 5 && !lines.some((l) => l.startsWith('You are home. In the timer city')); n++) {
      run(twin, 5);
      const tracker = new TripTracker(twin, pickTrip(twin)!);
      const stop = twin.onTick(() => lines.push(tracker.update().headline));
      run(twin, 200);
      stop();
    }
    expect(lines.some((l) => l.startsWith('You are home. In the timer city, you are still'))).toBe(true);
  });

  it('reports a car that vanishes mid trip, and notices a restart', () => {
    const twin = new TwinSim('SC-01');
    const tracker = new TripTracker(twin, pickTrip(twin)!);
    delete twin.timer.engine.vehicles[tracker.trip.ids.timer];
    expect(tracker.update().sides.timer.state).toBe('gone');
    expect(tracker.update().headline).toContain('Pick another car');

    expect(tracker.stale).toBe(false);
    twin.reset();
    expect(tracker.stale).toBe(true);
    // the old ids now belong to nobody we care about, so nothing changes
    expect(tracker.update().sides.smart.state).not.toBe('arrived');
  });
});

describe('driver camera', () => {
  it('sits behind and above the car, and eases a turn without falling behind', () => {
    const camera = createDriverCamera();
    const first = aimDriver(camera, { x: 10, z: 20, a: 0 }, null, 0, false);
    expect(camera.position.x).toBeLessThan(10);
    expect(camera.position.y).toBeGreaterThan(6);

    const eased = aimDriver(camera, { x: 11, z: 20, a: Math.PI / 2 }, first, 1 / 60, false);
    expect(eased.a).toBeGreaterThan(0);
    expect(eased.a).toBeLessThan(Math.PI / 4);
    expect(aimDriver(camera, { x: 11, z: 20, a: Math.PI / 2 }, first, 1 / 60, true).a).toBe(Math.PI / 2);
    expect(aimDriver(camera, { x: 300, z: 20, a: Math.PI }, first, 1 / 60, false).a).toBe(Math.PI);
  });
});
