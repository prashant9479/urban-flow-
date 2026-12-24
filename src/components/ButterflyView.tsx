import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { createGridNetwork } from '../engine/network';
import { DT, UrbanFlowEngine } from '../engine/simulation';
import { Butterfly, BUTTERFLY_TICKS, listStreets, type LightTweak, type Street } from '../sim/butterfly';
import type { Axis } from '../sim/junction';
import { junctionName } from '../sim/names';

interface ButterflyViewProps {
  demand: number;
  onLeave: () => void;
}

/** Fixed steps in car-minutes. Never rescaled to the run, so a small effect looks small. */
const STEPS = [
  { from: 3, width: 16, better: '#0b5a2e', worse: '#8f1710', label: '3 or more' },
  { from: 1, width: 12, better: '#1f8f4e', worse: '#d2362b', label: '1 to 3' },
  { from: 0.25, width: 8, better: '#7cc79a', worse: '#f0948c', label: 'a quarter to 1' },
];
const SAME = '#c3d2da';
const TICKS_PER_FRAME = 3;
const CHOICES: { axis: Axis; greenSec: number }[] = [
  { axis: 'EW', greenSec: 45 },
  { axis: 'NS', greenSec: 45 },
  { axis: 'EW', greenSec: 60 },
  { axis: 'NS', greenSec: 60 },
];

const stepFor = (value: number) => STEPS.find((s) => Math.abs(value) >= s.from);
const signed = (value: number) => `${value > 0 ? '+' : '−'}${Math.abs(value).toFixed(1)}`;
const amount = (value: number) => `${Math.abs(value).toFixed(1)} car-minutes ${value < 0 ? 'less' : 'more'}`;
const streetsAt = (nodeId: string) => junctionName(nodeId).split(' and ');
const clock = (ticks: number) => {
  const s = Math.floor(ticks * DT);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function ButterflyView({ demand, onLeave }: ButterflyViewProps) {
  const [nodeId, setNodeId] = useState('I-05');
  const [choice, setChoice] = useState(0);
  const [run, setRun] = useState<Butterfly | null>(null);
  const [ticks, setTicks] = useState(0);
  const nodes = useMemo(() => Object.values(createGridNetwork().intersections), []);
  const streets = useMemo(
    () => listStreets(new UrbanFlowEngine({ mode: 'FIXED_BASELINE', scenarioId: 'SC-01' })),
    []
  );

  const clear = () => {
    setRun(null);
    setTicks(0);
  };
  useEffect(clear, [demand]);

  const choose = (id: string) => {
    if (id === nodeId) return;
    setNodeId(id);
    clear();
  };

  const start = () => {
    const tweak: LightTweak = { nodeId, ...CHOICES[choice] };
    const next = new Butterfly(demand, tweak);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) next.step(BUTTERFLY_TICKS);
    setRun(next);
    setTicks(next.ticks);
  };

  useEffect(() => {
    if (!run || run.done) return;
    let frame = requestAnimationFrame(function loop() {
      run.step(TICKS_PER_FRAME);
      setTicks(run.ticks);
      if (!run.done) frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [run]);

  const changes = run ? run.change() : streets.map(() => 0);
  const done = run?.done ?? false;
  const names = streetsAt(nodeId);
  const onKey = (event: KeyboardEvent, id: string) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    choose(id);
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <header className="plate plate-blue flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div>
            <h2 className="text-2xl font-extrabold leading-tight">Butterfly effect</h2>
            <p className="text-base">Change one light and see which streets feel it.</p>
          </div>
          <button type="button" onClick={onLeave} className="relative z-10 min-h-11 rounded-lg bg-white px-4 text-base font-bold text-ink">
            Back to the city
          </button>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section className="plate p-3" aria-label="Map of the city">
            <div className="overflow-x-auto">
              <svg viewBox="0 0 720 720" className="mx-auto block w-full min-w-[560px] max-w-[760px]" role="group" aria-label="Choose a crossing">
                {streets.map((street, i) => (
                  <Road key={street.id} street={street} value={changes[i]} />
                ))}
                {nodes.map((node) => {
                  const chosen = node.id === nodeId;
                  return (
                    <g
                      key={node.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={chosen}
                      aria-label={junctionName(node.id)}
                      onClick={() => choose(node.id)}
                      onKeyDown={(event) => onKey(event, node.id)}
                      className="cursor-pointer"
                    >
                      <title>{junctionName(node.id)}</title>
                      <circle cx={node.x} cy={node.y} r={30} fill="transparent" />
                      <circle cx={node.x} cy={node.y} r={chosen ? 20 : 12} fill={chosen ? '#ffb81c' : '#fff'} stroke="#14212b" strokeWidth={chosen ? 5 : 3} />
                    </g>
                  );
                })}
                {streets.map((street, i) =>
                  Math.abs(changes[i]) >= 0.5 ? <Tag key={street.id} street={street} value={changes[i]} /> : null
                )}
              </svg>
            </div>
            <Legend />
          </section>

          <div className="flex flex-col gap-4">
            <section className="plate flex flex-col gap-3 p-5">
              <label className="flex flex-col gap-1 text-base font-bold">
                Crossing
                <select value={nodeId} onChange={(e) => choose(e.target.value)} className="relative z-10 min-h-11 rounded-lg border-2 border-line bg-white px-2 text-base">
                  {nodes.map((node) => (
                    <option key={node.id} value={node.id}>
                      {junctionName(node.id)}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="relative z-10 flex flex-col gap-1">
                <legend className="text-base font-bold">Your one change</legend>
                {CHOICES.map((c, i) => (
                  <label key={i} className="flex min-h-11 cursor-pointer items-center gap-2 text-base">
                    <input
                      type="radio"
                      name="butterfly-change"
                      className="size-5 accent-sign"
                      checked={choice === i}
                      onChange={() => {
                        setChoice(i);
                        clear();
                      }}
                    />
                    {names[c.axis === 'EW' ? 0 : 1]} gets {c.greenSec} s of green, not 30
                  </label>
                ))}
              </fieldset>
              <button type="button" onClick={start} disabled={!!run && !done} className="relative z-10 min-h-11 rounded-lg bg-sign px-4 text-lg font-extrabold text-white disabled:opacity-60">
                {run && !done ? `Watching ${clock(ticks)} of 2:00` : done ? 'Run it again' : 'Make the change'}
              </button>
              <p className="text-sm text-ink-soft">
                Both copies of the city use the same cars and timer lights. Only your change is different.
              </p>
            </section>
            {run && done && <Summary run={run} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Road({ street, value }: { street: Street; value: number }) {
  const step = stepFor(value);
  const line = { x1: street.from.x, y1: street.from.y, x2: street.to.x, y2: street.to.y };
  return (
    <g>
      <title>{`${street.name}: ${step ? `${amount(value)} of waiting` : 'about the same'}`}</title>
      <line {...line} stroke={SAME} strokeWidth={6} />
      {step && (
        <line
          {...line}
          stroke={value < 0 ? step.better : step.worse}
          strokeWidth={step.width}
          strokeDasharray={value > 0 ? '14 5' : undefined}
        />
      )}
    </g>
  );
}

function Tag({ street, value }: { street: Street; value: number }) {
  const x = (street.from.x + street.to.x) / 2;
  const y = (street.from.y + street.to.y) / 2;
  return (
    <g pointerEvents="none" aria-hidden="true">
      <rect x={x - 27} y={y - 14} width={54} height={28} rx={7} fill="#fff" stroke={value < 0 ? '#0b5a2e' : '#8f1710'} strokeWidth={2.5} />
      <text x={x} y={y + 7} textAnchor="middle" fontSize={19} fontWeight={800} fill="#14212b">
        {signed(value)}
      </text>
    </g>
  );
}

function Legend() {
  return (
    <div className="px-2 pb-2 text-sm">
      <p className="flex flex-wrap gap-x-5 gap-y-1 font-bold">
        <span>Green solid line and minus: less waiting</span>
        <span>Red dashed line and plus: more waiting</span>
      </p>
      <ul className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1">
        {[...STEPS].reverse().map((s) => (
          <li key={s.label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block w-5" style={{ height: s.width, background: s.better }} />
            <span aria-hidden="true" className="inline-block w-5" style={{ height: s.width, background: s.worse }} />
            {s.label} car-minutes
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-1.5 w-5" style={{ background: SAME }} />
          about the same
        </li>
      </ul>
    </div>
  );
}

function Summary({ run }: { run: Butterfly }) {
  const changes = run.change();
  const rows = run.streets.map((street, i) => ({ street, value: changes[i] })).filter((row) => stepFor(row.value));
  const better = rows.filter((r) => r.value < 0).sort((a, b) => a.value - b.value);
  const worse = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const { before, after } = run.totals();
  const diff = after - before;
  const small = Math.abs(diff) < before * 0.02;

  return (
    <section className="plate flex flex-col gap-3 p-5" aria-live="polite">
      <h3 className="text-lg font-extrabold leading-tight">
        {small
          ? 'For the whole city, about the same'
          : `The whole city waited ${diff < 0 ? 'less' : 'more'}: ${amount(diff)}`}
      </h3>
      <p className="text-base tabular-nums">
        {before.toFixed(0)} car-minutes of waiting without your change, {after.toFixed(0)} with it.
      </p>
      <List title="Most improved" rows={better} none="No street improved by a quarter of a car-minute or more." />
      <List title="Got worse" rows={worse} none="No street got worse by a quarter of a car-minute or more." />
      <p className="text-sm text-ink-soft">
        A car-minute is one car stopped for one minute. This is one 2 minute run: other traffic gives other numbers, so read small ones with care.
      </p>
    </section>
  );
}

function List({ title, rows, none }: { title: string; rows: { street: Street; value: number }[]; none: string }) {
  return (
    <div>
      <h4 className="text-base font-extrabold">{title}</h4>
      {rows.length === 0 ? (
        <p className="text-base">{none}</p>
      ) : (
        <ol className="text-base">
          {rows.slice(0, 3).map(({ street, value }) => (
            <li key={street.id}>
              {street.name}: <strong className="tabular-nums">{amount(value)}</strong>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
