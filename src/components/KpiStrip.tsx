import React from 'react';
import { computeRealWorldImpact } from '../engine/realWorldStats';
import type { BenchmarkResult, TelemetrySnapshot } from '../engine/types';

interface KpiStripProps {
  telemetry: TelemetrySnapshot;
  referenceBenchmark: BenchmarkResult;
}

function formatDeltaBadge(
  deltaPct: number | null,
  lowerIsBetter = true
): { label: string; isPositiveOutcome: boolean } | null {
  if (deltaPct === null) return null;
  const sign = deltaPct > 0 ? '+' : '';
  const isPositiveOutcome = lowerIsBetter ? deltaPct < 0 : deltaPct > 0;
  return {
    label: `${sign}${deltaPct.toFixed(1)}%`,
    isPositiveOutcome,
  };
}

export const KpiStrip: React.FC<KpiStripProps> = ({
  telemetry,
  referenceBenchmark,
}) => {
  const isAdaptive = telemetry.mode === 'ADAPTIVE_COORDINATED';

  const journeyDelta = formatDeltaBadge(
    referenceBenchmark.deltas.journeyTimePct,
    true
  );
  const queueDelta = formatDeltaBadge(referenceBenchmark.deltas.avgQueuePct, true);
  const throughputDelta = formatDeltaBadge(
    referenceBenchmark.deltas.throughputPct,
    false
  );
  const evDelta = formatDeltaBadge(
    referenceBenchmark.deltas.evTravelTimePct,
    true
  );

  const realWorld = computeRealWorldImpact(
    telemetry.throughputPerMin,
    telemetry.avgQueuePerApproach,
    referenceBenchmark
  );

  const cards = [
    {
      label: 'Average Trip Time',
      value:
        telemetry.completedVehicleCount > 0
          ? `${telemetry.avgJourneyTime.toFixed(1)}s`
          : '—',
      sub: `${telemetry.completedVehicleCount} trips finished`,
      delta: isAdaptive ? journeyDelta : null,
      baselineText: `Standard: ${referenceBenchmark.fixed.avgJourneyTime.toFixed(1)}s`,
    },
    {
      label: 'Waiting Cars / Road',
      value: `${telemetry.avgQueuePerApproach.toFixed(2)}`,
      sub: `Peak: ${telemetry.peakQueuePerApproach} • Max wait: ${telemetry.maxObservedWaitTime.toFixed(
        1
      )}s`,
      delta: isAdaptive ? queueDelta : null,
      baselineText: `Standard: ${referenceBenchmark.fixed.avgQueuePerApproach.toFixed(
        2
      )}`,
    },
    {
      label: 'Commuters Moved / Min',
      value: `${Math.round(realWorld.livePeoplePerMin)}`,
      sub: `${telemetry.throughputPerMin.toFixed(1)} cars/min • ${telemetry.totalReroutes} detours`,
      delta: isAdaptive ? throughputDelta : null,
      baselineText: `Standard: ${Math.round(
        referenceBenchmark.fixed.throughputPerMin * 1.4
      )}/min`,
    },
    {
      label: 'Ambulance Response',
      value:
        telemetry.lastEvTravelTime !== null
          ? `${telemetry.lastEvTravelTime.toFixed(1)}s`
          : telemetry.activeEvCount > 0
            ? 'On the way'
            : 'Ready',
      sub: `${telemetry.evIntersectionsPreempted} lights cleared`,
      delta: isAdaptive ? evDelta : null,
      baselineText:
        referenceBenchmark.fixed.evTravelTime !== null
          ? `Standard: ${referenceBenchmark.fixed.evTravelTime.toFixed(1)}s`
          : 'Send ambulance to test',
    },
    {
      label: 'Real-World Fuel & CO₂',
      value: isAdaptive
        ? `${realWorld.benchmarkCo2SavedKgPerHr.toFixed(1)} kg/hr`
        : `${realWorld.liveCo2KgPerHr.toFixed(1)} kg/hr`,
      sub: isAdaptive
        ? `Saved ${realWorld.benchmarkFuelSavedLitersPerHr.toFixed(1)} L/hr idle fuel`
        : `Burning ${realWorld.liveIdleFuelLPerHr.toFixed(1)} L/hr idling`,
      delta: isAdaptive
        ? { label: 'Avoided', isPositiveOutcome: true }
        : null,
      baselineText: isAdaptive ? 'vs. 30s timers' : 'Idle burn rate',
    },
  ];

  return (
    <section aria-label="Live Performance Summary" className="shrink-0">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {cards.map((card) => (
          <div
            key={card.label}
            className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl px-3.5 py-2 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#615D54]">
                {card.label}
              </span>
              {card.delta ? (
                <span
                  title="Improvement vs. Standard 30s Timers in 3-minute test"
                  className={`font-mono tabular-nums text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                    card.delta.isPositiveOutcome
                      ? 'bg-[#2D5A4C]/12 text-[#2D5A4C]'
                      : 'bg-[#D49A3A]/15 text-[#9B6B1D]'
                  }`}
                >
                  {card.delta.label}
                </span>
              ) : (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F6F3EC] text-[#615D54]">
                  {isAdaptive ? '—' : 'Standard'}
                </span>
              )}
            </div>

            <div className="mt-0.5 flex items-baseline justify-between gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-[#1C1B18] tracking-tight">
                {card.value}
              </span>
              <span className="font-mono tabular-nums text-[10px] text-[#615D54] shrink-0">
                {card.baselineText}
              </span>
            </div>

            <div className="text-[11px] text-[#615D54] truncate mt-0.5">
              {card.sub}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
