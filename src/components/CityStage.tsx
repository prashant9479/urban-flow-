import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { CityScene } from '../scene/CityScene';
import type { Callout as CalloutData, Side, Twin } from '../sim/contract';
import { CalloutTracker } from '../sim/insights';
import { Callout } from './Callout';
import { SignPlate } from './SignPlate';
import { junctionName } from '../sim/names';

const SIDES: Side[] = ['timer', 'smart'];
const NO_CALLOUTS: Record<Side, CalloutData | null> = { timer: null, smart: null };

const readStats = (twin: Twin) => ({
  timer: { lostMinutes: twin.timer.lostMinutes, carsHome: twin.timer.carsHome },
  smart: { lostMinutes: twin.smart.lostMinutes, carsHome: twin.smart.carsHome },
});

interface CityStageProps {
  twin: Twin;
  blockMode: boolean;
  /** Road highlighted from the keyboard list */
  previewRoad: string | null;
  onRoadClick: (corridorId: string) => void;
}

export function CityStage({ twin, blockMode, previewRoad, onRoadClick }: CityStageProps) {
  const [supported] = useState(() => CityScene.isSupported());
  const [stats, setStats] = useState(() => readStats(twin));
  const [callouts, setCallouts] = useState(NO_CALLOUTS);
  const [focus, setFocus] = useState<string | null>(null);
  const [layout, setLayout] = useState({ width: 1000, height: 600, signs: 110 });

  const hostRef = useRef<HTMLDivElement>(null);
  const signsRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CityScene | null>(null);
  const bubbleRefs = useRef<Record<Side, HTMLDivElement | null>>({ timer: null, smart: null });
  const live = useRef({ blockMode, onRoadClick });
  live.current = { blockMode, onRoadClick };

  useEffect(() => {
    sceneRef.current?.setHoveredRoad(previewRoad);
  }, [previewRoad]);

  useEffect(() => {
    sceneRef.current?.focusJunction(focus);
    if (!focus) return;
    const back = (e: KeyboardEvent) => e.key === 'Escape' && setFocus(null);
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, [focus]);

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
      scene.setHoveredRoad(road);
      canvas.style.cursor = hit?.kind === 'junction' || (road && live.current.blockMode) ? 'pointer' : 'default';
    });
    canvas.addEventListener('pointerleave', () => scene.setHoveredRoad(null));
    canvas.addEventListener('click', (e) => {
      const hit = hitAt(e);
      if (hit?.kind === 'junction') setFocus(hit.id);
      else if (hit?.kind === 'road' && live.current.blockMode) live.current.onRoadClick(hit.id);
    });

    let tracker = new CalloutTracker();
    let generation = twin.generation;
    let shown = NO_CALLOUTS;
    let last = performance.now();
    let lastPoll = 0;
    let frame = 0;

    const loop = (now: number) => {
      twin.advance((now - last) / 1000);
      last = now;
      scene.render();

      if (now - lastPoll > 200) {
        lastPoll = now;
        if (twin.generation !== generation) {
          generation = twin.generation;
          tracker = new CalloutTracker();
        }
        shown = tracker.update(twin, now);
        setCallouts(shown);
        setStats(readStats(twin));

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
        <SignPlate side="timer" {...stats.timer} />
        {!stacked && <SignPlate side="smart" {...stats.smart} />}
      </div>
      {stacked && (
        <div className="pointer-events-none absolute inset-x-0 z-10 flex justify-center px-3" style={{ top: lowerSignTop }}>
          <SignPlate side="smart" {...stats.smart} />
        </div>
      )}
      {focus && (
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
          </div>
        </div>
      )}
      {SIDES.map((side) => (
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
