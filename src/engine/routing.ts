import { getNodeCoords, type NetworkGraph } from './network';
import type { ControlMode, RoadEdge } from './types';

const BPR_ALPHA = 0.85;
const BPR_BETA = 2.0;

/**
 * Dynamic BPR congestion delay cost formula (Section 3.3).
 * In FIXED_BASELINE mode, vehicles ignore congestion when planning initial routes (alpha = 0).
 */
export function computeEdgeCost(edge: RoadEdge, mode: ControlMode): number {
  if (edge.status === 'CLOSED') {
    return Number.POSITIVE_INFINITY;
  }
  const freeFlowTime = edge.length / edge.speedLimit;
  if (mode === 'FIXED_BASELINE') {
    return freeFlowTime;
  }
  const ratio = edge.vehicleIds.length / Math.max(1, edge.capacity);
  return freeFlowTime * (1 + BPR_ALPHA * Math.pow(ratio, BPR_BETA));
}

export function getReverseEdgeId(
  graph: NetworkGraph,
  edge: RoadEdge
): string | undefined {
  if (edge.isPerimeter) return undefined;
  const pair = graph.corridorToEdgeIds[edge.corridorId];
  if (!pair) return undefined;
  return pair.find((id) => id !== edge.id);
}

/**
 * Time-Weighted A* shortest path over the directed road graph.
 * Returns array of edgeIds from `startNodeId` to `goalNodeId`, or null if unreachable.
 */
export function findShortestPath(
  graph: NetworkGraph,
  startNodeId: string,
  goalNodeId: string,
  mode: ControlMode,
  forbiddenFirstEdgeId?: string
): string[] | null {
  if (startNodeId === goalNodeId) return [];

  const goalCoords = getNodeCoords(graph, goalNodeId);
  if (!goalCoords) return null;

  const heuristic = (nodeId: string): number => {
    const c = getNodeCoords(graph, nodeId);
    if (!c) return 0;
    const dist = Math.abs(c.x - goalCoords.x) + Math.abs(c.y - goalCoords.y);
    return dist / 13.9;
  };

  const gScore: Record<string, number> = { [startNodeId]: 0 };
  const fScore: Record<string, number> = { [startNodeId]: heuristic(startNodeId) };
  const cameFromEdge: Record<string, string> = {};
  const openSet = new Set<string>([startNodeId]);
  const closedSet = new Set<string>();

  while (openSet.size > 0) {
    // Pop node in openSet with lowest fScore
    let current: string | null = null;
    let lowestF = Number.POSITIVE_INFINITY;
    for (const candidate of openSet) {
      const f = fScore[candidate] ?? Number.POSITIVE_INFINITY;
      if (f < lowestF) {
        lowestF = f;
        current = candidate;
      }
    }

    if (current === null) break;
    if (current === goalNodeId) {
      // Reconstruct edge list
      const path: string[] = [];
      let cursor = goalNodeId;
      while (cursor !== startNodeId) {
        const edgeId = cameFromEdge[cursor];
        if (!edgeId) break;
        path.push(edgeId);
        cursor = graph.edges[edgeId].fromNodeId;
      }
      path.reverse();
      return path;
    }

    openSet.delete(current);
    closedSet.add(current);

    const outgoingIds = graph.intersections[current]
      ? graph.intersections[current].outgoingEdgeIds
      : graph.perimeterNodes[current]
        ? [graph.perimeterNodes[current].entryEdgeId]
        : [];

    for (const edgeId of outgoingIds) {
      if (
        current === startNodeId &&
        forbiddenFirstEdgeId &&
        edgeId === forbiddenFirstEdgeId
      ) {
        continue;
      }
      const edge = graph.edges[edgeId];
      if (!edge || edge.status === 'CLOSED') continue;
      // Avoid routing through unrelated perimeter exit nodes as intermediate hops
      if (edge.isExit && edge.toNodeId !== goalNodeId) continue;

      const neighbor = edge.toNodeId;
      if (closedSet.has(neighbor)) continue;

      const cost = computeEdgeCost(edge, mode);
      if (!Number.isFinite(cost)) continue;

      const tentativeG = (gScore[current] ?? Number.POSITIVE_INFINITY) + cost;
      if (tentativeG < (gScore[neighbor] ?? Number.POSITIVE_INFINITY)) {
        cameFromEdge[neighbor] = edgeId;
        gScore[neighbor] = tentativeG;
        fScore[neighbor] = tentativeG + heuristic(neighbor);
        openSet.add(neighbor);
      }
    }
  }

  return null;
}
