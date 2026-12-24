/** Two engines fed the same traffic and stepped together: timer lights vs smart lights. */
import { canCloseCorridor } from '../engine/network';
import { DT, UrbanFlowEngine } from '../engine/simulation';
import type { ControlMode, ScenarioId } from '../engine/types';
import type { ActionResult, CityState, Side, Speed, Twin } from './contract';

/** Seconds fast-forwarded so the city is busy at load (SC-02/03 stop before their event) */
export const WARM_START_SEC: Record<ScenarioId, number> = { 'SC-01': 60, 'SC-02': 25, 'SC-03': 40 };

const AMBULANCE_ROUTES = [
  ['PE-W0-IN', 'P-E3'],
  ['PE-N0-IN', 'P-S3'],
] as const;

const MAX_FRAME_SEC = 0.1;

function createCity(side: Side, scenarioId: ScenarioId, demand: number): CityState {
  const mode: ControlMode = side === 'timer' ? 'FIXED_BASELINE' : 'ADAPTIVE_COORDINATED';
  return {
    side,
    engine: new UrbanFlowEngine({ mode, scenarioId, demandMultiplier: demand }),
    lostMinutes: 0,
    carsHome: 0,
    stoppedFor: new Map(),
  };
}

function stepCity(city: CityState): void {
  const { engine, stoppedFor } = city;
  engine.step();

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
    if (!this.playing) return;
    this.accumulator += Math.min(MAX_FRAME_SEC, Math.max(0, realSeconds)) * this.speed;
    while (this.accumulator >= DT - 1e-9) {
      this.accumulator -= DT;
      this.tick();
      this.listeners.forEach((listener) => listener());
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

  closedRoads(): string[] {
    return this._timer.engine.getClosedCorridorIds();
  }

  private build(): void {
    this.accumulator = 0;
    this.ambulanceCount = 0;
    this._timer = createCity('timer', this._scenarioId, this._demand);
    this._smart = createCity('smart', this._scenarioId, this._demand);
    const ticks = Math.round(WARM_START_SEC[this._scenarioId] / DT);
    for (let i = 0; i < ticks; i++) this.tick();
  }

  private tick(): void {
    for (const city of [this._timer, this._smart]) {
      stepCity(city);
      // Once per simulated second is enough, and a full snapshot is not free
      if (city.engine.tickCount % 10 === 0) {
        city.carsHome = city.engine.getTelemetrySnapshot().completedVehicleCount;
      }
    }
  }
}
