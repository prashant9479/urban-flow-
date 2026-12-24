/** Builds the static toy city (roads, buildings, trees) as one vertex-coloured geometry. */
import * as THREE from 'three';

export const ROAD_W = 32;
/** Two drawn lanes each way, as offsets from the road centre */
export const LANES = [3.9, 10.6] as const;
/** Half-size of the square city slab, in metres */
export const CITY_HALF = 330;
/** Engine coordinate of the city centre (scene = engine - CENTRE) */
export const CENTRE = 360;
export const GRID_LINES = [-240, -80, 80, 240];

const C = {
  ground: '#b4b6ab',
  walk: '#d9d6cd',
  road: '#404246',
  mark: '#d9dad8',
  faint: '#8d9094',
  median: '#c9c6bb',
  grass: '#8c9c6c',
  trees: ['#46603f', '#56734a', '#6a8552', '#3d5538'],
  water: '#5f8ea0',
  lot: '#797d84',
  stripe: '#dcdedf',
  parked: ['#e9eaec', '#3d434b', '#9aa0a8', '#b9bdc2'],
  glass: '#2b2b2e',
  wall: '#d8d4ca',
  trim: '#e9e8e3',
  roofGrey: '#96989a',
  roofWhite: '#e4e3dc',
  roofBrick: '#8f6a66',
  homeRoofs: ['#8f6a66', '#6f7884', '#a58b74', '#7c6f66'],
  units: ['#e6e8e8', '#c3c7ca', '#70757a'],
  gravel: '#a9a497',
  metal: '#5d636a',
};

type V3 = [number, number, number];

/** Tiny merged-geometry builder: everything ends up in a single draw call */
export class Geo {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private col = new THREE.Color();

  private push(v: V3, n: V3) {
    this.p.push(v[0], v[1], v[2]);
    this.n.push(n[0], n[1], n[2]);
    this.c.push(this.col.r, this.col.g, this.col.b);
  }

  quad(a: V3, b: V3, c: V3, d: V3, n: V3, hex: string) {
    this.col.set(hex);
    for (const v of [a, b, c, a, c, d]) this.push(v, n);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, hex: string, top: string = hex) {
    const X0 = x - w / 2, X1 = x + w / 2, Y0 = y, Y1 = y + h, Z0 = z - d / 2, Z1 = z + d / 2;
    this.quad([X0, Y1, Z1], [X1, Y1, Z1], [X1, Y1, Z0], [X0, Y1, Z0], [0, 1, 0], top);
    this.quad([X0, Y0, Z1], [X1, Y0, Z1], [X1, Y1, Z1], [X0, Y1, Z1], [0, 0, 1], hex);
    this.quad([X1, Y0, Z0], [X0, Y0, Z0], [X0, Y1, Z0], [X1, Y1, Z0], [0, 0, -1], hex);
    this.quad([X1, Y0, Z1], [X1, Y0, Z0], [X1, Y1, Z0], [X1, Y1, Z1], [1, 0, 0], hex);
    this.quad([X0, Y0, Z0], [X0, Y0, Z1], [X0, Y1, Z1], [X0, Y1, Z0], [-1, 0, 0], hex);
  }

  flat(x: number, y: number, z: number, w: number, d: number, hex: string) {
    this.quad(
      [x - w / 2, y, z + d / 2],
      [x + w / 2, y, z + d / 2],
      [x + w / 2, y, z - d / 2],
      [x - w / 2, y, z - d / 2],
      [0, 1, 0],
      hex
    );
  }

  /** Flat rounded rectangle; returns its outline for extrusion */
  rflat(x: number, y: number, z: number, w: number, d: number, r: number, hex: string) {
    const s = new THREE.Shape();
    const X = -w / 2, Y = -d / 2;
    s.moveTo(X + r, Y);
    s.lineTo(X + w - r, Y);
    s.absarc(X + w - r, Y + r, r, -Math.PI / 2, 0, false);
    s.lineTo(X + w, Y + d - r);
    s.absarc(X + w - r, Y + d - r, r, 0, Math.PI / 2, false);
    s.lineTo(X + r, Y + d);
    s.absarc(X + r, Y + d - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(X, Y + r);
    s.absarc(X + r, Y + r, r, Math.PI, Math.PI * 1.5, false);
    const pts = s.getPoints(5);
    this.col.set(hex);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      this.push([x, y, z], [0, 1, 0]);
      this.push([x + a.x, y, z - a.y], [0, 1, 0]);
      this.push([x + b.x, y, z - b.y], [0, 1, 0]);
    }
    return pts;
  }

  slab(x: number, y: number, z: number, w: number, h: number, d: number, r: number, hex: string, top: string = hex) {
    const pts = this.rflat(x, y + h, z, w, d, r, top);
    this.col.set(hex);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const nx = b.y - a.y, nz = b.x - a.x, l = Math.hypot(nx, nz) || 1;
      const n: V3 = [nx / l, 0, nz / l];
      const A0: V3 = [x + a.x, y, z - a.y];
      const B0: V3 = [x + b.x, y, z - b.y];
      const B1: V3 = [x + b.x, y + h, z - b.y];
      const A1: V3 = [x + a.x, y + h, z - a.y];
      for (const v of [A0, B0, B1, A0, B1, A1]) this.push(v, n);
    }
  }

  gable(x: number, y: number, z: number, w: number, h: number, d: number, hex: string) {
    const X0 = x - w / 2, X1 = x + w / 2, Z0 = z - d / 2, Z1 = z + d / 2, Y1 = y + h;
    const nl = Math.hypot(h, d / 2);
    this.quad([X0, y, Z1], [X1, y, Z1], [X1, Y1, z], [X0, Y1, z], [0, d / 2 / nl, h / nl], hex);
    this.quad([X1, y, Z0], [X0, y, Z0], [X0, Y1, z], [X1, Y1, z], [0, d / 2 / nl, -h / nl], hex);
    this.quad([X1, y, Z1], [X1, y, Z0], [X1, Y1, z], [X1, Y1, z], [1, 0, 0], hex);
    this.quad([X0, y, Z0], [X0, y, Z1], [X0, Y1, z], [X0, Y1, z], [-1, 0, 0], hex);
  }

  ball(x: number, y: number, z: number, r: number, hex: string) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const q = g.attributes.position, m = g.attributes.normal;
    this.col.set(hex);
    for (let i = 0; i < q.count; i++) {
      this.push([x + q.getX(i), y + q.getY(i) * 1.05, z + q.getZ(i)], [m.getX(i), m.getY(i), m.getZ(i)]);
    }
    g.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}

function seeded(seed: number) {
  let s = seed;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An aerial-photo style city, built in code. Deterministic, so both sides look identical. */
export function buildCityGeometry(): THREE.BufferGeometry {
  const R = seeded(21);
  const G = new Geo();
  const E = CITY_HALF;
  const RW = ROAD_W;
  const H = RW / 2;
  const FAR = 1300; // the ground runs past the edge of any screen
  const pick = <T,>(a: T[]): T => a[Math.floor(R() * a.length)];
  const between = (a: number, b: number) => a + R() * (b - a);

  G.flat(0, 0, 0, FAR * 2, FAR * 2, C.ground);

  /* ----- roads and markings ----- */
  for (const n of GRID_LINES) {
    G.flat(0, 0.10, n, FAR * 2, RW + 9, C.walk);
    G.flat(n, 0.11, 0, RW + 9, FAR * 2, C.walk);
  }
  for (const n of GRID_LINES) {
    G.flat(0, 0.14, n, FAR * 2, RW, C.road);
    G.flat(n, 0.16, 0, RW, FAR * 2, C.road);
  }

  // Marking on one road: `along` runs down the road, `across` is the offset from its centre
  const paint = (n: number, horiz: boolean, along: number, across: number, len: number, wid: number, hex: string) =>
    horiz ? G.flat(along, 0.24, n + across, len, wid, hex) : G.flat(n + across, 0.24, along, wid, len, hex);

  const gaps = [-FAR, ...GRID_LINES, FAR];
  for (const n of GRID_LINES) {
    for (const horiz of [true, false]) {
      for (let k = 0; k + 1 < gaps.length; k++) {
        const from = k === 0 ? -E - 60 : gaps[k] + H + 2;
        const to = k + 2 === gaps.length ? E + 60 : gaps[k + 1] - H - 2;
        const mid = (from + to) / 2;
        const len = to - from;
        paint(n, horiz, mid, 0, len, 1.3, C.median);
        for (const side of [-1, 1]) {
          paint(n, horiz, mid, side * (H - 1), len, 0.5, C.mark);
          for (let s = from + 4; s < to - 4; s += 9) paint(n, horiz, s, side * 7.1, 4, 0.5, C.mark);
        }
      }
    }
  }
  // junction box, crossing lines and lane arrows
  for (const x of GRID_LINES) {
    for (const z of GRID_LINES) {
      G.flat(x, 0.2, z, RW, RW, C.road);
      for (const s of [-1, 1]) {
        G.flat(x, 0.25, z + s * (H - 4), RW - 2, 0.35, C.faint);
        G.flat(x + s * (H - 4), 0.25, z, 0.35, RW - 2, C.faint);
      }
      // [towards x, towards z] of traffic arriving at the junction
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (const lane of LANES) {
          const at = (back: number, across: number): V3 => [x - dx * back - dz * across, 0.27, z - dz * back + dx * across];
          const a = at(H + 24, lane - 0.3), b = at(H + 24, lane + 0.3), c = at(H + 17, lane + 0.3), d = at(H + 17, lane - 0.3);
          G.quad(a, b, c, d, [0, 1, 0], C.faint);
          G.quad(at(H + 17, lane - 1.4), at(H + 17, lane + 1.4), at(H + 13.5, lane), at(H + 13.5, lane), [0, 1, 0], C.faint);
        }
      }
    }
  }

  /* ----- things that fill the blocks ----- */
  const tree = (x: number, z: number, r: number) => {
    const col = pick(C.trees);
    G.ball(x, r * 0.9, z, r, col);
    G.ball(x + r * 0.5, r * 1.4, z - r * 0.3, r * 0.6, pick(C.trees));
  };
  const grove = (cx: number, cz: number, w: number, d: number, n: number) => {
    G.flat(cx, 0.5, cz, w, d, C.grass);
    for (let i = 0; i < n; i++) tree(cx + (R() - 0.5) * (w - 6), cz + (R() - 0.5) * (d - 6), between(2.8, 5.6));
  };
  const parkedCar = (x: number, z: number, upright: boolean) => {
    const w = upright ? 4 : 8, d = upright ? 8 : 4;
    G.box(x, 0.4, z, w, 2.2, d, pick(C.parked));
    G.box(x, 2.6, z, w * (upright ? 0.85 : 0.5), 0.7, d * (upright ? 0.5 : 0.85), C.glass);
  };
  const parking = (cx: number, cz: number, w: number, d: number) => {
    G.flat(cx, 0.55, cz, w, d, C.lot);
    const rows = Math.max(1, Math.floor(d / 17));
    for (let j = 0; j < rows; j++) {
      const z = cz - d / 2 + ((j + 0.5) * d) / rows;
      for (let x = cx - w / 2 + 2; x <= cx + w / 2 - 2; x += 5.6) {
        G.flat(x, 0.62, z, 0.4, 10, C.stripe);
        if (R() < 0.35 && x + 5 < cx + w / 2) parkedCar(x + 2.8, z, true);
      }
    }
  };
  const flatRoof = (x: number, z: number, w: number, d: number, col: string, h = 12) => {
    G.box(x, 0.5, z, w, h, d, C.wall, col);
    // parapet
    for (const s of [-1, 1]) {
      G.box(x, h + 0.5, z + (s * (d - 1)) / 2, w, 0.9, 1, C.trim);
      G.box(x + (s * (w - 1)) / 2, h + 0.5, z, 1, 0.9, d, C.trim);
    }
    const units = Math.floor((w * d) / 260);
    for (let i = 0; i < units; i++) {
      const uw = between(2, 6), ud = between(2, 4);
      G.box(x + (R() - 0.5) * (w - 10), h + 0.5, z + (R() - 0.5) * (d - 10), uw, between(1.2, 2.6), ud, pick(C.units));
    }
  };
  const hipRoof = (x: number, z: number, w: number, d: number, col: string) => {
    G.box(x, 0.5, z, w, 8, d, C.wall);
    G.gable(x, 8.5, z, w + 2, d * 0.35, d + 2, col);
  };

  type Block = (cx: number, cz: number, w: number, d: number) => void;
  const blocks: Record<string, Block> = {
    depot(cx, cz, w, d) {
      parking(cx, cz, w, d);
      flatRoof(cx - w * 0.06, cz - d * 0.1, w * 0.72, d * 0.42, C.roofGrey);
      grove(cx + w * 0.42, cz - d * 0.1, w * 0.14, d * 0.7, 14);
      grove(cx, cz + d * 0.43, w, d * 0.13, 16);
    },
    brick(cx, cz, w, d) {
      grove(cx, cz, w, d, 34);
      parking(cx - w * 0.05, cz + d * 0.3, w * 0.8, d * 0.32);
      hipRoof(cx - w * 0.14, cz - d * 0.18, w * 0.46, d * 0.34, C.roofBrick);
      hipRoof(cx + w * 0.24, cz - d * 0.12, w * 0.28, d * 0.22, C.roofBrick);
    },
    plaza(cx, cz, w, d) {
      parking(cx, cz, w, d);
      flatRoof(cx + w * 0.06, cz + d * 0.04, w * 0.54, d * 0.6, C.roofWhite, 10);
      flatRoof(cx - w * 0.14, cz + d * 0.36, w * 0.28, d * 0.2, C.roofWhite, 8);
      grove(cx - w * 0.42, cz, w * 0.14, d * 0.9, 16);
    },
    park(cx, cz, w, d) {
      grove(cx, cz, w, d, 70);
      G.flat(cx - w * 0.08, 0.7, cz, 4, d * 0.92, C.walk);
      G.flat(cx, 0.72, cz + d * 0.12, w * 0.92, 4, C.walk);
      G.rflat(cx + w * 0.2, 0.75, cz - d * 0.18, w * 0.34, d * 0.3, 16, C.water);
    },
    homes(cx, cz, w, d) {
      grove(cx, cz, w, d, 22);
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const x = cx + (i - 1) * w * 0.32, z = cz + (j - 1) * d * 0.32;
          G.flat(x, 0.6, z + 12, 7, 9, C.lot);
          hipRoof(x, z - 1, between(19, 25), between(14, 17), pick(C.homeRoofs));
        }
      }
    },
    power(cx, cz, w, d) {
      G.flat(cx, 0.5, cz, w * 0.94, d * 0.8, C.gravel);
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 4; j++) {
          const x = cx - w * 0.36 + i * w * 0.18, z = cz - d * 0.28 + j * d * 0.18;
          G.box(x, 0.5, z, 1.2, 9, 1.2, C.metal);
          G.box(x, 9.5, z, w * 0.16, 0.6, 0.8, C.metal);
          G.box(x, 9.5, z, 0.8, 0.6, d * 0.16, C.metal);
          if ((i + j) % 2) G.box(x + 5, 0.5, z + 5, 5, 5, 5, C.roofGrey);
        }
      }
      grove(cx, cz + d * 0.45, w, d * 0.1, 12);
    },
    hospital(cx, cz, w, d) {
      parking(cx, cz, w, d);
      flatRoof(cx, cz - d * 0.08, w * 0.74, d * 0.54, C.roofWhite, 18);
      G.flat(cx, 22, cz - d * 0.08, 30, 30, '#1f6fc0');
      G.flat(cx - 6, 22.2, cz - d * 0.08, 3.4, 18, '#ffffff');
      G.flat(cx + 6, 22.2, cz - d * 0.08, 3.4, 18, '#ffffff');
      G.flat(cx, 22.2, cz - d * 0.08, 9, 3.4, '#ffffff');
    },
  };

  const B = 160 - RW - 9;
  const plan = [
    ['depot', 'brick', 'power'],
    ['homes', 'plaza', 'park'],
    ['brick', 'depot', 'plaza'],
  ];
  [-160, 0, 160].forEach((z, j) => [-160, 0, 160].forEach((x, i) => blocks[plan[j][i]](x, z, B, B)));

  // the ring outside the outer roads
  const inner = 240 + H + 4.5;
  const outer = ['homes', 'plaza', 'park', 'depot', 'brick', 'homes', 'park', 'plaza'];
  let next = 0;
  const centres = [-320 - 160, -320, -160, 0, 160, 320, 320 + 160];
  for (const x of centres) {
    for (const z of centres) {
      if (Math.abs(x) <= 160 && Math.abs(z) <= 160) continue;
      const fit = (c: number) => {
        if (Math.abs(c) <= 160) return { c, s: B };
        if (Math.abs(c) === 320) return { c: Math.sign(c) * (inner + 62), s: 124 };
        return { c: Math.sign(c) * (inner + 200), s: 140 };
      };
      const fx = fit(x), fz = fit(z);
      const kind = x === 320 && z === 320 ? 'hospital' : outer[next++ % outer.length];
      // far blocks are mostly off screen, so they stay cheap
      if (Math.abs(x) > 320 || Math.abs(z) > 320) grove(fx.c, fz.c, fx.s, fz.s, 14);
      else blocks[kind](fx.c, fz.c, fx.s, fz.s);
    }
  }

  return G.build();
}

/* ---------- small moving / temporary models (long axis = +x) ---------- */

export function buildCarBody(): THREE.BufferGeometry {
  const g = new Geo();
  g.box(0, 0.9, 0, 9.4, 2.5, 5.2, '#ffffff');
  g.box(-0.4, 4.9, 0, 4.0, 0.35, 4.4, '#ffffff');
  return g.build();
}

export function buildCarDetail(): THREE.BufferGeometry {
  const g = new Geo();
  g.box(-0.4, 3.4, 0, 5.4, 1.5, 4.6, '#2b2b2e');
  g.box(0, 0.3, 0, 10.2, 0.5, 6, '#1d2830');
  g.box(-0.4, 5.25, 0, 1.2, 0.5, 2.4, '#1d2830');
  g.box(4.72, 1.9, 1.7, 0.12, 0.7, 1.0, '#fffbe0');
  g.box(4.72, 1.9, -1.7, 0.12, 0.7, 1.0, '#fffbe0');
  return g.build();
}

export function buildAmbulance(): THREE.BufferGeometry {
  const g = new Geo();
  g.box(-1.6, 1.1, 0, 8.6, 5.2, 6, '#ffffff');
  g.box(4.6, 1.1, 0, 3.8, 3.8, 5.8, '#ffffff');
  g.box(5.2, 4.9, 0, 2.4, 0.3, 5, '#24394a');
  g.box(-1.6, 2.6, 0, 8.7, 0.5, 6.1, '#f2392f');
  g.flat(-2.6, 6.36, 0, 1.3, 4, '#f2392f');
  g.flat(-2.6, 6.37, 0, 4, 1.3, '#f2392f');
  for (const x of [-4, 4]) for (const z of [-2.7, 2.7]) g.box(x, 0, z, 2.3, 2.1, 1, '#1d2830');
  return g.build();
}

/** Junction camera and its pole. The origin is on the ground under the lens; the pole stands just behind it */
export function buildCameraPole(height: number): THREE.BufferGeometry {
  const g = new Geo();
  g.box(1.5, 0, 1.5, 0.8, height, 0.8, '#5d636a');
  g.box(0.75, height - 0.3, 0.75, 1.5, 0.4, 1.5, '#5d636a');
  // small enough to sit inside the camera's near plane, so it never blocks its own shot
  g.box(0, height - 0.8, 0, 2, 1.6, 1.6, '#e9e8e3');
  return g.build();
}

/** Red and white barrier spanning the whole road */
export function buildBarrier(): THREE.BufferGeometry {
  const g = new Geo();
  for (let i = 0; i < 8; i++) g.box(0, 2.6, -14 + i * 4, 2.2, 3.2, 4, i % 2 ? '#ffffff' : '#f2392f');
  for (const z of [-13, 13]) g.box(0, 0, z, 1.6, 2.6, 1.6, '#24394a');
  return g.build();
}
