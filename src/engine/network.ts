import type { Direction, Intersection, RoadEdge } from './types';

export interface PerimeterNode {
  id: string;
  side: 'N' | 'S' | 'E' | 'W';
  index: number;
  x: number;
  y: number;
  connectedIntersectionId: string;
  entryEdgeId: string;
  exitEdgeId: string;
}

export interface NetworkGraph {
  intersections: Record<string, Intersection>;
  intersectionIds: string[];
  perimeterNodes: Record<string, PerimeterNode>;
  perimeterIds: string[];
  edges: Record<string, RoadEdge>;
  edgeIds: string[];
  corridorToEdgeIds: Record<string, string[]>;
  corridorIds: string[];
  entryEdgesBySide: Record<'N' | 'S' | 'E' | 'W', string[]>;
  exitNodesBySide: Record<'N' | 'S' | 'E' | 'W', string[]>;
}

export const GRID_SIZE = 4;
export const BLOCK_LENGTH_M = 160;
export const PERIMETER_LENGTH_M = 100;
export const ROAD_CAPACITY = 16;
export const FREE_SPEED_MPS = 13.9; // ~50 km/h
export const WORLD_SIZE = 720; // logical meters from 0..720

function nodeCoords(row: number, col: number): { x: number; y: number } {
  // Intersections sit at 120, 280, 440, 600
  return {
    x: 120 + col * BLOCK_LENGTH_M,
    y: 120 + row * BLOCK_LENGTH_M,
  };
}

export function createGridNetwork(): NetworkGraph {
  const intersections: Record<string, Intersection> = {};
  const intersectionIds: string[] = [];
  const perimeterNodes: Record<string, PerimeterNode> = {};
  const perimeterIds: string[] = [];
  const edges: Record<string, RoadEdge> = {};
  const edgeIds: string[] = [];
  const corridorToEdgeIds: Record<string, string[]> = {};
  const corridorIds: string[] = [];

  const entryEdgesBySide: Record<'N' | 'S' | 'E' | 'W', string[]> = {
    N: [],
    S: [],
    E: [],
    W: [],
  };
  const exitNodesBySide: Record<'N' | 'S' | 'E' | 'W', string[]> = {
    N: [],
    S: [],
    E: [],
    W: [],
  };

  // 1. Create 4x4 signalized intersections I-00 .. I-15
  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const idx = row * GRID_SIZE + col;
      const id = `I-${String(idx).padStart(2, '0')}`;
      const { x, y } = nodeCoords(row, col);
      // Stagger initial phases lightly in a checkerboard so green waves look natural
      const initialPhase = (row + col) % 2 === 0 ? 'NS_GREEN' : 'EW_GREEN';
      intersections[id] = {
        id,
        row,
        col,
        x,
        y,
        currentPhase: initialPhase,
        phaseElapsed: 0,
        preemptedByEvId: null,
        preemptDesiredAxis: null,
        incomingEdgeIds: [],
        outgoingEdgeIds: [],
        pressureNS: 0,
        pressureEW: 0,
      };
      intersectionIds.push(id);
    }
  }

  let corridorCounter = 1;
  const addBidirectionalInternalCorridor = (
    fromId: string,
    toId: string,
    dirForward: Direction,
    dirBackward: Direction
  ) => {
    const corridorId = `E-${String(corridorCounter).padStart(2, '0')}`;
    corridorCounter++;
    corridorIds.push(corridorId);

    const fwdId = `${corridorId}-${dirForward}`;
    const bwdId = `${corridorId}-${dirBackward}`;

    edges[fwdId] = {
      id: fwdId,
      corridorId,
      fromNodeId: fromId,
      toNodeId: toId,
      direction: dirForward,
      isPerimeter: false,
      isEntry: false,
      isExit: false,
      length: BLOCK_LENGTH_M,
      capacity: ROAD_CAPACITY,
      speedLimit: FREE_SPEED_MPS,
      status: 'OPEN',
      vehicleIds: [],
    };

    edges[bwdId] = {
      id: bwdId,
      corridorId,
      fromNodeId: toId,
      toNodeId: fromId,
      direction: dirBackward,
      isPerimeter: false,
      isEntry: false,
      isExit: false,
      length: BLOCK_LENGTH_M,
      capacity: ROAD_CAPACITY,
      speedLimit: FREE_SPEED_MPS,
      status: 'OPEN',
      vehicleIds: [],
    };

    edgeIds.push(fwdId, bwdId);
    corridorToEdgeIds[corridorId] = [fwdId, bwdId];

    intersections[fromId].outgoingEdgeIds.push(fwdId);
    intersections[toId].incomingEdgeIds.push(fwdId);

    intersections[toId].outgoingEdgeIds.push(bwdId);
    intersections[fromId].incomingEdgeIds.push(bwdId);
  };

  // Horizontal internal corridors (E-01 .. E-12)
  // Note: E-05 connects I-05 <-> I-06 (central arterial segment)
  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE - 1; col++) {
      const leftId = `I-${String(row * GRID_SIZE + col).padStart(2, '0')}`;
      const rightId = `I-${String(row * GRID_SIZE + col + 1).padStart(2, '0')}`;
      addBidirectionalInternalCorridor(leftId, rightId, 'E', 'W');
    }
  }

  // Vertical internal corridors (E-13 .. E-24)
  for (let row = 0; row < GRID_SIZE - 1; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const topId = `I-${String(row * GRID_SIZE + col).padStart(2, '0')}`;
      const bottomId = `I-${String((row + 1) * GRID_SIZE + col).padStart(2, '0')}`;
      addBidirectionalInternalCorridor(topId, bottomId, 'S', 'N');
    }
  }

  const addPerimeterPair = (
    side: 'N' | 'S' | 'E' | 'W',
    index: number,
    intersectionId: string,
    px: number,
    py: number,
    entryDir: Direction,
    exitDir: Direction
  ) => {
    const pId = `P-${side}${index}`;
    const entryEdgeId = `PE-${side}${index}-IN`;
    const exitEdgeId = `PE-${side}${index}-OUT`;

    perimeterNodes[pId] = {
      id: pId,
      side,
      index,
      x: px,
      y: py,
      connectedIntersectionId: intersectionId,
      entryEdgeId,
      exitEdgeId,
    };
    perimeterIds.push(pId);

    edges[entryEdgeId] = {
      id: entryEdgeId,
      corridorId: `PERIM-${side}${index}`,
      fromNodeId: pId,
      toNodeId: intersectionId,
      direction: entryDir,
      isPerimeter: true,
      isEntry: true,
      isExit: false,
      length: PERIMETER_LENGTH_M,
      capacity: 12,
      speedLimit: FREE_SPEED_MPS,
      status: 'OPEN',
      vehicleIds: [],
    };

    edges[exitEdgeId] = {
      id: exitEdgeId,
      corridorId: `PERIM-${side}${index}`,
      fromNodeId: intersectionId,
      toNodeId: pId,
      direction: exitDir,
      isPerimeter: true,
      isEntry: false,
      isExit: true,
      length: PERIMETER_LENGTH_M,
      capacity: 16,
      speedLimit: FREE_SPEED_MPS,
      status: 'OPEN',
      vehicleIds: [],
    };

    edgeIds.push(entryEdgeId, exitEdgeId);
    intersections[intersectionId].incomingEdgeIds.push(entryEdgeId);
    intersections[intersectionId].outgoingEdgeIds.push(exitEdgeId);

    entryEdgesBySide[side].push(entryEdgeId);
    exitNodesBySide[side].push(pId);
  };

  for (let i = 0; i < GRID_SIZE; i++) {
    // North boundary (row 0)
    const topNode = intersections[`I-${String(i).padStart(2, '0')}`];
    addPerimeterPair('N', i, topNode.id, topNode.x, topNode.y - PERIMETER_LENGTH_M, 'S', 'N');

    // South boundary (row 3)
    const bottomNode = intersections[`I-${String(3 * GRID_SIZE + i).padStart(2, '0')}`];
    addPerimeterPair('S', i, bottomNode.id, bottomNode.x, bottomNode.y + PERIMETER_LENGTH_M, 'N', 'S');

    // West boundary (col 0)
    const leftNode = intersections[`I-${String(i * GRID_SIZE).padStart(2, '0')}`];
    addPerimeterPair('W', i, leftNode.id, leftNode.x - PERIMETER_LENGTH_M, leftNode.y, 'E', 'W');

    // East boundary (col 3)
    const rightNode = intersections[`I-${String(i * GRID_SIZE + 3).padStart(2, '0')}`];
    addPerimeterPair('E', i, rightNode.id, rightNode.x + PERIMETER_LENGTH_M, rightNode.y, 'W', 'E');
  }

  return {
    intersections,
    intersectionIds,
    perimeterNodes,
    perimeterIds,
    edges,
    edgeIds,
    corridorToEdgeIds,
    corridorIds,
    entryEdgesBySide,
    exitNodesBySide,
  };
}

/**
 * Total Isolation Guard:
 * Ensures closing `corridorId` will not disconnect any intersection from the rest of the grid.
 */
export function canCloseCorridor(graph: NetworkGraph, corridorId: string): boolean {
  const targetEdgeIds = graph.corridorToEdgeIds[corridorId];
  if (!targetEdgeIds || targetEdgeIds.length === 0) return false;

  const targetSet = new Set(targetEdgeIds);
  const startId = graph.intersectionIds[0];
  const visited = new Set<string>([startId]);
  const queue: string[] = [startId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const node = graph.intersections[curr];
    for (const outId of node.outgoingEdgeIds) {
      const edge = graph.edges[outId];
      if (edge.isPerimeter) continue;
      if (edge.status === 'CLOSED' || targetSet.has(edge.id)) continue;
      if (!visited.has(edge.toNodeId) && graph.intersections[edge.toNodeId]) {
        visited.add(edge.toNodeId);
        queue.push(edge.toNodeId);
      }
    }
  }

  return visited.size === graph.intersectionIds.length;
}

export function getNodeCoords(
  graph: NetworkGraph,
  nodeId: string
): { x: number; y: number } {
  if (graph.intersections[nodeId]) {
    return graph.intersections[nodeId];
  }
  return graph.perimeterNodes[nodeId];
}
