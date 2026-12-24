import { useState } from 'react';
import { CaretDown, DownloadSimple } from '@phosphor-icons/react';
import { benchmarkToCsv } from '../engine/benchmark';
import {
  CO2_KG_PER_LITER,
  IDLE_FUEL_L_PER_HR,
  computeRealWorldImpact,
} from '../engine/realWorldStats';
import type { BenchmarkResult, ScenarioId, SingleRunSummary } from '../engine/types';
import { TRAFFIC_DEMAND, type Traffic } from '../sim/contract';
import { useBenchmark } from '../sim/useBenchmark';
import { RoadCompare } from './results/RoadCompare';
import { WaitingChart } from './results/WaitingChart';

interface ResultsViewProps {
  scenarioId: ScenarioId;
  demand: number;
  onScenarioChange(id: ScenarioId): void;
  onDemandChange(demand: number): void;
}

const SCENARIO_LABELS: Array<[ScenarioId, string]> = [
  ['SC-01', 'Rush hour'],
  ['SC-02', 'Road closed'],
  ['SC-03', 'Ambulance'],
];

const TRAFFIC_LABELS: Array<[Traffic, string]> = [
  ['quiet', 'Quiet'],
  ['normal', 'Normal'],
  ['heavy', 'Heavy'],
];

const seconds = (v: number) => `${Math.round(v)} s`;
const cars = (v: number) => `${v} cars`;

/** "23 seconds shorter with smart lights" style sentence; never claims a gain that is not there */
function verdict(timer: number, smart: number, unit: string, less: string, more: string): string {
  const diff = Math.round(smart) - Math.round(timer);
  if (diff === 0) return 'About the same with either lights';
  const size = Math.abs(diff);
  const word = size === 1 ? unit.replace(/s$/, '') : unit;
  return `${size} ${word} ${diff < 0 ? less : more} with smart lights`;
}

function headline({ fixed, adaptive }: BenchmarkResult): string {
  if (fixed.completedVehicles === 0 || adaptive.completedVehicles === 0) {
    return 'Too few cars finished a trip to compare the two cities.';
  }
  const before = Math.round(fixed.avgJourneyTime);
  const after = Math.round(adaptive.avgJourneyTime);
  if (after < before) {
    return `Smart lights cut the average trip from ${before} to ${after} seconds.`;
  }
  if (after > before) {
    return `Smart lights did not help here. The average trip went from ${before} to ${after} seconds.`;
  }
  return `The average trip took ${before} seconds with either kind of light.`;
}

function fuelSentence(result: BenchmarkResult): string {
  const { adaptive } = result;
  const impact = computeRealWorldImpact(adaptive.throughputPerMin, adaptive.avgQueuePerApproach, result);
  if (impact.benchmarkFuelSavedLitersPerHr <= 0) {
    return 'Smart lights did not save any idling fuel in this test.';
  }
  return `Less idling would save about ${impact.benchmarkFuelSavedLitersPerHr.toFixed(0)} litres of fuel and ${impact.benchmarkCo2SavedKgPerHr.toFixed(0)} kg of CO₂ every hour.`;
}

const TABLE_ROWS: Array<[string, (run: SingleRunSummary) => string]> = [
  ['Average trip time', (r) => `${r.avgJourneyTime.toFixed(1)} s`],
  ['Cars home in 3 minutes', (r) => `${r.completedVehicles}`],
  ['Cars still on the road', (r) => `${r.activeAtEnd}`],
  ['Cars home per minute', (r) => r.throughputPerMin.toFixed(1)],
  ['Average cars waiting per road', (r) => r.avgQueuePerApproach.toFixed(2)],
  ['Longest line of cars', (r) => `${r.peakQueuePerApproach}`],
  ['Longest total wait for one car', (r) => `${r.maxObservedWaitTime.toFixed(1)} s`],
  ['Ambulance trip', (r) => (r.evTravelTime === null ? 'No ambulance' : `${r.evTravelTime.toFixed(1)} s`)],
  ['Detours taken', (r) => `${r.totalReroutes}`],
];

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: Array<[T, string]>;
  value: T | undefined;
  onChange(next: T): void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-xl bg-plate p-1">
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`min-h-11 rounded-lg px-4 text-base font-extrabold ${
            value === id ? 'bg-sign text-white' : 'text-ink hover:bg-ink/5'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Report({ result }: { result: BenchmarkResult }) {
  const [showAll, setShowAll] = useState(false);
  const { fixed, adaptive, scenario } = result;
  const hasAmbulance = fixed.evTravelTime !== null && adaptive.evTravelTime !== null;
  const fileName = `urbanflow-${scenario.id}-${result.demandMultiplier}x`;
  const downloadClass =
    'flex min-h-11 items-center gap-2 rounded-lg bg-sign px-4 text-base font-extrabold text-white hover:bg-sign-deep';

  return (
    <>
      <div className="plate plate-blue p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold leading-tight sm:text-4xl">{headline(result)}</h2>
        <p className="mt-2 text-base">Average of 3 runs. In each, both cities got the same traffic for 3 simulated minutes, after a 30 second warm-up.</p>
      </div>

      <div className="plate divide-y divide-line px-5 py-3 sm:px-8">
        <RoadCompare
          title="Average trip"
          timer={fixed.avgJourneyTime}
          smart={adaptive.avgJourneyTime}
          format={seconds}
          verdict={verdict(fixed.avgJourneyTime, adaptive.avgJourneyTime, 'seconds', 'shorter', 'longer')}
        />
        <RoadCompare
          title="Cars waiting per road"
          timer={fixed.avgQueuePerApproach}
          smart={adaptive.avgQueuePerApproach}
          format={(v) => v.toFixed(2)}
          verdict={
            adaptive.avgQueuePerApproach < fixed.avgQueuePerApproach
              ? `${Math.round((1 - adaptive.avgQueuePerApproach / fixed.avgQueuePerApproach) * 100)}% shorter queues with smart lights`
              : 'Queues are no shorter with smart lights'
          }
        />
        <RoadCompare
          title="Longest wait"
          timer={fixed.maxObservedWaitTime}
          smart={adaptive.maxObservedWaitTime}
          format={seconds}
          verdict={verdict(fixed.maxObservedWaitTime, adaptive.maxObservedWaitTime, 'seconds', 'shorter', 'longer')}
        />
        <RoadCompare
          title="Cars home"
          timer={fixed.completedVehicles}
          smart={adaptive.completedVehicles}
          format={cars}
          verdict={verdict(fixed.completedVehicles, adaptive.completedVehicles, 'cars', 'fewer', 'more')}
        />
        {hasAmbulance ? (
          <RoadCompare
            title="Ambulance trip"
            timer={fixed.evTravelTime!}
            smart={adaptive.evTravelTime!}
            format={seconds}
            verdict={verdict(fixed.evTravelTime!, adaptive.evTravelTime!, 'seconds', 'faster', 'slower')}
          />
        ) : (
          <section className="py-4">
            <h3 className="text-lg font-extrabold">Ambulance trip</h3>
            <p className="text-sm text-ink-soft">
              {scenario.scriptedEvAt === undefined
                ? 'This scenario has no ambulance. Choose Ambulance above to compare one.'
                : 'The ambulance did not finish its trip in both cities, so there is nothing to compare.'}
            </p>
          </section>
        )}
      </div>

      <div className="plate p-5 sm:p-8">
        <h3 className="mb-3 text-xl font-extrabold">Cars waiting over time</h3>
        <WaitingChart timer={fixed.timeline} smart={adaptive.timeline} />
      </div>

      <div className="plate p-5 sm:p-8">
        <p className="text-lg font-extrabold">{fuelSentence(result)}</p>
        <p className="mt-1 text-sm text-ink-soft">
          An estimate. It assumes a waiting car burns {IDLE_FUEL_L_PER_HR} litres an hour, a litre gives off{' '}
          {CO2_KG_PER_LITER} kg of CO₂, and traffic stays as it was in this test.
        </p>
      </div>

      <div className="plate p-5 sm:p-8">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            aria-expanded={showAll}
            onClick={() => setShowAll((open) => !open)}
            className="flex min-h-11 items-center gap-2 text-lg font-extrabold"
          >
            All numbers
            <CaretDown weight="fill" className={showAll ? 'rotate-180' : ''} />
          </button>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={downloadClass} onClick={() => download(`${fileName}.csv`, benchmarkToCsv(result), 'text/csv')}>
              <DownloadSimple weight="fill" />
              Download CSV
            </button>
            <button type="button" className={downloadClass} onClick={() => download(`${fileName}.json`, JSON.stringify(result, null, 2), 'application/json')}>
              <DownloadSimple weight="fill" />
              Download JSON
            </button>
          </div>
        </div>
        {showAll && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[22rem] text-left text-base">
              <thead>
                <tr className="border-b-2 border-ink">
                  <th scope="col" className="py-2 pr-3 font-extrabold">Measure</th>
                  <th scope="col" className="py-2 pr-3 font-extrabold">Timer lights</th>
                  <th scope="col" className="py-2 font-extrabold">Smart lights</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {TABLE_ROWS.map(([name, read]) => (
                  <tr key={name}>
                    <th scope="row" className="py-2 pr-3 font-medium">{name}</th>
                    <td className="py-2 pr-3 tabular-nums">{read(fixed)}</td>
                    <td className="py-2 tabular-nums">{read(adaptive)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export const ResultsView = ({ scenarioId, demand, onScenarioChange, onDemandChange }: ResultsViewProps) => {
  const { result, running } = useBenchmark(scenarioId, demand);
  // Never show numbers that belong to a different scenario or traffic level
  const current =
    result && result.scenario.id === scenarioId && Math.abs(result.demandMultiplier - demand) < 0.001
      ? result
      : null;
  const traffic = TRAFFIC_LABELS.find(([id]) => TRAFFIC_DEMAND[id] === demand)?.[0];

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4 sm:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Choice label="Scenario" options={SCENARIO_LABELS} value={scenarioId} onChange={onScenarioChange} />
        <Choice label="Traffic" options={TRAFFIC_LABELS} value={traffic} onChange={(t) => onDemandChange(TRAFFIC_DEMAND[t])} />
      </div>

      {current ? (
        <Report result={current} />
      ) : (
        <div className="plate p-8" role="status">
          <p className="text-xl font-extrabold">
            {running ? 'Running both cities for 3 minutes of traffic' : 'The test did not finish'}
          </p>
          <p className="mt-1 text-base text-ink-soft">
            {running
              ? 'The numbers appear here in a moment.'
              : 'Choose another scenario or traffic level to run it again, or reload the page.'}
          </p>
        </div>
      )}
    </div>
  );
};
