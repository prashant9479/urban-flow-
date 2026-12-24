/** One comparison drawn as two roads; road length is proportional to the measured value. */
interface RoadCompareProps {
  title: string;
  timer: number;
  smart: number;
  format: (value: number) => string;
  /** Plain sentence saying who did better, computed by the caller */
  verdict: string;
}

function Road({ label, value, max, text, smart }: {
  label: string;
  value: number;
  max: number;
  text: string;
  smart: boolean;
}) {
  const length = max > 0 ? Math.max(6, (value / max) * 100) : 6;
  return (
    <div className="grid grid-cols-[1fr_auto] sm:grid-cols-[7.5rem_minmax(0,1fr)_7rem] items-center gap-x-3 gap-y-1">
      <span className="text-sm text-ink-soft">{label}</span>
      <span className="text-right text-lg font-extrabold tabular-nums sm:order-3">{text}</span>
      <div className="col-span-2 sm:col-span-1 sm:order-2" aria-hidden="true">
        <div className="relative h-6 rounded-md bg-[#46535f]" style={{ width: `${length}%` }}>
          <div className="absolute inset-x-2 top-1/2 border-t-2 border-dashed border-white/60" />
          <span
            className={`absolute right-1 top-1 h-4 w-6 rounded ${smart ? 'bg-moving' : 'bg-white'}`}
          />
        </div>
      </div>
    </div>
  );
}

export function RoadCompare({ title, timer, smart, format, verdict }: RoadCompareProps) {
  const max = Math.max(timer, smart);
  return (
    <section className="space-y-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-lg font-extrabold">{title}</h3>
        <p className="text-sm text-ink-soft">{verdict}</p>
      </div>
      <Road label="Timer lights" value={timer} max={max} text={format(timer)} smart={false} />
      <Road label="Smart lights" value={smart} max={max} text={format(smart)} smart />
    </section>
  );
}
