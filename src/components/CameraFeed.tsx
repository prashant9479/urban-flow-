import type { Ref } from 'react';
import type { ApproachSide } from '../sim/contract';
import type { Lamp } from '../sim/junction';

export const FEED_WIDTH = 480;
export const FEED_HEIGHT = 270;

const LIT: Record<Lamp, string> = { red: 'bg-stuck', yellow: 'bg-waiting', green: 'bg-[#17c37b]' };

/** One count of one picture, with the simulator's number for the same instant */
export interface Reading {
  counted: number;
  real: number;
}

interface CameraFeedProps {
  from: ApproachSide;
  road: string;
  lamp: Lamp;
  reading: Reading | null;
  /** true while the picture is replaced by the black and white mask */
  mask: boolean;
  waiting: number;
  canvasRef: Ref<HTMLCanvasElement>;
}

/** One camera picture. The control room draws into the canvas; this only frames and captions it */
export function CameraFeed({ from, road, lamp, reading, mask, waiting, canvasRef }: CameraFeedProps) {
  return (
    <figure className="overflow-hidden rounded-xl bg-ink text-white">
      <canvas
        ref={canvasRef}
        width={FEED_WIDTH}
        height={FEED_HEIGHT}
        role="img"
        aria-label={`${mask ? 'Changed pixels seen by the simulated camera' : 'Simulated camera'} on cars coming from the ${from}`}
        className="block aspect-video w-full"
      />
      <figcaption className="px-3 py-2 text-sm leading-snug">
        <span className="flex items-center gap-2 font-extrabold">
          <span aria-hidden="true" className={`size-3.5 shrink-0 rounded-full ${LIT[lamp]}`} />
          From {from}, {road}: {lamp} light
        </span>
        <span className="block font-extrabold tabular-nums">
          {reading ? `Camera counted ${reading.counted}, really ${reading.real}` : 'Camera is counting'}
        </span>
        <span className="block tabular-nums">{waiting} waiting on this road</span>
      </figcaption>
    </figure>
  );
}
