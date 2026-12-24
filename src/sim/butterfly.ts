/** Two identical timer cities; one gets a single light changed. The difference per road is the effect. */
import { DT, UrbanFlowEngine } from '../engine/simulation';
import { greenAxis, type Axis } from './junction';
import { junctionName, roadName } from './names';

const TIMER_GREEN_SEC = 30;
export const BUTTERFLY_WARMUP_SEC = 60;
export const BUTTERFLY_TICKS = 1200;

export interface LightTweak {
  nodeId: string;
  /** EW is the "Road" through the crossing, NS the "Avenue" */
  axis: Axis;
  /** how long that street now gets green; the timer default is 30 */
  greenSec: number;
}

export interface Street {
  id: string;
  name: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  edgeIds: string[];
}

export function listStreets(engine: UrbanFlowEngine): Street[] {
  const { graph } = engine;
  const inner = graph.corridorIds.map((id) => {
    const edgeIds = graph.corridorToEdgeIds[id];
    const edge = graph.edges[edgeIds[0]];
    return { id, name: roadName(id), from: graph.intersections[edge.fromNodeId], to: graph.intersections[edge.toNodeId], edgeIds };
  });
  const outer = graph.perimeterIds.map((id) => {
    const p = graph.perimeterNodes[id];
    const [road, avenue] = junctionName(p.connectedIntersectionId).split(' and ');
    const end = { N: 'north', S: 'south', W: 'west', E: 'east' }[p.side];
    return {
      id,
      name: `${p.side === 'N' || p.side === 'S' ? avenue : road}, ${end} city edge`,
      from: graph.intersections[p.connectedIntersectionId],
      to: p,
      edgeIds: [p.entryEdgeId, p.exitEdgeId],
    };
  });
  return [...inner, ...outer];
}

export class Butterfly {
  readonly before: UrbanFlowEngine;
  readonly after: UrbanFlowEngine;
  readonly streets: Street[];
  ticks = 0;
  /** stopped-car seconds per street since the change */
  readonly waitBefore: number[];
  readonly waitAfter: number[];
  private tweak: LightTweak | null;
  private lastPhase = '';

  constructor(demand: number, tweak: LightTweak | null, seed?: number, warmupSec = BUTTERFLY_WARMUP_SEC) {
    const make = () => {
      const engine = new UrbanFlowEngine({ mode: 'FIXED_BASELINE', scenarioId: 'SC-01', demandMultiplier: demand, seed });
      engine.stepSeconds(warmupSec);
      return engine;
    };
    this.before = make();
    this.after = make();
    this.tweak = tweak;
    this.streets = listStreets(this.before);
    this.waitBefore = this.streets.map(() => 0);
    this.waitAfter = this.streets.map(() => 0);
    this.applyTweak();
  }

  get done(): boolean {
    return this.ticks >= BUTTERFLY_TICKS;
  }

  step(count: number): void {
    for (let n = 0; n < count && !this.done; n++) {
      this.before.step();
      this.after.step();
      this.applyTweak();
      this.ticks++;
      this.add(this.before, this.waitBefore);
      this.add(this.after, this.waitAfter);
    }
  }

  /** after minus before, in car-minutes: below zero means less waiting */
  change(): number[] {
    return this.waitAfter.map((after, i) => (after - this.waitBefore[i]) / 60);
  }

  totals(): { before: number; after: number } {
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0) / 60;
    return { before: sum(this.waitBefore), after: sum(this.waitAfter) };
  }

  /** The engine switches at 30 s, so shifting the clock as a green starts changes its length */
  private applyTweak(): void {
    if (!this.tweak) return;
    const node = this.after.graph.intersections[this.tweak.nodeId];
    if (node.currentPhase === this.lastPhase) return;
    this.lastPhase = node.currentPhase;
    if (greenAxis(node.currentPhase) === this.tweak.axis) node.phaseElapsed += TIMER_GREEN_SEC - this.tweak.greenSec;
  }

  private add(engine: UrbanFlowEngine, wait: number[]): void {
    this.streets.forEach((street, i) => {
      for (const edgeId of street.edgeIds) {
        for (const id of engine.graph.edges[edgeId].vehicleIds) if (engine.vehicles[id].speed < 0.5) wait[i] += DT;
      }
    });
  }
}
