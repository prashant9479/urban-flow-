/** Two engines fed the same traffic and stepped together: timer lights vs smart lights. */
import { canCloseCorridor } from '../engine/network';
import { DT, UrbanFlowEngine } from '../engine/simulation';
import type { ControlMode, ScenarioId } from '../engine/types';
import { createAlertMemory, recordAlerts } from './alerts';
import { greenAxis, recordSignals, smartWouldSwitch, type LightStyle } from './junction';
import { createRouteMemory, recordRoutes } from './routes';
import type { ActionResult, CityState, Side, Speed, Twin } from './contract';

/** Seconds fast-forwarded so the city is busy at load (SC-02/03 stop before their event) */
export const WARM_START_SEC: Record<ScenarioId, number> = { 'SC-01': 60, 'SC-02': 25, 'SC-03': 40 };

const AMBULANCE_ROUTES = [
  ['PE-W0-IN', 'P-E3'],
  ['PE-N0-IN', 'P-S3'],
] as const;

/** Street words for the two routes above, in the same order */
export const TWO_AMBULANCES = [
  { name: 'Station Road ambulance', trip: 'From the west to Lake Road' },
  { name: '1st Avenue ambulance', trip: 'From the north to 4th Avenue' },
];

const MAX_FRAME_SEC = 0.1;
/** "Beat the smart light" lasts this long */
export const GAME_TICKS = 600;
const MIN_GREEN_TICKS = 30;

export interface Score {
  /** car-seconds of waiting at the played crossing */
  here: number;
  /** and at the crossings next to it */
  around: number;
}
export interface Challenge {
  nodeId: string;
  ticks: number;
  /** timer = the city you control, smart = the city UrbanFlow controls */
  score: Record<Side, Score>;
}

export interface AmbulanceRun {
  id?: string;
  /** since it was sent; stops counting on arrival */
  seconds: number;
  done: boolean;
}
export interface AmbulancePair extends Record<Side, AmbulanceRun[]> {
  sentAt: number;
}

function timeRuns(city: CityState, runs: AmbulanceRun[], sentAt: number): void {
  const { engine } = city;
  runs.forEach((run, i) => {
    if (run.done) return;
    run.seconds = engine.simTime - sentAt;
    if (run.id) {
      run.done = !engine.vehicles[run.id];
      return;
    }
    // it was waiting at the entrance: pick it up once it is in
    const origin = engine.graph.edges[AMBULANCE_ROUTES[i][0]].fromNodeId;
    run.id = engine.vehicleOrder.find((id) => {
      const v = engine.vehicles[id];
      return v.type === 'EMERGENCY' && v.originNodeId === origin && v.spawnTime > sentAt;
    });
  });
}

function waitingAt(city: CityState, nodeId: string): number {
  const { engine } = city;
  let n = 0;
  for (const edgeId of engine.graph.intersections[nodeId].incomingEdgeIds) {
    for (const id of engine.graph.edges[edgeId].vehicleIds) if (engine.vehicles[id].speed < 0.5) n++;
  }
  return n;
}

function createCity(side: Side, scenarioId: ScenarioId, demand: number): CityState {
  const mode: ControlMode = side === 'timer' ? 'FIXED_BASELINE' : 'ADAPTIVE_COORDINATED';
  return {
    side,
    engine: new UrbanFlowEngine({ mode, scenarioId, demandMultiplier: demand }),
    lostMinutes: 0,
    carsHome: 0,
    stoppedFor: new Map(),
    signals: new Map(),
    routes: createRouteMemory(),
    alerts: createAlertMemory(),
  };
}

function stepCity(city: CityState): void {
  const { engine, stoppedFor } = city;
  engine.step();
  recordRoutes(engine, city.routes!);
  recordAlerts(engine, city.alerts!);

  let stopped = 0;
  for (const id of engine.vehicleOrder) {
    const v = engine.vehicles[id];
    if (v.speed < 0.5) {
      stopped++;
      stoppedFor.set(id, (stoppedFor.get(id) ?? 0) + DT);
    } else if (v.speed > 2) {
      stoppedFor.delete(id);
    }
  }
  for (const id of stoppedFor.keys()) {
    if (!engine.vehicles[id]) stoppedFor.delete(id);
  }
  city.lostMinutes += (stopped * DT) / 60;
}

export class TwinSim implements Twin {
  playing = true;
  speed: Speed = 1;
  /** set while the game is on: both cities run timers except the one played crossing */
  challenge: Challenge | null = null;
  /** stopwatches for the last two ambulances sent together */
  pair: AmbulancePair | null = null;

  private _timer!: CityState;
  private _smart!: CityState;
  private _scenarioId: ScenarioId;
  private _demand: number;
  private _generation = 0;
  private accumulator = 0;
  private ambulanceCount = 0;
  private listeners = new Set<() => void>();

  constructor(scenarioId: ScenarioId, demand = 1.0) {
    this._scenarioId = scenarioId;
    this._demand = demand;
    this.build();
  }

  get timer(): CityState {
    return this._timer;
  }
  get smart(): CityState {
    return this._smart;
  }
  get scenarioId(): ScenarioId {
    return this._scenarioId;
  }
  get demand(): number {
    return this._demand;
  }
  get generation(): number {
    return this._generation;
  }
  get alpha(): number {
    return Math.min(1, Math.max(0, this.accumulator / DT));
  }

  advance(realSeconds: number): void {
    if (!this.playing || (this.challenge && this.challenge.ticks >= GAME_TICKS)) return;
    this.accumulator += Math.min(MAX_FRAME_SEC, Math.max(0, realSeconds)) * this.speed;
    while (this.accumulator >= DT - 1e-9) {
      this.accumulator -= DT;
      this.tick();
      this.listeners.forEach((listener) => listener());
      if (this.challenge && this.challenge.ticks >= GAME_TICKS) break;
    }
  }

  onTick(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  reset(scenarioId: ScenarioId = this._scenarioId, demand: number = this._demand): void {
    this._scenarioId = scenarioId;
    this._demand = demand;
    this._generation++;
    this.build();
  }

  setDemand(demand: number): void {
    this._demand = demand;
    this._timer.engine.setDemandMultiplier(demand);
    this._smart.engine.setDemandMultiplier(demand);
  }

  /** Restarts both cities from the very same moment, so the game is fair */
  startChallenge(nodeId: string): void {
    this._generation++;
    this.build(nodeId);
  }

  /** The player's button: change the light at the played crossing */
  pressSwitch(): boolean {
    const game = this.challenge;
    if (!game || game.ticks >= GAME_TICKS) return false;
    return this.turnYellow(this._timer, game.nodeId, MIN_GREEN_TICKS);
  }

  private turnYellow(city: CityState, nodeId: string, minTicks: number): boolean {
    const node = city.engine.graph.intersections[nodeId];
    const axis = greenAxis(node.currentPhase);
    const since = city.signals?.get(nodeId)?.since ?? 0;
    if (!axis || city.engine.tickCount - since < minTicks) return false;
    node.currentPhase = `${axis}_YELLOW`;
    node.phaseElapsed = 0;
    return true;
  }

  toggleRoad(corridorId: string): ActionResult {
    const graph = this._timer.engine.graph;
    const edgeId = graph.corridorToEdgeIds[corridorId]?.[0];
    if (!edgeId) return { ok: false, message: 'That road cannot be blocked.' };

    const closing = graph.edges[edgeId].status === 'OPEN';
    if (closing && !canCloseCorridor(graph, corridorId)) {
      return { ok: false, message: 'That would cut off a junction. Reopen another road first.' };
    }
    this._timer.engine.toggleCorridorStatus(corridorId);
    this._smart.engine.toggleCorridorStatus(corridorId);
    return { ok: true, message: closing ? 'Road blocked in both cities' : 'Road reopened in both cities' };
  }

  sendAmbulance(): ActionResult {
    const [entry, dest] = AMBULANCE_ROUTES[this.ambulanceCount++ % AMBULANCE_ROUTES.length];
    const inTimer = this._timer.engine.dispatchEmergencyVehicle(entry, dest);
    const inSmart = this._smart.engine.dispatchEmergencyVehicle(entry, dest);
    return inTimer && inSmart
      ? { ok: true, message: 'Ambulance sent in both cities' }
      : { ok: false, message: 'Ambulance is waiting to enter' };
  }

  sendTwoAmbulances(): ActionResult {
    const pair: AmbulancePair = { sentAt: this._timer.engine.simTime, timer: [], smart: [] };
    let queued = false;
    for (const city of [this._timer, this._smart]) {
      pair[city.side] = AMBULANCE_ROUTES.map(([entry, dest]) => {
        const id = city.engine.dispatchEmergencyVehicle(entry, dest)?.id;
        queued ||= !id;
        return { id, seconds: 0, done: false };
      });
    }
    this.pair = pair;
    return queued
      ? { ok: false, message: 'An ambulance is waiting to enter' }
      : { ok: true, message: 'Two ambulances sent in both cities' };
  }

  closedRoads(): string[] {
    return this._timer.engine.getClosedCorridorIds();
  }

  private build(gameNode?: string): void {
    this.accumulator = 0;
    this.ambulanceCount = 0;
    this.challenge = null;
    this.pair = null;
    const scenarioId = gameNode ? 'SC-01' : this._scenarioId;
    this._timer = createCity('timer', scenarioId, this._demand);
    this._smart = createCity('smart', scenarioId, this._demand);
    // in the game both cities are timer cities, apart from the played crossing
    if (gameNode) this._smart.engine.setMode('FIXED_BASELINE');
    const ticks = Math.round(WARM_START_SEC[scenarioId] / DT);
    for (let i = 0; i < ticks; i++) this.tick();
    if (gameNode) {
      this.challenge = { nodeId: gameNode, ticks: 0, score: { timer: { here: 0, around: 0 }, smart: { here: 0, around: 0 } } };
    }
  }

  private tick(): void {
    const game = this.challenge;
    if (game) {
      // hold the played crossing: only the button or the smart rule may change it
      for (const city of [this._timer, this._smart]) {
        const node = city.engine.graph.intersections[game.nodeId];
        if (greenAxis(node.currentPhase)) node.phaseElapsed = 0;
      }
      const smart = this._smart;
      const node = smart.engine.graph.intersections[game.nodeId];
      const since = smart.signals?.get(game.nodeId)?.since ?? 0;
      if (smart.engine.tickCount % 10 === 0 && smartWouldSwitch(smart.engine, node, (smart.engine.tickCount - since) * DT)) {
        this.turnYellow(smart, game.nodeId, 0);
      }
    }
    for (const city of [this._timer, this._smart]) {
      stepCity(city);
      const style = (nodeId: string): LightStyle =>
        game?.nodeId === nodeId ? (city.side === 'timer' ? 'you' : 'smart') : game ? 'timer' : city.side;
      recordSignals(city.engine, city.signals!, style);
      if (this.pair) timeRuns(city, this.pair[city.side], this.pair.sentAt);
      // Once per simulated second is enough, and a full snapshot is not free
      if (city.engine.tickCount % 10 === 0) {
        city.carsHome = city.engine.getTelemetrySnapshot().completedVehicleCount;
      }
    }
    if (game) {
      game.ticks++;
      const g = this._timer.engine.graph;
      const next = g.intersections[game.nodeId].outgoingEdgeIds
        .map((id) => g.edges[id].toNodeId)
        .filter((id) => g.intersections[id]);
      for (const city of [this._timer, this._smart]) {
        game.score[city.side].here += waitingAt(city, game.nodeId) * DT;
        for (const id of next) game.score[city.side].around += waitingAt(city, id) * DT;
      }
    }
  }
}
