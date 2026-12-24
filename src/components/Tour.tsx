import { useEffect, useRef, useState } from 'react';

const KEY = 'urban-flow:tour-seen';

export const tourSeen = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

const STEPS = [
  {
    title: 'Two cities, one difference',
    body: ['Two identical cities. Same traffic. Only the lights are different.'],
  },
  {
    title: 'Read the two signs',
    body: [
      'The left city runs on a timer. The right city has smart lights.',
      'Each sign shows minutes lost in traffic and cars that got home. Fewer minutes and more cars home is better.',
    ],
  },
  {
    title: 'Look inside a crossing',
    body: ['Click any crossing to zoom in and see what its lights are doing.'],
  },
  {
    title: 'Now try to break it',
    body: [
      'Block a road: close a street in the cities.',
      'Send ambulance: watch it cross town.',
      'Lights talking: turn on messages between the lights.',
      'Beat the smart light: play against it yourself.',
      'Weakest road: run the stress test.',
    ],
  },
];

const BUTTON = 'min-h-11 min-w-20 rounded-xl px-4 text-base font-extrabold';
const PLAIN = `${BUTTON} border-2 border-line bg-plate hover:border-sign`;

export function Tour({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const { title, body } = STEPS[step];
  const last = step === STEPS.length - 1;

  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    next.current?.focus();
    return () => el?.close();
  }, []);

  const finish = () => {
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // storage blocked: the tour just shows again next visit
    }
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="tour-title"
      onCancel={(e) => {
        e.preventDefault();
        finish();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          finish();
        }
      }}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] bg-transparent p-2 text-ink backdrop:bg-ink/60"
    >
      <div className="plate px-6 py-6">
        <div aria-live="polite">
          <p className="text-sm text-ink-soft">
            Step {step + 1} of {STEPS.length}
          </p>
          <h2 id="tour-title" className="mb-3 text-2xl font-extrabold text-sign">
            {title}
          </h2>
          <div className="space-y-2 text-base">
            {body.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>

        <div className="relative z-10 mt-5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={finish} className={`${PLAIN} mr-auto`}>
            Skip
          </button>
          {step > 0 && (
            <button
              type="button"
              onClick={() => {
                setStep(step - 1);
                // Back disappears on step 1, so keep focus inside the dialog
                if (step === 1) next.current?.focus();
              }}
              className={PLAIN}
            >
              Back
            </button>
          )}
          <button
            ref={next}
            type="button"
            onClick={() => (last ? finish() : setStep(step + 1))}
            className={`${BUTTON} bg-sign text-white hover:bg-sign-deep`}
          >
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
