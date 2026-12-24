/** Finds a hand held in the left or right zone of a small mirrored webcam frame. Plain pixel differences. */

export type HandZone = 'left' | 'right';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fractions of the frame. The middle is left free for the player's head. */
export const ZONES: Record<HandZone, Box> = {
  left: { x: 0.03, y: 0.12, w: 0.33, h: 0.66 },
  right: { x: 0.64, y: 0.12, w: 0.33, h: 0.66 },
};

export const HOLD_MS = 500;
export const COOLDOWN_MS = 1500;
const WARMUP_MS = 1000;
/** brightness steps (0..255) a pixel must move, after removing the whole-frame shift */
const NOISE = 18;
/** share of a zone that must change for a hand to arrive, and to still count as there */
const ENTER = 0.2;
const EXIT = 0.12;
const WHOLE_FRAME = 0.6;
const GRACE_MS = 150;
const LEAVE_MS = 250;
/** something left in a zone this long is furniture, not a hand */
const STUCK_MS = 10_000;

export interface HandReading {
  zone: HandZone | null;
  /** 0..1 of the required hold */
  progress: number;
  fire: HandZone | null;
  status: 'starting' | 'ready' | 'both' | 'bright-change' | 'take-out';
}

const NAMES: HandZone[] = ['left', 'right'];

export class HandDetector {
  private bg: Float32Array | null = null;
  /** background from before something got stuck, per zone */
  private saved: Partial<Record<HandZone, Float32Array>> = {};
  private started = 0;
  private last = 0;
  private occupied: Record<HandZone, boolean> = { left: false, right: false };
  private since: Record<HandZone, number> = { left: 0, right: 0 };
  private seen: Record<HandZone, number> = { left: 0, right: 0 };
  private holding: HandZone | null = null;
  private holdStart = 0;
  private latched = false;
  private emptySince: number | null = null;
  private globalSince: number | null = null;
  private firedAt = -Infinity;

  constructor(
    private width: number,
    private height: number
  ) {}

  /** `frame` is one grey value per pixel, row by row; `now` is in milliseconds */
  update(frame: ArrayLike<number>, now: number): HandReading {
    const size = this.width * this.height;
    const dt = now - this.last;
    this.last = now;
    if (!this.bg || dt > 1000) {
      this.restart(frame, now);
      return { zone: null, progress: 0, fire: null, status: 'starting' };
    }
    const bg = this.bg;

    // a flicker or exposure change moves every pixel alike: take the middle shift out
    const diff = new Float32Array(size);
    for (let i = 0; i < size; i++) diff[i] = frame[i] - bg[i];
    const shift = diff.slice().sort()[size >> 1];
    const changed = new Uint8Array(size);
    let total = 0;
    for (let i = 0; i < size; i++) {
      if (Math.abs(diff[i] - shift) > NOISE) {
        changed[i] = 1;
        total++;
      }
    }

    if (now - this.started < WARMUP_MS) {
      this.learn(frame, changed, dt, 200, 200);
      return { zone: null, progress: 0, fire: null, status: 'starting' };
    }

    if (total > size * WHOLE_FRAME || Math.abs(shift) > 40) {
      this.holding = null;
      this.latched = true;
      this.emptySince = null;
      this.globalSince ??= now;
      // if it lasts, the scene really changed (lights switched, laptop moved)
      if (now - this.globalSince > 300) {
        this.saved = {};
        this.learn(frame, changed, dt, 300, 300);
      }
      return { zone: null, progress: 0, fire: null, status: 'bright-change' };
    }
    this.globalSince = null;

    for (const name of NAMES) {
      const saved = this.saved[name];
      // the stuck thing was taken away: go back to the old picture, so its absence is not a "hand"
      if (saved && this.share(ZONES[name], (i) => Math.abs(frame[i] - saved[i] - shift) > NOISE) < EXIT) {
        this.each(ZONES[name], (i) => (bg[i] = saved[i]));
        this.each(ZONES[name], (i) => (changed[i] = 0));
        delete this.saved[name];
      }
      const share = this.share(ZONES[name], (i) => changed[i] === 1);
      if (share >= (this.occupied[name] ? EXIT : ENTER)) {
        if (!this.occupied[name]) this.since[name] = now;
        this.occupied[name] = true;
        this.seen[name] = now;
      } else if (now - this.seen[name] > GRACE_MS) {
        this.occupied[name] = false;
      }
    }

    this.learn(frame, changed, dt, 2000, 20_000);
    for (const name of NAMES) {
      if (this.occupied[name] && now - this.since[name] > STUCK_MS) {
        this.saved[name] ??= bg.slice();
        this.each(ZONES[name], (i) => (bg[i] = frame[i]));
        this.occupied[name] = false;
      }
    }

    const { left, right } = this.occupied;
    if (left && right) {
      this.holding = null;
      this.latched = true;
      this.emptySince = null;
      return { zone: null, progress: 0, fire: null, status: 'both' };
    }
    const zone: HandZone | null = left ? 'left' : right ? 'right' : null;

    if (this.latched) {
      if (zone) this.emptySince = null;
      else this.emptySince ??= now;
      if (this.emptySince !== null && now - this.emptySince >= LEAVE_MS) this.latched = false;
      return { zone, progress: 0, fire: null, status: this.latched ? 'take-out' : 'ready' };
    }

    if (!zone || now - this.firedAt < COOLDOWN_MS) {
      this.holding = null;
      return { zone, progress: 0, fire: null, status: 'ready' };
    }
    if (this.holding !== zone) {
      this.holding = zone;
      this.holdStart = now;
    }
    const progress = Math.min(1, (now - this.holdStart) / HOLD_MS);
    let fire: HandZone | null = null;
    // the hand must be there now, not just inside the dropout grace
    if (progress >= 1 && this.seen[zone] === now) {
      fire = zone;
      this.firedAt = now;
      this.latched = true;
      this.emptySince = null;
      this.holding = null;
    }
    return { zone, progress, fire, status: 'ready' };
  }

  private restart(frame: ArrayLike<number>, now: number): void {
    this.bg = Float32Array.from(frame);
    this.saved = {};
    this.started = now;
    this.occupied = { left: false, right: false };
    this.holding = null;
    this.latched = false;
    this.globalSince = null;
  }

  /** Still pixels are learned quickly, changed ones slowly, and a zone with a hand in it not at all */
  private learn(frame: ArrayLike<number>, changed: Uint8Array, dt: number, stillMs: number, changedMs: number): void {
    const bg = this.bg!;
    const still = 1 - Math.exp(-dt / stillMs);
    const slow = 1 - Math.exp(-dt / changedMs);
    const frozen = new Uint8Array(bg.length);
    for (const name of NAMES) if (this.occupied[name]) this.each(ZONES[name], (i) => (frozen[i] = 1));
    for (let i = 0; i < bg.length; i++) {
      if (!frozen[i]) bg[i] += (frame[i] - bg[i]) * (changed[i] ? slow : still);
    }
  }

  private each(box: Box, visit: (i: number) => void): void {
    const x1 = Math.round((box.x + box.w) * this.width);
    const y1 = Math.round((box.y + box.h) * this.height);
    for (let y = Math.round(box.y * this.height); y < y1; y++) {
      for (let x = Math.round(box.x * this.width); x < x1; x++) visit(y * this.width + x);
    }
  }

  private share(box: Box, test: (i: number) => boolean): number {
    let hit = 0;
    let all = 0;
    this.each(box, (i) => {
      all++;
      if (test(i)) hit++;
    });
    return hit / all;
  }
}
