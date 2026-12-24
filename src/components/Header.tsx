import { SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react';

export type ActiveTab = 'city' | 'control' | 'results' | 'guide';

export function formatSimTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const TABS: { id: ActiveTab; label: string }[] = [
  { id: 'city', label: 'City' },
  { id: 'control', label: 'Control room' },
  { id: 'results', label: 'Results' },
  { id: 'guide', label: 'How it works' },
];

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  soundOn: boolean;
  onToggleSound: () => void;
}

export function Header({ activeTab, onSelectTab, soundOn, onToggleSound }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-plate px-4 py-2 shadow-sm shrink-0">
      <div className="flex items-baseline gap-4">
        <h1 className="text-2xl font-extrabold text-sign">UrbanFlow</h1>
        <p className="hidden xl:block text-base text-ink-soft">
          Two identical cities. Same traffic. Only the lights are different.
        </p>
      </div>
      <div className="flex items-center gap-1">
        <nav aria-label="Main" className="flex gap-1">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={activeTab === tab.id ? 'page' : undefined}
              onClick={() => onSelectTab(tab.id)}
              className={`min-h-11 rounded-xl px-3 text-base font-extrabold ${
                activeTab === tab.id ? 'bg-sign text-white' : 'text-ink hover:bg-sky/40'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
        <button
          type="button"
          aria-pressed={soundOn}
          onClick={onToggleSound}
          className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-base hover:bg-sky/40"
        >
          {soundOn ? <SpeakerHigh weight="fill" size={20} /> : <SpeakerSlash weight="fill" size={20} />}
          <span>{soundOn ? 'Sound on' : 'Sound off'}</span>
        </button>
      </div>
    </header>
  );
}
