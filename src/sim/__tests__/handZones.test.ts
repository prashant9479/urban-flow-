import { describe, expect, it } from 'vitest';
import { COOLDOWN_MS, HandDetector, HOLD_MS, ZONES, type HandReading, type HandZone } from '../handZones';

const W = 64;
const H = 48;
const STEP = 66;

/** an uneven, noisy room; hands are bright patches in the middle of a zone */
function frame(hands: HandZone[] = [], light = 0, tick = 0): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) out[y * W + x] = 50 + x + ((x * 7 + y * 13 + tick * 5) % 7) + light;
  }
  for (const hand of hands) {
    const box = ZONES[hand];
    const x0 = Math.round((box.x + box.w * 0.15) * W);
    const y0 = Math.round((box.y + box.h * 0.2) * H);
    for (let y = y0; y < y0 + 18; y++) {
      for (let x = x0; x < x0 + 14; x++) out[y * W + x] = 200 + light;
    }
  }
  return out;
}

function camera() {
  const detector = new HandDetector(W, H);
  let now = 0;
  let tick = 0;
  const show = (ms: number, hands: HandZone[] = [], light: (t: number) => number = () => 0) => {
    const seen: HandReading[] = [];
    for (let t = 0; t < ms; t += STEP) {
      now += STEP;
      seen.push(detector.update(frame(hands, light(t), tick++), now));
    }
    return seen;
  };
  show(1500);
  return show;
}

const fires = (seen: HandReading[]) => seen.flatMap((r) => (r.fire ? [r.fire] : []));

describe('hand zones', () => {
  it('stays quiet on an empty noisy room', () => {
    expect(fires(camera()(5000))).toEqual([]);
  });

  it.each(['left', 'right'] as const)('fires once for a hand held on the %s', (side) => {
    expect(fires(camera()(5000, [side]))).toEqual([side]);
  });

  it('needs the full hold and shows progress on the way', () => {
    const show = camera();
    const short = show(HOLD_MS - 100, ['left']);
    expect(fires(short)).toEqual([]);
    expect(short.at(-1)!.progress).toBeGreaterThan(0.4);
    expect(fires(show(1000))).toEqual([]);
    expect(fires(show(HOLD_MS + 200, ['left']))).toEqual(['left']);
  });

  it('fires again only after the hand leaves and the cooldown passes', () => {
    const show = camera();
    expect(fires(show(700, ['left']))).toEqual(['left']);
    show(400);
    expect(fires(show(600, ['right']))).toEqual([]);
    expect(fires(show(COOLDOWN_MS, ['right']))).toEqual(['right']);
  });

  it('ignores flicker and exposure jumps', () => {
    const show = camera();
    expect(fires(show(3000, [], (t) => (Math.floor(t / STEP) % 2 ? 30 : -20)))).toEqual([]);
    expect(fires(show(2000, [], () => 70))).toEqual([]);
    expect(fires(show(2000))).toEqual([]);
  });

  it('still sees a hand after a small exposure change', () => {
    expect(fires(camera()(1500, ['right'], () => 25))).toEqual(['right']);
  });

  it('does nothing while both zones are busy, or until both are free', () => {
    const show = camera();
    expect(fires(show(2000, ['left', 'right']))).toEqual([]);
    expect(fires(show(2000, ['right']))).toEqual([]);
    show(500);
    expect(fires(show(800, ['right']))).toEqual(['right']);
  });

  it('follows slow light drift, then still works', () => {
    const show = camera();
    expect(fires(show(20_000, [], (t) => Math.round(t / 500)))).toEqual([]);
    expect(fires(show(800, ['left'], () => 40))).toEqual(['left']);
  });

  it('forgets an object left in a zone, and does not fire when it is taken away', () => {
    const show = camera();
    expect(fires(show(14_000, ['left']))).toEqual(['left']);
    expect(fires(show(3000))).toEqual([]);
    expect(fires(show(800, ['left']))).toEqual(['left']);
  });
});
