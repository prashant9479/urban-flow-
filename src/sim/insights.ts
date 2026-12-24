/** Finds real moments in the two cities worth pointing at. Reads engine state only. */
import type { UrbanFlowEngine } from '../engine/simulation';
import type { Intersection, Phase } from '../engine/types';
import type { Callout, Callouts, CityState, Side, Twin } from './contract';

const NEAR_STOP_LINE_M = 80;
const MIN_WAITING = 4;
const FIXED_GREEN_SEC = 30;
const HOLD_MS = 4000;

type Axis = 'NS' | 'EW';
type Found = Omit<Callout, 'id' | 'side'>;

const other = (axis: Axis): Axis => (axis === 'NS' ? 'EW' : 'NS');
const greenAxis = (phase: Phase): Axis | null =>
  phase === 'NS_GREEN' ? 'NS' : phase === 'EW_GREEN' ? 'EW' : null;

function incoming(engine: UrbanFlowEngine, node: Intersection, axis: Axis) {
  return node.incomingEdgeIds
    .map((id) => engine.graph.edges[id])
    .filter((e) => (e.direction === 'N' || e.direction === 'S' ? 'NS' : 'EW') === axis);
}

function waitingCars(engine: UrbanFlowEngine, node: Intersection, axis: Axis): number {
  let count = 0;
  for (const edge of incoming(engine, node, axis)) {
    for (const id of edge.vehicleIds) if (engine.vehicles[id].speed < 0.5) count++;
  }
  return count;
}

const emptyGreenText = (n: number) => `Green for nobody. ${n} cars are waiting.`;

/** Waiting count if `nodeId` is green for an empty road while 4+ cars wait, else 0 */
function emptyGreenAt(engine: UrbanFlowEngine, nodeId: string): number {
  const node = engine.graph.intersections[nodeId];
  const axis = greenAxis(node.currentPhase);
  if (!axis) return 0;
  const used = incoming(engine, node, axis).some((edge) =>
    edge.vehicleIds.some((id) => edge.length - engine.vehicles[id].positionOnEdge < NEAR_STOP_LINE_M)
  );
  if (used) return 0;
  const waiting = waitingCars(engine, node, other(axis));
  return waiting >= MIN_WAITING ? waiting : 0;
}

/** The junction with the most cars waiting on an empty green, if any */
export function findEmptyGreen(city: CityState): Found | null {
  let best = '';
  let most = 0;
  for (const nodeId of city.engine.graph.intersectionIds) {
    const n = emptyGreenAt(city.engine, nodeId);
    if (n > most) {
      most = n;
      best = nodeId;
    }
  }
  return most ? { nodeId: best, kind: 'empty-green', text: emptyGreenText(most) } : null;
}

function findAmbulance(city: CityState): Found | null {
  const { engine } = city;
  for (const id of engine.vehicleOrder) {
    const v = engine.vehicles[id];
    if (v.type !== 'EMERGENCY') continue;
    for (const edgeId of v.routeEdgeIds.slice(v.currentEdgeIndex)) {
      const node = engine.graph.intersections[engine.graph.edges[edgeId].toNodeId];
      if (node?.preemptedByEvId === v.id) {
        return { nodeId: node.id, kind: 'ambulance', text: 'Lights ahead are turning green.' };
      }
    }
  }
  return null;
}

interface SideState {
  held: Callout | null;
  since: number;
  phases: Map<string, { phase: Phase; elapsed: number }>;
}

const freshSide = (): SideState => ({ held: null, since: 0, phases: new Map() });

export class CalloutTracker implements Callouts {
  private sides: Record<Side, SideState> = { timer: freshSide(), smart: freshSide() };
  private twin: Twin | null = null;
  private generation = -1;
  private seq = 0;

  update(twin: Twin, nowMs: number): Record<Side, Callout | null> {
    if (twin !== this.twin || twin.generation !== this.generation) {
      this.twin = twin;
      this.generation = twin.generation;
      this.sides = { timer: freshSide(), smart: freshSide() };
    }
    const early = this.findEarlyChange(twin.smart);
    return {
      timer: this.hold('timer', nowMs, () => findEmptyGreen(twin.timer), twin.timer),
      smart: this.hold('smart', nowMs, () => findAmbulance(twin.smart) ?? early, twin.smart),
    };
  }

  private hold(side: Side, nowMs: number, find: () => Found | null, city: CityState): Callout | null {
    const state = this.sides[side];
    const held = state.held;
    if (held) {
      const stillEmpty = held.kind === 'empty-green' ? emptyGreenAt(city.engine, held.nodeId) : 0;
      if (stillEmpty) state.held = { ...held, text: emptyGreenText(stillEmpty) };
      if (nowMs - state.since < HOLD_MS || stillEmpty) return state.held;
    }
    const found = find();
    if (!found) {
      state.held = null;
    } else if (held && held.kind === found.kind && held.nodeId === found.nodeId) {
      state.held = { ...held, text: found.text };
    } else {
      state.held = { ...found, side, id: `${side}-${found.kind}-${found.nodeId}-${++this.seq}` };
      state.since = nowMs;
    }
    return state.held;
  }

  /** A smart light leaving green before 30 s while cars wait on the cross street */
  private findEarlyChange(city: CityState): Found | null {
    const { engine } = city;
    const { phases } = this.sides.smart;
    let best: Found | null = null;
    let most = 0;
    for (const nodeId of engine.graph.intersectionIds) {
      const node = engine.graph.intersections[nodeId];
      const before = phases.get(nodeId);
      phases.set(nodeId, { phase: node.currentPhase, elapsed: node.phaseElapsed });
      if (!before || node.preemptedByEvId || before.elapsed >= FIXED_GREEN_SEC - 1) continue;
      const axis = greenAxis(before.phase);
      if (!axis || node.currentPhase !== `${axis}_YELLOW`) continue;
      const waiting = waitingCars(engine, node, other(axis));
      if (waiting >= MIN_WAITING && waiting > most) {
        most = waiting;
        best = { nodeId, kind: 'early-change', text: `Changed early for ${waiting} waiting cars.` };
      }
    }
    return best;
  }
}
