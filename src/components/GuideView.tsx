import { Ambulance, Barricade, Info, Timer, TrafficSignal, type Icon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

function Sign({ icon: SignIcon, title, children }: { icon: Icon; title: string; children: ReactNode }) {
  return (
    <section className="plate p-6">
      <h3 className="flex items-center gap-3 text-xl font-extrabold">
        <SignIcon weight="fill" size={28} className="shrink-0 text-sign" aria-hidden />
        {title}
      </h3>
      <div className="mt-3 space-y-2 text-base leading-relaxed">{children}</div>
    </section>
  );
}

export function GuideView() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-8">
      <div className="plate plate-blue p-6 sm:p-8">
        <h2 className="text-3xl font-extrabold">How UrbanFlow works</h2>
        <p className="mt-2 text-base leading-relaxed">
          Two copies of the same simulated city run side by side. One uses ordinary timer lights, the other uses smart
          lights.
        </p>
      </div>

      <Sign icon={Timer} title="The problem with timers">
        <p>
          A timer light gives each direction 30 seconds of green and 3 seconds of yellow, then swaps. It does this even
          when the green road is empty and a queue is waiting on the other side.
        </p>
      </Sign>

      <Sign icon={TrafficSignal} title="How smart lights decide">
        <p>
          Each junction gives both directions a pressure score. Queued cars and long waits push it up. Moving cars count
          a little. A full road ahead pushes it down, much harder once that road is 85% full.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>A green lasts at least 8 seconds.</li>
          <li>
            After that, the light switches if cars are waiting on the other side and its pressure is more than 1.2 times
            the current one.
          </li>
          <li>After 45 seconds of green, it switches if anyone is on the other side.</li>
          <li>Every normal switch has 3 seconds of yellow.</li>
        </ul>
      </Sign>

      <Sign icon={Barricade} title="When a road closes">
        <p>
          In the smart city, cars that planned to use that road pick a new route straight away. In the timer city, they
          find out only when they reach it.
        </p>
        <p>A closure is refused if it would cut off a junction.</p>
      </Sign>

      <Sign icon={Ambulance} title="How an ambulance gets through">
        <p>
          Smart lights look ahead along the ambulance's route, at least two junctions, and turn its direction green
          before it arrives. Cross traffic gets a short 2 second yellow, and the green is held until the ambulance is
          through. Then normal rules return.
        </p>
        <p>Timer lights do not react to it.</p>
      </Sign>

      <Sign icon={Info} title="Fine print">
        <ul className="list-disc space-y-1 pl-5">
          <li>This is a simulated 4 by 4 grid. There is no real sensor data.</li>
          <li>One controller reads all the junctions.</li>
          <li>There are no pedestrians.</li>
          <li>When an entry road is full, arriving cars are not added.</li>
        </ul>
      </Sign>
    </div>
  );
}
