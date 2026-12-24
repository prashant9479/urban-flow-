/** Notices every car that changes its path, and keeps why in plain words. Reads engine state only. */
import type { UrbanFlowEngine } from '../engine/simulation';
import type { RerouteCause, RouteMemory } from './contract';
import { roadName } from './names';

const KEEP = 100;
/** same threshold the engine uses to look for a way round a queue */
const FULL = 0.8;

export function createRouteMemory(): RouteMemory {
  return { seen: new Map(), changes: [], total: 0 };
}

function describe(engine: UrbanFlowEngine, kind: 'car' | 'ambulance', cause: RerouteCause, road: string | null): string {
  const who = kind === 'ambulance' ? 'An ambulance' : 'A car';
  if (cause === 'blocked' && road) {
    return engine.mode === 'FIXED_BASELINE'
      ? `${who} reached the blocked road and had to go another way. Blocked: ${road}.`
      : `${who} was told early that ${road} is blocked, and took another way.`;
  }
  if (cause === 'queue' && road) return `${who} avoided a long queue on ${road}.`;
  return road ? `${who} found a quicker way than ${road}.` : `${who} found a quicker way.`;
}

/** Call after every engine step. The engine gives a rerouted vehicle a new route array. */
export function recordRoutes(engine: UrbanFlowEngine, memory: RouteMemory): void {
  const { edges } = engine.graph;
  for (const id of engine.vehicleOrder) {
    const v = engine.vehicles[id];
    const seen = memory.seen.get(id);
    if (!seen) {
      memory.seen.set(id, { route: v.routeEdgeIds, index: v.currentEdgeIndex });
      continue;
    }
    const before = seen.route;
    const after = v.routeEdgeIds;
    const index = seen.index;
    seen.route = after;
    seen.index = v.currentEdgeIndex;
    if (before === after) continue;

    let split = index;
    while (split < before.length && before[split] === after[split]) split++;
    if (split === before.length && split === after.length) continue;

    const fromEdgeIds = before.slice(split);
    const toEdgeIds = after.slice(split);
    const closed = fromEdgeIds.find((e) => edges[e].status === 'CLOSED');
    const next = edges[before[index + 1]];
    const cause: RerouteCause = closed
      ? 'blocked'
      : next && next.vehicleIds.length / next.capacity >= FULL
        ? 'queue'
        : 'quicker';
    const avoided = closed ? edges[closed] : cause === 'queue' ? next : edges[fromEdgeIds[0]];
    const avoidedCorridorId = avoided?.corridorId ?? null;
    const kind = v.type === 'EMERGENCY' ? 'ambulance' : 'car';
    const metres = (ids: string[]) => ids.reduce((sum, e) => sum + edges[e].length, 0);

    memory.total++;
    memory.changes.unshift({
      id: memory.total,
      tick: engine.tickCount,
      vehicleId: id,
      kind,
      nodeId: edges[after[split - 1] ?? after[0]].toNodeId,
      cause,
      avoidedCorridorId,
      carsOnAvoided: avoided?.vehicleIds.length ?? 0,
      fromEdgeIds,
      toEdgeIds,
      extraMetres: metres(toEdgeIds) - metres(fromEdgeIds),
      text: describe(engine, kind, cause, avoidedCorridorId && roadName(avoidedCorridorId)),
    });
    if (memory.changes.length > KEEP) memory.changes.length = KEEP;
  }
  for (const id of memory.seen.keys()) {
    if (!engine.vehicles[id]) memory.seen.delete(id);
  }
}
