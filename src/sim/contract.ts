/**
 * Shared interfaces between the simulation layer (src/sim), the 3D scene (src/scene)
 * and the React UI (src/components). Change only if all three sides change with it.
 */
import type { UrbanFlowEngine } from '../engine/simulation';
import type { BenchmarkResult, ScenarioId } from '../engine/types';

export type Side = 'timer' | 'smart';
export type Traffic = 'quiet' | 'normal' | 'heavy';
export type Speed = 1 | 2 | 4;
export const TRAFFIC_DEMAND: Record<Traffic, number> = { quiet: 0.6, normal: 1.0, heavy: 1.8 };

export interface CityState {
  readonly side: Side;
  /** timer = FIXED_BASELINE, smart = ADAPTIVE_COORDINATED */
  readonly engine: UrbanFlowEngine;
  /** Total car-minutes spent stopped (speed < 0.5) since the last reset */
  lostMinutes: number;
  carsHome: number;
  /** vehicle id -> seconds it has been stopped without moving off (cleared when speed > 2) */
  stoppedFor: Map<string, number>;
}

export interface ActionResult {
  ok: boolean;
  /** Plain-English text ready to show the user */
  message: string;
}

/** Implemented by `class TwinSim` in src/sim/twin.ts: `new TwinSim(scenarioId, demand?)` */
export interface Twin {
  readonly timer: CityState;
  readonly smart: CityState;
  readonly scenarioId: ScenarioId;
  readonly demand: number;
  playing: boolean;
  speed: Speed;
  /** Fraction (0..1) of the way from the last 0.1 s tick to the next, for smooth drawing */
  readonly alpha: number;
  /** Increments on every reset, so renderers can drop cached car positions */
  readonly generation: number;
  /** Call once per animation frame with elapsed real seconds (implementation clamps to 0.1) */
  advance(realSeconds: number): void;
  /** Listener runs after every 0.1 s tick of both engines. Returns unsubscribe. */
  onTick(listener: () => void): () => void;
  /** Rebuilds both engines and warm-starts them (SC-01 60 s, SC-02 25 s, SC-03 40 s) */
  reset(scenarioId?: ScenarioId, demand?: number): void;
  setDemand(demand: number): void;
  /** Applies to both cities */
  toggleRoad(corridorId: string): ActionResult;
  /** Applies to both cities. ok=false means it is queued waiting to enter */
  sendAmbulance(): ActionResult;
  closedRoads(): string[];
}

export interface Callout {
  /** Stable while it describes the same moment */
  id: string;
  side: Side;
  nodeId: string;
  kind: 'empty-green' | 'early-change' | 'ambulance';
  text: string;
}

/** Implemented by `class CalloutTracker` in src/sim/insights.ts */
export interface Callouts {
  /** At most one per city; each stays at least 4 s of real time */
  update(twin: Twin, nowMs: number): Record<Side, Callout | null>;
}

/* src/sim/names.ts exports:
 *   roadName(corridorId): string      e.g. "Market Road, 2nd to 3rd Avenue"
 *   junctionName(nodeId): string      e.g. "Market Road and 2nd Avenue"
 *   listRoads(): { id: string; name: string }[]
 */

/* src/sim/useBenchmark.ts exports:
 *   useBenchmark(scenarioId, demand): BenchmarkState   (runs in a Web Worker, cached)
 */
export interface BenchmarkState {
  result: BenchmarkResult | null;
  running: boolean;
}

export interface PickHit {
  side: Side;
  kind: 'road' | 'junction';
  /** corridor id (E-05) or intersection id (I-05) */
  id: string;
}

/**
 * Implemented by `class CityScene` in src/scene/CityScene.ts:
 *   new CityScene(canvas: HTMLCanvasElement, options: { reducedMotion: boolean })
 *   static CityScene.isSupported(): boolean
 * All x/y values are CSS pixels relative to the canvas.
 */
export interface Scene {
  setTwin(twin: Twin): void;
  /** Canvas CSS size. Cities sit side by side, or stacked when width < height */
  resize(width: number, height: number): void;
  /** Pixels covered by overlays at the top and bottom, so cities are framed between them */
  setInsets(insets: { top: number; bottom: number }): void;
  /** Draws one frame. The caller advances the twin first */
  render(): void;
  setHoveredRoad(corridorId: string | null): void;
  pick(x: number, y: number): PickHit | null;
  /** Both cameras fly to this junction; null returns to the whole city */
  focusJunction(nodeId: string | null): void;
  project(side: Side, nodeId: string): { x: number; y: number };
  dispose(): void;
}
