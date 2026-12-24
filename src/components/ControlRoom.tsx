import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from '@phosphor-icons/react';
import { changedPixels, countCars } from '../scene/carCounter';
import { CityScene } from '../scene/CityScene';
import { laneGeometry } from '../scene/junctionCamera';
import type { ApproachSide, CameraFrame, Side, Twin } from '../sim/contract';
import { readJunction, roadOf } from '../sim/junction';
import { junctionName } from '../sim/names';
import { AlertList } from './AlertList';
import { CameraFeed, FEED_HEIGHT, FEED_WIDTH, type Reading } from './CameraFeed';
import { JunctionPanel } from './JunctionPanel';
import { RouteLog } from './RouteLog';

const FROMS: ApproachSide[] = ['north', 'south', 'west', 'east'];
const CHANGES_SHOWN = 20;
/** The counter looks at half-size pictures */
const COUNT_WIDTH = FEED_WIDTH / 2;
const COUNT_HEIGHT = FEED_HEIGHT / 2;
/** One camera is counted this often, in turn */
const COUNT_MS = 250;
const NO_READINGS: (Reading | null)[] = [null, null, null, null];
const NO_TALLY = { checks: 0, real: 0, off: 0 };

function read(twin: Twin, side: Side, nodeId: string) {
  const city = twin[side];
  const engine = city.engine;
  let waiting = 0;
  for (const id of engine.vehicleOrder) if ((engine.vehicles[id]?.speed ?? 1) < 0.5) waiting++;
  const junctions = engine.graph.intersectionIds.map((id) => ({
    id,
    cars: engine.graph.intersections[id].incomingEdgeIds.reduce((n, e) => n + engine.graph.edges[e].vehicleIds.length, 0),
  }));
  return {
    side,
    nodeId,
    onRoads: engine.vehicleOrder.length,
    waiting,
    home: city.carsHome,
    junctions,
    now: readJunction(engine, city.signals!, nodeId, side, CHANGES_SHOWN),
    changes: [...(city.routes?.changes ?? [])],
    alerts: [...(city.alerts?.list ?? [])],
    tick: engine.tickCount,
  };
}

/** Black and white: white is what differs from the empty road */
function drawMask(ctx: CanvasRenderingContext2D, small: CanvasRenderingContext2D, mask: Uint8Array) {
  const image = small.createImageData(COUNT_WIDTH, COUNT_HEIGHT);
  for (let i = 0; i < mask.length; i++) image.data.fill(mask[i] ? 255 : 0, i * 4, i * 4 + 3);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  small.putImageData(image, 0, 0);
  ctx.drawImage(small.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
}

/** In plain words; misses are never rounded away */
function accuracy({ checks, real, off }: typeof NO_TALLY) {
  if (!checks) return 'Counting accuracy at this junction: no checks yet.';
  const summary = `Over ${checks} ${checks === 1 ? 'check' : 'checks'} it was wrong by ${off}, with ${real} cars really there.`;
  if (!real) return `Counting accuracy at this junction: ${summary}`;
  return `Counting accuracy at this junction: ${Math.max(0, Math.floor(100 * (1 - off / real)))}%. ${summary}`;
}

function drawBoxes(ctx: CanvasRenderingContext2D, { detections }: CameraFrame) {
  const { width, height } = ctx.canvas;
  ctx.lineWidth = 2;
  for (const d of detections) {
    ctx.strokeStyle = d.stopped ? '#ffb81c' : '#ffffff';
    ctx.strokeRect(d.x * width, d.y * height, d.w * width, d.h * height);
  }
}

interface ControlRoomProps {
  twin: Twin;
  playing: boolean;
  onTogglePlay: () => void;
  nodeId: string;
  onSelectNode: (nodeId: string) => void;
}

/** Never mount this together with CityStage: both advance the twin */
export function ControlRoom({ twin, playing, onTogglePlay, nodeId, onSelectNode }: ControlRoomProps) {
  const [supported] = useState(() => CityScene.isSupported());
  const [side, setSide] = useState<Side>('smart');
  const [view, setView] = useState(() => read(twin, 'smart', nodeId));
  const [counted, setCounted] = useState({ readings: NO_READINGS, tally: NO_TALLY });
  const [showMask, setShowMask] = useState(false);

  const feeds = useRef<(HTMLCanvasElement | null)[]>([]);
  const thumbs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const live = useRef({ side, nodeId, showMask });
  live.current = { side, nodeId, showMask };

  useEffect(() => {
    let scene: CityScene | null = null;
    if (supported) {
      scene = new CityScene(document.createElement('canvas'), {
        reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
      scene.setTwin(twin);
      scene.setupCameras(FEED_WIDTH, FEED_HEIGHT);
    }

    const small = document.createElement('canvas');
    small.width = COUNT_WIDTH;
    small.height = COUNT_HEIGHT;
    const smallCtx = small.getContext('2d', { willReadFrequently: true })!;
    const pixels = (from: CanvasRenderingContext2D) => {
      smallCtx.drawImage(from.canvas, 0, 0, COUNT_WIDTH, COUNT_HEIGHT);
      return smallCtx.getImageData(0, 0, COUNT_WIDTH, COUNT_HEIGHT).data;
    };
    const lanes = laneGeometry(COUNT_WIDTH, COUNT_HEIGHT);
    // the empty road as each camera last saw it
    const empty: { key: string; data: Uint8ClampedArray }[] = [];
    let readings = [...NO_READINGS];
    let tally = { ...NO_TALLY };
    let tallied: number[] = [];
    let watching = '';
    let nextCount = 0;
    let lastCount = 0;

    let last = performance.now();
    let lastRead = 0;
    let shownKey = '';
    let count = 0;
    let thumb = 0;
    let frame = 0;

    const loop = (now: number) => {
      twin.advance((now - last) / 1000);
      last = now;
      const { side, nodeId, showMask } = live.current;
      if (watching !== `${side} ${nodeId}`) {
        watching = `${side} ${nodeId}`;
        readings = [...NO_READINGS];
        tally = { ...NO_TALLY };
        tallied = [];
      }

      // At most two shots a frame: one feed, and every fourth frame one thumbnail
      if (scene) {
        scene.beginCameraFrame();
        const i = count % 4;
        const feed = feeds.current[i]?.getContext('2d');
        if (feed) {
          const request = { side, nodeId, from: FROMS[i] };
          const city = twin[side].engine;
          // lamps and barriers are part of the empty road, so take it again when they change
          const key = `${watching} ${city.graph.intersections[nodeId].currentPhase} ${twin.closedRoads().join()}`;
          const due = i === nextCount && now - lastCount >= COUNT_MS;
          if ((due || showMask) && empty[i]?.key !== key) {
            scene.shoot(request, feed, { withoutCars: true });
            empty[i] = { key, data: pixels(feed) };
          }
          const shot = scene.shoot(request, feed);
          // read the clean picture, before any box is drawn on it
          const current = due || showMask ? pixels(feed) : null;
          if (due) {
            const { counted } = countCars(current!, empty[i].data, COUNT_WIDTH, COUNT_HEIGHT, lanes);
            readings[i] = { counted, real: shot.seen };
            // a paused city shows the same picture again: count it once
            if (tallied[i] !== city.tickCount) {
              tallied[i] = city.tickCount;
              tally = { checks: tally.checks + 1, real: tally.real + shot.seen, off: tally.off + Math.abs(counted - shot.seen) };
            }
            nextCount = (i + 1) % 4;
            lastCount = now;
          }
          if (showMask) drawMask(feed, smallCtx, changedPixels(current!, empty[i].data, COUNT_WIDTH, COUNT_HEIGHT));
          else drawBoxes(feed, shot);
        }
        if (i === 3) {
          const ids = twin[side].engine.graph.intersectionIds;
          const id = ids[thumb++ % ids.length];
          const small = thumbs.current[id]?.getContext('2d');
          if (small) scene.shoot({ side, nodeId: id, from: 'south' }, small);
        }
        count++;
      }

      const key = `${side} ${nodeId}`;
      if (key !== shownKey || now - lastRead > 250) {
        shownKey = key;
        lastRead = now;
        setView(read(twin, side, nodeId));
        setCounted({ readings: [...readings], tally });
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      scene?.dispose();
    };
  }, [twin, supported]);

  const title = view.side === 'timer' ? 'Timer light' : 'Smart light';
  const totals = [
    { label: 'Vehicles on the roads now', value: view.onRoads },
    { label: 'Waiting now', value: view.waiting },
    { label: 'Cars home', value: view.home },
  ];

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold">Control room</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Which city" className="flex gap-2">
            {(['timer', 'smart'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={side === s}
                onClick={() => setSide(s)}
                className={`min-h-11 rounded-xl px-4 text-base font-extrabold ${side === s ? 'bg-sign text-white' : 'bg-plate'}`}
              >
                {s === 'timer' ? 'Timer city' : 'Smart city'}
              </button>
            ))}
          </div>
          <button type="button" onClick={onTogglePlay} className="flex min-h-11 items-center gap-2 rounded-xl bg-plate px-4 text-base font-extrabold">
            {playing ? <Pause weight="fill" size={20} /> : <Play weight="fill" size={20} />}
            {playing ? 'Pause' : 'Play'}
          </button>
        </div>
      </div>

      <section aria-label="Vehicle counts" className="plate p-4">
        <h3 className="text-base font-extrabold">Vehicle counts, {view.side} city</h3>
        <dl className="mt-2 grid grid-cols-3 gap-3 text-center">
          {totals.map((t) => (
            <div key={t.label} className="flex flex-col-reverse">
              <dt className="text-sm font-extrabold">{t.label}</dt>
              <dd className="text-5xl font-extrabold tabular-nums">{t.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-4 lg:grid-cols-[2fr_3fr] lg:items-start">
        <section aria-label="All 16 junctions" className="plate p-4">
          <h3 className="text-base font-extrabold">All 16 junctions</h3>
          <p className="text-sm">The number is the vehicles on the roads leading in. Pick one to watch.</p>
          <ul className="relative z-10 mt-2 grid grid-cols-4 gap-2">
            {view.junctions.map((j) => (
              <li key={j.id}>
                <button
                  type="button"
                  aria-pressed={j.id === nodeId}
                  aria-label={`${junctionName(j.id)}: ${j.cars} vehicles`}
                  title={junctionName(j.id)}
                  onClick={() => onSelectNode(j.id)}
                  className={`block min-h-11 w-full overflow-hidden rounded-lg border-4 bg-ink text-white ${
                    j.id === nodeId ? 'border-sign' : 'border-transparent'
                  }`}
                >
                  {supported && (
                    <canvas
                      ref={(el) => {
                        thumbs.current[j.id] = el;
                      }}
                      width={160}
                      height={90}
                      aria-hidden="true"
                      className="block aspect-video w-full"
                    />
                  )}
                  <span className="block py-1 text-xl font-extrabold tabular-nums">{j.cars}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Cameras" className="plate p-4">
          <h3 className="text-base font-extrabold">{junctionName(view.nodeId)}</h3>
          <p className="text-sm font-extrabold">
            Simulated cameras. The count comes from the picture itself. The boxes and the real number come from the simulator, and the lights
            still use the simulator's own data.
          </p>
          {supported ? (
            <>
              <p className="text-sm">
                {showMask ? 'White: differs from the empty road. Black: same as the empty road.' : 'Amber box: stopped. White box: moving.'}
              </p>
              <button
                type="button"
                aria-pressed={showMask}
                onClick={() => setShowMask(!showMask)}
                className={`relative z-10 mt-2 min-h-11 rounded-xl border-2 border-sign px-4 text-sm font-extrabold ${
                  showMask ? 'bg-sign text-white' : 'text-sign'
                }`}
              >
                What the computer sees
              </button>
              <p className="mt-2 text-sm font-extrabold tabular-nums">{accuracy(counted.tally)}</p>
              <p className="text-sm">100% minus the cars missed or added by mistake, as a share of the cars really there.</p>
              <div className="relative z-10 mt-2 grid gap-2 sm:grid-cols-2">
                {FROMS.map((from, i) => {
                  const approach = view.now?.approaches.find((a) => a.from === from);
                  return (
                    <CameraFeed
                      key={from}
                      from={from}
                      road={roadOf(view.nodeId, from === 'north' || from === 'south' ? 'NS' : 'EW')}
                      lamp={approach?.lamp ?? 'red'}
                      reading={counted.readings[i]}
                      mask={showMask}
                      waiting={approach?.waiting ?? 0}
                      canvasRef={(el) => {
                        feeds.current[i] = el;
                      }}
                    />
                  );
                })}
              </div>
            </>
          ) : (
            <p className="mt-3 text-base">This browser can't draw the camera pictures (WebGL is off or missing). The reasons and the log still work.</p>
          )}
        </section>
      </div>

      <AlertList alerts={view.alerts} tick={view.tick} onSelect={onSelectNode} />

      <div className="grid gap-4 lg:grid-cols-2">
        {view.now && (
          <div className="h-[34rem]">
            <JunctionPanel title={`${title}: why`} smart={view.side === 'smart'} now={view.now} />
          </div>
        )}
        <RouteLog changes={view.changes} tick={view.tick} nodeId={view.nodeId} />
      </div>
    </div>
  );
}
