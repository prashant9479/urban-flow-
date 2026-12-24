import { describe, expect, it } from 'vitest';
import { UrbanFlowEngine } from '../../engine/simulation';
import { createAlertMemory, recordAlerts } from '../alerts';
import type { AlertKind, CityState } from '../contract';
import { TwinSim } from '../twin';

const run = (twin: TwinSim, seconds: number) => {
  for (let i = 0; i < seconds * 10; i++) twin.advance(0.1);
};
const ofKind = (city: CityState, kind: AlertKind) => city.alerts!.list.filter((a) => a.kind === kind);
const make = () => new UrbanFlowEngine({ mode: 'ADAPTIVE_COORDINATED', scenarioId: 'SC-01', demandMultiplier: 1.8 });

/** puts `count` stopped cars on one side of a road */
function park(engine: UrbanFlowEngine, edgeId: string, count: number) {
  const edge = engine.graph.edges[edgeId];
  edge.vehicleIds = Array.from({ length: count }, (_, i) => `T-${i}`);
  for (const id of edge.vehicleIds) engine.vehicles[id] = { id, speed: 0 } as (typeof engine.vehicles)[string];
}

describe('alerts', () => {
  it('reports a road being blocked and reopened in both cities', () => {
    const twin = new TwinSim('SC-01');
    twin.toggleRoad('E-05');
    run(twin, 0.1);
    for (const city of [twin.timer, twin.smart]) {
      const [alert] = ofKind(city, 'blocked');
      expect(alert.text).toBe('Road blocked: Market Road, 2nd to 3rd Avenue.');
      expect(city.engine.graph.intersections[alert.nodeId]).toBeDefined();
    }
    twin.toggleRoad('E-05');
    run(twin, 2);
    expect(ofKind(twin.smart, 'blocked')).toHaveLength(1);
    expect(ofKind(twin.smart, 'reopened').map((a) => a.text)).toEqual(['Road reopened: Market Road, 2nd to 3rd Avenue.']);
  });

  it('reports a jam once, and again only after it has clearly eased', () => {
    const engine = new UrbanFlowEngine({ mode: 'FIXED_BASELINE', scenarioId: 'SC-01' });
    const memory = createAlertMemory();
    const edgeId = engine.graph.corridorToEdgeIds['E-05'][0];
    const see = (stopped: number) => {
      park(engine, edgeId, stopped);
      recordAlerts(engine, memory);
      return memory.total;
    };
    expect(see(9)).toBe(0);
    expect(see(11)).toBe(1);
    expect(memory.list[0]).toMatchObject({
      kind: 'jam',
      nodeId: engine.graph.edges[edgeId].toNodeId,
      text: 'Big jam on Market Road, 2nd to 3rd Avenue. 11 cars are stopped.',
    });
    expect([see(9), see(11), see(6), see(12)]).toEqual([1, 1, 1, 1]);
    expect(see(5)).toBe(1);
    expect(see(10)).toBe(2);
  });

  it('reports an ambulance when it is sent and when it arrives', () => {
    const twin = new TwinSim('SC-01');
    twin.sendAmbulance();
    run(twin, 1);
    expect(ofKind(twin.smart, 'ambulance-sent').map((a) => a.text)).toEqual([
      'Ambulance on its way from the west end of Station Road to the east end of Lake Road.',
    ]);
    expect(ofKind(twin.smart, 'ambulance-arrived')).toHaveLength(0);
    run(twin, 150);
    const [arrived] = ofKind(twin.smart, 'ambulance-arrived');
    expect(arrived.text).toBe('Ambulance arrived at the east end of Lake Road.');
    expect(arrived.nodeId).toBe('I-15');
    expect(ofKind(twin.smart, 'ambulance-sent')).toHaveLength(1);
  });

  it('does not call an ambulance arrived when the city is reset', () => {
    const twin = new TwinSim('SC-01');
    twin.sendAmbulance();
    run(twin, 1);
    twin.reset();
    run(twin, 1);
    expect(ofKind(twin.smart, 'ambulance-arrived')).toHaveLength(0);
    expect(ofKind(twin.smart, 'ambulance-sent')).toHaveLength(0);
  });

  it('sends two ambulances in both cities and times each of them', () => {
    const twin = new TwinSim('SC-01');
    expect(twin.sendTwoAmbulances()).toEqual({ ok: true, message: 'Two ambulances sent in both cities' });
    run(twin, 1);
    for (const city of [twin.timer, twin.smart]) {
      expect(ofKind(city, 'ambulance-sent')).toHaveLength(2);
      expect(twin.pair![city.side].map((r) => r.done)).toEqual([false, false]);
    }
    run(twin, 300);
    const smart = twin.pair!.smart;
    expect(smart.every((r) => r.done && r.seconds > 30 && r.seconds < 150)).toBe(true);
    expect(ofKind(twin.smart, 'ambulance-arrived')).toHaveLength(2);
    const slowest = (side: 'timer' | 'smart') => Math.max(...twin.pair![side].map((r) => r.seconds));
    expect(slowest('timer')).toBeGreaterThan(slowest('smart'));
    twin.reset();
    expect(twin.pair).toBeNull();
  });

  it('times an ambulance that had to wait at the entrance', () => {
    const twin = new TwinSim('SC-01');
    twin.sendTwoAmbulances();
    // the entrance is now taken, so the next pair has to queue
    expect(twin.sendTwoAmbulances()).toEqual({ ok: false, message: 'An ambulance is waiting to enter' });
    expect(twin.pair!.smart.map((r) => r.id)).toEqual([undefined, undefined]);
    run(twin, 10);
    for (const side of ['timer', 'smart'] as const) {
      const ids = twin.pair![side].map((r) => r.id);
      expect(ids.every(Boolean)).toBe(true);
      expect(new Set(ids).size).toBe(2);
    }
  });

  it('keeps the newest 50 but counts them all', () => {
    const engine = make();
    const memory = createAlertMemory();
    for (let i = 0; i < 80; i++) {
      engine.toggleCorridorStatus('E-05');
      recordAlerts(engine, memory);
    }
    expect(memory.total).toBe(80);
    expect(memory.list).toHaveLength(50);
    expect(memory.list[0].id).toBe(80);
    expect(memory.list[49].id).toBe(31);
  });

  it('does not change what the engine does', () => {
    const watched = make();
    const plain = make();
    const memory = createAlertMemory();
    for (let i = 0; i < 900; i++) {
      for (const e of [watched, plain]) {
        if (i === 300) e.toggleCorridorStatus('E-05');
        if (i === 400) e.dispatchEmergencyVehicle('PE-W0-IN', 'P-E3');
        e.step();
      }
      recordAlerts(watched, memory);
    }
    expect(memory.total).toBeGreaterThan(1);
    expect(watched.vehicles).toEqual(plain.vehicles);
    expect(watched.getTelemetrySnapshot()).toEqual(plain.getTelemetrySnapshot());
  });
});
