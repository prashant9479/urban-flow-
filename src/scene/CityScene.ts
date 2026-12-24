/** Renders the two toy cities (timer lights and smart lights) into one canvas. */
import * as THREE from 'three';
import type { CityState, PickHit, Scene, Side, Twin } from '../sim/contract';
import { HEADING, poseOnRoute, routeDistances, type Pose } from './carPath';
import {
  buildAmbulance,
  buildBarrier,
  buildCarBody,
  buildCarDetail,
  buildCityGeometry,
  CENTRE,
  CITY_HALF,
  ROAD_W,
} from './cityModel';

const DIVIDER = '#14212b';
const MAX_CARS = 320;
const MAX_AMBULANCES = 16;
const MAX_CORRIDORS = 32;
const SIGNALS = 64;
const MAX_DOTS = 600;
const JAM_CARS = 6;
const HEAVY_JAM_CARS = 10;
const JAM = new THREE.Color('#ffb81c');
const COMING = new THREE.Color('#38d6ff');
const FULL = new THREE.Color('#ff3b30');
const AMBULANCE = new THREE.Color('#ffffff');
const FOV = 20;
// straight down, like an aerial photo
const TILT = Math.PI / 2;
const FLY_SECONDS = 0.8;
const FOCUS_ZOOM = 0.21;
const STUCK_SECONDS = 20;

const TAXI = new THREE.Color('#ffd60a');
const STUCK = new THREE.Color('#f2392f');
const GREEN = new THREE.Color('#17c37b');
const YELLOW = new THREE.Color('#ffc52e');
const BEACON_RED = new THREE.Color('#ff3b30');
const BEACON_BLUE = new THREE.Color('#2f7bff');

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const POS = new THREE.Vector3();
const SCALE = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const POSE: Pose = { x: 0, z: 0, a: 0 };

interface City {
  /** last drawn ambulance position, for the chase camera */
  amb?: { x: number; z: number };
  side: Side;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  body: THREE.InstancedMesh;
  detail: THREE.InstancedMesh;
  blob: THREE.InstancedMesh;
  ambulance: THREE.InstancedMesh;
  beacon: THREE.InstancedMesh;
  ring: THREE.InstancedMesh;
  signals: THREE.InstancedMesh;
  barriers: THREE.InstancedMesh;
  dots: THREE.InstancedMesh;
  jams: THREE.InstancedMesh;
  alerts: THREE.InstancedMesh;
  closedTint: THREE.InstancedMesh;
  hover: THREE.Mesh;
  prev: Map<string, number>;
  cur: Map<string, number>;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface View {
  tx: number;
  tz: number;
  zoom: number;
}

export class CityScene implements Scene {
  static isSupported(): boolean {
    try {
      return !!document.createElement('canvas').getContext('webgl2');
    } catch {
      return false;
    }
  }

  private renderer: THREE.WebGLRenderer;
  private camera = new THREE.PerspectiveCamera(FOV, 1, 100, 9000);
  private cities: City[];
  private disposables: { dispose(): void }[] = [];
  private twin: Twin | null = null;
  private unsubscribe: (() => void) | null = null;
  private generation = -1;
  private reducedMotion: boolean;

  private width = 1;
  private height = 1;
  private insets = { top: 0, bottom: 0 };
  private rects: Record<Side, Rect> = { timer: { x: 0, y: 0, w: 1, h: 1 }, smart: { x: 0, y: 0, w: 1, h: 1 } };
  private fit = { dist: 2000, tz: 0 };

  private view: View = { tx: 0, tz: 0, zoom: 1 };
  private flight: { from: View; to: View; t: number } | null = null;
  private focused: string | null = null;
  private hovered: string | null = null;
  private following = false;

  private talking = false;

  /** Draw what the smart lights tell each other */
  setTalking(on: boolean): void {
    this.talking = on;
  }

  /** Each camera chases its own city's ambulance */
  setFollow(on: boolean): void {
    this.following = on;
    for (const city of this.cities) city.amb = undefined;
  }

  private lastFrame = 0;
  private slowSum = 0;
  private slowCount = 0;

  constructor(canvas: HTMLCanvasElement, options: { reducedMotion: boolean }) {
    this.reducedMotion = options.reducedMotion;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(DIVIDER);

    const cityGeo = this.own(buildCityGeometry());
    const bodyGeo = this.own(buildCarBody());
    const detailGeo = this.own(buildCarDetail());
    const ambulanceGeo = this.own(buildAmbulance());
    const barrierGeo = this.own(buildBarrier());
    const blobGeo = this.own(new THREE.PlaneGeometry(10.6, 6.4).rotateX(-Math.PI / 2));
    const signalGeo = this.own(new THREE.BoxGeometry(1.8, 0.5, 14.6));
    const beaconGeo = this.own(new THREE.BoxGeometry(1.6, 1.4, 5));
    const ringGeo = this.own(new THREE.RingGeometry(11, 15, 32).rotateX(-Math.PI / 2));
    const tintGeo = this.own(new THREE.PlaneGeometry(160 - ROAD_W, ROAD_W).rotateX(-Math.PI / 2));

    const dotGeo = this.own(new THREE.CircleGeometry(4.6, 12).rotateX(-Math.PI / 2));

    const lit = this.own(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const flat = this.own(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const seeThrough = (color: string, opacity: number) =>
      this.own(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    const blobMat = seeThrough('#101a22', 0.28);
    const ringMat = seeThrough('#0b57b7', 0.6);
    const tintMat = seeThrough('#f2392f', 0.3);
    const hoverMat = seeThrough('#0b57b7', 0.55);

    this.cities = (['timer', 'smart'] as Side[]).map((side) => {
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight('#ffffff', '#8f948a', 1.75));
      const sun = new THREE.DirectionalLight('#fff4de', 1.45);
      sun.position.set(260, 420, -230);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      const sc = sun.shadow.camera;
      sc.left = sc.bottom = -480;
      sc.right = sc.top = 480;
      sc.near = 50;
      sc.far = 1300;
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 1.2;
      // Buildings never move: draw their shadows once
      sun.shadow.autoUpdate = false;
      sun.shadow.needsUpdate = true;
      scene.add(sun);
      this.disposables.push(sun);

      const town = new THREE.Mesh(cityGeo, lit);
      town.castShadow = town.receiveShadow = true;
      scene.add(town);

      const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, coloured = false) => {
        const mesh = new THREE.InstancedMesh(geo, mat, count);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        if (coloured) for (let i = 0; i < count; i++) mesh.setColorAt(i, TAXI);
        mesh.count = 0;
        scene.add(mesh);
        this.disposables.push(mesh);
        return mesh;
      };

      const hover = new THREE.Mesh(tintGeo, hoverMat);
      hover.visible = false;
      scene.add(hover);

      const body = instanced(bodyGeo, lit, MAX_CARS, true);
      body.receiveShadow = true;
      return {
        side,
        scene,
        sun,
        blob: instanced(blobGeo, blobMat, MAX_CARS),
        body,
        detail: instanced(detailGeo, lit, MAX_CARS),
        ring: instanced(ringGeo, ringMat, MAX_AMBULANCES),
        ambulance: instanced(ambulanceGeo, lit, MAX_AMBULANCES),
        beacon: instanced(beaconGeo, flat, MAX_AMBULANCES, true),
        signals: instanced(signalGeo, flat, SIGNALS, true),
        dots: instanced(dotGeo, flat, MAX_DOTS, true),
        alerts: instanced(ringGeo, this.own(new THREE.MeshBasicMaterial({ color: '#38d6ff', transparent: true, opacity: 0.85, depthWrite: false })), 16),
        jams: instanced(tintGeo, seeThrough('#ffffff', 0.45), MAX_CORRIDORS, true),
        closedTint: instanced(tintGeo, tintMat, MAX_CORRIDORS),
        barriers: instanced(barrierGeo, lit, MAX_CORRIDORS * 2),
        hover,
        prev: new Map<string, number>(),
        cur: new Map<string, number>(),
      };
    });
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.disposables.push(thing);
    return thing;
  }

  setTwin(twin: Twin): void {
    this.unsubscribe?.();
    this.twin = twin;
    this.unsubscribe = twin.onTick(() => this.capture());
    this.snapshot();
    for (const city of this.cities) this.placeSignals(city, this.state(city.side));
  }

  private state(side: Side): CityState {
    return side === 'timer' ? this.twin!.timer : this.twin!.smart;
  }

  /** Forget old positions (first frame or after a reset) */
  private snapshot(): void {
    if (!this.twin) return;
    this.generation = this.twin.generation;
    for (const city of this.cities) {
      const engine = this.state(city.side).engine;
      routeDistances(engine, city.cur);
      routeDistances(engine, city.prev);
    }
  }

  private capture(): void {
    if (!this.twin) return;
    if (this.twin.generation !== this.generation) {
      this.snapshot();
      return;
    }
    for (const city of this.cities) {
      const spare = city.prev;
      city.prev = city.cur;
      city.cur = spare;
      routeDistances(this.state(city.side).engine, city.cur);
    }
  }

  /** Stop-line bars never move, only their colour changes */
  private placeSignals(city: City, state: CityState): void {
    const g = state.engine.graph;
    let i = 0;
    for (const nodeId of g.intersectionIds) {
      const node = g.intersections[nodeId];
      for (const edgeId of node.incomingEdgeIds) {
        const [dx, dy] = HEADING[g.edges[edgeId].direction];
        const off = ROAD_W / 2 + 1.4;
        const across = ROAD_W / 4;
        M.makeRotationY(-Math.atan2(dy, dx));
        M.setPosition(node.x - CENTRE - dx * off - dy * across, 0.5, node.y - CENTRE - dy * off + dx * across);
        city.signals.setMatrixAt(i++, M);
      }
    }
    city.signals.count = i;
    city.signals.instanceMatrix.needsUpdate = true;
  }

  private updateSignals(city: City, state: CityState): void {
    const g = state.engine.graph;
    let i = 0;
    for (const nodeId of g.intersectionIds) {
      const node = g.intersections[nodeId];
      const phase = node.currentPhase;
      for (const edgeId of node.incomingEdgeIds) {
        const dir = g.edges[edgeId].direction;
        const axis = dir === 'N' || dir === 'S' ? 'NS' : 'EW';
        const colour = !phase.startsWith(axis) ? STUCK : phase.endsWith('GREEN') ? GREEN : YELLOW;
        city.signals.setColorAt(i++, colour);
      }
    }
    if (city.signals.instanceColor) city.signals.instanceColor.needsUpdate = true;
  }

  private updateCars(city: City, state: CityState, alpha: number, now: number): void {
    const engine = state.engine;
    let cars = 0;
    let ambulances = 0;
    const flash = Math.floor(now / 160) % 2 === 0;
    const pulse = this.reducedMotion ? 1 : 1 + 0.18 * Math.sin(now / 140);

    for (const [id, target] of city.cur) {
      const v = engine.vehicles[id];
      if (!v) continue;
      const from = city.prev.get(id);
      const distance = from === undefined ? target : from + (target - from) * alpha;
      if (distance < 0) continue;
      poseOnRoute(engine, v, distance, POSE);
      // grow in and shrink out at the edge of the city
      const edgeFade = Math.max(0, Math.min(1, (CITY_HALF - 3 - Math.max(Math.abs(POSE.x), Math.abs(POSE.z))) / 10));
      if (edgeFade <= 0) continue;
      Q.setFromAxisAngle(UP, -POSE.a);
      POS.set(POSE.x, 0.25, POSE.z);
      SCALE.setScalar(edgeFade);

      if (v.type === 'EMERGENCY') {
        if (ambulances >= MAX_AMBULANCES) continue;
        city.amb = { x: POSE.x, z: POSE.z };
        SCALE.setScalar(edgeFade * 1.2);
        M.compose(POS, Q, SCALE);
        city.ambulance.setMatrixAt(ambulances, M);
        POS.set(POSE.x + Math.cos(POSE.a) * 1.5, 8.4, POSE.z + Math.sin(POSE.a) * 1.5);
        M.compose(POS, Q, SCALE);
        city.beacon.setMatrixAt(ambulances, M);
        city.beacon.setColorAt(ambulances, flash ? BEACON_RED : BEACON_BLUE);
        POS.set(POSE.x, 0.5, POSE.z);
        SCALE.setScalar(edgeFade * pulse);
        M.compose(POS, Q, SCALE);
        city.ring.setMatrixAt(ambulances, M);
        ambulances++;
        continue;
      }

      if (cars >= MAX_CARS) continue;
      M.compose(POS, Q, SCALE);
      city.body.setMatrixAt(cars, M);
      city.detail.setMatrixAt(cars, M);
      POS.set(POSE.x + 1.2, 0.3, POSE.z + 1.0);
      M.compose(POS, Q, SCALE);
      city.blob.setMatrixAt(cars, M);

      const stopped = state.stoppedFor.get(id) ?? 0;
      city.body.setColorAt(cars, stopped > STUCK_SECONDS ? STUCK : TAXI);
      cars++;
    }

    for (const mesh of [city.body, city.detail, city.blob]) {
      mesh.count = cars;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const mesh of [city.ambulance, city.beacon, city.ring]) {
      mesh.count = ambulances;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (city.body.instanceColor) city.body.instanceColor.needsUpdate = true;
    if (city.beacon.instanceColor) city.beacon.instanceColor.needsUpdate = true;
  }

  /** Midpoint of a corridor in scene space and whether it runs north-south */
  private corridor(state: CityState, corridorId: string) {
    const g = state.engine.graph;
    const ids = g.corridorToEdgeIds[corridorId];
    if (!ids) return null;
    const edge = g.edges[ids[0]];
    const a = g.intersections[edge.fromNodeId];
    const b = g.intersections[edge.toNodeId];
    if (!a || !b) return null;
    return {
      ax: a.x - CENTRE,
      az: a.y - CENTRE,
      bx: b.x - CENTRE,
      bz: b.y - CENTRE,
      angle: -Math.atan2(b.y - a.y, b.x - a.x),
      closed: edge.status === 'CLOSED',
    };
  }

  /**
   * The messages the smart controller really uses: cars on their way to the next light,
   * a full road holding back the light behind it, and the ambulance warning sent ahead.
   * Timer lights share nothing, so their city draws none.
   */
  private updateTalk(city: City, state: CityState, now: number): void {
    let dots = 0;
    let alerts = 0;
    if (this.talking && city.side === 'smart') {
      const g = state.engine.graph;
      const clock = this.reducedMotion ? 0 : now / 1400;
      const send = (ax: number, az: number, bx: number, bz: number, colour: THREE.Color) => {
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const sideX = (-(bz - az) / len) * 4;
        const sideZ = ((bx - ax) / len) * 4;
        for (let k = 0; k < 3 && dots < MAX_DOTS; k++) {
          const t = (clock + k * 0.14) % 1;
          SCALE.setScalar(1 - k * 0.22);
          Q.identity();
          POS.set(ax + (bx - ax) * t + sideX, 14, az + (bz - az) * t + sideZ);
          M.compose(POS, Q, SCALE);
          city.dots.setMatrixAt(dots, M);
          city.dots.setColorAt(dots++, colour);
        }
      };

      for (const edgeId of g.edgeIds) {
        const edge = g.edges[edgeId];
        const a = g.intersections[edge.fromNodeId];
        const b = g.intersections[edge.toNodeId];
        if (!a || !b || edge.status === 'CLOSED') continue;
        const cars = edge.vehicleIds.length;
        if (cars / edge.capacity >= 0.6) send(b.x - CENTRE, b.y - CENTRE, a.x - CENTRE, a.y - CENTRE, FULL);
        else if (cars >= 3) send(a.x - CENTRE, a.y - CENTRE, b.x - CENTRE, b.y - CENTRE, COMING);
      }

      for (const nodeId of g.intersectionIds) {
        const node = g.intersections[nodeId];
        if (!node.preemptedByEvId || !city.amb || alerts >= 16) continue;
        send(city.amb.x, city.amb.z, node.x - CENTRE, node.y - CENTRE, AMBULANCE);
        SCALE.setScalar(this.reducedMotion ? 2 : 2 + 0.35 * Math.sin(now / 160));
        Q.identity();
        POS.set(node.x - CENTRE, 13, node.y - CENTRE);
        M.compose(POS, Q, SCALE);
        city.alerts.setMatrixAt(alerts++, M);
      }
    }
    city.dots.count = dots;
    city.alerts.count = alerts;
    city.dots.instanceMatrix.needsUpdate = true;
    city.alerts.instanceMatrix.needsUpdate = true;
    if (city.dots.instanceColor) city.dots.instanceColor.needsUpdate = true;
  }

  /** Glow on roads with a queue, so you can watch a jam spread to its neighbours */
  private updateJams(city: City, state: CityState): void {
    const g = state.engine.graph;
    let jams = 0;
    SCALE.setScalar(1);
    for (const corridorId of g.corridorIds) {
      let stopped = 0;
      for (const edgeId of g.corridorToEdgeIds[corridorId]) {
        for (const id of g.edges[edgeId].vehicleIds) if (state.engine.vehicles[id].speed < 0.5) stopped++;
      }
      const c = stopped >= JAM_CARS ? this.corridor(state, corridorId) : null;
      if (!c || c.closed) continue;
      Q.setFromAxisAngle(UP, c.angle);
      POS.set((c.ax + c.bx) / 2, 0.35, (c.az + c.bz) / 2);
      M.compose(POS, Q, SCALE);
      city.jams.setMatrixAt(jams, M);
      city.jams.setColorAt(jams++, stopped >= HEAVY_JAM_CARS ? FULL : JAM);
    }
    city.jams.count = jams;
    city.jams.instanceMatrix.needsUpdate = true;
    if (city.jams.instanceColor) city.jams.instanceColor.needsUpdate = true;
  }

  private updateRoads(city: City, state: CityState): void {
    let tints = 0;
    let barriers = 0;
    SCALE.setScalar(1);
    for (const corridorId of state.engine.graph.corridorIds) {
      const c = this.corridor(state, corridorId);
      if (!c || !c.closed) continue;
      Q.setFromAxisAngle(UP, c.angle);
      POS.set((c.ax + c.bx) / 2, 0.4, (c.az + c.bz) / 2);
      M.compose(POS, Q, SCALE);
      city.closedTint.setMatrixAt(tints++, M);
      for (const t of [0.2, 0.8]) {
        POS.set(c.ax + (c.bx - c.ax) * t, 0.3, c.az + (c.bz - c.az) * t);
        M.compose(POS, Q, SCALE);
        city.barriers.setMatrixAt(barriers++, M);
      }
    }
    city.closedTint.count = tints;
    city.barriers.count = barriers;
    city.closedTint.instanceMatrix.needsUpdate = true;
    city.barriers.instanceMatrix.needsUpdate = true;

    const h = this.hovered ? this.corridor(state, this.hovered) : null;
    city.hover.visible = !!h;
    if (h) {
      city.hover.position.set((h.ax + h.bx) / 2, 0.55, (h.az + h.bz) / 2);
      city.hover.rotation.y = h.angle;
    }
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setSize(this.width, this.height, false);
    this.layout();
  }

  setInsets(insets: { top: number; bottom: number }): void {
    this.insets = insets;
    this.layout();
  }

  private layout(): void {
    const top = this.insets.top;
    const h = Math.max(1, this.height - this.insets.top - this.insets.bottom);
    if (this.width >= this.height) {
      const w = this.width / 2;
      this.rects = { timer: { x: 0, y: top, w, h }, smart: { x: w, y: top, w, h } };
    } else {
      this.rects = {
        timer: { x: 0, y: top, w: this.width, h: h / 2 },
        smart: { x: 0, y: top + h / 2, w: this.width, h: h / 2 },
      };
    }
    this.fitCamera(this.rects.timer);
  }

  private aim(aspect: number, dist: number, tx: number, tz: number): void {
    this.camera.aspect = aspect;
    this.camera.up.set(0, 0, -1);
    this.camera.position.set(tx, dist * Math.sin(TILT), tz + dist * Math.cos(TILT));
    this.camera.lookAt(tx, 0, tz);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** Distance and centre that make the whole city fill one viewport */
  private fitCamera(rect: Rect): void {
    const aspect = rect.w / rect.h;
    const corners: [number, number, number][] = [];
    for (const x of [-CITY_HALF, CITY_HALF]) {
      for (const z of [-CITY_HALF, CITY_HALF]) {
        corners.push([x, -34, z], [x, 30, z]);
      }
    }
    let dist = 2000;
    let tz = 20;
    const p = new THREE.Vector3();
    for (let pass = 0; pass < 6; pass++) {
      this.aim(aspect, dist, 0, tz);
      let minY = Infinity, maxY = -Infinity, maxX = 0;
      for (const c of corners) {
        p.set(c[0], c[1], c[2]).project(this.camera);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
        maxX = Math.max(maxX, Math.abs(p.x));
      }
      // move the target so the city is vertically centred, then scale the distance
      const halfSpan = dist * Math.tan((FOV * Math.PI) / 360);
      tz -= (((minY + maxY) / 2) * halfSpan) / Math.sin(TILT);
      dist *= Math.max(maxX, (maxY - minY) / 2) / 0.99;
    }
    this.fit = { dist, tz };
  }

  private viewTarget(nodeId: string | null): View {
    const node = nodeId && this.twin ? this.twin.timer.engine.graph.intersections[nodeId] : undefined;
    return node ? { tx: node.x - CENTRE, tz: node.y - CENTRE, zoom: FOCUS_ZOOM } : { tx: 0, tz: 0, zoom: 1 };
  }

  /** Current camera for one viewport; `view` blends between whole city (zoom 1) and a junction */
  private aimAt(rect: Rect): void {
    // the fit offset only applies when looking at the whole city
    const whole = Math.max(0, Math.min(1, (this.view.zoom - FOCUS_ZOOM) / (1 - FOCUS_ZOOM)));
    this.aim(rect.w / rect.h, this.fit.dist * this.view.zoom, this.view.tx, this.view.tz + this.fit.tz * whole);
  }

  focusJunction(nodeId: string | null): void {
    if (nodeId === this.focused) return;
    this.focused = nodeId;
    const to = this.viewTarget(nodeId);
    if (this.reducedMotion) {
      this.view = to;
      this.flight = null;
    } else {
      this.flight = { from: { ...this.view }, to, t: 0 };
    }
  }

  setHoveredRoad(corridorId: string | null): void {
    this.hovered = corridorId;
  }

  render(): void {
    if (!this.twin) return;
    const now = performance.now();
    const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
    this.lastFrame = now;
    this.watchSpeed(dt);

    if (this.flight) {
      this.flight.t = Math.min(1, this.flight.t + Math.min(dt, 0.1) / FLY_SECONDS);
      const { from, to, t } = this.flight;
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.view = {
        tx: from.tx + (to.tx - from.tx) * k,
        tz: from.tz + (to.tz - from.tz) * k,
        zoom: from.zoom + (to.zoom - from.zoom) * k,
      };
      if (t >= 1) this.flight = null;
    }
    if (this.twin.generation !== this.generation) this.snapshot();

    this.renderer.setScissorTest(false);
    this.renderer.clear();
    this.renderer.setScissorTest(true);
    for (const city of this.cities) {
      const state = this.state(city.side);
      this.updateCars(city, state, this.twin.alpha, now);
      this.updateSignals(city, state);
      this.updateRoads(city, state);
      this.updateJams(city, state);
      this.updateTalk(city, state, now);
      const r = this.rects[city.side];
      // the ground also runs up behind the signs, without moving the city
      const above = r.y === this.insets.top ? this.insets.top : 0;
      const y = this.height - r.y - r.h; // WebGL measures from the bottom
      // a thin dark gap keeps the two cities apart
      this.renderer.setViewport(r.x, y, r.w, r.h + above);
      this.renderer.setScissor(r.x + 2, y, r.w - 4, r.h + above);
      this.aimAt(r);
      if (this.following && city.amb) this.aim(r.w / r.h, this.fit.dist * 0.26, city.amb.x, city.amb.z);
      if (above) this.camera.setViewOffset(r.w, r.h, 0, -above, r.w, r.h + above);
      this.renderer.render(city.scene, this.camera);
      this.camera.clearViewOffset();
    }
  }

  /** Lower the pixel ratio once if this machine cannot keep up */
  private watchSpeed(dt: number): void {
    if (dt <= 0 || dt > 0.1 || this.renderer.getPixelRatio() <= 1) return;
    this.slowSum += dt;
    if (++this.slowCount < 180) return;
    if (this.slowSum / this.slowCount > 0.024) {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(this.width, this.height, false);
    }
    this.slowSum = 0;
    this.slowCount = 0;
  }

  pick(x: number, y: number): PickHit | null {
    if (!this.twin) return null;
    for (const side of ['timer', 'smart'] as Side[]) {
      const r = this.rects[side];
      if (x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h) continue;
      this.aimAt(r);
      const ndc = new THREE.Vector2(((x - r.x) / r.w) * 2 - 1, 1 - ((y - r.y) / r.h) * 2);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.ray.intersectPlane(new THREE.Plane(UP, -0.5), new THREE.Vector3());
      if (!hit) return null;

      const state = this.state(side);
      const g = state.engine.graph;
      for (const id of g.intersectionIds) {
        const n = g.intersections[id];
        if (Math.abs(hit.x - (n.x - CENTRE)) <= ROAD_W && Math.abs(hit.z - (n.y - CENTRE)) <= ROAD_W) {
          return { side, kind: 'junction', id };
        }
      }
      for (const id of g.corridorIds) {
        const c = this.corridor(state, id);
        if (!c) continue;
        const abx = c.bx - c.ax, abz = c.bz - c.az;
        const t = ((hit.x - c.ax) * abx + (hit.z - c.az) * abz) / (abx * abx + abz * abz);
        if (t < 0 || t > 1) continue;
        if (Math.hypot(hit.x - (c.ax + abx * t), hit.z - (c.az + abz * t)) <= ROAD_W * 0.8) {
          return { side, kind: 'road', id };
        }
      }
      return null;
    }
    return null;
  }

  project(side: Side, nodeId: string): { x: number; y: number } {
    const r = this.rects[side];
    const node = this.twin?.[side].engine.graph.intersections[nodeId];
    if (!node) return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    this.aimAt(r);
    const p = new THREE.Vector3(node.x - CENTRE, 2, node.y - CENTRE).project(this.camera);
    return { x: r.x + ((p.x + 1) / 2) * r.w, y: r.y + ((1 - p.y) / 2) * r.h };
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.twin = null;
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.renderer.dispose();
  }
}
