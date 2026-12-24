/**
 * Follows one car's trip in both cities. Reads engine state only.
 *
 * Vehicle ids are NOT the same trip in both engines: a car that finds its entry
 * blocked in one city is dropped there and uses up no number. The spawner's random
 * draws are identical, so a trip is matched by entry point, start time and destination.
 */
import type { UrbanFlowEngine } from '../engine/simulation';
import type { Vehicle } from '../engine/types';
import type { Side, Twin } from './contract';
import { axisOf, roadOf, type Lamp } from './junction';
import { junctionName } from './names';

export interface Trip {
  generation: number;
  /** the same trip has its own vehicle id in each city */
  ids: Record<Side, string>;
  key: string;
  label: string;
}

export interface SideStatus {
  state: 'moving' | 'stopped' | 'arrived' | 'gone';
  /** trip time so far, or the final trip time once arrived (simulated seconds) */
  seconds: number;
  /** total time spent standing still */
  waited: number;
  /** light at the junction ahead, null on the last stretch */
  lamp: Lamp | null;
  text: string;
}

export interface TripStatus {
  sides: Record<Side, SideStatus>;
  headline: string;
}

export const tripKey = (v: Vehicle) => `${v.spawnTime}|${v.originNodeId}|${v.destNodeId}`;

const END: Record<string, string> = { N: 'north', S: 'south', E: 'east', W: 'west' };

/** "the west end of Market Road" for an edge-of-town node such as P-W1 */
function placeName(engine: UrbanFlowEngine, nodeId: string): string {
  const node = engine.graph.perimeterNodes[nodeId];
  if (!node) return 'the edge of town';
  const axis = node.side === 'N' || node.side === 'S' ? 'NS' : 'EW';
  return `the ${END[node.side]} end of ${roadOf(node.connectedIntersectionId, axis)}`;
}

/**
 * The best car to sit in: in both cities, only just arrived in town, with a long way to go.
 * `avoid` is the key of the car being left.
 */
export function pickTrip(twin: Twin, avoid?: string): Trip | null {
  const smart = twin.smart.engine;
  const byKey = new Map<string, Vehicle>();
  for (const id of smart.vehicleOrder) {
    const v = smart.vehicles[id];
    if (v.type === 'CIVILIAN') byKey.set(tripKey(v), v);
  }

  let best: { t: Vehicle; s: Vehicle; score: number[] } | null = null;
  for (const id of twin.timer.engine.vehicleOrder) {
    const t = twin.timer.engine.vehicles[id];
    const s = byKey.get(tripKey(t));
    if (!s || t.type !== 'CIVILIAN') continue;
    const score = [
      tripKey(t) === avoid ? 0 : 1,
      // still on the road into town in both cities
      t.currentEdgeIndex === 0 && s.currentEdgeIndex === 0 ? 1 : 0,
      -Math.max(t.currentEdgeIndex, s.currentEdgeIndex),
      Math.min(t.routeEdgeIds.length, s.routeEdgeIds.length),
      t.spawnTime,
    ];
    const i = best ? score.findIndex((n, k) => n !== best!.score[k]) : 0;
    if (!best || (i >= 0 && score[i] > best.score[i])) best = { t, s, score };
  }
  if (!best) return null;

  const engine = twin.timer.engine;
  return {
    generation: twin.generation,
    ids: { timer: best.t.id, smart: best.s.id },
    key: tripKey(best.t),
    label: `From ${placeName(engine, best.t.originNodeId)} to ${placeName(engine, best.t.destNodeId)}`,
  };
}

function lampAhead(engine: UrbanFlowEngine, v: Vehicle): Lamp | null {
  const edge = engine.graph.edges[v.routeEdgeIds[v.currentEdgeIndex]];
  const node = engine.graph.intersections[edge.toNodeId];
  if (!node) return null;
  if (!node.currentPhase.startsWith(axisOf(edge.direction))) return 'red';
  return node.currentPhase.endsWith('GREEN') ? 'green' : 'yellow';
}

function describe(engine: UrbanFlowEngine, v: Vehicle, stopped: boolean, lamp: Lamp | null): string {
  const edge = engine.graph.edges[v.routeEdgeIds[v.currentEdgeIndex]];
  const axis = axisOf(edge.direction);
  if (!engine.graph.intersections[edge.toNodeId]) {
    const road = roadOf(edge.fromNodeId, axis);
    return stopped ? `Stopped on ${road}, on the last stretch.` : `On the last stretch, along ${road}.`;
  }
  const road = roadOf(edge.toNodeId, axis);
  const junction = junctionName(edge.toNodeId);
  if (!stopped) return `Driving on ${road}. The light at ${junction} is ${lamp}.`;
  if (lamp === 'green') return `In a queue on ${road}. The light at ${junction} is green.`;
  return `Waiting at a ${lamp} light, ${junction}.`;
}

function headline(sides: Record<Side, SideStatus>): string {
  const { timer, smart } = sides;
  if (timer.state === 'gone' || smart.state === 'gone') return 'This car left the road. Pick another car.';
  const still = (s: SideStatus) =>
    s.state !== 'stopped'
      ? 'still driving'
      : s.lamp === 'red' || s.lamp === 'yellow'
        ? `still at a ${s.lamp} light`
        : 'still stuck in traffic';
  if (smart.state === 'arrived' && timer.state === 'arrived') {
    const gap = Math.round(timer.seconds - smart.seconds);
    if (gap === 0) return 'Home in both cities, in the same time.';
    return `Home in both cities. The ${gap > 0 ? 'smart' : 'timer'} city got you there ${Math.abs(gap)} s sooner.`;
  }
  if (smart.state === 'arrived') return `You are home. In the timer city, you are ${still(timer)}.`;
  if (timer.state === 'arrived') return `In the timer city you are home. In the smart city, you are ${still(smart)}.`;
  return 'Same car, same start, same way home. Watch who gets there first.';
}

export class TripTracker {
  private last: Record<Side, SideStatus & { lastStretch: boolean }>;

  constructor(
    private twin: Twin,
    readonly trip: Trip
  ) {
    const blank = { state: 'moving' as const, seconds: 0, waited: 0, lamp: null, text: '', lastStretch: false };
    this.last = { timer: { ...blank }, smart: { ...blank } };
    this.update();
  }

  /** True once the cities were restarted; the tracked car no longer exists */
  get stale(): boolean {
    return this.twin.generation !== this.trip.generation;
  }

  /** Call after every tick (and whenever the status is shown) */
  update(): TripStatus {
    if (!this.stale) {
      for (const side of ['timer', 'smart'] as const) this.updateSide(side);
    }
    return { sides: this.last, headline: headline(this.last) };
  }

  private updateSide(side: Side): void {
    const before = this.last[side];
    if (before.state === 'arrived' || before.state === 'gone') return;
    const city = this.twin[side];
    const engine = city.engine;
    const id = this.trip.ids[side];
    const v = engine.vehicles[id];

    if (!v) {
      // the engine only removes a car when it drives out at the end of its route
      const arrived = before.lastStretch;
      const seconds = arrived ? engine.simTime - Number(this.trip.key.split('|')[0]) : before.seconds;
      this.last[side] = {
        ...before,
        state: arrived ? 'arrived' : 'gone',
        seconds,
        lamp: null,
        text: arrived ? `Home. The trip took ${Math.round(seconds)} s.` : 'This car is no longer on the road.',
      };
      return;
    }

    // same hysteresis as the twin, so a creeping queue does not flicker
    const stopped = v.speed < 0.5 || city.stoppedFor.has(id);
    const lamp = lampAhead(engine, v);
    this.last[side] = {
      state: stopped ? 'stopped' : 'moving',
      seconds: engine.simTime - v.spawnTime,
      waited: v.totalWaitTime,
      lamp,
      lastStretch: v.currentEdgeIndex >= v.routeEdgeIds.length - 1,
      text: describe(engine, v, stopped, lamp),
    };
  }
}
