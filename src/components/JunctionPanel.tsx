import type { JunctionNow, Lamp } from '../sim/junction';

const LAMPS: Lamp[] = ['red', 'yellow', 'green'];
const LIT: Record<Lamp, string> = { red: 'bg-stuck', yellow: 'bg-waiting', green: 'bg-[#17c37b]' };
const WORD: Record<Lamp, string> = { red: 'Stop', yellow: 'Slow', green: 'Go' };

/** The four lights of one crossing, why they show what they do, and what just happened */
export function JunctionPanel({ title, smart, now }: { title: string; smart: boolean; now: JunctionNow }) {
  return (
    <section aria-label={title} className={`plate ${smart ? 'plate-blue' : ''} flex h-full flex-col p-2`}>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <h3 className="text-base font-extrabold">{title}</h3>
        <ul className="mt-2 grid grid-cols-2 gap-2">
          {now.approaches.map((a) => (
            <li key={a.from} className="rounded-lg bg-ink px-2 py-1.5 text-white">
              <span aria-hidden="true" className="flex gap-1">
                {LAMPS.map((lamp) => (
                  <span key={lamp} className={`size-3.5 rounded-full ${a.lamp === lamp ? LIT[lamp] : 'bg-white/15'}`} />
                ))}
              </span>
              <span className="mt-1 block text-sm leading-tight">
                From {a.from}: {WORD[a.lamp]}, {a.waiting} waiting
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-base font-extrabold leading-snug">{now.why}</p>
        {now.changes.length > 0 && (
          <>
            <h4 className="mt-3 text-sm font-extrabold">What happened</h4>
            <ol className="mt-1 space-y-1.5 text-sm leading-snug">
              {now.changes.map((c, i) => (
                <li key={i}>
                  <span className="font-extrabold">{c.ago} s ago.</span> {c.text}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}
