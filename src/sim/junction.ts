/** Watches every light and keeps, in plain words, why it changed. Reads engine state only. */
import { DT, type UrbanFlowEngine } from '../engine/simulation';
import type { Direction, Intersection, Phase } from '../engine/types';
import { junctionName } from './names';

export type Axis = 'NS' | 'EW';
/** Who decides when a light changes */
export type LightStyle = 'timer' | 'smart' | 'you';
export type Lamp = 'green' | 'yellow' | 'red';

export interface LightChange {
  tick: number;
  text: string;
}
export interface LightMemory {
  phase: Phase;
  /** tick at which the current phase began */
  since: number;
  changes: LightChange[];
}
export type SignalMemory = Map<string, LightMemory>;

export interface Approach {
  from: 'north' | 'south' | 'west' | 'east';
  lamp: Lamp;
  waiting: number;
}
export interface JunctionNow {
  approaches: Approach[];
  why: string;
  changes: { ago: number; text: string }[];
}

const FIXED_GREEN_SEC = 30;
const KEEP = 20;

const FROM: Record<Direction, Approach['from']> = { N: 'south', S: 'north', E: 'west', W: 'east' };
const ORDER: Approach['from'][] = ['north', 'south', 'west', 'east'];

export const other = (axis: Axis): Axis => (axis === 'NS' ? 'EW' : 'NS');
export const axisOf = (d: Direction): Axis => (d === 'N' || d === 'S' ? 'NS' : 'EW');
export const greenAxis = (phase: Phase): Axis | null =>
  phase === 'NS_GREEN' ? 'NS' : phase === 'EW_GREEN' ? 'EW' : null;

/** "Market Road" runs east-west, "2nd Avenue" runs north-south */
export function roadOf(nodeId: string, axis: Axis): string {
  const [road, avenue] = junctionName(nodeId).split(' and ');
  return (axis === 'NS' ? avenue : road) ?? nodeId;
}

function count(engine: UrbanFlowEngine, node: Intersection, axis: Axis, stoppedOnly: boolean): number {
  let n = 0;
  for (const edgeId of node.incomingEdgeIds) {
    const edge = engine.graph.edges[edgeId];
    if (axisOf(edge.direction) !== axis) continue;
    for (const id of edge.vehicleIds) if (!stoppedOnly || engine.vehicles[id].speed < 0.5) n++;
  }
  return n;
}

const cars = (n: number) => (n === 1 ? '1 car' : `${n} cars`);

/** The same rule the engine's smart controller uses, for one crossing */
export function smartWouldSwitch(engine: UrbanFlowEngine, node: Intersection, greenSeconds: number): boolean {
  const axis = greenAxis(node.currentPhase);
  if (!axis || greenSeconds < 8) return false;
  if (count(engine, node, other(axis), false) === 0) return false;
  if (greenSeconds >= 45) return true;
  const mine = axis === 'NS' ? node.pressureNS : node.pressureEW;
  const theirs = axis === 'NS' ? node.pressureEW : node.pressureNS;
  return (mine <= 0 && theirs > 0.2) || (theirs > 0 && theirs > mine * 1.2);
}

function reason(engine: UrbanFlowEngine, node: Intersection, from: Axis, seconds: number, style: LightStyle): string {
  const here = roadOf(node.id, from);
  const there = roadOf(node.id, other(from));
  const waitingHere = count(engine, node, from, true);
  const waitingThere = count(engine, node, other(from), true);
  if (style === 'you') return `You switched to ${there}. ${cars(waitingThere)} waiting there, ${waitingHere} on ${here}.`;
  if (style === 'timer') return `30 seconds were up. ${cars(waitingThere)} waiting on ${there}, ${waitingHere} on ${here}.`;
  if (node.preemptedByEvId) return `Ambulance coming. ${there} gets green.`;
  if (seconds >= 45) return `${here} had green for 45 seconds, the longest allowed.`;
  const mine = from === 'NS' ? node.pressureNS : node.pressureEW;
  if (mine <= 0 && waitingHere > 0) return `The road ahead of ${here} was full, so ${there} goes.`;
  if (waitingHere === 0 && waitingThere === 0) return `Cars are coming on ${there} and none were waiting on ${here}.`;
  if (waitingHere === 0) return `Nobody was waiting on ${here}. ${cars(waitingThere)} waiting on ${there}.`;
  return `${there} needed it more: ${cars(waitingThere)} waiting there, ${waitingHere} on ${here}.`;
}

/** Call after every engine step */
export function recordSignals(engine: UrbanFlowEngine, memory: SignalMemory, styleOf: (nodeId: string) => LightStyle): void {
  for (const nodeId of engine.graph.intersectionIds) {
    const node = engine.graph.intersections[nodeId];
    const seen = memory.get(nodeId);
    if (!seen) {
      memory.set(nodeId, { phase: node.currentPhase, since: engine.tickCount, changes: [] });
      continue;
    }
    if (seen.phase === node.currentPhase) continue;
    const before = greenAxis(seen.phase);
    if (before) {
      const seconds = Math.round((engine.tickCount - seen.since) * DT);
      seen.changes.unshift({ tick: engine.tickCount, text: reason(engine, node, before, seconds, styleOf(nodeId)) });
      seen.changes.length = Math.min(seen.changes.length, KEEP);
    }
    seen.phase = node.currentPhase;
    seen.since = engine.tickCount;
  }
}

function explain(engine: UrbanFlowEngine, node: Intersection, seconds: number, style: LightStyle): string {
  const axis = greenAxis(node.currentPhase);
  if (!axis) return 'Yellow. The other road gets green next.';
  const here = roadOf(node.id, axis);
  const there = roadOf(node.id, other(axis));
  if (style === 'you') return `${here} is green until you press the button.`;
  if (style === 'timer') {
    return `${here} is green. It changes in ${Math.max(0, FIXED_GREEN_SEC - seconds)} s, whoever is waiting.`;
  }
  if (node.preemptedByEvId) return `Holding ${here} green for the ambulance.`;
  if (seconds < 8) return `${here} just got green. It stays at least 8 seconds.`;
  if (count(engine, node, other(axis), false) === 0) return `${here} stays green: nobody is coming on ${there}.`;
  return `${here} stays green until ${there} needs it more.`;
}

export function readJunction(
  engine: UrbanFlowEngine,
  memory: SignalMemory,
  nodeId: string,
  style: LightStyle,
  limit = 4
): JunctionNow | null {
  const node = engine.graph.intersections[nodeId];
  if (!node) return null;
  const seen = memory.get(nodeId);
  const seconds = seen ? Math.floor((engine.tickCount - seen.since) * DT) : 0;
  const approaches: Approach[] = node.incomingEdgeIds.map((edgeId) => {
    const edge = engine.graph.edges[edgeId];
    const axis = axisOf(edge.direction);
    const lamp: Lamp = !node.currentPhase.startsWith(axis) ? 'red' : node.currentPhase.endsWith('GREEN') ? 'green' : 'yellow';
    const waiting = edge.vehicleIds.filter((id) => engine.vehicles[id].speed < 0.5).length;
    return { from: FROM[edge.direction], lamp, waiting };
  });
  approaches.sort((a, b) => ORDER.indexOf(a.from) - ORDER.indexOf(b.from));
  return {
    approaches,
    why: explain(engine, node, seconds, style),
    changes: (seen?.changes ?? []).slice(0, limit).map((c) => ({ ago: Math.round((engine.tickCount - c.tick) * DT), text: c.text })),
  };
}
