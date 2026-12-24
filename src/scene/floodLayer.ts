/** Flood water and light rain for one city. Add `group` to that city's scene. */
import * as THREE from 'three';
import { createGridNetwork } from '../engine/network';
import { FLOOD_SOURCE, type FloodState } from '../sim/flood';
import { CENTRE, CITY_HALF, ROAD_W } from './cityModel';

const ROADS = 24;
const JUNCTIONS = 16;
const DROPS = 420;
const RIPPLES_PER_ROAD = 2;
/** above the closed-road tint, below the cars' roofs and the barriers */
const WATER_Y = 0.7;
const SHALLOW = new THREE.Color('#8fd3f4');
const DEEP = new THREE.Color('#1567a8');

export interface FloodLayer {
  group: THREE.Group;
  /** realSeconds is a running clock (performance.now() / 1000), only used to animate */
  update(flood: FloodState, realSeconds: number, reducedMotion: boolean): void;
  dispose(): void;
}

/** a fixed 0..1 value for drop or ripple number n */
const scatter = (n: number, salt: number) => (((Math.sin(n * 12.9898 + salt * 78.233) * 43758.5453) % 1) + 1) % 1;

export function createFloodLayer(): FloodLayer {
  const graph = createGridNetwork();
  const group = new THREE.Group();
  group.visible = false;

  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const ring = new THREE.RingGeometry(0.82, 1, 20).rotateX(-Math.PI / 2);
  const material = (color: string, opacity: number) =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const waterMat = material('#ffffff', 0.72);
  const pondMat = material('#1567a8', 0.6);
  const rippleMat = material('#e6f6ff', 0.7);

  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) mesh.setColorAt(i, DEEP);
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  };
  const water = instanced(plane, waterMat, ROADS + JUNCTIONS);
  const ripples = new THREE.InstancedMesh(ring, rippleMat, ROADS * RIPPLES_PER_ROAD);
  ripples.frustumCulled = false;
  group.add(ripples);

  const source = graph.intersections[FLOOD_SOURCE];
  const pond = new THREE.Mesh(disc, pondMat);
  pond.position.set(source.x - CENTRE - 45, WATER_Y - 0.05, source.y - CENTRE + 45);
  group.add(pond);

  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new THREE.BufferAttribute(new Float32Array(DROPS * 6), 3);
  rainPos.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainPos);
  const rainMat = new THREE.LineBasicMaterial({ color: '#e8f4ff', transparent: true, opacity: 0.6, depthWrite: false });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  group.add(rain);

  const m = new THREE.Matrix4();
  const colour = new THREE.Color();

  const place = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, w: number, d: number) => {
    m.makeScale(w, 1, d).setPosition(x, y, z);
    mesh.setMatrixAt(i, m);
  };

  function drawRain(t: number): void {
    // the camera looks straight down, so the drops drift across the map to be seen
    const span = CITY_HALF * 2;
    for (let i = 0; i < DROPS; i++) {
      const fall = (t * (0.9 + 0.3 * scatter(i, 3)) + scatter(i, 4)) % 1;
      const x = ((scatter(i, 1) * span + fall * 70) % span) - CITY_HALF;
      const z = ((scatter(i, 2) * span + fall * 170) % span) - CITY_HALF;
      const y = 90 * (1 - fall) + 8;
      rainPos.setXYZ(i * 2, x, y, z);
      rainPos.setXYZ(i * 2 + 1, x + 4.5, y - 6, z + 11);
    }
    rainPos.needsUpdate = true;
  }

  return {
    group,

    update(flood, realSeconds, reducedMotion) {
      group.visible = flood.phase === 'rising' || flood.phase === 'draining';
      if (!group.visible) return;

      let n = 0;
      let waves = 0;
      const atJunction = new Map<string, number>();
      for (const [corridorId, depth] of Object.entries(flood.water)) {
        const edge = graph.edges[graph.corridorToEdgeIds[corridorId][0]];
        const a = graph.intersections[edge.fromNodeId];
        const b = graph.intersections[edge.toNodeId];
        const x = (a.x + b.x) / 2 - CENTRE;
        const z = (a.y + b.y) / 2 - CENTRE;
        const across = a.y === b.y;
        const length = edge.length - ROAD_W;
        // water spreads from the middle of the road to its kerbs
        const width = ROAD_W * (0.35 + 0.75 * depth);
        place(water, n, x, WATER_Y, z, across ? length : width, across ? width : length);
        water.setColorAt(n++, colour.copy(SHALLOW).lerp(DEEP, depth));
        for (const id of [a.id, b.id]) atJunction.set(id, Math.max(depth, atJunction.get(id) ?? 0));

        if (reducedMotion) continue;
        for (let k = 0; k < RIPPLES_PER_ROAD; k++) {
          const seed = Number(corridorId.slice(2)) * 7 + k;
          const age = (realSeconds * 0.8 + scatter(seed, 5)) % 1;
          const along = (scatter(seed, 6) - 0.5) * (length - 16);
          const side = (scatter(seed, 7) - 0.5) * 16;
          const r = (1 + age * 7) * depth * (1 - age * age * 0.5);
          place(ripples, waves++, x + (across ? along : side), WATER_Y + 0.1, z + (across ? side : along), r, r);
        }
      }
      for (const [id, depth] of atJunction) {
        const node = graph.intersections[id];
        const size = ROAD_W * (0.5 + 0.5 * depth);
        place(water, n, node.x - CENTRE, WATER_Y, node.y - CENTRE, size, ROAD_W);
        water.setColorAt(n++, colour.copy(SHALLOW).lerp(DEEP, depth));
      }
      water.count = n;
      water.instanceMatrix.needsUpdate = true;
      if (water.instanceColor) water.instanceColor.needsUpdate = true;
      ripples.count = waves;
      ripples.instanceMatrix.needsUpdate = true;

      // the pond grows while it rains and shrinks as the roads dry
      const grown =
        flood.phase === 'rising' ? Math.min(1, flood.seconds / 30) : Math.min(1, Object.keys(flood.water).length / 8);
      pond.visible = grown > 0;
      pond.scale.set(20 + 45 * grown, 1, 20 + 45 * grown);

      rain.visible = !reducedMotion && flood.phase === 'rising';
      if (rain.visible) drawRain(realSeconds);
    },

    dispose() {
      group.removeFromParent();
      water.dispose();
      ripples.dispose();
      for (const thing of [plane, disc, ring, rainGeo, waterMat, pondMat, rippleMat, rainMat]) thing.dispose();
    },
  };
}
