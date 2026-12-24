import React from 'react';
import { computeRealWorldImpact } from '../engine/realWorldStats';
import type { BenchmarkResult, TelemetrySnapshot } from '../engine/types';

interface KpiStripProps {
  telemetry: TelemetrySnapshot;
  liveBaseline: TelemetrySnapshot;
  referenceBenchmark: BenchmarkResult;
}

function pctDiff(current: number, baseline: number): number | null {
  if (baseline <= 0) return null;
  return Number((((current - baseline) / baseline) * 100).toFixed(1));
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
  liveBaseline,
  referenceBenchmark,
}) => {
  const isAdaptive = telemetry.mode === 'ADAPTIVE_COORDINATED';

  // Live synchronized twin comparisons (reflects live closures, demand, & EVs!)
  const liveJourneyDelta =
    telemetry.completedVehicleCount > 0 && liveBaseline.completedVehicleCount > 0
      ? formatDeltaBadge(
          pctDiff(telemetry.avgJourneyTime, liveBaseline.avgJourneyTime),
          true
        )
      : null;

  const liveQueueDelta =
    telemetry.simTime >= 5 && liveBaseline.avgQueuePerApproach > 0
      ? formatDeltaBadge(
          pctDiff(telemetry.avgQueuePerApproach, liveBaseline.avgQueuePerApproach),
          true
        )
      : null;

  const liveThroughputDelta =
    telemetry.completedVehicleCount > 0 && liveBaseline.throughputPerMin > 0
      ? formatDeltaBadge(
          pctDiff(telemetry.throughputPerMin, liveBaseline.throughputPerMin),
          false
        )
      : null;

  const smartEvTime = telemetry.avgEvTravelTime ?? telemetry.lastEvTravelTime;
  const baseEvTime = liveBaseline.avgEvTravelTime ?? liveBaseline.lastEvTravelTime;
  const liveEvDelta =
    smartEvTime !== null && baseEvTime !== null
      ? formatDeltaBadge(pctDiff(smartEvTime, baseEvTime), true)
      : null;

  const realWorldSmart = computeRealWorldImpact(
    telemetry.throughputPerMin,
    telemetry.currentQueuePerApproach,
    referenceBenchmark
  );
  const realWorldBase = computeRealWorldImpact(
    liveBaseline.throughputPerMin,
    liveBaseline.currentQueuePerApproach,
    referenceBenchmark
  );

  const liveCo2Delta =
    telemetry.simTime >= 5 && realWorldBase.liveCo2KgPerHr > 0
      ? formatDeltaBadge(
          pctDiff(realWorldSmart.liveCo2KgPerHr, realWorldBase.liveCo2KgPerHr),
          true
        )
      : null;

  const cards = [
    {
      label: 'Average Trip Time',
      value:
        telemetry.completedVehicleCount > 0
          ? `${telemetry.avgJourneyTime.toFixed(1)}s`
          : '—',
      sub: `${telemetry.completedVehicleCount} trips finished`,
      delta: isAdaptive ? liveJourneyDelta : null,
      baselineText:
        liveBaseline.completedVehicleCount > 0
          ? `Std live: ${liveBaseline.avgJourneyTime.toFixed(1)}s`
          : 'Std live: —',
    },
    {
      label: 'Waiting Cars / Road',
      value: `${telemetry.avgQueuePerApproach.toFixed(2)}`,
      sub: `Now: ${telemetry.currentQueuePerApproach.toFixed(2)} • Peak: ${
        telemetry.peakQueuePerApproach
      } • Wait: ${telemetry.maxObservedWaitTime.toFixed(1)}s`,
      delta: isAdaptive ? liveQueueDelta : null,
      baselineText: `Std live: ${liveBaseline.avgQueuePerApproach.toFixed(2)}`,
    },
    {
      label: 'Commuters Moved / Min',
      value: `${Math.round(realWorldSmart.livePeoplePerMin)}`,
      sub: `${telemetry.throughputPerMin.toFixed(1)} cars/min • ${telemetry.totalReroutes} detours`,
      delta: isAdaptive ? liveThroughputDelta : null,
      baselineText: `Std live: ${Math.round(realWorldBase.livePeoplePerMin)}/min`,
    },
    {
      label: 'Avg Ambulance Time',
      value:
        smartEvTime !== null
          ? `${smartEvTime.toFixed(1)}s`
          : telemetry.activeEvCount > 0
            ? 'On the way'
            : 'Ready',
      sub:
        telemetry.evCompletedCount > 0
          ? `${telemetry.evCompletedCount} finished • ${telemetry.evIntersectionsPreempted} lights cleared`
          : `${telemetry.evIntersectionsPreempted} lights cleared`,
      delta: isAdaptive ? liveEvDelta : null,
      baselineText:
        baseEvTime !== null
          ? `Std live: ${baseEvTime.toFixed(1)}s`
          : liveBaseline.activeEvCount > 0
            ? 'Std: In transit'
            : 'Send ambulance',
    },
    {
      label: 'Live Idle CO₂ Rate',
      value: `${realWorldSmart.liveCo2KgPerHr.toFixed(1)} kg/hr`,
      sub: `Burning ${realWorldSmart.liveIdleFuelLPerHr.toFixed(1)} L/hr idle fuel right now`,
      delta: isAdaptive ? liveCo2Delta : null,
      baselineText: `Std live: ${realWorldBase.liveCo2KgPerHr.toFixed(1)} kg/hr`,
    },
  ];

  return (
    <section aria-label="Live Performance Summary" className="shrink-0">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
        {cards.map((card) => (
          <div
            key={card.label}
            className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl px-3 py-1.5 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#615D54]">
                {card.label}
              </span>
              {card.delta ? (
                <span
                  title="Live difference vs. parallel Standard 30s Timers twin"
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

            <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
              <span className="font-mono tabular-nums text-[17px] font-semibold text-[#1C1B18] tracking-tight whitespace-nowrap">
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
