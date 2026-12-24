/**
 * Cars waiting over the 3-minute test. Lines are SVG stretched to the box; all text
 * is HTML positioned by percentage so it stays readable on a phone.
 */
import { APPROACH_COUNT } from '../../engine/realWorldStats';
import type { TimelinePoint } from '../../engine/types';

interface Point {
  time: number;
  cars: number;
}

const DURATION = 180;

const toCars = (timeline: TimelinePoint[]): Point[] =>
  timeline.map((p) => ({ time: p.time, cars: Math.round(p.avgQueue * APPROACH_COUNT) }));

/** Up to three of the tallest timer peaks, at least 30 s apart */
function findSpikes(points: Point[]): Point[] {
  const peaks = points.filter(
    (p, i) =>
      i > 0 &&
      i < points.length - 1 &&
      p.cars >= points[i - 1].cars &&
      p.cars > points[i + 1].cars
  );
  const tallest = Math.max(0, ...points.map((p) => p.cars));
  const picked: Point[] = [];
  for (const p of [...peaks].sort((a, b) => b.cars - a.cars)) {
    if (picked.length === 3 || p.cars < tallest * 0.5) break;
    if (picked.every((q) => Math.abs(q.time - p.time) >= 30)) picked.push(p);
  }
  return picked;
}

export function WaitingChart({ timer, smart }: { timer: TimelinePoint[]; smart: TimelinePoint[] }) {
  const timerPoints = toCars(timer);
  const smartPoints = toCars(smart);
  const peakTimer = Math.max(0, ...timerPoints.map((p) => p.cars));
  const peakSmart = Math.max(0, ...smartPoints.map((p) => p.cars));
  const top = Math.max(10, Math.ceil((Math.max(peakTimer, peakSmart) * 1.2) / 10) * 10);

  const x = (time: number) => (Math.min(time, DURATION) / DURATION) * 100;
  const y = (cars: number) => 100 - (cars / top) * 100;
  const path = (points: Point[]) =>
    points.map((p, i) => `${i ? 'L' : 'M'} ${x(p.time)} ${y(p.cars)}`).join(' ');

  return (
    <figure>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="flex items-center gap-2">
          <span className="w-6 border-t-4 border-dashed border-ink-soft" />
          Timer lights
        </span>
        <span className="flex items-center gap-2">
          <span className="w-6 border-t-4 border-sign" />
          Smart lights
        </span>
      </div>

      <div className="mt-6 grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-2">
        <div className="relative h-56 text-sm tabular-nums text-ink-soft" aria-hidden="true">
          {[top, top / 2, 0].map((v) => (
            <span key={v} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(v)}%` }}>
              {v}
            </span>
          ))}
        </div>
        <div className="relative h-56">
          <svg
            className="absolute inset-0 h-full w-full overflow-visible"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`Cars waiting over 3 minutes. Timer lights peak at ${peakTimer}, smart lights at ${peakSmart}.`}
          >
            {[0, 50, 100].map((v) => (
              <line key={v} x1="0" x2="100" y1={v} y2={v} stroke="var(--color-line)" vectorEffect="non-scaling-stroke" />
            ))}
            <path d={path(timerPoints)} fill="none" stroke="var(--color-ink-soft)" strokeWidth="2.5" strokeDasharray="7 5" vectorEffect="non-scaling-stroke" />
            <path d={path(smartPoints)} fill="none" stroke="var(--color-sign)" strokeWidth="3.5" vectorEffect="non-scaling-stroke" />
          </svg>
          {findSpikes(timerPoints).map((p) => (
            <span
              key={p.time}
              className="absolute -translate-x-1/2 -translate-y-full whitespace-nowrap pb-1 text-sm font-extrabold"
              style={{ left: `${Math.min(92, Math.max(8, x(p.time)))}%`, top: `${y(p.cars)}%` }}
            >
              {p.cars} waiting
            </span>
          ))}
        </div>
        <span />
        <div className="flex justify-between pt-1 text-sm text-ink-soft" aria-hidden="true">
          <span>Start</span>
          <span>1 min</span>
          <span>2 min</span>
          <span>3 min</span>
        </div>
      </div>
    </figure>
  );
}
