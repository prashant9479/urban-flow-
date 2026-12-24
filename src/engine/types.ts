export type Phase = 'NS_GREEN' | 'NS_YELLOW' | 'EW_GREEN' | 'EW_YELLOW';
export type ControlMode = 'FIXED_BASELINE' | 'ADAPTIVE_COORDINATED';
export type ScenarioId = 'SC-01' | 'SC-02' | 'SC-03';
export type Direction = 'N' | 'S' | 'E' | 'W';
export type EdgeStatus = 'OPEN' | 'CLOSED';
export type VehicleType = 'CIVILIAN' | 'EMERGENCY';

export interface Intersection {
  id: string;
  row: number;
  col: number;
  x: number;
  y: number;
  currentPhase: Phase;
  phaseElapsed: number; // seconds in current phase
  preemptedByEvId: string | null;
  preemptDesiredAxis: 'NS' | 'EW' | null;
  incomingEdgeIds: string[];
  outgoingEdgeIds: string[];
  pressureNS: number;
  pressureEW: number;
}

export interface RoadEdge {
  id: string;
  corridorId: string; // shared ID for bi-directional internal street segment
  fromNodeId: string;
  toNodeId: string;
  direction: Direction;
  isPerimeter: boolean;
  isEntry: boolean;
  isExit: boolean;
  length: number; // meters (e.g., 160m)
  capacity: number; // max vehicles before spillback
  speedLimit: number; // m/s (e.g., 13.9 m/s, approx 50 km/h)
  status: EdgeStatus;
  vehicleIds: string[]; // ordered front-to-back (0 = closest to toNode)
}

export interface Vehicle {
  id: string;
  type: VehicleType;
  originNodeId: string;
  destNodeId: string;
  routeEdgeIds: string[];
  currentEdgeIndex: number;
  positionOnEdge: number; // 0 to edge.length
  speed: number; // m/s
  spawnTime: number; // sim seconds
  totalWaitTime: number; // seconds spent with speed < 0.5 m/s across trip
  currentIntersectionWait: number; // seconds waiting at current approach (reset on transfer)
  rerouteCount: number;
}

export interface EventLogEntry {
  id: string;
  simTime: number;
  kind: 'INFO' | 'CLOSURE' | 'EV' | 'SPILLBACK' | 'WARNING';
  message: string;
}

export interface TimelinePoint {
  time: number;
  avgQueue: number;
  avgWait: number;
  throughput: number;
  activeVehicles: number;
}

export interface TelemetrySnapshot {
  simTime: number;
  tickCount: number;
  mode: ControlMode;
  scenarioId: ScenarioId;
  demandMultiplier: number;
  activeVehicleCount: number;
  completedVehicleCount: number;
  droppedSpawns: number;
  avgJourneyTime: number; // seconds
  avgQueuePerApproach: number; // cumulative session mean vehicles/approach
  currentQueuePerApproach: number; // instantaneous current stopped vehicles/approach
  peakQueuePerApproach: number; // vehicles
  throughputPerMin: number; // vehicles/min
  activeEvCount: number;
  lastEvTravelTime: number | null; // seconds
  avgEvTravelTime: number | null; // mean across all completed EVs
  evCompletedCount: number;
  evIntersectionsPreempted: number;
  closedCorridorCount: number;
  totalReroutes: number;
  maxObservedWaitTime: number; // seconds
  recentEvents: EventLogEntry[];
  timeline: TimelinePoint[];
}

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortLabel: string;
  seed: number;
  description: string;
  ewArrivalRate: number; // vehicles/sec total across E/W entries
  nsArrivalRate: number; // vehicles/sec total across N/S entries
  scriptedClosureAt?: number; // simTime in seconds
  scriptedClosureCorridorId?: string;
  scriptedEvAt?: number; // simTime in seconds
  scriptedEvOrigin?: string;
  scriptedEvDest?: string;
  expectedOutcome: string;
}

export interface SingleRunSummary {
  mode: ControlMode;
  scenarioId: ScenarioId;
  seed: number;
  durationSeconds: number;
  warmupSeconds: number;
  completedVehicles: number;
  activeAtEnd: number;
  droppedSpawns: number;
  avgJourneyTime: number;
  avgQueuePerApproach: number;
  peakQueuePerApproach: number;
  throughputPerMin: number;
  evTravelTime: number | null;
  evIntersectionsPreempted: number;
  totalReroutes: number;
  maxObservedWaitTime: number;
  timeline: TimelinePoint[];
}

export interface BenchmarkResult {
  scenario: ScenarioDefinition;
  demandMultiplier: number;
  seeds: number[];
  fixed: SingleRunSummary;
  adaptive: SingleRunSummary;
  deltas: {
    journeyTimePct: number;
    avgQueuePct: number;
    peakQueuePct: number;
    throughputPct: number;
    evTravelTimePct: number | null;
    evSecondsSaved: number | null;
  };
  executedAtIso: string;
}
