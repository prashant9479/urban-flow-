import { useEffect, useRef, useState } from 'react';
import { createFlood, type Flood } from '../sim/flood';
import { greenAxis } from '../sim/junction';
import { FloodPlate } from './FloodPlate';
import { HandControl } from './HandControl';
import { soundEngine } from '../audio/soundEngine';
import { CityScene } from '../scene/CityScene';
import type { Callout as CalloutData, Side, Twin } from '../sim/contract';
import { CalloutTracker } from '../sim/insights';
import { Callout } from './Callout';
import { SignPlate } from './SignPlate';
import { junctionName } from '../sim/names';
import { readJunction, type JunctionNow } from '../sim/junction';
import { rankRoads } from '../sim/stress';
import { TWO_AMBULANCES, TwinSim, type AmbulancePair, type Challenge } from '../sim/twin';
import { useStressTest } from '../sim/useStressTest';
import { GameBar, GameScore } from './GamePlates';
import { JunctionPanel } from './JunctionPanel';
import { StressPlate } from './StressPlate';

export type StageMode = 'live' | 'game' | 'stress' | 'flood';
/** The crossing the player takes over if none is zoomed in */
const GAME_CROSSING = 'I-05';
/** A two-ambulance race stops waiting for a stuck one after this long */
const GIVE_UP_SEC = 300;

const SIDES: Side[] = ['timer', 'smart'];
const NO_CALLOUTS: Record<Side, CalloutData | null> = { timer: null, smart: null };

const panelWidth = (width: number) => Math.min(320, Math.round(width * 0.22));

const readStats = (twin: Twin) => ({
  timer: { lostMinutes: twin.timer.lostMinutes, carsHome: twin.timer.carsHome },
  smart: { lostMinutes: twin.smart.lostMinutes, carsHome: twin.smart.carsHome },
});

const pairOver = (pair: AmbulancePair) =>
  SIDES.every((side) => pair[side].every((run) => run.done || run.seconds >= GIVE_UP_SEC));

/** Seconds until the second ambulance was in; null if one never made it */
const bothIn = (pair: AmbulancePair, side: Side) =>
  pair[side].every((run) => run.done) ? Math.floor(Math.max(...pair[side].map((run) => run.seconds))) : null;

function pairResult(pair: AmbulancePair): string {
  const timer = bothIn(pair, 'timer');
  const smart = bothIn(pair, 'smart');
  const limit = `${GIVE_UP_SEC / 60} minutes`;
  if (timer === null && smart === null) return `Neither city got both ambulances there within ${limit}.`;
  if (timer === null) return `Smart lights got both ambulances there in ${smart} s. Timer lights had not after ${limit}.`;
  if (smart === null) return `Timer lights got both ambulances there in ${timer} s. Smart lights had not after ${limit}.`;
  if (smart === timer) return `Both cities got both ambulances there in ${smart} s.`;
  const [first, last] = smart < timer ? ['Smart', 'timer'] : ['Timer', 'smart'];
  return `${first} lights got both ambulances there ${Math.abs(timer - smart)} s sooner: ${Math.min(timer, smart)} s, against ${Math.max(timer, smart)} s with ${last} lights.`;
}

function PairClocks({ pair, onClose }: { pair: AmbulancePair; onClose: () => void }) {
  const over = pairOver(pair);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-3">
      <p className={over ? 'plate max-w-2xl px-5 py-3 text-center text-base font-extrabold' : 'sr-only'} role="status">
        {over ? pairResult(pair) : ''}
      </p>
      <div className="grid w-full grid-cols-2 items-start justify-items-center gap-3">
        {SIDES.map((side) => (
          <section key={side} className={`plate ${side === 'smart' ? 'plate-blue' : ''} px-5 py-3 text-center`}>
            <h2 className="text-base font-extrabold">{side === 'timer' ? 'Timer lights' : 'Smart lights'}</h2>
            <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2">
              {pair[side].map((run, i) => (
                <li key={TWO_AMBULANCES[i].name}>
                  <p className="text-sm font-extrabold">{TWO_AMBULANCES[i].name}</p>
                  <p className="text-sm">{TWO_AMBULANCES[i].trip}</p>
                  <p className="text-4xl font-extrabold tabular-nums">{Math.floor(run.done ? run.seconds : Math.min(run.seconds, GIVE_UP_SEC))} s</p>
                  <p className="text-sm font-extrabold">
                    {run.done ? 'Arrived' : run.seconds >= GIVE_UP_SEC ? 'Did not arrive' : 'On the way'}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <button
        type="button"
        onClick={onClose}
        className="pointer-events-auto min-h-11 rounded-xl bg-sign px-4 text-base font-extrabold text-white shadow-md hover:bg-sign-deep"
      >
        {over ? 'Close' : 'Stop watching'}
      </button>
    </div>
  );
}

interface CityStageProps {
  twin: TwinSim;
  mode: StageMode;
  onLeaveMode: () => void;
  blockMode: boolean;
  /** Road highlighted from the keyboard list */
  previewRoad: string | null;
  /** Goes up by one each time an ambulance is sent */
  race: number;
  /** The race has two ambulances */
  twoRace: boolean;
  /** Show the messages between lights */
  talking: boolean;
  onRaceEnd: () => void;
  onRoadClick: (corridorId: string) => void;
  onOpenCameras: (nodeId: string) => void;
}

export function CityStage({ twin, mode, onLeaveMode, blockMode, previewRoad, race, twoRace, talking, onRaceEnd, onRoadClick, onOpenCameras }: CityStageProps) {
  const [supported] = useState(() => CityScene.isSupported());
  const [stats, setStats] = useState(() => readStats(twin));
  const [callouts, setCallouts] = useState(NO_CALLOUTS);
  const [focus, setFocus] = useState<string | null>(null);
  const [layout, setLayout] = useState({ width: 1000, height: 600, signs: 110 });

  const hostRef = useRef<HTMLDivElement>(null);
  const signsRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CityScene | null>(null);
  const bubbleRefs = useRef<Record<Side, HTMLDivElement | null>>({ timer: null, smart: null });
  const live = useRef({ blockMode, onRoadClick, talking, mode, busy: false });
  live.current = { blockMode, onRoadClick, talking, mode, busy: false };
  const [floodState, setFloodState] = useState<Flood['state'] | null>(null);
  const floodRef = useRef<Flood | null>(null);

  useEffect(() => {
    sceneRef.current?.setTalking(mode === 'live' && (talking || race > 0));
  }, [talking, race, mode]);

  const [views, setViews] = useState<Record<Side, JunctionNow | null>>({ timer: null, smart: null });
  const [game, setGame] = useState<Challenge | null>(null);
  const [round, setRound] = useState(0);
  const stress = useStressTest(mode === 'stress', twin.demand);
  const ranked = mode === 'stress' && stress.results.length ? rankRoads(stress.results) : [];
  const gameCrossing = useRef(GAME_CROSSING);

  // the game: restart both cities together and zoom into the played crossing
  useEffect(() => {
    if (mode !== 'game') return;
    const { playing, speed } = twin;
    twin.startChallenge(gameCrossing.current);
    twin.playing = true;
    twin.speed = 1;
    setFocus(gameCrossing.current);
    setGame(twin.challenge);
    const keys = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      twin.pressSwitch();
    };
    window.addEventListener('keydown', keys);
    return () => {
      window.removeEventListener('keydown', keys);
      setFocus(null);
      setGame(null);
      twin.playing = playing;
      twin.speed = speed;
      if (twin.challenge) twin.reset();
    };
  }, [mode, round, twin]);

  // the flood: the same water rises in both cities
  useEffect(() => {
    if (mode !== 'flood') return;
    const { playing } = twin;
    const flood = createFlood(twin);
    floodRef.current = flood;
    setFocus(null);
    sceneRef.current?.focusJunction(null);
    twin.playing = true;
    const off = twin.onTick(flood.step);
    flood.start();
    sceneRef.current?.setFlood(flood);
    setFloodState(flood.state);
    const poll = window.setInterval(() => setFloodState(flood.state), 200);
    return () => {
      window.clearInterval(poll);
      off();
      flood.stop();
      sceneRef.current?.setFlood(null);
      floodRef.current = null;
      setFloodState(null);
      twin.playing = playing;
    };
  }, [mode, twin]);

  // the stress test: freeze the cars and look at the whole city
  useEffect(() => {
    if (mode !== 'stress') return;
    const { playing } = twin;
    twin.playing = false;
    setFocus(null);
    return () => {
      twin.playing = playing;
      sceneRef.current?.setStress(null);
      sceneRef.current?.setHoveredRoad(null);
    };
  }, [mode, twin]);

  useEffect(() => {
    const worst = ranked[0];
    if (mode !== 'stress' || !worst) return;
    // one scale for both cities, so the calmer one really looks calmer
    const top = Math.max(1, ...ranked.map((r) => r.timer));
    sceneRef.current?.setStress({
      timer: new Map(ranked.map((r) => [r.corridorId, r.timer / top])),
      smart: new Map(ranked.map((r) => [r.corridorId, r.smart / top])),
    });
    sceneRef.current?.setHoveredRoad(worst.corridorId);
  }, [mode, stress]);

  useEffect(() => {
    sceneRef.current?.setHoveredRoad(previewRoad);
  }, [previewRoad]);

  useEffect(() => {
    sceneRef.current?.focusJunction(focus);
    if (!focus) return;
    const back = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (live.current.mode === 'game') onLeaveMode();
      else setFocus(null);
    };
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, [focus]);

  const [clock, setClock] = useState<Record<Side, { seconds: number; done: boolean }> | null>(null);

  useEffect(() => {
    if (!race || twoRace) return;
    setFocus(null);
    sceneRef.current?.focusJunction(null);
    sceneRef.current?.setFollow(true);
    const generation = twin.generation;
    // the Ambulance situation sends its own at 45 s
    const now = twin.smart.engine.simTime;
    const start = twin.scenarioId === 'SC-03' && now < 45 ? 45 : now;
    const seen: Partial<Record<Side, string>> = {};
    const time = { timer: { seconds: 0, done: false }, smart: { seconds: 0, done: false } };
    let linger: number | undefined;
    const stop = () => {
      window.clearInterval(poll);
      window.clearTimeout(linger);
      sceneRef.current?.setFollow(false);
      setClock(null);
    };
    const finish = () => {
      stop();
      onRaceEnd();
    };
    const poll = window.setInterval(() => {
      if (twin.generation !== generation) return finish();
      for (const side of SIDES) {
        const engine = twin[side].engine;
        if (time[side].done) continue;
        time[side].seconds = Math.max(0, engine.simTime - start);
        const id = seen[side];
        // the newest one, in case an earlier ambulance is still on the road
        if (!id) seen[side] = [...engine.vehicleOrder].reverse().find((v) => engine.vehicles[v]?.type === 'EMERGENCY');
        else if (!engine.vehicles[id]) time[side].done = true;
      }
      setClock({ timer: { ...time.timer }, smart: { ...time.smart } });
      if (time.timer.done && time.smart.done && !linger) linger = window.setTimeout(finish, 6000);
    }, 100);
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      stop();
    };
  }, [race, twoRace, twin, onRaceEnd]);

  // two ambulances: the twin times them tick by tick, this only shows the stopwatches
  const [pairClock, setPairClock] = useState<AmbulancePair | null>(null);
  const stopRace = useRef(() => {});

  useEffect(() => {
    if (!race || !twoRace) return;
    setFocus(null);
    sceneRef.current?.focusJunction(null);
    sceneRef.current?.setFollow(true);
    const pair = twin.pair;
    let linger: number | undefined;
    const stop = () => {
      window.clearInterval(poll);
      window.clearTimeout(linger);
      sceneRef.current?.setFollow(false);
      setPairClock(null);
    };
    const finish = () => {
      stop();
      onRaceEnd();
    };
    const poll = window.setInterval(() => {
      // gone or replaced means the city was reset
      if (!pair || twin.pair !== pair) return finish();
      setPairClock({ ...pair });
      if (!linger && pairOver(pair)) linger = window.setTimeout(finish, 12000);
    }, 100);
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', escape);
    stopRace.current = finish;
    return () => {
      window.removeEventListener('keydown', escape);
      stop();
    };
  }, [race, twoRace, twin, onRaceEnd]);

  useEffect(() => {
    const read = () => {
      if (!focus) return;
      const style = (side: Side) => (twin.challenge ? (side === 'timer' ? 'you' : 'smart') : side);
      setViews({
        timer: readJunction(twin.timer.engine, twin.timer.signals!, focus, style('timer')),
        smart: readJunction(twin.smart.engine, twin.smart.signals!, focus, style('smart')),
      });
    };
    read();
    const poll = window.setInterval(read, 250);
    return () => window.clearInterval(poll);
  }, [focus, twin]);

  useEffect(() => {
    const stacked = layout.width < layout.height;
    sceneRef.current?.setPanel(focus && !stacked ? panelWidth(layout.width) : 0);
  }, [focus, layout.width, layout.height]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !supported) return;

    // A fresh canvas per mount, so a disposed WebGL context is never reused
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full touch-pan-y';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Two toy cities side by side: timer lights and smart lights');
    host.appendChild(canvas);

    const scene = new CityScene(canvas, {
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
    sceneRef.current = scene;
    scene.setTwin(twin);
    scene.setTalking(live.current.talking);

    const measure = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      const signs = signsRef.current?.offsetHeight ?? 110;
      scene.resize(width, height);
      scene.setInsets({ top: signs, bottom: 0 });
      setLayout({ width, height, signs });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    if (signsRef.current) observer.observe(signsRef.current);
    measure();

    const hitAt = (e: PointerEvent | MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return scene.pick(e.clientX - rect.left, e.clientY - rect.top);
    };
    canvas.addEventListener('pointermove', (e) => {
      const hit = hitAt(e);
      const road = hit?.kind === 'road' ? hit.id : null;
      if (live.current.mode !== 'live') return;
      scene.setHoveredRoad(road);
      canvas.style.cursor = hit?.kind === 'junction' || (road && live.current.blockMode) ? 'pointer' : 'default';
    });
    canvas.addEventListener('pointerleave', () => live.current.mode === 'live' && scene.setHoveredRoad(null));
    canvas.addEventListener('click', (e) => {
      if (live.current.mode !== 'live') return;
      const hit = hitAt(e);
      if (hit?.kind === 'junction') {
        gameCrossing.current = hit.id;
        setFocus(hit.id);
      }
      else if (hit?.kind === 'road' && live.current.blockMode) live.current.onRoadClick(hit.id);
    });

    let tracker = new CalloutTracker();
    let generation = twin.generation;
    let shown = NO_CALLOUTS;
    let last = performance.now();
    let lastPoll = 0;
    let frame = 0;
    let drawn = 0;

    const loop = (now: number) => {
      twin.advance((now - last) / 1000);
      last = now;
      if (!live.current.busy || drawn++ % 12 === 0) scene.render();

      if (now - lastPoll > 200) {
        lastPoll = now;
        if (twin.generation !== generation) {
          generation = twin.generation;
          tracker = new CalloutTracker();
        }
        shown = tracker.update(twin, now);
        setCallouts(shown);
        setStats(readStats(twin));
        setGame(twin.challenge && { ...twin.challenge });

        const engine = twin.smart.engine;
        const ambulances = engine.vehicleOrder.filter((id) => engine.vehicles[id]?.type === 'EMERGENCY').length;
        soundEngine.updateTrafficState(twin.playing, engine.vehicleOrder.length, ambulances);
      }

      for (const side of SIDES) {
        const callout = shown[side];
        const bubble = bubbleRefs.current[side];
        if (callout && bubble) {
          const { x, y } = scene.project(side, callout.nodeId);
          bubble.style.transform = `translate(${x}px, ${y}px)`;
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      soundEngine.updateTrafficState(false, 0, 0);
      scene.dispose();
      sceneRef.current = null;
      canvas.remove();
    };
  }, [twin, supported]);

  // workers need the processor more than the frozen city does
  live.current.busy = mode === 'stress' && stress.total > 0 && stress.done < stress.total;

  if (!supported) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <p className="plate max-w-md px-6 py-5 text-center text-base">
          This browser can't draw the 3D city (WebGL is off or missing). Open the Results tab to compare the two kinds
          of light.
        </p>
      </div>
    );
  }

  // Cities stack when the canvas is taller than it is wide (same rule as the scene)
  const stacked = layout.width < layout.height;
  const lowerSignTop = layout.signs + (layout.height - layout.signs) / 2;

  return (
    <div ref={hostRef} className="relative min-h-[640px] flex-1 overflow-hidden lg:min-h-0">
      <div
        ref={signsRef}
        className={`pointer-events-none absolute inset-x-0 top-0 z-10 grid justify-items-center gap-3 px-3 pt-2 ${
          stacked ? 'grid-cols-1' : 'grid-cols-2'
        }`}
      >
        {game ? <GameScore game={game} side="timer" /> : <SignPlate side="timer" {...stats.timer} />}
        {!stacked && (game ? <GameScore game={game} side="smart" /> : <SignPlate side="smart" {...stats.smart} />)}
      </div>
      {stacked && (
        <div className="pointer-events-none absolute inset-x-0 z-10 flex justify-center px-3" style={{ top: lowerSignTop }}>
          {game ? <GameScore game={game} side="smart" /> : <SignPlate side="smart" {...stats.smart} />}
        </div>
      )}
      {clock && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 grid grid-cols-2 justify-items-center gap-3 px-3" role="status">
          {SIDES.map((side) => (
            <div key={side} className={`plate ${side === 'smart' ? 'plate-blue' : ''} px-6 py-2.5 text-center`}>
              <p className="text-base font-extrabold">
                {clock[side].done ? 'Ambulance arrived' : 'Ambulance on the way'}
              </p>
              <p className="text-5xl font-extrabold tabular-nums">{Math.floor(clock[side].seconds)} s</p>
            </div>
          ))}
        </div>
      )}
      {pairClock && <PairClocks pair={pairClock} onClose={() => stopRace.current()} />}
      {mode === 'live' && talking && !clock && !pairClock && !focus && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 grid grid-cols-2 justify-items-center gap-3 px-3">
          <p className="plate px-5 py-3 text-base font-extrabold">Timer lights tell each other nothing.</p>
          <ul className="plate plate-blue flex flex-wrap justify-center gap-x-4 gap-y-1 px-5 py-3 text-sm font-extrabold">
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-3 rounded-full bg-stuck" />
              I'm full, hold back
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-3 rounded-full bg-white" />
              Ambulance coming
            </li>
          </ul>
        </div>
      )}
      {focus && mode === 'live' && (
        <div className="absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
          <div className="plate flex flex-wrap items-center justify-center gap-4 px-5 py-2.5">
            <p className="text-base font-extrabold">{junctionName(focus)}</p>
            <button
              type="button"
              onClick={() => setFocus(null)}
              className="relative z-10 min-h-11 rounded-xl bg-sign px-4 text-base font-extrabold text-white hover:bg-sign-deep"
            >
              Back to city
            </button>
            <button
              type="button"
              onClick={() => onOpenCameras(focus)}
              className="relative z-10 min-h-11 rounded-xl bg-sign px-4 text-base font-extrabold text-white hover:bg-sign-deep"
            >
              See its cameras
            </button>
          </div>
        </div>
      )}
      {focus && SIDES.map((side) => {
        const now = views[side];
        if (!now) return null;
        const title = game ? (side === 'timer' ? 'Your light' : "UrbanFlow's light") : side === 'timer' ? 'Timer light' : 'Smart light';
        const place = stacked
          ? { left: 8, right: 8, height: 210, top: side === 'timer' ? lowerSignTop - 218 : layout.height - 290 }
          : { width: panelWidth(layout.width) - 8, right: side === 'timer' ? layout.width / 2 + 6 : 6, top: layout.signs + 8, bottom: 96 };
        return (
          <div key={side} className="absolute z-20" style={place}>
            <JunctionPanel title={title} smart={side === 'smart'} now={now} />
          </div>
        );
      })}
      {game && <GameBar game={game} onSwitch={() => twin.pressSwitch()} onAgain={() => setRound((n) => n + 1)} onLeave={onLeaveMode} />}
      {game && (
        <div className="absolute bottom-24 left-3 z-30">
          <HandControl
            nodeId={game.nodeId}
            green={greenAxis(twin.timer.engine.graph.intersections[game.nodeId].currentPhase)}
            onSwitch={() => twin.pressSwitch()}
          />
        </div>
      )}
      {mode === 'flood' && floodState && <FloodPlate flood={floodState} onStop={onLeaveMode} />}
      {mode === 'stress' && <StressPlate state={stress} ranked={ranked} onLeave={onLeaveMode} />}
      {mode === 'live' && SIDES.map((side) => (
        <Callout
          key={side}
          callout={callouts[side]}
          ref={(el) => {
            bubbleRefs.current[side] = el;
          }}
        />
      ))}
    </div>
  );
}
