import {
  canCloseCorridor,
  createGridNetwork,
  type NetworkGraph,
} from './network';
import { mulberry32 } from './prng';
import {
  computeEdgeCost,
  findShortestPath,
  getReverseEdgeId,
} from './routing';
import { SCENARIOS } from './scenarios';
import type {
  ControlMode,
  EventLogEntry,
  Intersection,
  RoadEdge,
  ScenarioId,
  TelemetrySnapshot,
  TimelinePoint,
  Vehicle,
  VehicleType,
} from './types';

export const DT = 0.1; // 10 physics ticks per simulated second
export const CAR_LENGTH_M = 4.5;
export const MIN_GAP_M = 2.5;
export const MIN_SPACING_M = CAR_LENGTH_M + MIN_GAP_M; // 7.0 m

const FIXED_GREEN_SEC = 30;
const FIXED_YELLOW_SEC = 3;

const ADAPTIVE_T_MIN = 8;
const ADAPTIVE_T_MAX = 45;
const ADAPTIVE_YELLOW_SEC = 3;
const EV_YELLOW_SEC = 2;

const PRESSURE_WQ = 1.0;
const PRESSURE_WT = 0.22;
const PRESSURE_WD_NORMAL = 4.0;
const PRESSURE_WD_SPILLBACK = 24.0;
const SPILLBACK_SAT_THRESHOLD = 0.85;
const SWITCH_HYSTERESIS = 1.2;

const EV_SPEED_LIMIT_MPS = 18.5;
const EV_PREEMPT_HOPS = 2;
const EV_PREEMPT_ETA_SEC = 18;
const MAX_ACTIVE_VEHICLES = 420;

export interface EngineOptions {
  mode: ControlMode;
  scenarioId: ScenarioId;
  seed?: number;
  demandMultiplier?: number;
  warmupSeconds?: number;
}

export class UrbanFlowEngine {
  public graph: NetworkGraph;
  public vehicles: Record<string, Vehicle> = {};
  public vehicleOrder: string[] = [];
  public mode: ControlMode;
  public scenarioId: ScenarioId;
  public seed: number;
  public demandMultiplier: number;

  public simTime = 0;
  public tickCount = 0;

  private rng: () => number;
  private nextVehicleSeq = 1;
  private nextEventSeq = 1;
  private scriptedClosureDone = false;
  private scriptedEvDone = false;
  private pendingEvDispatches: Array<{ entryEdgeId: string; destNodeId: string }> = [];

  // Metrics accumulators
  private metricsStartSimTime = 0;
  private inWarmup = false;
  private completedCount = 0;
  private totalCompletedJourneyTime = 0;
  private droppedSpawns = 0;
  private cumulativeQueueSamples = 0;
  private queueSampleCount = 0;
  private currentQueuePerApproach = 0;
  private peakQueuePerApproach = 0;
  private maxObservedWaitTime = 0;
  private totalReroutes = 0;
  private lastEvTravelTime: number | null = null;
  private evCompletedCount = 0;
  private totalEvTravelTime = 0;
  private totalEvIntersectionsPreempted = 0;
  private evPreemptedNodes = new Map<string, Set<string>>();
  private timeline: TimelinePoint[] = [];
  private recentEvents: EventLogEntry[] = [];
  private lastTimelineSampleSec = -1;
  private reroutedBeforeNode = new Map<string, Set<string>>(); // vehId -> Set<edgeId>

  constructor(options: EngineOptions) {
    this.mode = options.mode;
    this.scenarioId = options.scenarioId;
    const scenario = SCENARIOS[options.scenarioId];
    this.seed = options.seed ?? scenario.seed;
    this.demandMultiplier = options.demandMultiplier ?? 1.0;
    this.inWarmup = (options.warmupSeconds ?? 0) > 0;
    this.rng = mulberry32(this.seed);
    this.graph = createGridNetwork();
    this.logEvent(
      'INFO',
      `${scenario.name} started (${
        this.mode === 'ADAPTIVE_COORDINATED' ? 'UrbanFlow Smart' : 'Standard Timers'
      })`
    );
  }

  public setMode(mode: ControlMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'FIXED_BASELINE') {
      // Clear preemption flags immediately when switching back to blind fixed timers
      for (const id of this.graph.intersectionIds) {
        this.graph.intersections[id].preemptedByEvId = null;
        this.graph.intersections[id].preemptDesiredAxis = null;
      }
    }
    this.logEvent(
      'INFO',
      `Switched to ${
        mode === 'ADAPTIVE_COORDINATED' ? 'UrbanFlow Smart' : 'Standard 30s Timers'
      }`
    );
  }

  public setDemandMultiplier(mult: number): void {
    this.demandMultiplier = Math.max(0.5, Math.min(2.5, Number(mult.toFixed(2))));
  }

  public step(): void {
    this.tickCount++;
    this.simTime = Number((this.tickCount * DT).toFixed(2));

    // 1. Scripted scenario triggers + Pending EVs + Deterministic Spawner
    this.processScriptedScenarioEvents();
    this.processPendingEvDispatches();
    this.spawnVehicles();

    // 2. Signal Controller (runs every 10 ticks = 1.0s simulated)
    if (this.tickCount % 10 === 0) {
      this.updateSignals(1.0);
    }

    // 3. Vehicle Physics (IDM-Lite with strict non-overlap clamp)
    this.updateVehiclePhysics();

    // 4. Intersection Transfer & Despawning
    this.processTransfers();

    // 5. Metrics Collector
    this.collectMetrics();
  }

  public stepSeconds(seconds: number): void {
    const ticks = Math.round(seconds / DT);
    for (let i = 0; i < ticks; i++) {
      this.step();
    }
  }

  /**
   * Resets KPI accumulators after a warmup period while keeping active
   * vehicles, signals, and network state intact.
   */
  public resetMetricsWindow(): void {
    this.inWarmup = false;
    this.metricsStartSimTime = this.simTime;
    this.completedCount = 0;
    this.totalCompletedJourneyTime = 0;
    this.droppedSpawns = 0;
    this.cumulativeQueueSamples = 0;
    this.queueSampleCount = 0;
    this.peakQueuePerApproach = 0;
    this.maxObservedWaitTime = 0;
    this.totalReroutes = 0;
    this.lastEvTravelTime = null;
    this.evCompletedCount = 0;
    this.totalEvTravelTime = 0;
    this.totalEvIntersectionsPreempted = 0;
    this.evPreemptedNodes.clear();
    this.timeline = [];
    this.lastTimelineSampleSec = -1;
    for (const vId of this.vehicleOrder) {
      const v = this.vehicles[vId];
      if (v) {
        v.currentIntersectionWait = 0;
      }
    }
  }

  public toggleCorridorStatus(
    corridorId: string
  ): { ok: boolean; status?: 'OPEN' | 'CLOSED'; message: string } {
    const edgeIds = this.graph.corridorToEdgeIds[corridorId];
    if (!edgeIds || edgeIds.length === 0) {
      return { ok: false, message: `Unknown corridor ${corridorId}` };
    }

    const currentStatus = this.graph.edges[edgeIds[0]].status;
    if (currentStatus === 'OPEN') {
      if (!canCloseCorridor(this.graph, corridorId)) {
        this.logEvent('WARNING', `Cannot isolate intersection (${corridorId})`);
        return { ok: false, message: 'Cannot isolate intersection' };
      }

      for (const eId of edgeIds) {
        this.graph.edges[eId].status = 'CLOSED';
      }
      this.logEvent('CLOSURE', `Street ${corridorId} blocked`);

      // In Adaptive mode, immediately recompute routes for all affected vehicles
      if (this.mode === 'ADAPTIVE_COORDINATED') {
        const closedSet = new Set(edgeIds);
        for (const vId of this.vehicleOrder) {
          const v = this.vehicles[vId];
          if (!v) continue;
          const remaining = v.routeEdgeIds.slice(v.currentEdgeIndex + 1);
          if (remaining.some((eid) => closedSet.has(eid))) {
            this.rerouteVehicle(v);
          }
        }
      }
      return { ok: true, status: 'CLOSED', message: `Road ${corridorId} Closed` };
    } else {
      for (const eId of edgeIds) {
        this.graph.edges[eId].status = 'OPEN';
      }
      this.logEvent('INFO', `Street ${corridorId} reopened`);
      return { ok: true, status: 'OPEN', message: `Road ${corridorId} Reopened` };
    }
  }

  public dispatchEmergencyVehicle(
    entryEdgeId?: string,
    destNodeId?: string
  ): Vehicle | null {
    const entryPool = [
      { entry: 'PE-W0-IN', dest: 'P-E3' },
      { entry: 'PE-N0-IN', dest: 'P-S3' },
      { entry: 'PE-W3-IN', dest: 'P-E0' },
      { entry: 'PE-S0-IN', dest: 'P-N3' },
    ];
    let chosenEntry = entryEdgeId;
    let chosenDest = destNodeId;
    if (!chosenEntry || !chosenDest) {
      const pick = entryPool[Math.floor(this.rng() * entryPool.length)];
      chosenEntry = chosenEntry ?? pick.entry;
      chosenDest = chosenDest ?? pick.dest;
    }

    const ev = this.spawnSpecificVehicle('EMERGENCY', chosenEntry, chosenDest, true);
    if (ev) {
      this.logEvent(
        'EV',
        `Ambulance dispatched (${ev.originNodeId} → ${ev.destNodeId})`
      );
      return ev;
    }

    // Queue for immediate spawn on the next tick when entry clearance >= MIN_SPACING_M
    this.pendingEvDispatches.push({ entryEdgeId: chosenEntry, destNodeId: chosenDest });
    this.logEvent('EV', `Ambulance waiting to enter at ${chosenEntry}`);
    return null;
  }

  private processPendingEvDispatches(): void {
    if (this.pendingEvDispatches.length === 0) return;
    const remaining: Array<{ entryEdgeId: string; destNodeId: string }> = [];
    for (const req of this.pendingEvDispatches) {
      const ev = this.spawnSpecificVehicle(
        'EMERGENCY',
        req.entryEdgeId,
        req.destNodeId,
        true
      );
      if (ev) {
        this.logEvent(
          'EV',
          `Ambulance dispatched (${ev.originNodeId} → ${ev.destNodeId})`
        );
      } else {
        remaining.push(req);
      }
    }
    this.pendingEvDispatches = remaining;
  }

  private processScriptedScenarioEvents(): void {
    if (this.inWarmup) return;
    const scenario = SCENARIOS[this.scenarioId];
    const windowElapsed = this.simTime - this.metricsStartSimTime;

    if (
      scenario.scriptedClosureAt !== undefined &&
      !this.scriptedClosureDone &&
      windowElapsed >= scenario.scriptedClosureAt - 1e-6
    ) {
      this.scriptedClosureDone = true;
      if (scenario.scriptedClosureCorridorId) {
        this.toggleCorridorStatus(scenario.scriptedClosureCorridorId);
      }
    }

    if (
      scenario.scriptedEvAt !== undefined &&
      !this.scriptedEvDone &&
      windowElapsed >= scenario.scriptedEvAt - 1e-6
    ) {
      this.scriptedEvDone = true;
      this.dispatchEmergencyVehicle(
        scenario.scriptedEvOrigin,
        scenario.scriptedEvDest
      );
    }
  }

  private spawnVehicles(): void {
    const scenario = SCENARIOS[this.scenarioId];
    const sides: Array<'E' | 'W' | 'N' | 'S'> = ['E', 'W', 'N', 'S'];

    for (const side of sides) {
      const sideTotalRate =
        side === 'E' || side === 'W'
          ? scenario.ewArrivalRate
          : scenario.nsArrivalRate;
      const perLaneProb = Math.min(
        0.8,
        (sideTotalRate / 8) * this.demandMultiplier * DT
      );

      const entryEdges = this.graph.entryEdgesBySide[side];
      for (const entryEdgeId of entryEdges) {
        const u1 = this.rng();
        const u2 = this.rng();
        const u3 = this.rng();

        if (u1 >= perLaneProb) continue;
        if (this.vehicleOrder.length >= MAX_ACTIVE_VEHICLES) {
          this.droppedSpawns++;
          continue;
        }

        const destSide = this.pickDestinationSide(side, u2);
        const destChoices = this.graph.exitNodesBySide[destSide];
        const destNodeId =
          destChoices[Math.floor(u3 * destChoices.length) % destChoices.length];

        const spawned = this.spawnSpecificVehicle(
          'CIVILIAN',
          entryEdgeId,
          destNodeId,
          false
        );
        if (!spawned) {
          this.droppedSpawns++;
        }
      }
    }
  }

  private pickDestinationSide(
    originSide: 'N' | 'S' | 'E' | 'W',
    u: number
  ): 'N' | 'S' | 'E' | 'W' {
    // 64% straight-through corridor demand, 18% left turn side, 18% right turn side
    const opposite: Record<'N' | 'S' | 'E' | 'W', 'N' | 'S' | 'E' | 'W'> = {
      N: 'S',
      S: 'N',
      E: 'W',
      W: 'E',
    };
    const cross: Record<
      'N' | 'S' | 'E' | 'W',
      ['N' | 'S' | 'E' | 'W', 'N' | 'S' | 'E' | 'W']
    > = {
      N: ['E', 'W'],
      S: ['E', 'W'],
      E: ['N', 'S'],
      W: ['N', 'S'],
    };
    if (u < 0.64) return opposite[originSide];
    if (u < 0.82) return cross[originSide][0];
    return cross[originSide][1];
  }

  private spawnSpecificVehicle(
    type: VehicleType,
    entryEdgeId: string,
    destNodeId: string,
    forceSpawn: boolean
  ): Vehicle | null {
    const entryEdge = this.graph.edges[entryEdgeId];
    if (!entryEdge || entryEdge.status === 'CLOSED') return null;

    // Check tail space on entryEdge so vehicles never overlap on spawn
    let spawnPos = 2.0;
    if (entryEdge.vehicleIds.length > 0) {
      const lastId = entryEdge.vehicleIds[entryEdge.vehicleIds.length - 1];
      const lastVeh = this.vehicles[lastId];
      if (!lastVeh || lastVeh.positionOnEdge < MIN_SPACING_M + 1.0) {
        if (!forceSpawn) return null;
        // If EV is forced and entry tail is occupied, place right behind if possible or wait until space opens?
        // To strictly uphold pos_lead - pos_follow >= MIN_SPACING_M, only spawn if >= MIN_SPACING_M available!
        // If entry PE-W0-IN is backed up, try clear space or place at 0 only if lastVeh >= MIN_SPACING_M.
        if (lastVeh && lastVeh.positionOnEdge < MIN_SPACING_M) {
          // Shift entry slightly or pick next clean entry slot? Better: check if we can shift non-overlapping or retry
          return null;
        }
        spawnPos = Math.max(0, (lastVeh?.positionOnEdge ?? MIN_SPACING_M) - MIN_SPACING_M);
      }
    }

    const tailPath = findShortestPath(
      this.graph,
      entryEdge.toNodeId,
      destNodeId,
      this.mode
    );
    if (!tailPath) return null;

    const id = `${type === 'EMERGENCY' ? 'EV' : 'V'}-${this.nextVehicleSeq++}`;
    const vehicle: Vehicle = {
      id,
      type,
      originNodeId: entryEdge.fromNodeId,
      destNodeId,
      routeEdgeIds: [entryEdgeId, ...tailPath],
      currentEdgeIndex: 0,
      positionOnEdge: spawnPos,
      speed: type === 'EMERGENCY' ? EV_SPEED_LIMIT_MPS * 0.75 : entryEdge.speedLimit * 0.7,
      spawnTime: this.simTime,
      totalWaitTime: 0,
      currentIntersectionWait: 0,
      rerouteCount: 0,
    };

    this.vehicles[id] = vehicle;
    this.vehicleOrder.push(id);
    entryEdge.vehicleIds.push(id);
    return vehicle;
  }

  private rerouteVehicle(vehicle: Vehicle): boolean {
    const currentEdge = this.graph.edges[vehicle.routeEdgeIds[vehicle.currentEdgeIndex]];
    if (!currentEdge) return false;

    const reverseEdgeId = getReverseEdgeId(this.graph, currentEdge);
    let newTail = findShortestPath(
      this.graph,
      currentEdge.toNodeId,
      vehicle.destNodeId,
      this.mode,
      reverseEdgeId
    );
    // Fallback without U-turn restriction only if no forward path exists
    if (!newTail && reverseEdgeId) {
      newTail = findShortestPath(
        this.graph,
        currentEdge.toNodeId,
        vehicle.destNodeId,
        this.mode
      );
    }
    if (!newTail) return false;

    vehicle.routeEdgeIds = [
      ...vehicle.routeEdgeIds.slice(0, vehicle.currentEdgeIndex + 1),
      ...newTail,
    ];
    vehicle.rerouteCount++;
    this.totalReroutes++;
    return true;
  }

  private updateSignals(elapsedDelta: number): void {
    // 1. Update elapsed time & compute live pressures for display in all modes
    for (const nodeId of this.graph.intersectionIds) {
      const node = this.graph.intersections[nodeId];
      node.phaseElapsed += elapsedDelta;
      const { pressureNS, pressureEW } = this.computeIntersectionPressures(node);
      node.pressureNS = Number(pressureNS.toFixed(2));
      node.pressureEW = Number(pressureEW.toFixed(2));
      node.preemptedByEvId = null;
      node.preemptDesiredAxis = null;
    }

    if (this.mode === 'FIXED_BASELINE') {
      for (const nodeId of this.graph.intersectionIds) {
        const node = this.graph.intersections[nodeId];
        if (
          (node.currentPhase === 'NS_GREEN' || node.currentPhase === 'EW_GREEN') &&
          node.phaseElapsed >= FIXED_GREEN_SEC - 1e-6
        ) {
          node.currentPhase =
            node.currentPhase === 'NS_GREEN' ? 'NS_YELLOW' : 'EW_YELLOW';
          node.phaseElapsed = 0;
        } else if (
          (node.currentPhase === 'NS_YELLOW' || node.currentPhase === 'EW_YELLOW') &&
          node.phaseElapsed >= FIXED_YELLOW_SEC - 1e-6
        ) {
          node.currentPhase =
            node.currentPhase === 'NS_YELLOW' ? 'EW_GREEN' : 'NS_GREEN';
          node.phaseElapsed = 0;
        }
      }
      return;
    }

    // 2. ADAPTIVE_COORDINATED: Reserve EV Preemption Corridors (lowest ETA wins contested nodes)
    const bestEtaByNode: Record<string, number> = {};
    for (const vId of this.vehicleOrder) {
      const v = this.vehicles[vId];
      if (!v || v.type !== 'EMERGENCY') continue;

      let cumulativeDist = 0;
      const currentEdge = this.graph.edges[v.routeEdgeIds[v.currentEdgeIndex]];
      if (!currentEdge) continue;
      cumulativeDist += Math.max(0, currentEdge.length - v.positionOnEdge);

      let hopsAhead = 0;
      for (let idx = v.currentEdgeIndex; idx < v.routeEdgeIds.length; idx++) {
        const edge = this.graph.edges[v.routeEdgeIds[idx]];
        if (!edge) break;
        if (idx > v.currentEdgeIndex) {
          cumulativeDist += edge.length;
        }
        const targetNode = this.graph.intersections[edge.toNodeId];
        if (!targetNode) break; // Reached perimeter exit

        hopsAhead++;
        const etaSec = cumulativeDist / EV_SPEED_LIMIT_MPS;
        if (hopsAhead > EV_PREEMPT_HOPS && etaSec > EV_PREEMPT_ETA_SEC) {
          break;
        }

        const desiredAxis: 'NS' | 'EW' =
          edge.direction === 'N' || edge.direction === 'S' ? 'NS' : 'EW';

        if (etaSec < (bestEtaByNode[targetNode.id] ?? Number.POSITIVE_INFINITY)) {
          bestEtaByNode[targetNode.id] = etaSec;
          targetNode.preemptedByEvId = v.id;
          targetNode.preemptDesiredAxis = desiredAxis;

          let seenSet = this.evPreemptedNodes.get(v.id);
          if (!seenSet) {
            seenSet = new Set<string>();
            this.evPreemptedNodes.set(v.id, seenSet);
          }
          if (!seenSet.has(targetNode.id)) {
            seenSet.add(targetNode.id);
            this.totalEvIntersectionsPreempted++;
            this.logEvent('EV', `Green wave cleared ${targetNode.id} for ambulance`);
          }
        }
      }
    }

    // 3. Evaluate each intersection (Preemption Flush & Hold, or Max-Pressure)
    for (const nodeId of this.graph.intersectionIds) {
      const node = this.graph.intersections[nodeId];

      if (node.preemptedByEvId && node.preemptDesiredAxis) {
        const desiredGreen =
          node.preemptDesiredAxis === 'NS' ? 'NS_GREEN' : 'EW_GREEN';
        const opposingGreen =
          node.preemptDesiredAxis === 'NS' ? 'EW_GREEN' : 'NS_GREEN';
        const opposingYellow =
          node.preemptDesiredAxis === 'NS' ? 'EW_YELLOW' : 'NS_YELLOW';

        if (node.currentPhase === desiredGreen) {
          // Hold GREEN until EV clears intersection
          continue;
        }
        if (node.currentPhase === opposingGreen) {
          // Immediately begin safe 2s yellow clearance
          node.currentPhase = opposingYellow;
          node.phaseElapsed = 0;
          continue;
        }
        if (node.currentPhase === opposingYellow) {
          if (node.phaseElapsed >= EV_YELLOW_SEC - 1e-6) {
            node.currentPhase = desiredGreen;
            node.phaseElapsed = 0;
          }
          continue;
        }
        // Already in the desired axis's yellow: opposing traffic is red, restore desiredGreen immediately
        node.currentPhase = desiredGreen;
        node.phaseElapsed = 0;
        continue;
      }

      // Normal Max-Pressure Control
      if (node.currentPhase === 'NS_YELLOW' || node.currentPhase === 'EW_YELLOW') {
        if (node.phaseElapsed >= ADAPTIVE_YELLOW_SEC - 1e-6) {
          node.currentPhase =
            node.currentPhase === 'NS_YELLOW' ? 'EW_GREEN' : 'NS_GREEN';
          node.phaseElapsed = 0;
        }
        continue;
      }

      const isNS = node.currentPhase === 'NS_GREEN';
      const pCurr = isNS ? node.pressureNS : node.pressureEW;
      const pOpp = isNS ? node.pressureEW : node.pressureNS;
      const oppHasDemand = this.hasOpposingVehicles(node, isNS ? 'EW' : 'NS');

      // Fairness / No-starvation cap at T_max
      if (node.phaseElapsed >= ADAPTIVE_T_MAX - 1e-6 && oppHasDemand) {
        node.currentPhase = isNS ? 'NS_YELLOW' : 'EW_YELLOW';
        node.phaseElapsed = 0;
        continue;
      }

      // Minimum green time guard
      if (node.phaseElapsed < ADAPTIVE_T_MIN - 1e-6) {
        continue;
      }

      // Hysteresis switch trigger
      const shouldSwitch =
        oppHasDemand &&
        ((pCurr <= 0 && pOpp > 0.2) ||
          (pOpp > 0 && pOpp > pCurr * SWITCH_HYSTERESIS));

      if (shouldSwitch) {
        node.currentPhase = isNS ? 'NS_YELLOW' : 'EW_YELLOW';
        node.phaseElapsed = 0;
      }
    }
  }

  private hasOpposingVehicles(node: Intersection, axis: 'NS' | 'EW'): boolean {
    for (const edgeId of node.incomingEdgeIds) {
      const edge = this.graph.edges[edgeId];
      const edgeAxis =
        edge.direction === 'N' || edge.direction === 'S' ? 'NS' : 'EW';
      if (edgeAxis === axis && edge.vehicleIds.length > 0) {
        return true;
      }
    }
    return false;
  }

  private computeIntersectionPressures(node: Intersection): {
    pressureNS: number;
    pressureEW: number;
  } {
    let pressureNS = 0;
    let pressureEW = 0;

    for (const inEdgeId of node.incomingEdgeIds) {
      const inEdge = this.graph.edges[inEdgeId];
      if (!inEdge || inEdge.status === 'CLOSED') continue;

      let queuedCount = 0;
      let maxWait = 0;
      const downstreamCounts: Record<string, number> = {};
      let intendedTotal = 0;

      for (const vId of inEdge.vehicleIds) {
        const v = this.vehicles[vId];
        if (!v) continue;
        if (v.speed < 0.5) {
          queuedCount++;
        }
        if (v.currentIntersectionWait > maxWait) {
          maxWait = v.currentIntersectionWait;
        }
        const nextEdgeId = v.routeEdgeIds[v.currentEdgeIndex + 1];
        if (nextEdgeId) {
          downstreamCounts[nextEdgeId] = (downstreamCounts[nextEdgeId] ?? 0) + 1;
          intendedTotal++;
        }
      }

      // Compute downstream saturation ratio Sat(e_out)
      let satOut = 0;
      if (intendedTotal > 0) {
        for (const [outId, count] of Object.entries(downstreamCounts)) {
          const outEdge = this.graph.edges[outId];
          if (!outEdge) continue;
          const sat =
            outEdge.status === 'CLOSED'
              ? 1.0
              : Math.min(1.0, outEdge.vehicleIds.length / outEdge.capacity);
          satOut += (count / intendedTotal) * sat;
        }
      } else {
        // Fallback to straight-through outgoing edge
        const straightOut = node.outgoingEdgeIds
          .map((id) => this.graph.edges[id])
          .find((e) => e && e.direction === inEdge.direction);
        if (straightOut) {
          satOut =
            straightOut.status === 'CLOSED'
              ? 1.0
              : Math.min(1.0, straightOut.vehicleIds.length / straightOut.capacity);
        }
      }

      const wd =
        satOut >= SPILLBACK_SAT_THRESHOLD
          ? PRESSURE_WD_SPILLBACK
          : PRESSURE_WD_NORMAL;

      // Include a small active platoon term (0.25 per moving car) alongside queued count
      // so approaching platoons aren't cut off immediately at T_min when queues are empty
      const movingCount = Math.max(0, inEdge.vehicleIds.length - queuedCount);
      const effectiveQueue = queuedCount + 0.25 * movingCount;

      const edgePressure =
        PRESSURE_WQ * effectiveQueue + PRESSURE_WT * maxWait - wd * satOut;

      if (inEdge.direction === 'N' || inEdge.direction === 'S') {
        pressureNS += edgePressure;
      } else {
        pressureEW += edgePressure;
      }
    }

    return { pressureNS, pressureEW };
  }

  private updateVehiclePhysics(): void {
    const tHeadway = 1.1;
    const comfortDecel = 3.5;

    for (const edgeId of this.graph.edgeIds) {
      const edge = this.graph.edges[edgeId];
      if (edge.vehicleIds.length === 0) continue;

      const toIntersection = this.graph.intersections[edge.toNodeId];

      // Iterate strictly front-to-back (0 = lead vehicle closest to toNode)
      for (let i = 0; i < edge.vehicleIds.length; i++) {
        const vId = edge.vehicleIds[i];
        const v = this.vehicles[vId];
        if (!v) continue;

        const isEv = v.type === 'EMERGENCY';
        const v0 = isEv ? EV_SPEED_LIMIT_MPS : edge.speedLimit;
        const aMax = isEv ? 3.6 : 2.6;

        // Congestion-aware proactive rerouting when approaching intersection in Adaptive mode
        if (
          this.mode === 'ADAPTIVE_COORDINATED' &&
          toIntersection &&
          edge.length - v.positionOnEdge < 28 &&
          v.currentEdgeIndex + 1 < v.routeEdgeIds.length
        ) {
          let vehRerouted = this.reroutedBeforeNode.get(v.id);
          if (!vehRerouted) {
            vehRerouted = new Set<string>();
            this.reroutedBeforeNode.set(v.id, vehRerouted);
          }
          if (!vehRerouted.has(edge.id)) {
            vehRerouted.add(edge.id);
            const nextEdgeId = v.routeEdgeIds[v.currentEdgeIndex + 1];
            const nextEdge = this.graph.edges[nextEdgeId];
            if (
              nextEdge &&
              (nextEdge.status === 'CLOSED' ||
                nextEdge.vehicleIds.length / nextEdge.capacity >= 0.8)
            ) {
              const currRemCost = v.routeEdgeIds
                .slice(v.currentEdgeIndex + 1)
                .reduce(
                  (acc, eid) => acc + computeEdgeCost(this.graph.edges[eid], this.mode),
                  0
                );
              const reverseEdgeId = getReverseEdgeId(this.graph, edge);
              const altPath = findShortestPath(
                this.graph,
                edge.toNodeId,
                v.destNodeId,
                this.mode,
                reverseEdgeId
              );
              if (altPath) {
                const altCost = altPath.reduce(
                  (acc, eid) => acc + computeEdgeCost(this.graph.edges[eid], this.mode),
                  0
                );
                if (altCost < currRemCost * 0.85) {
                  v.routeEdgeIds = [
                    ...v.routeEdgeIds.slice(0, v.currentEdgeIndex + 1),
                    ...altPath,
                  ];
                  v.rerouteCount++;
                  this.totalReroutes++;
                }
              }
            }
          }
        }

        // Physical road-closure discovery at stop line (prevents FIXED_BASELINE freeze bug!)
        if (
          toIntersection &&
          edge.length - v.positionOnEdge <= 4.0 &&
          v.currentEdgeIndex + 1 < v.routeEdgeIds.length
        ) {
          const nextEdge = this.graph.edges[v.routeEdgeIds[v.currentEdgeIndex + 1]];
          if (nextEdge && nextEdge.status === 'CLOSED') {
            this.rerouteVehicle(v);
          }
        }

        // Determine if vehicle must stop at stop line (edge.length - 1.5)
        let mustStopAtLine = false;
        const stopLinePos = edge.length - 1.5;

        if (toIntersection) {
          const isGreen = this.isEdgeGreen(toIntersection, edge);
          const isYellow = this.isEdgeYellow(toIntersection, edge);

          if (!isGreen) {
            if (isYellow) {
              // Dilemma zone: if vehicle is very close and moving fast, allow clearing
              const distToLine = stopLinePos - v.positionOnEdge;
              const stoppingDist = (v.speed * v.speed) / (2 * comfortDecel);
              if (distToLine > 0 && stoppingDist < distToLine + 2.0) {
                mustStopAtLine = true;
              }
            } else {
              mustStopAtLine = true;
            }
          }

          // Also check if next edge in route is closed or physically full at entry
          if (!mustStopAtLine && v.currentEdgeIndex + 1 < v.routeEdgeIds.length) {
            const nextEdge = this.graph.edges[v.routeEdgeIds[v.currentEdgeIndex + 1]];
            if (nextEdge) {
              if (nextEdge.status === 'CLOSED') {
                mustStopAtLine = true;
              } else if (nextEdge.vehicleIds.length > 0) {
                const tailVeh =
                  this.vehicles[nextEdge.vehicleIds[nextEdge.vehicleIds.length - 1]];
                if (tailVeh && tailVeh.positionOnEdge < MIN_SPACING_M + 0.5) {
                  mustStopAtLine = true;
                }
              }
            }
          }
        }

        // Calculate gap `s` to closest obstacle ahead (lead car or stop line)
        let gap = 1000;
        let deltaV = 0;
        let leadVehicle: Vehicle | null = null;

        if (i > 0) {
          leadVehicle = this.vehicles[edge.vehicleIds[i - 1]] ?? null;
          if (leadVehicle) {
            const carGap = leadVehicle.positionOnEdge - v.positionOnEdge - CAR_LENGTH_M;
            gap = Math.max(0.05, carGap);
            deltaV = v.speed - leadVehicle.speed;
          }
        }

        if (mustStopAtLine) {
          const lineGap = stopLinePos - v.positionOnEdge;
          if (lineGap < gap) {
            gap = Math.max(0.05, lineGap);
            deltaV = v.speed; // obstacle speed = 0
          }
        }

        // IDM-Lite acceleration
        const sStar =
          MIN_GAP_M +
          Math.max(
            0,
            v.speed * tHeadway +
              (v.speed * deltaV) / (2 * Math.sqrt(aMax * comfortDecel))
          );
        const freeTerm = 1 - Math.pow(v.speed / v0, 4);
        const interactionTerm =
          gap < 150 ? Math.pow(sStar / Math.max(0.1, gap), 2) : 0;
        const accel = Math.max(-8.0, Math.min(aMax, aMax * (freeTerm - interactionTerm)));

        let newSpeed = Math.max(0, Math.min(v0, v.speed + accel * DT));
        let newPos = v.positionOnEdge + 0.5 * (v.speed + newSpeed) * DT;

        // Hard safety clamps: uphold pos_lead - pos_follow >= CAR_LENGTH + MIN_GAP (7.0m)
        if (leadVehicle) {
          const maxAllowed = leadVehicle.positionOnEdge - MIN_SPACING_M;
          if (newPos > maxAllowed) {
            newPos = maxAllowed;
            newSpeed = Math.min(newSpeed, leadVehicle.speed);
          }
        }

        if (mustStopAtLine && v.positionOnEdge <= stopLinePos + 0.5) {
          if (newPos > stopLinePos) {
            newPos = stopLinePos;
            newSpeed = 0;
          }
        }

        v.speed = Math.max(0, newSpeed);
        v.positionOnEdge = Math.max(0, newPos);

        if (v.speed < 0.5) {
          v.totalWaitTime += DT;
          v.currentIntersectionWait += DT;
          if (v.currentIntersectionWait > this.maxObservedWaitTime) {
            this.maxObservedWaitTime = v.currentIntersectionWait;
          }
        }
      }
    }
  }

  private processTransfers(): void {
    for (const edgeId of this.graph.edgeIds) {
      const edge = this.graph.edges[edgeId];
      // Check lead vehicle(s) that crossed edge.length
      while (edge.vehicleIds.length > 0) {
        const leadId = edge.vehicleIds[0];
        const lead = this.vehicles[leadId];
        if (!lead) {
          edge.vehicleIds.shift();
          continue;
        }
        if (lead.positionOnEdge < edge.length) {
          break; // Because vehicleIds is ordered front-to-back, no following vehicle can exceed edge.length
        }

        // Reached end of edge
        const isLastEdge = lead.currentEdgeIndex >= lead.routeEdgeIds.length - 1;
        if (isLastEdge || edge.isExit) {
          // Despawn and record completed trip metrics
          edge.vehicleIds.shift();
          const journeyTime = this.simTime - lead.spawnTime;
          this.completedCount++;
          this.totalCompletedJourneyTime += journeyTime;
          if (lead.type === 'EMERGENCY') {
            this.lastEvTravelTime = journeyTime;
            this.evCompletedCount++;
            this.totalEvTravelTime += journeyTime;
            this.logEvent(
              'EV',
              `Ambulance finished trip in ${journeyTime.toFixed(1)}s`
            );
          }
          this.reroutedBeforeNode.delete(leadId);
          this.evPreemptedNodes.delete(leadId);
          delete this.vehicles[leadId];
          const orderIdx = this.vehicleOrder.indexOf(leadId);
          if (orderIdx !== -1) this.vehicleOrder.splice(orderIdx, 1);
          continue;
        }

        // Transition onto next edge in route
        const nextEdgeId = lead.routeEdgeIds[lead.currentEdgeIndex + 1];
        let nextEdge = this.graph.edges[nextEdgeId];

        // If nextEdge is closed (e.g. Fixed mode only discovers closure at intersection), reroute now!
        if (!nextEdge || nextEdge.status === 'CLOSED') {
          const rerouted = this.rerouteVehicle(lead);
          if (!rerouted) {
            lead.positionOnEdge = edge.length - 1.5;
            lead.speed = 0;
            break;
          }
          nextEdge = this.graph.edges[lead.routeEdgeIds[lead.currentEdgeIndex + 1]];
          if (!nextEdge || nextEdge.status === 'CLOSED') {
            lead.positionOnEdge = edge.length - 1.5;
            lead.speed = 0;
            break;
          }
        }

        // Check physical entry clearance on nextEdge (tail vehicle >= MIN_SPACING_M)
        if (nextEdge.vehicleIds.length > 0) {
          const tailId = nextEdge.vehicleIds[nextEdge.vehicleIds.length - 1];
          const tailVeh = this.vehicles[tailId];
          if (tailVeh && tailVeh.positionOnEdge < MIN_SPACING_M) {
            // Spillback physical block: hold at stop line
            lead.positionOnEdge = edge.length - 1.5;
            lead.speed = 0;
            break;
          }
        }

        // Transfer vehicle!
        edge.vehicleIds.shift();
        const overshoot = Math.max(0, lead.positionOnEdge - edge.length);
        let entryPos = Math.min(overshoot, nextEdge.length * 0.15);
        if (nextEdge.vehicleIds.length > 0) {
          const tailVeh =
            this.vehicles[nextEdge.vehicleIds[nextEdge.vehicleIds.length - 1]];
          if (tailVeh) {
            entryPos = Math.min(entryPos, tailVeh.positionOnEdge - MIN_SPACING_M);
          }
        }
        lead.currentEdgeIndex++;
        lead.currentIntersectionWait = 0;
        lead.positionOnEdge = Math.max(0, entryPos);
        nextEdge.vehicleIds.push(leadId);
      }
    }
  }

  private collectMetrics(): void {
    // Sample queues once per simulated second
    if (this.tickCount % 10 !== 0) return;

    let totalQueued = 0;
    let approachCount = 0;
    let currentMaxApproachQueue = 0;

    for (const nodeId of this.graph.intersectionIds) {
      const node = this.graph.intersections[nodeId];
      for (const edgeId of node.incomingEdgeIds) {
        const edge = this.graph.edges[edgeId];
        approachCount++;
        let q = 0;
        for (const vId of edge.vehicleIds) {
          const v = this.vehicles[vId];
          if (v && v.speed < 0.5) q++;
        }
        totalQueued += q;
        if (q > currentMaxApproachQueue) {
          currentMaxApproachQueue = q;
        }
      }
    }

    const avgQNow = approachCount > 0 ? totalQueued / approachCount : 0;
    this.currentQueuePerApproach = Number(avgQNow.toFixed(2));
    this.cumulativeQueueSamples += avgQNow;
    this.queueSampleCount++;
    if (currentMaxApproachQueue > this.peakQueuePerApproach) {
      this.peakQueuePerApproach = currentMaxApproachQueue;
    }

    const windowSec = this.simTime - this.metricsStartSimTime;
    const currentSec = Math.floor(windowSec);
    if (currentSec % 2 === 0 && currentSec !== this.lastTimelineSampleSec) {
      this.lastTimelineSampleSec = currentSec;
      const activeCount = this.vehicleOrder.length;
      const avgWaitNow =
        activeCount > 0
          ? this.vehicleOrder.reduce(
              (acc, id) => acc + (this.vehicles[id]?.currentIntersectionWait ?? 0),
              0
            ) / activeCount
          : 0;
      const throughput =
        windowSec > 0 ? (this.completedCount / windowSec) * 60 : 0;

      this.timeline.push({
        time: currentSec,
        avgQueue: Number(avgQNow.toFixed(2)),
        avgWait: Number(avgWaitNow.toFixed(2)),
        throughput: Number(throughput.toFixed(1)),
        activeVehicles: activeCount,
      });
      if (this.timeline.length > 180) {
        this.timeline.shift();
      }
    }
  }

  public isEdgeGreen(node: Intersection, edge: RoadEdge): boolean {
    const isNS = edge.direction === 'N' || edge.direction === 'S';
    return isNS
      ? node.currentPhase === 'NS_GREEN'
      : node.currentPhase === 'EW_GREEN';
  }

  public isEdgeYellow(node: Intersection, edge: RoadEdge): boolean {
    const isNS = edge.direction === 'N' || edge.direction === 'S';
    return isNS
      ? node.currentPhase === 'NS_YELLOW'
      : node.currentPhase === 'EW_YELLOW';
  }

  public getClosedCorridorIds(): string[] {
    const closed: string[] = [];
    for (const cId of this.graph.corridorIds) {
      const edgeIds = this.graph.corridorToEdgeIds[cId];
      if (edgeIds && this.graph.edges[edgeIds[0]]?.status === 'CLOSED') {
        closed.push(cId);
      }
    }
    return closed;
  }

  public getTelemetrySnapshot(): TelemetrySnapshot {
    const windowElapsed = this.simTime - this.metricsStartSimTime;
    const avgJourney =
      this.completedCount > 0
        ? this.totalCompletedJourneyTime / this.completedCount
        : 0;
    const avgQueue =
      this.queueSampleCount > 0
        ? this.cumulativeQueueSamples / this.queueSampleCount
        : 0;
    const throughput =
      windowElapsed > 0 ? (this.completedCount / windowElapsed) * 60 : 0;
    const avgEvTravel =
      this.evCompletedCount > 0
        ? this.totalEvTravelTime / this.evCompletedCount
        : null;

    let activeEvCount = 0;
    for (const id of this.vehicleOrder) {
      if (this.vehicles[id]?.type === 'EMERGENCY') activeEvCount++;
    }

    return {
      simTime: this.simTime,
      tickCount: this.tickCount,
      mode: this.mode,
      scenarioId: this.scenarioId,
      demandMultiplier: this.demandMultiplier,
      activeVehicleCount: this.vehicleOrder.length,
      completedVehicleCount: this.completedCount,
      droppedSpawns: this.droppedSpawns,
      avgJourneyTime: Number(avgJourney.toFixed(1)),
      avgQueuePerApproach: Number(avgQueue.toFixed(2)),
      currentQueuePerApproach: this.currentQueuePerApproach,
      peakQueuePerApproach: this.peakQueuePerApproach,
      throughputPerMin: Number(throughput.toFixed(1)),
      activeEvCount,
      lastEvTravelTime:
        this.lastEvTravelTime !== null
          ? Number(this.lastEvTravelTime.toFixed(1))
          : null,
      avgEvTravelTime:
        avgEvTravel !== null ? Number(avgEvTravel.toFixed(1)) : null,
      evCompletedCount: this.evCompletedCount,
      evIntersectionsPreempted: this.totalEvIntersectionsPreempted,
      closedCorridorCount: this.getClosedCorridorIds().length,
      totalReroutes: this.totalReroutes,
      maxObservedWaitTime: Number(this.maxObservedWaitTime.toFixed(1)),
      recentEvents: [...this.recentEvents],
      timeline: [...this.timeline],
    };
  }

  private logEvent(kind: EventLogEntry['kind'], message: string): void {
    this.recentEvents.unshift({
      id: `EVLOG-${this.nextEventSeq++}`,
      simTime: this.simTime,
      kind,
      message,
    });
    if (this.recentEvents.length > 32) {
      this.recentEvents.pop();
    }
  }
}
