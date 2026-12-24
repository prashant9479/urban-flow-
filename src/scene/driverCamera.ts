/** The view from one car: a camera just above and behind the driver, and a traffic light ahead. */
import * as THREE from 'three';
import type { UrbanFlowEngine } from '../engine/simulation';
import type { Vehicle } from '../engine/types';
import { HEADING, type Pose } from './carPath';
import { CENTRE, Geo, ROAD_W } from './cityModel';

/** metres behind the middle of the car, and above the road (clear of an ambulance roof) */
const BACK = 7;
const HEIGHT = 9;
const AHEAD = 30;
const LOOK_HEIGHT = 2.5;
const EASE_SECONDS = 0.18;
/** further than this in one frame means another car or a restart, so do not glide */
const JUMP = 40;

export interface DriverState {
  x: number;
  z: number;
  a: number;
}

export const createDriverCamera = () => new THREE.PerspectiveCamera(62, 16 / 9, 1, 1400);

/**
 * Aims `camera` from the car at `pose`. The camera stays with the car; only the turning
 * of the view is eased. Pass the returned state back in on the next frame.
 */
export function aimDriver(
  camera: THREE.PerspectiveCamera,
  pose: Pose,
  previous: DriverState | null,
  dt: number,
  reducedMotion: boolean
): DriverState {
  let a = pose.a;
  if (previous && !reducedMotion && Math.hypot(pose.x - previous.x, pose.z - previous.z) < JUMP) {
    const turn = Math.atan2(Math.sin(pose.a - previous.a), Math.cos(pose.a - previous.a));
    a = previous.a + turn * (1 - Math.exp(-Math.max(0, dt) / EASE_SECONDS));
  }
  const dx = Math.cos(a);
  const dz = Math.sin(a);
  camera.up.set(0, 1, 0);
  camera.position.set(pose.x - dx * BACK, HEIGHT, pose.z - dz * BACK);
  camera.lookAt(pose.x + dx * AHEAD, LOOK_HEIGHT, pose.z + dz * AHEAD);
  camera.updateMatrixWorld();
  return { x: pose.x, z: pose.z, a };
}

/**
 * One traffic light on an arm over the road, moved to whatever junction the car is heading for.
 * The city was built to be seen from above, where the painted stop bar is enough; at road level it is not.
 */
export function createSignalPost() {
  const frame = new Geo();
  // built for a car heading +x: the post stands on the right (+z), the head hangs over the lanes
  frame.box(0, 0, 17.5, 0.9, 16, 0.9, '#5d636a');
  frame.box(0, 15.4, 12, 0.7, 0.6, 11.5, '#5d636a');
  frame.box(0, 10, 7, 1.6, 6.2, 2.4, '#1d2830');
  const frameGeo = frame.build();
  const frameMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const lampGeo = new THREE.SphereGeometry(0.8, 12, 8);
  const lamps = (
    [
      ['red', '#ff3b30', 14.9],
      ['yellow', '#ffc52e', 13.1],
      ['green', '#17e08a', 11.3],
    ] as const
  ).map(([name, on, y]) => {
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(lampGeo, material);
    mesh.position.set(-0.7, y, 7);
    return { name, on: new THREE.Color(on), mesh, material };
  });
  const object = new THREE.Group();
  object.add(new THREE.Mesh(frameGeo, frameMat), ...lamps.map((l) => l.mesh));

  return {
    object,
    show(engine: UrbanFlowEngine, v: Vehicle): void {
      const edge = engine.graph.edges[v.routeEdgeIds[v.currentEdgeIndex]];
      const node = engine.graph.intersections[edge.toNodeId];
      object.visible = !!node;
      if (!node) return;
      const [dx, dz] = HEADING[edge.direction];
      // on the far side of the junction, so the lamps stay in view from the stop line
      const back = -(ROAD_W / 2 + 1.4);
      object.position.set(node.x - CENTRE - dx * back, 0, node.y - CENTRE - dz * back);
      object.rotation.y = -Math.atan2(dz, dx);
      const axis = dz ? 'NS' : 'EW';
      const lit = !node.currentPhase.startsWith(axis) ? 'red' : node.currentPhase.endsWith('GREEN') ? 'green' : 'yellow';
      for (const l of lamps) l.material.color.copy(l.on).multiplyScalar(l.name === lit ? 1 : 0.12);
    },
    dispose(): void {
      frameGeo.dispose();
      frameMat.dispose();
      lampGeo.dispose();
      for (const l of lamps) l.material.dispose();
    },
  };
}
