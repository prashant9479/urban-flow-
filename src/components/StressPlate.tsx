import { roadName } from '../sim/names';
import { rankRoads, STRESS_SEEDS, type RoadDamage } from '../sim/stress';
import type { StressState } from '../sim/useStressTest';

const plus = (minutes: number) => `${minutes >= 0 ? '+' : ''}${Math.round(minutes)} min`;

export function StressPlate({ state, ranked, onLeave }: { state: StressState; ranked: RoadDamage[]; onLeave: () => void }) {
  const finished = state.total > 0 && state.done === state.total;
  // until every run is in, rank from the traffic patterns that are complete
  const shown = ranked.length ? ranked : rankRoads(state.results);
  const patterns = new Set(state.results.map((r) => r.seed)).size;
  const worst = shown[0];
  return (
    <div className="absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
      <div className="plate flex max-w-4xl flex-wrap items-center justify-center gap-4 px-6 py-3" role="status">
        {state.failed ? (
          <p className="text-base font-extrabold">The test did not finish. Go back and try again.</p>
        ) : worst ? (
          <div>
            <p className="text-xl font-extrabold">This city can least afford to lose {roadName(worst.corridorId)}.</p>
            <p className="text-base">
              Closing it for 3 minutes adds this much waiting: timer lights {plus(worst.timer)}, smart lights {plus(worst.smart)}.
            </p>
            <p className="text-sm text-ink-soft">
              Redder roads hurt more. Next worst: {shown.slice(1, 3).map((r) => roadName(r.corridorId)).join('; ')}.
            </p>
            <p className="text-sm text-ink-soft">
              {state.saved
                ? `From ${state.total} simulations computed earlier, ${patterns} traffic patterns.`
                : finished
                  ? `From ${state.total} simulations run just now, ${patterns} traffic patterns.`
                  : `Early ranking from ${state.results.length} simulations, ${patterns} of ${STRESS_SEEDS.length} traffic patterns. ${state.done} of ${state.total} done.`}
            </p>
            {state.saved && (
              <button type="button" onClick={state.runAgain} className="relative z-10 min-h-11 text-sm font-extrabold text-sign underline">
                Run them again now
              </button>
            )}
          </div>
        ) : (
          <div className="w-80">
            <p className="text-base font-extrabold">
              Closing every road, one at a time: {state.done} of {state.total}
            </p>
            <progress className="mt-1 h-3 w-full accent-[#0b57b7]" value={state.done} max={state.total || 1} />
          </div>
        )}
        <button
          type="button"
          onClick={onLeave}
          className="relative z-10 min-h-11 rounded-xl bg-sign px-4 text-base font-extrabold text-white hover:bg-sign-deep"
        >
          Back to city
        </button>
      </div>
    </div>
  );
}
