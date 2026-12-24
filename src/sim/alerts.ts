/** What a control room operator should know about, in plain words. Reads engine state only. */
import type { UrbanFlowEngine } from '../engine/simulation';
import type { AlertKind, AlertMemory } from './contract';
import { junctionName, roadName } from './names';

const KEEP = 50;
/** stopped cars on one side of a road; the same limit as the red glow on the map */
const BIG_JAM = 10;
/** a jam has to fall below this before it can be reported again */
const JAM_OVER = 6;

export function createAlertMemory(): AlertMemory {
  return { list: [], total: 0, jammed: new Set(), closed: new Set(), ambulances: new Set() };
}

/** "the west end of Station Road", for a place where cars enter or leave the city */
function streetEnd(engine: UrbanFlowEngine, perimeterId: string): string {
  const { side, connectedIntersectionId } = engine.graph.perimeterNodes[perimeterId];
  const [road, avenue] = junctionName(connectedIntersectionId).split(' and ');
  const word = { N: 'north', S: 'south', W: 'west', E: 'east' }[side];
  return `the ${word} end of ${side === 'W' || side === 'E' ? road : avenue}`;
}

/** Call after engine steps */
export function recordAlerts(engine: UrbanFlowEngine, memory: AlertMemory): void {
  const { edges, corridorIds, corridorToEdgeIds, perimeterNodes } = engine.graph;
  const add = (kind: AlertKind, nodeId: string, text: string) => {
    memory.total++;
    memory.list.unshift({ id: memory.total, tick: engine.tickCount, kind, nodeId, text });
    if (memory.list.length > KEEP) memory.list.length = KEEP;
  };

  for (const corridorId of corridorIds) {
    const road = edges[corridorToEdgeIds[corridorId][0]];
    const closed = road.status === 'CLOSED';
    if (closed === memory.closed.has(corridorId)) continue;
    if (closed) {
      memory.closed.add(corridorId);
      add('blocked', road.toNodeId, `Road blocked: ${roadName(corridorId)}.`);
    } else {
      memory.closed.delete(corridorId);
      add('reopened', road.toNodeId, `Road reopened: ${roadName(corridorId)}.`);
    }
  }

  // Counting stopped cars once per simulated second is enough
  if (engine.tickCount % 10 === 0) {
    for (const corridorId of corridorIds) {
      for (const edgeId of corridorToEdgeIds[corridorId]) {
        let stopped = 0;
        for (const id of edges[edgeId].vehicleIds) if (engine.vehicles[id].speed < 0.5) stopped++;
        if (stopped < JAM_OVER) {
          memory.jammed.delete(edgeId);
        } else if (stopped >= BIG_JAM && !memory.jammed.has(edgeId)) {
          memory.jammed.add(edgeId);
          add('jam', edges[edgeId].toNodeId, `Big jam on ${roadName(corridorId)}. ${stopped} cars are stopped.`);
        }
      }
    }
  }

  // each entry is "vehicle id|where it is going", so arrival can still be named once it has left
  for (const id of engine.vehicleOrder) {
    const v = engine.vehicles[id];
    if (v.type !== 'EMERGENCY') continue;
    const key = `${id}|${v.destNodeId}`;
    if (memory.ambulances.has(key)) continue;
    memory.ambulances.add(key);
    add(
      'ambulance-sent',
      edges[v.routeEdgeIds[0]].toNodeId,
      `Ambulance on its way from ${streetEnd(engine, v.originNodeId)} to ${streetEnd(engine, v.destNodeId)}.`,
    );
  }
  for (const key of memory.ambulances) {
    const [id, dest] = key.split('|');
    if (engine.vehicles[id]) continue;
    memory.ambulances.delete(key);
    add('ambulance-arrived', perimeterNodes[dest].connectedIntersectionId, `Ambulance arrived at ${streetEnd(engine, dest)}.`);
  }
}
