/**
 * Shared interfaces between the simulation layer (src/sim), the 3D scene (src/scene)
 * and the React UI (src/components). Change only if all three sides change with it.
 */
import type { UrbanFlowEngine } from '../engine/simulation';
import type { SignalMemory } from './junction';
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
  /** why each light changed */
  signals?: SignalMemory;
  /** cars that changed path, and why */
  routes?: RouteMemory;
  /** what an operator should know about, newest first */
  alerts?: AlertMemory;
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
  /** Two at once, from different sides, in both cities */
  sendTwoAmbulances(): ActionResult;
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

/* ---------- cameras and route log (control room) ---------- */

/** The side of the junction the cars come from */
export type ApproachSide = 'north' | 'south' | 'west' | 'east';
export interface CameraShot {
  side: Side;
  nodeId: string;
  from: ApproachSide;
}
export interface Detection {
  vehicleId: string;
  kind: 'car' | 'ambulance';
  stopped: boolean;
  /** 0..1 of the image, top-left origin */
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface CameraFrame {
  detections: Detection[];
  seen: number;
  stopped: number;
}
/** CityScene implements this as well as Scene */
export interface CameraRig {
  /** Fixed pixel size, pixel ratio 1; replaces resize() for this instance */
  setupCameras(width: number, height: number): void;
  /** Once per animation frame, after twin.advance and before any shoot */
  beginCameraFrame(): void;
  /** Renders and copies the image into target (scaled to fit its canvas). Draws no boxes */
  shoot(shot: CameraShot, target: CanvasRenderingContext2D, options?: { withoutCars?: boolean }): CameraFrame;
}

export type RerouteCause = 'blocked' | 'queue' | 'quicker';
export interface RouteChange {
  id: number;
  tick: number;
  vehicleId: string;
  kind: 'car' | 'ambulance';
  /** junction where the old and new routes split */
  nodeId: string;
  cause: RerouteCause;
  avoidedCorridorId: string | null;
  carsOnAvoided: number;
  /** remaining route from the split, before and after */
  fromEdgeIds: string[];
  toEdgeIds: string[];
  /** new minus old; may be negative */
  extraMetres: number;
  /** plain English, street names only */
  text: string;
}
export interface RouteMemory {
  seen: Map<string, { route: string[]; index: number }>;
  /** newest first, at most 100 */
  changes: RouteChange[];
  total: number;
}

/* ---------- counting cars from the picture (src/scene/carCounter.ts) ---------- */

export interface PixelCount {
  /** cars found in the picture alone, never from the simulator */
  counted: number;
  /** 1 = differs from the empty road; one byte per pixel, width * height */
  mask: Uint8Array;
}

/* ---------- control room alerts (src/sim/alerts.ts) ---------- */

export type AlertKind = 'blocked' | 'reopened' | 'jam' | 'ambulance-sent' | 'ambulance-arrived';
export interface Alert {
  id: number;
  tick: number;
  kind: AlertKind;
  /** the junction whose cameras show it best */
  nodeId: string;
  /** plain English, street names only */
  text: string;
}
export interface AlertMemory {
  /** newest first, at most 50 */
  list: Alert[];
  total: number;
  /** roads already reported as jammed, cleared when the jam ends */
  jammed: Set<string>;
  closed: Set<string>;
  ambulances: Set<string>;
}
