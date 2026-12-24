/**
 * Where to draw each car. Drawing-only corrections on top of the engine:
 * cars sit 19 m behind their engine position (so they stop at the stop line),
 * queued cars never overlap, and turns follow a curve.
 */
import type { UrbanFlowEngine } from '../engine/simulation';
import type { Direction, Vehicle } from '../engine/types';
import { CENTRE, LANES } from './cityModel';

const DRAW_BACK = 23;
const TURN_RADIUS = 21;
const MIN_SPACING = 7.2;
const MAX_SPACING = 10.8;

export const HEADING: Record<Direction, [number, number]> = {
  N: [0, -1],
  S: [0, 1],
  E: [1, 0],
  W: [-1, 0],
};

export interface Pose {
  x: number;
  z: number;
  /** heading in engine x/y, radians */
  a: number;
}

/** Fills `out` with vehicle id -> distance travelled along its route, as it should be drawn */
export function routeDistances(engine: UrbanFlowEngine, out: Map<string, number>): void {
  out.clear();
  const g = engine.graph;
  for (const edgeId of g.edgeIds) {
    const edge = g.edges[edgeId];
    const ids = edge.vehicleIds;
    if (!ids.length) continue;
    const spacing = Math.max(MIN_SPACING, Math.min(MAX_SPACING, (edge.length - 2 * DRAW_BACK) / ids.length));
    let lead = Infinity;
    // vehicleIds is ordered front to back
    for (const id of ids) {
      const v = engine.vehicles[id];
      if (!v) continue;
      const s = Math.min(v.positionOnEdge, lead - spacing);
      lead = s;
      let before = 0;
      for (let i = 0; i < v.currentEdgeIndex; i++) before += g.edges[v.routeEdgeIds[i]].length;
      out.set(id, before + s - DRAW_BACK);
    }
  }
}

/** Scene-space position and heading at `distance` metres along the vehicle's route */
export function poseOnRoute(engine: UrbanFlowEngine, v: Vehicle, distance: number, out: Pose): Pose {
  const g = engine.graph;
  const route = v.routeEdgeIds;
  // each car keeps to one of the two drawn lanes
  let hash = 0;
  for (let k = 0; k < v.id.length; k++) hash = (hash * 31 + v.id.charCodeAt(k)) | 0;
  const lane = LANES[Math.abs(hash) % LANES.length];
  let i = 0;
  let s = distance;
  while (i < route.length - 1 && s >= g.edges[route[i]].length) {
    s -= g.edges[route[i]].length;
    i++;
  }
  const edge = g.edges[route[i]];
  const d = HEADING[edge.direction];

  let d1 = d;
  let d2 = d;
  let t = 0;
  let node: { x: number; y: number } | null = null;
  if (s > edge.length - TURN_RADIUS && i + 1 < route.length) {
    d2 = HEADING[g.edges[route[i + 1]].direction];
    node = g.intersections[edge.toNodeId] ?? null;
    t = (s - (edge.length - TURN_RADIUS)) / (2 * TURN_RADIUS);
  } else if (s < TURN_RADIUS && i > 0) {
    d1 = HEADING[g.edges[route[i - 1]].direction];
    node = g.intersections[edge.fromNodeId] ?? null;
    t = 0.5 + s / (2 * TURN_RADIUS);
  }

  const isTurn = d1[0] * d2[0] + d1[1] * d2[1] === 0;
  if (node && isTurn) {
    const n1 = [-d1[1], d1[0]];
    const n2 = [-d2[1], d2[0]];
    const p0 = [node.x - d1[0] * TURN_RADIUS + n1[0] * lane, node.y - d1[1] * TURN_RADIUS + n1[1] * lane];
    const p2 = [node.x + d2[0] * TURN_RADIUS + n2[0] * lane, node.y + d2[1] * TURN_RADIUS + n2[1] * lane];
    const p1 = [node.x + (n1[0] + n2[0]) * lane, node.y + (n1[1] + n2[1]) * lane];
    const u = 1 - t;
    out.x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
    out.z = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
    out.a = Math.atan2(
      2 * u * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]),
      2 * u * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0])
    );
  } else {
    const from = g.intersections[edge.fromNodeId] ?? g.perimeterNodes[edge.fromNodeId];
    out.x = from.x + d[0] * s - d[1] * lane;
    out.z = from.y + d[1] * s + d[0] * lane;
    out.a = Math.atan2(d[1], d[0]);
  }
  out.x -= CENTRE;
  out.z -= CENTRE;
  return out;
}
