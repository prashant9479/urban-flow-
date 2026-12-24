import { useState } from 'react';
import { Ambulance, ArrowCounterClockwise, Barricade, Broadcast, Butterfly, Car, CloudRain, GameController, Pause, Play, Warning } from '@phosphor-icons/react';
import type { ScenarioId } from '../engine/types';
import { TRAFFIC_DEMAND, type Speed, type Traffic } from '../sim/contract';
import { listRoads } from '../sim/names';

const SCENARIOS: { id: ScenarioId; label: string }[] = [
  { id: 'SC-01', label: 'Rush hour' },
  { id: 'SC-02', label: 'Road closed' },
  { id: 'SC-03', label: 'Ambulance' },
];
const TRAFFIC: { id: Traffic; label: string }[] = [
  { id: 'quiet', label: 'Quiet' },
  { id: 'normal', label: 'Normal' },
  { id: 'heavy', label: 'Heavy' },
];

const BUTTON = 'flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-base font-extrabold';
const PLAIN = `${BUTTON} border-2 border-line bg-plate hover:border-sign`;

function Segments<T extends string | number>(props: {
  label: string;
  value: T | null;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="flex rounded-xl bg-line/60 p-0.5">
      {props.options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={props.value === o.id}
          onClick={() => props.onChange(o.id)}
          className={`${BUTTON} ${props.value === o.id ? 'bg-sign text-white' : 'hover:bg-plate'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface DockProps {
  scenarioId: ScenarioId;
  demand: number;
  playing: boolean;
  speed: Speed;
  blockMode: boolean;
  closed: string[];
  recent: string[];
  message: string | null;
  onScenario: (id: ScenarioId) => void;
  onDemand: (demand: number) => void;
  onTogglePlay: () => void;
  onSpeed: (speed: Speed) => void;
  onRestart: () => void;
  onToggleBlockMode: () => void;
  onToggleRoad: (corridorId: string) => void;
  onPreviewRoad: (corridorId: string | null) => void;
  onAmbulance: () => void;
  onTwoAmbulances: () => void;
  talking: boolean;
  onToggleTalking: () => void;
  onGame: () => void;
  onStress: () => void;
  onFlood: () => void;
  onDriver: () => void;
  onButterfly: () => void;
}

export function Dock(props: DockProps) {
  const roads = listRoads();
  const [road, setRoad] = useState(roads[0]?.id ?? '');
  const traffic = TRAFFIC.find((t) => TRAFFIC_DEMAND[t.id] === props.demand)?.id ?? null;

  return (
    <div className="shrink-0 bg-plate px-4 py-3 shadow-[0_-2px_10px_rgb(20_33_43/0.12)]">
      <p aria-live="polite" className="min-h-6 text-center text-base font-extrabold text-sign">
        {props.message ?? (props.blockMode ? 'Click a road in either city, or choose one from the list.' : '')}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <Segments label="Situation" value={props.scenarioId} options={SCENARIOS} onChange={props.onScenario} />
        <button
          type="button"
          aria-pressed={props.blockMode}
          onClick={props.onToggleBlockMode}
          className={props.blockMode ? `${BUTTON} bg-ink text-white` : PLAIN}
        >
          <Barricade weight="fill" size={20} />
          {props.blockMode ? 'Done blocking' : 'Block a road'}
        </button>
        <div className="flex gap-0.5">
          <button type="button" onClick={props.onAmbulance} className={`${BUTTON} bg-sign text-white hover:bg-sign-deep`}>
            <Ambulance weight="fill" size={20} />
            Send ambulance
          </button>
          <button
            type="button"
            aria-label="Send two ambulances"
            onClick={props.onTwoAmbulances}
            className={`${BUTTON} bg-sign text-white hover:bg-sign-deep`}
          >
            Send two
          </button>
        </div>
        <button
          type="button"
          aria-pressed={props.talking}
          onClick={props.onToggleTalking}
          className={props.talking ? `${BUTTON} bg-ink text-white` : PLAIN}
        >
          <Broadcast weight="fill" size={20} />
          Lights talking
        </button>
        <button type="button" onClick={props.onGame} className={PLAIN}>
          <GameController weight="fill" size={20} />
          Beat the smart light
        </button>
        <button type="button" onClick={props.onStress} className={PLAIN}>
          <Warning weight="fill" size={20} />
          Weakest road
        </button>
        <button type="button" onClick={props.onFlood} className={PLAIN}>
          <CloudRain weight="fill" size={20} />
          Flood
        </button>
        <button type="button" onClick={props.onDriver} className={PLAIN}>
          <Car weight="fill" size={20} />
          Sit inside one car
        </button>
        <button type="button" onClick={props.onButterfly} className={PLAIN}>
          <Butterfly weight="fill" size={20} />
          Butterfly effect
        </button>
        <div className="flex items-center gap-2">
          <span className="text-sm text-ink-soft">Traffic</span>
          <Segments
            label="Traffic"
            value={traffic}
            options={TRAFFIC}
            onChange={(id) => props.onDemand(TRAFFIC_DEMAND[id])}
          />
        </div>
        <button type="button" onClick={props.onTogglePlay} className={`${PLAIN} min-w-28`}>
          {props.playing ? <Pause weight="fill" size={20} /> : <Play weight="fill" size={20} />}
          {props.playing ? 'Pause' : 'Play'}
        </button>
        <Segments
          label="Speed"
          value={props.speed}
          options={([1, 2, 4] as Speed[]).map((s) => ({ id: s, label: `${s}x` }))}
          onChange={props.onSpeed}
        />
        <button type="button" onClick={props.onRestart} className={PLAIN}>
          <ArrowCounterClockwise weight="bold" size={20} />
          Restart
        </button>
      </div>

      {props.blockMode && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <label htmlFor="road" className="text-sm text-ink-soft">
            Choose a road
          </label>
          <select
            id="road"
            value={road}
            onChange={(e) => {
              setRoad(e.target.value);
              props.onPreviewRoad(e.target.value);
            }}
            onFocus={() => props.onPreviewRoad(road)}
            onBlur={() => props.onPreviewRoad(null)}
            className="min-h-11 max-w-full rounded-xl border-2 border-line bg-plate px-3 text-base"
          >
            {roads.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {props.closed.includes(r.id) ? ' (blocked)' : ''}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => props.onToggleRoad(road)} className={PLAIN}>
            {props.closed.includes(road) ? 'Reopen road' : 'Block road'}
          </button>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-start justify-center gap-x-6 gap-y-1 text-sm text-ink-soft">
        <p className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-3 rounded-sm bg-[#ffd60a]" />
          Cars are yellow.
          <span aria-hidden="true" className="size-3 rounded-sm bg-stuck" />
          Red cars have been stuck for 20 s. A glowing road has a queue. Click a crossing to zoom in.
        </p>
        <details className="relative">
          <summary className="cursor-pointer font-extrabold text-sign">Recent</summary>
          <ul className="plate absolute bottom-full right-0 z-20 mb-2 w-72 space-y-1 px-4 py-3 text-ink">
            {props.recent.map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}
