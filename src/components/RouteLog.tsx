import { useState } from 'react';
import { DT } from '../engine/simulation';
import type { RouteChange } from '../sim/contract';
import { junctionName, roadName } from '../sim/names';

/** Cars sent another way at the same moment, for the same reason, around the same road */
function group(changes: RouteChange[]): RouteChange[][] {
  const groups = new Map<string, RouteChange[]>();
  for (const c of changes) {
    const key = `${c.tick}|${c.cause}|${c.avoidedCorridorId}`;
    const rows = groups.get(key);
    if (rows) rows.push(c);
    else groups.set(key, [c]);
  }
  return [...groups.values()];
}

function reason({ cause, avoidedCorridorId }: RouteChange): string {
  const road = avoidedCorridorId ? roadName(avoidedCorridorId) : null;
  if (cause === 'blocked') return road ? `${road} is closed.` : 'A road is closed.';
  if (cause === 'queue') return road ? `Long queue on ${road}.` : 'Long queue ahead.';
  return road ? `Quicker than going by ${road}.` : 'A quicker way opened up.';
}

export function RouteLog({ changes, tick, nodeId }: { changes: RouteChange[]; tick: number; nodeId: string }) {
  const [here, setHere] = useState(true);
  const rows = group(here ? changes.filter((c) => c.nodeId === nodeId) : changes);
  return (
    <section aria-label="Route log" className="plate flex h-[34rem] flex-col p-4">
      <h3 className="text-base font-extrabold">Cars sent another way</h3>
      <div role="group" aria-label="Which cars to list" className="relative z-10 mt-2 flex gap-2">
        {[true, false].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={here === value}
            onClick={() => setHere(value)}
            className={`min-h-11 rounded-xl px-3 text-sm font-extrabold ${here === value ? 'bg-sign text-white' : 'bg-sky/40'}`}
          >
            {value ? 'This junction' : 'Whole city'}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm">No car has changed its path {here ? 'here' : 'in the city'} yet.</p>
      ) : (
        <ol className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto text-sm leading-snug">
          {rows.map((g) => (
            <li key={g[0].id} className="border-b border-line pb-2">
              <span className="font-extrabold">{Math.max(0, Math.round((tick - g[0].tick) * DT))} s ago. </span>
              {g.length === 1 ? (
                g[0].text
              ) : (
                <>
                  {g.length} cars sent another way. {reason(g[0])}
                  {!here && ` At ${junctionName(g[0].nodeId)}${g.some((c) => c.nodeId !== g[0].nodeId) ? ' and elsewhere' : ''}.`}
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
