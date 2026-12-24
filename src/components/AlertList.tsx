import { Ambulance, Barricade, CheckCircle, FlagCheckered, Warning } from '@phosphor-icons/react';
import { DT } from '../engine/simulation';
import type { Alert, AlertKind } from '../sim/contract';

const ICONS: Record<AlertKind, typeof Warning> = {
  blocked: Barricade,
  reopened: CheckCircle,
  jam: Warning,
  'ambulance-sent': Ambulance,
  'ambulance-arrived': FlagCheckered,
};

const ago = (seconds: number) => (seconds < 60 ? `${seconds} s ago` : `${Math.floor(seconds / 60)} min ago`);

export function AlertList({ alerts, tick, onSelect }: { alerts: Alert[]; tick: number; onSelect: (nodeId: string) => void }) {
  return (
    <section aria-label="Alerts" className="plate flex max-h-[34rem] flex-col p-4">
      <h3 className="text-base font-extrabold">Alerts</h3>
      {alerts.length === 0 ? (
        <p className="mt-2 text-sm">All clear. Blocked roads, big jams and ambulances will show up here.</p>
      ) : (
        <>
          <p className="text-sm">Pick one to watch that junction.</p>
          <ol className="relative z-10 mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto p-1">
            {alerts.map((alert) => {
              const Icon = ICONS[alert.kind];
              return (
                <li key={alert.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(alert.nodeId)}
                    className="flex min-h-11 w-full items-start gap-2 rounded-xl border-2 border-line px-3 py-2 text-left text-sm leading-snug hover:border-sign"
                  >
                    <Icon aria-hidden="true" weight="fill" size={20} className="shrink-0 text-sign" />
                    <span>
                      <span className="font-extrabold">{ago(Math.max(0, Math.round((tick - alert.tick) * DT)))}. </span>
                      {alert.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
