/** Pure maths for the junction cameras: where each one sits, and where a car lands in its image. */
import * as THREE from 'three';
import type { Direction } from '../engine/types';
import type { ApproachSide, Detection } from '../sim/contract';
import { LANES, ROAD_W } from './cityModel';
import type { Pose } from './carPath';
import type { LaneGeometry, LaneSlot } from './carCounter';

export const CAMERA_FOV = 50;
export const CAMERA_NEAR = 2;
export const CAMERA_FAR = 900;
export const CAMERA_HEIGHT = 26;
/** Camera offset from the junction, both along the approach heading and towards its lanes */
export const CAMERA_OFFSET = 14;
/** Stop line, metres before the junction centre */
const STOP_LINE = ROAD_W / 2 + 1.4;
/** How far behind the stop line cars are still counted */
const RANGE = 90;
/** The counted stretch, metres before the junction centre; nearer than this is the junction itself */
const COUNT_NEAR = STOP_LINE + 2;
const COUNT_FAR = STOP_LINE + RANGE;

/** Travel direction of the edge that brings cars from each side */
export const APPROACH_DIRECTION: Record<ApproachSide, Direction> = { north: 'S', south: 'N', west: 'E', east: 'W' };

/** Point the camera at the approach whose cars travel along `heading` (scene x,z) towards (x,z) */
export function aimApproach(camera: THREE.PerspectiveCamera, x: number, z: number, heading: [number, number]): void {
  const [dx, dz] = heading;
  const nx = -dz;
  const nz = dx;
  camera.up.set(0, 1, 0);
  camera.position.set(x + (dx + nx) * CAMERA_OFFSET, CAMERA_HEIGHT, z + (dz + nz) * CAMERA_OFFSET);
  camera.lookAt(x - 45 * dx + 7 * nx, 0, z - 45 * dz + 7 * nz);
  camera.updateMatrixWorld();
}

/** True if a car drawn at `pose` is on the counted stretch of the approach to the junction at (x,z) */
export function inRange(pose: Pose, x: number, z: number, heading: [number, number]): boolean {
  const [dx, dz] = heading;
  const before = (x - pose.x) * dx + (z - pose.z) * dz;
  const across = (pose.x - x) * -dz + (pose.z - z) * dx;
  // pose.a is the direction of travel: a crossing car is not on this approach
  const along = Math.cos(pose.a) * dx + Math.sin(pose.a) * dz;
  return before >= COUNT_NEAR && before <= COUNT_FAR && across > 0 && across < ROAD_W / 2 && along > 0.7;
}

/** Local boxes matching the drawn models: long axis +x */
const BOXES = {
  car: { x0: -5.1, x1: 5.1, y0: 0.3, y1: 5.8, half: 3, scale: 1 },
  ambulance: { x0: -5.9, x1: 6.5, y0: 0, y1: 6.4, half: 3.05, scale: 1.2 },
};

const V = new THREE.Vector3();

/** The car's box in the camera image (0..1, top-left origin), clipped; null if out of frame */
export function projectCar(
  camera: THREE.PerspectiveCamera,
  pose: Pose,
  fade: number,
  kind: Detection['kind']
): Pick<Detection, 'x' | 'y' | 'w' | 'h'> | null {
  const box = BOXES[kind];
  const s = box.scale * fade;
  const cos = Math.cos(pose.a);
  const sin = Math.sin(pose.a);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (let i = 0; i < 8; i++) {
    const lx = (i & 1 ? box.x1 : box.x0) * s;
    const ly = (i & 2 ? box.y1 : box.y0) * s;
    const lz = (i & 4 ? box.half : -box.half) * s;
    V.set(pose.x + lx * cos - lz * sin, 0.25 + ly, pose.z + lx * sin + lz * cos).applyMatrix4(camera.matrixWorldInverse);
    // watched cars are always in front of the camera, so anything crossing the near plane is dropped
    if (V.z > -camera.near) return null;
    V.applyMatrix4(camera.projectionMatrix);
    const u = (V.x + 1) / 2;
    const v = (1 - V.y) / 2;
    left = Math.min(left, u);
    right = Math.max(right, u);
    top = Math.min(top, v);
    bottom = Math.max(bottom, v);
  }
  left = Math.max(0, left);
  top = Math.max(0, top);
  const w = Math.min(1, right) - left;
  const h = Math.min(1, bottom) - top;
  return w > 0.004 && h > 0.004 ? { x: left, y: top, w, h } : null;
}

/** Rough shape of any car (body, then cabin): what the counter expects to see, not any car on the road */
const SHAPE = [
  { x0: -5.1, x1: 5.1, y0: 0.3, y1: 3.4, half: 3 },
  { x0: -3.1, x1: 2.3, y0: 3.4, y1: 5.6, half: 2.4 },
];

/** Convex outline of points (monotone chain) */
function hull(points: [number, number][]): [number, number][] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(points), ...half([...points].reverse())];
}

/**
 * Camera calibration for the counter: where a standard car would show at each metre of each lane.
 * Every camera sits the same way on its approach, so one answer serves them all.
 */
export function laneGeometry(width: number, height: number): LaneGeometry {
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, width / height, CAMERA_NEAR, CAMERA_FAR);
  // any junction and heading will do: here the junction is at 0,0 and cars travel along +z
  aimApproach(camera, 0, 0, [0, 1]);

  return LANES.map((lane) => {
    const slots: LaneSlot[] = [];
    for (let d = Math.floor(COUNT_NEAR) - 8; d <= COUNT_FAR + 25; d++) {
      const outlines = SHAPE.map((box) => {
        const points: [number, number][] = [];
        for (let i = 0; i < 8; i++) {
          V.set(-lane + (i & 4 ? box.half : -box.half), 0.25 + (i & 2 ? box.y1 : box.y0), -d + (i & 1 ? box.x1 : box.x0));
          V.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
          points.push([((V.x + 1) / 2) * width, ((1 - V.y) / 2) * height]);
        }
        return hull(points);
      });

      const runs: number[] = [];
      for (let y = 0; y < height; y++) {
        const spans: [number, number][] = [];
        for (const outline of outlines) {
          let from = Infinity;
          let to = -Infinity;
          for (let i = 0; i < outline.length; i++) {
            const [ax, ay] = outline[i];
            const [bx, by] = outline[(i + 1) % outline.length];
            if (ay <= y + 0.5 === by <= y + 0.5) continue;
            const x = ax + ((bx - ax) * (y + 0.5 - ay)) / (by - ay);
            from = Math.min(from, x);
            to = Math.max(to, x);
          }
          const first = Math.max(0, Math.round(from));
          const last = Math.min(width, Math.round(to));
          if (first < last) spans.push([first, last]);
        }
        spans.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < spans.length; i++) {
          const start = y * width + spans[i][0];
          const end = y * width + spans[i][1];
          if (i > 0 && start <= runs[runs.length - 1]) runs[runs.length - 1] = Math.max(runs[runs.length - 1], end);
          else runs.push(start, end);
        }
      }
      if (runs.length) slots.push({ d, runs, counted: d >= COUNT_NEAR && d <= COUNT_FAR });
    }
    return slots;
  });
}
