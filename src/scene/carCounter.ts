/**
 * Counts cars from pixels alone: what differs from a picture of the empty road,
 * then how many car-shaped blobs along each lane explain that difference.
 * Knows the camera calibration (LaneGeometry), never anything about the real vehicles.
 */
import type { PixelCount } from '../sim/contract';

/** Where a standard car at one place in a lane would show in the picture */
export interface LaneSlot {
  /** metres before the junction centre */
  d: number;
  /** pixel index pairs [start, end), one pair per image row the car covers */
  runs: number[];
  /** false beyond the counted stretch: such cars still explain pixels */
  counted: boolean;
}

/** One list per lane, each ordered by d */
export type LaneGeometry = LaneSlot[][];

/** Largest colour channel difference still treated as noise */
export const THRESHOLD = 30;
/** Two cars in one lane cannot be closer than this */
const MIN_GAP = 7;
/** Cost of a car-shaped pixel that did not change */
const MISS = 1;
/** A car must explain this share of its own shape, on top of what its neighbours explain */
const WORTH = 0.02;
/** ...and at least this share of its shape must have changed */
const SOLID = 0.55;

/** 1 where the two RGBA pictures differ */
export function changedPixels(current: Uint8ClampedArray, empty: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const r = Math.abs(current[p] - empty[p]);
    const g = Math.abs(current[p + 1] - empty[p + 1]);
    const b = Math.abs(current[p + 2] - empty[p + 2]);
    if (r > THRESHOLD || g > THRESHOLD || b > THRESHOLD) mask[i] = 1;
  }
  return mask;
}

export function countCars(
  current: Uint8ClampedArray,
  empty: Uint8ClampedArray,
  width: number,
  height: number,
  lanes: LaneGeometry
): PixelCount {
  const mask = changedPixels(current, empty, width, height);
  let chosen: LaneSlot[][] = lanes.map(() => []);
  // lanes overlap in the picture, so each one is fitted again knowing what the others explain;
  // the last lane is the one nearest the camera, which hides the others, so it goes first
  for (let pass = 0; pass < 2; pass++) {
    for (let i = lanes.length - 1; i >= 0; i--) {
      chosen[i] = fitLane(mask, width, height, lanes[i], chosen.filter((_, k) => k !== i).flat());
    }
  }
  let counted = 0;
  for (const lane of chosen) for (const car of lane) if (car.counted) counted++;
  return { counted, mask };
}

/** The set of cars in one lane that best explains the mask (dynamic programming, near to far) */
function fitLane(mask: Uint8Array, width: number, height: number, slots: LaneSlot[], others: LaneSlot[]): LaneSlot[] {
  // per-pixel score, kept as running totals along each row so any run sums in one step
  const taken = new Uint8Array(mask.length);
  for (const car of others) {
    for (let r = 0; r < car.runs.length; r += 2) taken.fill(1, car.runs[r], car.runs[r + 1]);
  }
  const stride = width + 1;
  const score = new Float32Array(stride * height);
  const changed = new Int32Array(stride * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const k = y * stride + x;
      score[k + 1] = score[k] + (taken[p] ? 0 : mask[p] ? 1 : -MISS);
      changed[k + 1] = changed[k] + mask[p];
    }
  }
  const at = (p: number) => p + Math.floor(p / width);
  const sum = (totals: Float32Array | Int32Array, from: number, to: number) => {
    const k = at(from);
    return totals[k + to - from] - totals[k];
  };

  const own = slots.map((slot) => {
    let gain = 0;
    let lit = 0;
    let area = 0;
    for (let r = 0; r < slot.runs.length; r += 2) {
      gain += sum(score, slot.runs[r], slot.runs[r + 1]);
      lit += sum(changed, slot.runs[r], slot.runs[r + 1]);
      area += slot.runs[r + 1] - slot.runs[r];
    }
    return { gain, area, solid: area > 0 && lit >= SOLID * area };
  });

  /** score of the part of slot j already covered by slot i */
  const shared = (i: number, j: number) => {
    const a = slots[i].runs;
    const b = slots[j].runs;
    let total = 0;
    let area = 0;
    for (let x = 0, y = 0; x < a.length && y < b.length; ) {
      const from = Math.max(a[x], b[y]);
      const to = Math.min(a[x + 1], b[y + 1]);
      if (from < to) {
        total += sum(score, from, to);
        area += to - from;
      }
      if (a[x + 1] < b[y + 1]) x += 2;
      else y += 2;
    }
    return { total, area };
  };

  const best = new Float32Array(slots.length).fill(-Infinity);
  const before = new Int32Array(slots.length).fill(-1);
  let end = -1;
  for (let j = 0; j < slots.length; j++) {
    if (!own[j].solid) continue;
    const alone = own[j].gain - WORTH * own[j].area;
    if (alone > 0) best[j] = alone;
    for (let i = 0; i < j; i++) {
      if (best[i] === -Infinity || slots[j].d - slots[i].d < MIN_GAP) continue;
      const overlap = shared(i, j);
      const extra = own[j].gain - overlap.total - WORTH * own[j].area;
      if (extra > 0 && best[i] + extra > best[j]) {
        best[j] = best[i] + extra;
        before[j] = i;
      }
    }
    if (best[j] > -Infinity && (end < 0 || best[j] > best[end])) end = j;
  }

  const cars: LaneSlot[] = [];
  for (let j = end; j >= 0; j = before[j]) cars.push(slots[j]);
  return cars;
}
