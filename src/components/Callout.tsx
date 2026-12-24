import { forwardRef } from 'react';
import type { Callout as CalloutData } from '../sim/contract';

/** Speech bubble anchored above a junction. The stage moves it every frame via the ref. */
export const Callout = forwardRef<HTMLDivElement, { callout: CalloutData | null }>(
  function Callout({ callout }, ref) {
    return (
      <div ref={ref} className="pointer-events-none absolute left-0 top-0 z-10" role="status">
        {callout && (
          <div className="relative w-max max-w-56 -translate-x-1/2 -translate-y-[calc(100%+14px)]">
            <p
              className={`plate ${callout.side === 'smart' ? 'plate-blue' : ''} px-4 py-2.5 text-sm font-extrabold leading-snug`}
            >
              {callout.text}
            </p>
            <span
              aria-hidden="true"
              className={`absolute left-1/2 top-full -translate-x-1/2 border-x-8 border-t-8 border-x-transparent ${
                callout.side === 'smart' ? 'border-t-sign' : 'border-t-plate'
              }`}
            />
          </div>
        )}
      </div>
    );
  }
);
