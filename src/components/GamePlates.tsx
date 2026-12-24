import { DT } from '../engine/simulation';
import type { Side } from '../sim/contract';
import { GAME_TICKS, type Challenge } from '../sim/twin';

const total = (game: Challenge, side: Side) => Math.round(game.score[side].here + game.score[side].around);

export function GameScore({ game, side }: { game: Challenge; side: Side }) {
  const score = game.score[side];
  return (
    <section className={`plate ${side === 'smart' ? 'plate-blue' : ''} flex w-full max-w-xl items-center justify-between gap-4 px-5 py-2.5`}>
      <div>
        <h2 className="text-xl font-extrabold leading-tight">{side === 'timer' ? 'You' : 'UrbanFlow'}</h2>
        <p className="text-sm leading-tight">
          {Math.round(score.here)} here, {Math.round(score.around)} next door
        </p>
      </div>
      <p className="text-right tabular-nums">
        <span className="text-3xl font-extrabold">{total(game, side)}</span>
        <span className="ml-1.5 text-sm">seconds of waiting</span>
      </p>
    </section>
  );
}

interface GameBarProps {
  game: Challenge;
  onSwitch: () => void;
  onAgain: () => void;
  onLeave: () => void;
}

const BUTTON = 'relative z-10 min-h-12 rounded-xl px-5 text-base font-extrabold';

export function GameBar({ game, onSwitch, onAgain, onLeave }: GameBarProps) {
  const left = Math.ceil((GAME_TICKS - game.ticks) * DT);
  const you = total(game, 'timer');
  const smart = total(game, 'smart');
  return (
    <div className="absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
      <div className="plate flex flex-wrap items-center justify-center gap-4 px-6 py-3" role="status">
        {left > 0 ? (
          <>
            <p className="min-w-20 text-3xl font-extrabold tabular-nums">{left} s</p>
            <button type="button" onClick={onSwitch} className={`${BUTTON} bg-sign text-xl text-white hover:bg-sign-deep`}>
              Switch the light (Space)
            </button>
            <p className="text-sm">Least waiting wins.</p>
          </>
        ) : (
          <>
            <p className="text-2xl font-extrabold">
              {you < smart ? 'You win!' : you > smart ? 'UrbanFlow wins.' : 'A tie.'} You {you}, UrbanFlow {smart}.
              <span className="block text-base">Now do that at 16 crossings, all day.</span>
            </p>
            <button type="button" onClick={onAgain} className={`${BUTTON} bg-sign text-white hover:bg-sign-deep`}>
              Play again
            </button>
          </>
        )}
        <button type="button" onClick={onLeave} className={`${BUTTON} border-2 border-line bg-plate hover:border-sign`}>
          Leave game
        </button>
      </div>
    </div>
  );
}
