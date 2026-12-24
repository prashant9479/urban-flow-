import type { Side } from '../sim/contract';
import type { FloodState } from '../sim/flood';
import { roadName } from '../sim/names';

const CITY: Record<Side, string> = { timer: 'Timer lights', smart: 'Smart lights' };

export function FloodPlate({ flood, onStop }: { flood: FloodState; onStop: () => void }) {
  if (flood.phase === 'idle') return null;
  const over = flood.phase === 'over';
  const { closed, ambulance } = flood;
  return (
    <div className="absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
      <div className="plate flex max-w-4xl flex-wrap items-center justify-center gap-4 px-6 py-4">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-lg font-extrabold leading-snug" role="status">
            {flood.result ?? flood.line}
          </p>
          {!over && (
            <p className="max-h-16 overflow-y-auto text-sm text-ink-soft">
              {closed.length === 0
                ? 'No roads closed by water.'
                : `${closed.length === 1 ? '1 road' : `${closed.length} roads`} closed by water: ${closed.map(roadName).join('; ')}.`}
            </p>
          )}
        </div>
        {ambulance && (
          <dl className="flex gap-3 tabular-nums">
            {(['timer', 'smart'] as Side[]).map((side) => (
              <div
                key={side}
                className={`rounded-xl px-4 py-1.5 text-center ${side === 'smart' ? 'bg-sign text-white' : 'border-2 border-line'}`}
              >
                <dt className="text-sm font-extrabold">{CITY[side]}</dt>
                <dd className="text-3xl font-extrabold">{Math.floor(ambulance[side].seconds)} s</dd>
                <dd className="text-sm">
                  {ambulance[side].arrived ? 'Ambulance arrived' : over ? 'Still on the way' : 'Ambulance on the way'}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <button
          type="button"
          onClick={onStop}
          className="relative z-10 min-h-11 rounded-xl bg-sign px-4 text-base font-extrabold text-white hover:bg-sign-deep"
        >
          {over ? 'Back to city' : 'Stop the flood'}
        </button>
      </div>
    </div>
  );
}
