/**
 * "Flood hits the city": water rises from the low south-west corner, roads close one
 * by one while an ambulance drives to the hospital, then the water drains.
 * Driven only by simulation ticks, and both cities get exactly the same flood.
 */
import { DT } from '../engine/simulation';
import type { Side, Twin } from './contract';
import { junctionName, roadName } from './names';

/** Lake Road and 1st Avenue */
export const FLOOD_SOURCE = 'I-12';
export const FLOOD_AMBULANCE_AT = 10;
/** Roads the water reaches, nearest to the low corner first. Some stay shallow and open. */
export const FLOOD_ROADS = [
  'E-10', 'E-21', 'E-07', 'E-22', 'E-11', 'E-17', 'E-18',
  'E-08', 'E-23', 'E-04', 'E-05', 'E-19', 'E-14', 'E-02',
];

const FIRST_WATER = 3;
const SPREAD = 3.5;
const RISE = 5;
/** Deepest a road gets when closing it would cut a junction off */
const SHALLOW = 0.45;
/** Draining starts once both ambulances are in, but not before MIN and not after MAX */
const DRAIN_MIN = 60;
const DRAIN_MAX = 70;
const DRAIN_GAP = 1.6;
/** Stop watching a late ambulance this long after the other one arrives, or after the limit */
const LATE_GRACE = 30;
const AMBULANCE_LIMIT = 180;

const SIDES: Side[] = ['timer', 'smart'];
const CITY: Record<Side, string> = { timer: 'timer city', smart: 'smart city' };

export interface FloodAmbulance {
  /** seconds since it was sent; stops counting when it arrives */
  seconds: number;
  arrived: boolean;
}

export interface FloodState {
  phase: 'idle' | 'rising' | 'draining' | 'over';
  seconds: number;
  /** corridor id -> water depth 0..1 (only roads with water) */
  water: Record<string, number>;
  /** roads this flood has closed and not yet reopened */
  closed: string[];
  ambulance: Record<Side, FloodAmbulance> | null;
  /** cars that got home since the rain started */
  carsHome: Record<Side, number>;
  line: string;
  result: string | null;
}

export interface Flood {
  readonly state: FloodState;
  /** Begin the rain. Does nothing while a flood is already running */
  start(): void;
  /** Call once per simulation tick: twin.onTick(flood.step) */
  step(): void;
  /** End now and reopen only the roads the flood closed */
  stop(): void;
}

const idle = (): FloodState => ({
  phase: 'idle',
  seconds: 0,
  water: {},
  closed: [],
  ambulance: null,
  carsHome: { timer: 0, smart: 0 },
  line: '',
  result: null,
});

function resultLine(amb: Record<Side, FloodAmbulance>, home: Record<Side, number>): string {
  const t = Math.round(amb.timer.seconds);
  const s = Math.round(amb.smart.seconds);
  let ambulance: string;
  if (amb.timer.arrived && amb.smart.arrived) {
    ambulance =
      t === s
        ? `Both ambulances reached the hospital in ${s} s.`
        : s < t
          ? `Smart lights got the ambulance to hospital in ${s} s, timer lights in ${t} s.`
          : `Timer lights did better: ${t} s to hospital, smart lights took ${s} s.`;
  } else if (amb.smart.arrived) {
    ambulance = `Smart lights got the ambulance to hospital in ${s} s. The timer city ambulance was still on its way after ${t} s.`;
  } else if (amb.timer.arrived) {
    ambulance = `Timer lights got the ambulance to hospital in ${t} s. The smart city ambulance was still on its way after ${s} s.`;
  } else {
    ambulance = `Neither ambulance had reached the hospital after ${s} s.`;
  }
  return `${ambulance} Cars home during the flood: timer ${home.timer}, smart ${home.smart}.`;
}

export function createFlood(twin: Twin): Flood {
  let state = idle();
  let ticks = 0;
  let generation = twin.generation;
  let drainAt: number | null = null;
  let firstIn: number | null = null;
  let ours = new Set<string>();
  let refused = new Set<string>();
  let level = new Map<string, number>();
  let homeAtStart: Record<Side, number> = { timer: 0, smart: 0 };
  let sent: Record<Side, { before: Set<string>; id?: string }> | null = null;

  const ambulanceIds = (side: Side) => {
    const { engine } = twin[side];
    return engine.vehicleOrder.filter((id) => engine.vehicles[id]?.type === 'EMERGENCY');
  };

  const reopen = (road: string) => {
    ours.delete(road);
    if (twin.closedRoads().includes(road)) twin.toggleRoad(road);
  };

  const clear = () => {
    ticks = 0;
    drainAt = null;
    firstIn = null;
    ours = new Set();
    refused = new Set();
    level = new Map();
    sent = null;
    generation = twin.generation;
  };

  function sendAmbulance(): void {
    sent = {
      timer: { before: new Set(ambulanceIds('timer')) },
      smart: { before: new Set(ambulanceIds('smart')) },
    };
    state.ambulance = { timer: { seconds: 0, arrived: false }, smart: { seconds: 0, arrived: false } };
    twin.sendAmbulance();
    state.line = 'An ambulance is heading for the hospital in both cities.';
  }

  const givenUp = () =>
    state.seconds - FLOOD_AMBULANCE_AT >= AMBULANCE_LIMIT ||
    (firstIn !== null && state.seconds - firstIn >= LATE_GRACE && drainAt !== null);

  function trackAmbulance(): void {
    if (!sent || !state.ambulance || givenUp()) return;
    const seconds = state.seconds - FLOOD_AMBULANCE_AT;
    for (const side of SIDES) {
      const clock = state.ambulance[side];
      if (clock.arrived) continue;
      clock.seconds = seconds;
      const trip = sent[side];
      trip.id ??= ambulanceIds(side).find((id) => !trip.before.has(id));
      if (trip.id && !twin[side].engine.vehicles[trip.id]) {
        clock.arrived = true;
        firstIn ??= state.seconds;
        state.line = `The ${CITY[side]} ambulance reached the hospital.`;
      }
    }
  }

  function rise(): void {
    FLOOD_ROADS.forEach((road, i) => {
      const depth = Math.min(1, (state.seconds - FIRST_WATER - i * SPREAD) / RISE);
      if (depth <= 0) return;
      level.set(road, refused.has(road) ? Math.min(SHALLOW, depth) : depth);
      if (depth < 1 || ours.has(road) || refused.has(road)) return;
      // a road someone else closed stays theirs
      if (twin.closedRoads().includes(road)) return;
      if (twin.toggleRoad(road).ok) {
        ours.add(road);
        state.line = `${roadName(road)} is under water and closed.`;
      } else {
        refused.add(road);
        level.set(road, SHALLOW);
        state.line = `${roadName(road)} has shallow water. It stays open so nobody is cut off.`;
      }
    });
  }

  function drain(since: number): void {
    // the last road to flood dries first
    [...FLOOD_ROADS].reverse().filter((road) => level.has(road)).forEach((road) => {
      const i = FLOOD_ROADS.indexOf(road);
      const wait = (FLOOD_ROADS.length - 1 - i) * DRAIN_GAP;
      if (since < wait) return;
      const depth = level.get(road)! - DT / RISE;
      if (depth < 0.5 && ours.has(road)) {
        reopen(road);
        state.line = `${roadName(road)} is open again.`;
      }
      if (depth <= 0) level.delete(road);
      else level.set(road, depth);
    });
  }

  return {
    get state() {
      return state;
    },

    start() {
      if ((state.phase === 'rising' || state.phase === 'draining') && generation === twin.generation) return;
      clear();
      homeAtStart = { timer: twin.timer.carsHome, smart: twin.smart.carsHome };
      state = idle();
      state.phase = 'rising';
      state.line = `Heavy rain. Water is rising near ${junctionName(FLOOD_SOURCE)}.`;
    },

    step() {
      if (state.phase === 'idle') return;
      // a reset rebuilt the cities: nothing left to reopen
      if (generation !== twin.generation) {
        clear();
        state = idle();
        return;
      }
      if (state.phase === 'over') return;
      state = { ...state, ambulance: state.ambulance && { timer: { ...state.ambulance.timer }, smart: { ...state.ambulance.smart } } };
      state.seconds = ++ticks * DT;

      // someone reopened one of our roads by hand: let it be
      const closedNow = twin.closedRoads();
      for (const road of ours) {
        if (!closedNow.includes(road)) {
          ours.delete(road);
          refused.add(road);
        }
      }

      if (!sent && ticks >= Math.round(FLOOD_AMBULANCE_AT / DT)) sendAmbulance();
      trackAmbulance();

      const amb = state.ambulance;
      const bothIn = !!amb && amb.timer.arrived && amb.smart.arrived;
      if (drainAt === null && ((bothIn && state.seconds >= DRAIN_MIN) || state.seconds >= DRAIN_MAX)) {
        drainAt = state.seconds;
        state.phase = 'draining';
        state.line = 'The rain has stopped. The water is draining.';
      }
      if (drainAt === null) rise();
      else drain(state.seconds - drainAt);

      state.water = Object.fromEntries(level);
      state.closed = [...ours];
      state.carsHome = {
        timer: twin.timer.carsHome - homeAtStart.timer,
        smart: twin.smart.carsHome - homeAtStart.smart,
      };

      const settled = !!amb && ((amb.timer.arrived && amb.smart.arrived) || givenUp());
      if (drainAt !== null && level.size === 0 && settled) {
        state.phase = 'over';
        state.line = 'The flood is over. Every road it closed is open again.';
        state.result = resultLine(amb, state.carsHome);
      }
    },

    stop() {
      if (state.phase === 'idle') return;
      if (generation === twin.generation) for (const road of [...ours]) reopen(road);
      clear();
      state = idle();
    },
  };
}
