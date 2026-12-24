import type { Side } from '../sim/contract';

const COPY: Record<Side, { title: string; rule: string }> = {
  timer: { title: 'Timer lights', rule: 'Change every 30 s, no matter what' },
  smart: { title: 'Smart lights', rule: 'Change for whoever is waiting' },
};

interface SignPlateProps {
  side: Side;
  lostMinutes: number;
  carsHome: number;
}

export function SignPlate({ side, lostMinutes, carsHome }: SignPlateProps) {
  const { title, rule } = COPY[side];
  return (
    <section aria-label={title} className={`plate ${side === 'smart' ? 'plate-blue' : ''} flex w-full max-w-xl flex-wrap items-center justify-between gap-x-5 px-5 py-2.5`}>
      <div>
      <h2 className="text-xl font-extrabold leading-tight">{title}</h2>
      <p className="text-sm leading-tight">{rule}</p>
      </div>
      <dl className="flex gap-5 tabular-nums">
        <div className="flex flex-row-reverse items-baseline gap-1.5">
          <dt className="text-sm">min lost</dt>
          <dd className="text-3xl font-extrabold">{Math.round(lostMinutes)}</dd>
        </div>
        <div className="flex flex-row-reverse items-baseline gap-1.5">
          <dt className="text-sm">cars home</dt>
          <dd className="text-3xl font-extrabold">{carsHome}</dd>
        </div>
      </dl>
    </section>
  );
}
