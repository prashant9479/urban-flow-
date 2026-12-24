import React from 'react';
import { GitBranch, Layers, ShieldAlert, Siren } from 'lucide-react';

export const GuideView: React.FC = () => {
  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8">
      {/* Editorial Intro */}
      <section className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-6 sm:p-8">
        <span className="text-[11px] uppercase tracking-wider text-[#C84B31] font-semibold">
          Simple Guide
        </span>
        <h2 className="font-serif text-3xl sm:text-4xl text-[#1C1B18] mt-1">
          How UrbanFlow Works
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[#615D54]">
          Normal traffic lights run on blind timers—often keeping a light green
          for an empty street or sending cars into an already jammed block.{' '}
          <strong className="text-[#1C1B18]">UrbanFlow</strong> connects every
          intersection in the city so lights adapt to real-time traffic, cars
          detour around blocked roads, and ambulances get an instant green
          corridor.
        </p>
      </section>

      {/* How to Try It Out */}
      <section className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-6">
        <h3 className="font-serif text-2xl text-[#1C1B18] mb-4">
          Try It in 3 Easy Steps
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg p-4">
            <div className="font-mono text-xs font-semibold text-[#C84B31] mb-1">
              01 / PICK A SCENARIO
            </div>
            <p className="text-xs leading-relaxed text-[#1C1B18]">
              Use the <strong>Choose a Traffic Scenario</strong> menu on the
              right to test <em>Morning Rush Hour</em>,{' '}
              <em>Sudden Road Closure</em>, or <em>Ambulance Emergency</em>.
            </p>
          </div>
          <div className="bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg p-4">
            <div className="font-mono text-xs font-semibold text-[#2D5A4C] mb-1">
              02 / COMPARE MODES
            </div>
            <p className="text-xs leading-relaxed text-[#1C1B18]">
              Switch between <strong>Standard Timers</strong> and{' '}
              <strong>UrbanFlow Smart</strong>, or open{' '}
              <strong>Compare Results</strong> to run a fair 3-minute test with
              identical traffic.
            </p>
          </div>
          <div className="bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg p-4">
            <div className="font-mono text-xs font-semibold text-[#D49A3A] mb-1">
              03 / TEST EMERGENCIES
            </div>
            <p className="text-xs leading-relaxed text-[#1C1B18]">
              Click any street on the map to block or reopen it, drag{' '}
              <strong>Traffic Volume</strong> higher, or click{' '}
              <strong>+ Send Ambulance</strong> to watch the green wave in
              action.
            </p>
          </div>
        </div>
      </section>

      {/* Three Smart Layers */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-5">
          <div className="w-8 h-8 rounded-lg bg-[#2D5A4C]/10 text-[#2D5A4C] flex items-center justify-center mb-3">
            <Layers className="w-4 h-4" />
          </div>
          <h4 className="font-serif text-xl text-[#1C1B18]">
            Smart Signal Timing
          </h4>
          <p className="mt-2 text-xs leading-relaxed text-[#615D54]">
            Each traffic light checks how many cars are waiting, how long
            they&apos;ve waited (never more than 45s on a side street), and
            whether the next block ahead is already full—preventing intersection
            gridlock before it starts.
          </p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-5">
          <div className="w-8 h-8 rounded-lg bg-[#D49A3A]/15 text-[#9B6B1D] flex items-center justify-center mb-3">
            <GitBranch className="w-4 h-4" />
          </div>
          <h4 className="font-serif text-xl text-[#1C1B18]">
            Automatic Detours
          </h4>
          <p className="mt-2 text-xs leading-relaxed text-[#615D54]">
            When a street is blocked or heavily congested, cars immediately
            recalculate a faster detour around the jam. A built-in safety check
            ensures you can&apos;t accidentally cut off an intersection
            completely.
          </p>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-5">
          <div className="w-8 h-8 rounded-lg bg-[#C84B31]/12 text-[#C84B31] flex items-center justify-center mb-3">
            <Siren className="w-4 h-4" />
          </div>
          <h4 className="font-serif text-xl text-[#1C1B18]">
            Ambulance Green Wave
          </h4>
          <p className="mt-2 text-xs leading-relaxed text-[#615D54]">
            Active ambulances reserve green lights two intersections ahead of
            where they are driving—clearing waiting cars out of the way and
            returning lights to normal balance as soon as the ambulance passes.
          </p>
        </div>
      </section>

      {/* Assumptions & Limitations */}
      <section className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-6">
        <div className="flex items-center gap-2 mb-3">
          <ShieldAlert className="w-4 h-4 text-[#615D54]" />
          <h3 className="font-serif text-2xl text-[#1C1B18]">
            How the Simulation Is Modeled
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs leading-relaxed text-[#615D54]">
          <div>
            <h4 className="font-semibold text-[#1C1B18] uppercase tracking-wider text-[11px] mb-1.5">
              Built-In Rules
            </h4>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                Cars accelerate, brake smoothly, and keep a safe distance from
                the vehicle ahead at every 0.1-second step.
              </li>
              <li>
                Each city block is 160m long with two-way traffic and a 50 km/h
                speed limit.
              </li>
              <li>
                In UrbanFlow Smart mode, vehicles recalculate faster detours
                immediately when a street closes; in Standard Timers mode,
                vehicles only reroute upon reaching the blocked intersection.
              </li>
            </ul>
          </div>
          <div>
            <h4 className="font-semibold text-[#1C1B18] uppercase tracking-wider text-[11px] mb-1.5">
              Scope &amp; Real-World Notes
            </h4>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                Focuses on vehicle flow across a 4×4 intersection grid without
                pedestrian crossings or multi-lane weaving.
              </li>
              <li>
                Real-world intersections would read queue lengths from road
                sensors or traffic cameras, falling back to standard timers if a
                sensor goes offline.
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
