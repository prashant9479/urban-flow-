import React from 'react';
import { Activity, BarChart3, BookOpen, Volume2, VolumeX } from 'lucide-react';

export type ActiveTab = 'live' | 'benchmark' | 'guide';

interface HeaderProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  simTime: number;
  activeVehicles: number;
  mode: 'FIXED_BASELINE' | 'ADAPTIVE_COORDINATED';
  soundEnabled: boolean;
  onToggleSound: () => void;
}

export function formatSimTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  simTime,
  activeVehicles,
  mode,
  soundEnabled,
  onToggleSound,
}) => {
  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'live', label: 'Live Map', icon: <Activity className="w-3.5 h-3.5" /> },
    {
      id: 'benchmark',
      label: 'Compare Results',
      icon: <BarChart3 className="w-3.5 h-3.5" />,
    },
    { id: 'guide', label: 'How It Works', icon: <BookOpen className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="border-b border-[#E4DDD0] bg-[#FFFFFF]/90 backdrop-blur-sm sticky top-0 z-30 shrink-0">
      <div className="max-w-[1480px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-8 h-8 rounded-md border border-[#E4DDD0] bg-[#F6F3EC] flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4">
              <line
                x1="12"
                y1="2"
                x2="12"
                y2="22"
                stroke="#1C1B18"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <line
                x1="2"
                y1="12"
                x2="22"
                y2="12"
                stroke="#1C1B18"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx="12" cy="12" r="3.4" fill="#2D5A4C" />
              <circle cx="18.5" cy="12" r="1.8" fill="#C84B31" />
            </svg>
          </div>
          <div className="flex items-baseline gap-2.5 truncate">
            <h1 className="font-serif text-2xl tracking-tight text-[#1C1B18] leading-none">
              UrbanFlow
            </h1>
            <span className="hidden lg:inline-block text-xs font-medium text-[#615D54] border-l border-[#E4DDD0] pl-2.5 whitespace-nowrap">
              Smart City Traffic Simulator
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-2 text-xs font-mono tabular-nums text-[#615D54] bg-[#F6F3EC] border border-[#E4DDD0] rounded-md px-2.5 py-1 whitespace-nowrap shrink-0">
            <span
              className={`w-2 h-2 rounded-full ${
                mode === 'ADAPTIVE_COORDINATED' ? 'bg-[#2D5A4C]' : 'bg-[#D49A3A]'
              }`}
            />
            <span>{formatSimTime(simTime)}</span>
            <span className="text-[#E4DDD0]">|</span>
            <span>{activeVehicles} cars</span>
          </div>

          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute sound effects' : 'Enable traffic & siren sound'}
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              soundEnabled
                ? 'bg-[#FFFFFF] border-[#E4DDD0] text-[#1C1B18] hover:bg-[#F6F3EC]'
                : 'bg-[#F6F3EC] border-[#E4DDD0] text-[#615D54] hover:text-[#1C1B18]'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#2D5A4C]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {soundEnabled ? 'Sound On' : 'Muted'}
            </span>
          </button>

          <nav
            aria-label="Primary sections"
            className="flex items-center bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg p-0.5 shrink-0"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#FFFFFF] text-[#1C1B18] shadow-xs border border-[#E4DDD0]/80'
                      : 'text-[#615D54] hover:text-[#1C1B18]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
};
