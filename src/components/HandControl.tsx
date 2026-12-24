/** "Be the traffic police": hold your hand over a road in the webcam preview to give it the green. */
import { useEffect, useRef, useState } from 'react';
import { HandDetector, ZONES, type HandZone } from '../sim/handZones';
import { roadOf, type Axis } from '../sim/junction';

export interface HandControlProps {
  nodeId: string;
  /** the road that has green now, or null while the light is yellow */
  green: Axis | null;
  /** toggles the light */
  onSwitch: () => void;
}

const W = 64;
const H = 48;
const SIDES: HandZone[] = ['left', 'right'];
/** left of the mirrored picture is the avenue (up and down), right is the road */
const AXIS: Record<HandZone, Axis> = { left: 'NS', right: 'EW' };
const BUTTON = 'relative z-10 min-h-11 rounded-xl px-4 text-base font-extrabold';

type Camera = 'off' | 'asking' | 'on';

function problem(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera not allowed. The button still works.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found. The button still works.';
  return 'The camera could not start. Another app may be using it. The button still works.';
}

export function HandControl({ nodeId, green, onSwitch }: HandControlProps) {
  const [camera, setCamera] = useState<Camera>('off');
  const [message, setMessage] = useState('');
  const [hand, setHand] = useState({ zone: null as HandZone | null, progress: 0, hint: '' });
  const [aspect, setAspect] = useState(4 / 3);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef(0);
  const checkTimer = useRef(0);
  const latest = useRef({ nodeId, green, onSwitch });
  latest.current = { nodeId, green, onSwitch };

  const release = () => {
    request.current++;
    window.clearTimeout(checkTimer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };

  const stop = (why = '') => {
    release();
    setCamera('off');
    setHand({ zone: null, progress: 0, hint: '' });
    setMessage(why);
  };

  useEffect(() => release, []);
  useEffect(() => setMessage(''), [nodeId]);

  const start = async () => {
    release();
    const mine = request.current;
    setMessage('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage('No camera available in this browser. The button still works.');
      return;
    }
    setCamera('asking');
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false,
      });
      if (mine !== request.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      media.getVideoTracks()[0]?.addEventListener('ended', () => stop('The camera stopped. The button still works.'));
      setCamera('on');
    } catch (error) {
      if (mine === request.current) stop(problem(error));
    }
  };

  const give = (side: HandZone) => {
    const { nodeId, green, onSwitch } = latest.current;
    const axis = AXIS[side];
    const road = roadOf(nodeId, axis);
    window.clearTimeout(checkTimer.current);
    if (green === axis) return setMessage(`${road} already has the green.`);
    if (green === null) return setMessage('The light is changing. Take your hand out and try again.');
    onSwitch();
    setMessage(`Asking for green on ${road}.`);
    checkTimer.current = window.setTimeout(() => {
      const ignored = latest.current.green === green;
      setMessage(
        ignored
          ? 'The light did not change, it had only just changed. Wait a few seconds and try again.'
          : `Switching to ${road}.`
      );
    }, 500);
  };

  useEffect(() => {
    const el = video.current;
    if (camera !== 'on' || !el) return;
    el.srcObject = stream.current;
    el.play().catch(() => {});

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const draw = canvas.getContext('2d', { willReadFrequently: true });
    if (!draw) return;
    // mirrored, so left in the detector is left on screen
    draw.setTransform(-1, 0, 0, 1, W, 0);
    const detector = new HandDetector(W, H);
    const grey = new Uint8ClampedArray(W * H);

    const timer = window.setInterval(() => {
      if (el.readyState < 2) return;
      draw.drawImage(el, 0, 0, W, H);
      const rgba = draw.getImageData(0, 0, W, H).data;
      for (let i = 0; i < grey.length; i++) {
        grey[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
      }
      const reading = detector.update(grey, performance.now());
      const hint = {
        starting: 'Getting ready. Keep your hands out of the boxes.',
        ready: 'Hold your hand over a road.',
        both: 'One hand at a time.',
        'bright-change': 'The whole picture changed. Hold on.',
        'take-out': 'Take your hand out to go again.',
      }[reading.status];
      setHand({ zone: reading.zone, progress: reading.progress, hint });
      if (reading.fire) give(reading.fire);
    }, 66);

    return () => {
      window.clearInterval(timer);
      el.srcObject = null;
    };
  }, [camera]);

  return (
    <section className="plate flex w-72 max-w-full flex-col gap-2 p-3" aria-label="Control the light with your hand">
      <h2 className="text-base font-extrabold">Be the traffic police</h2>

      {camera === 'on' && (
        <>
          <div className="relative z-10 overflow-hidden rounded-lg bg-ink" style={{ aspectRatio: aspect }}>
            <video
              ref={video}
              muted
              playsInline
              aria-label="Your camera, mirrored"
              onLoadedMetadata={(e) => {
                const { videoWidth, videoHeight } = e.currentTarget;
                if (videoWidth && videoHeight) setAspect(videoWidth / videoHeight);
              }}
              className="size-full -scale-x-100"
            />
            {SIDES.map((side) => {
              const box = ZONES[side];
              const axis = AXIS[side];
              const progress = hand.zone === side ? hand.progress : 0;
              return (
                <div
                  key={side}
                  className={`absolute overflow-hidden rounded-lg border-3 ${
                    hand.zone === side ? 'border-waiting' : 'border-white'
                  }`}
                  style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
                >
                  <div
                    className="absolute inset-x-0 bottom-0 bg-sign/60 transition-[height] duration-75 motion-reduce:transition-none"
                    style={{ height: `${progress * 100}%` }}
                  />
                  <p className="absolute inset-x-0 top-0 bg-white px-1 text-center text-sm font-extrabold leading-tight text-ink">
                    {roadOf(nodeId, axis)}
                    {green === axis && <span className="block">Green now</span>}
                  </p>
                </div>
              );
            })}
          </div>
          <div
            role="progressbar"
            aria-label="Hand hold"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(hand.progress * 100)}
            className="relative z-10 h-2 overflow-hidden rounded-full bg-line"
          >
            <div className="h-full bg-sign" style={{ width: `${hand.progress * 100}%` }} />
          </div>
          <p className="text-sm">{hand.hint}</p>
        </>
      )}

      <p className="text-sm font-extrabold empty:hidden" role="status">
        {message}
      </p>

      {camera === 'on' ? (
        <button type="button" onClick={() => stop()} className={`${BUTTON} border-2 border-line bg-plate hover:border-sign`}>
          Stop camera
        </button>
      ) : (
        <button
          type="button"
          onClick={start}
          disabled={camera === 'asking'}
          className={`${BUTTON} bg-sign text-white hover:bg-sign-deep disabled:opacity-60`}
        >
          {camera === 'asking' ? 'Waiting for the camera' : 'Use my hand'}
        </button>
      )}
      <p className="text-sm">Video stays on this computer. It is not saved or sent.</p>
    </section>
  );
}
