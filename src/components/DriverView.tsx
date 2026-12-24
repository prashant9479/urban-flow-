import { useEffect, useRef, useState } from 'react';
import { CityScene } from '../scene/CityScene';
import type { Side, Twin } from '../sim/contract';
import { pickTrip, TripTracker, type Trip, type TripStatus } from '../sim/trip';

const WIDTH = 640;
const HEIGHT = 360;
const SIDES: Side[] = ['timer', 'smart'];
const NAMES: Record<Side, string> = { timer: 'Timer city', smart: 'Smart city' };

/** What this view needs from the renderer. CityScene is to provide it. */
export interface DriverShooter {
  /** Draws the view from this car into target; false (target untouched) if the car has gone */
  shootDriver(side: Side, vehicleId: string, target: CanvasRenderingContext2D): boolean;
}

interface DriverViewProps {
  twin: Twin;
  onLeave: () => void;
}

interface Shown {
  trip: Trip;
  status: TripStatus;
}

/** Never mount this together with CityStage or ControlRoom: each one advances the twin */
export function DriverView({ twin, onLeave }: DriverViewProps) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [restarted, setRestarted] = useState(false);
  const [canDraw, setCanDraw] = useState(true);
  const canvases = useRef<Partial<Record<Side, HTMLCanvasElement | null>>>({});
  const another = useRef(false);

  useEffect(() => {
    let scene: (CityScene & Partial<DriverShooter>) | null = null;
    if (CityScene.isSupported()) {
      scene = new CityScene(document.createElement('canvas'), {
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
      scene.setTwin(twin);
      scene.setupCameras(WIDTH, HEIGHT);
    }
    setCanDraw(!!scene?.shootDriver);

    let tracker: TripTracker | null = null;
    const choose = () => {
      const trip = pickTrip(twin, tracker?.trip.key);
      tracker = trip ? new TripTracker(twin, trip) : null;
    };
    choose();
    // every tick, so the arrival time is exact
    const stopListening = twin.onTick(() => tracker?.update());

    let last = performance.now();
    let lastShown = 0;
    let frame = 0;
    const loop = (now: number) => {
      twin.advance((now - last) / 1000);
      last = now;

      let changed = false;
      if (tracker?.stale) {
        tracker = null;
        setRestarted(true);
      }
      if (another.current) {
        another.current = false;
        setRestarted(false);
        choose();
        changed = true;
      } else if (!tracker) {
        choose();
        changed = true;
      }

      if (scene?.shootDriver && tracker) {
        scene.beginCameraFrame();
        for (const side of SIDES) {
          const ctx = canvases.current[side]?.getContext('2d');
          if (ctx) scene.shootDriver(side, tracker.trip.ids[side], ctx);
        }
      }

      if (changed || now - lastShown > 200) {
        lastShown = now;
        setShown(tracker ? { trip: tracker.trip, status: tracker.update() } : null);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      stopListening();
      scene?.dispose();
    };
  }, [twin]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold">Sit inside one car</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              another.current = true;
            }}
            className="min-h-11 rounded-xl bg-sign px-4 text-base font-extrabold text-white"
          >
            Pick another car
          </button>
          <button type="button" onClick={onLeave} className="min-h-11 rounded-xl bg-plate px-4 text-base font-extrabold text-ink">
            Leave
          </button>
        </div>
      </div>

      <div className="plate plate-blue px-5 py-4">
        <p aria-live="polite" className="text-2xl font-extrabold">
          {shown ? shown.status.headline : 'Waiting for a car to drive into town.'}
        </p>
        {shown && <p className="text-base">{shown.trip.label}</p>}
        {restarted && <p className="text-base">The cities started again, so this is a new car.</p>}
      </div>

      {!canDraw && <p className="text-base">The road view can't be drawn here. The trip times below still work.</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        {SIDES.map((side) => {
          const now = shown?.status.sides[side];
          return (
            <section key={side} aria-label={NAMES[side]} className="plate p-4">
              <h3 className="text-xl font-extrabold">{NAMES[side]}</h3>
              <div className="relative z-10 mt-2 overflow-hidden rounded-xl bg-ink">
                <canvas
                  ref={(el) => {
                    canvases.current[side] = el;
                  }}
                  width={WIDTH}
                  height={HEIGHT}
                  role="img"
                  aria-label={`View from the driver's seat in the ${side} city`}
                  className="block aspect-video w-full"
                />
                {now?.state === 'arrived' && (
                  <p className="absolute inset-0 flex items-center justify-center bg-ink/60 text-4xl font-extrabold text-white">
                    You are home
                  </p>
                )}
              </div>
              {now && (
                <>
                  <p className="mt-2 min-h-12 text-base font-extrabold">{now.text}</p>
                  <dl className="grid grid-cols-2 gap-3 text-center">
                    <div className="flex flex-col-reverse">
                      <dt className="text-sm font-extrabold">{now.state === 'arrived' ? 'Trip took' : 'On the road for'}</dt>
                      <dd className="text-4xl font-extrabold tabular-nums">{Math.round(now.seconds)} s</dd>
                    </div>
                    <div className="flex flex-col-reverse">
                      <dt className="text-sm font-extrabold">Standing still</dt>
                      <dd className="text-4xl font-extrabold tabular-nums">{Math.round(now.waited)} s</dd>
                    </div>
                  </dl>
                </>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
