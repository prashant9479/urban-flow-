import React from 'react';
import {
  Ambulance,
  Ban,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { SCENARIO_LIST, SCENARIOS } from '../engine/scenarios';
import type {
  ControlMode,
  EventLogEntry,
  ScenarioId,
} from '../engine/types';
import { formatSimTime } from './Header';

interface ControlPanelProps {
  mode: ControlMode;
  scenarioId: ScenarioId;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  demandMultiplier: number;
  roadClosureMode: boolean;
  closedCorridorCount: number;
  events: EventLogEntry[];
  onChangeMode: (mode: ControlMode) => void;
  onChangeScenario: (id: ScenarioId) => void;
  onTogglePlay: () => void;
  onChangeSpeed: (speed: 1 | 2 | 4) => void;
  onReset: () => void;
  onDispatchEmergency: () => void;
  onToggleRoadClosureMode: () => void;
  onChangeDemandMultiplier: (val: number) => void;
  onRunBenchmarkShortcut: () => void;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  mode,
  scenarioId,
  isPlaying,
  speed,
  demandMultiplier,
  roadClosureMode,
  closedCorridorCount,
  events,
  onChangeMode,
  onChangeScenario,
  onTogglePlay,
  onChangeSpeed,
  onReset,
  onDispatchEmergency,
  onToggleRoadClosureMode,
  onChangeDemandMultiplier,
  onRunBenchmarkShortcut,
}) => {
  const activeScenario = SCENARIOS[scenarioId];

  const eventDotColor = (kind: EventLogEntry['kind']) => {
    switch (kind) {
      case 'EV':
        return 'bg-[#2D5A4C]';
      case 'CLOSURE':
      case 'WARNING':
        return 'bg-[#C84B31]';
      case 'SPILLBACK':
        return 'bg-[#D49A3A]';
      default:
        return 'bg-[#615D54]';
    }
  };

  return (
    <aside className="bg-[#FFFFFF] border border-[#E4DDD0] rounded-xl p-3.5 flex flex-col gap-2.5 h-full min-h-0 overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#E4DDD0] pb-2 shrink-0">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#1C1B18]">
          Traffic Controls
        </h2>
        <span className="text-[11px] text-[#615D54]">Interactive Demo</span>
      </div>

      {/* Mode Segmented Toggle */}
      <div className="shrink-0">
        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#615D54] mb-1">
          Traffic Light Mode
        </label>
        <div className="grid grid-cols-2 bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg p-0.5">
          <button
            type="button"
            onClick={() => onChangeMode('FIXED_BASELINE')}
            className={`py-1 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              mode === 'FIXED_BASELINE'
                ? 'bg-[#FFFFFF] text-[#1C1B18] shadow-xs border border-[#E4DDD0]'
                : 'text-[#615D54] hover:text-[#1C1B18]'
            }`}
          >
            Standard Timers
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('ADAPTIVE_COORDINATED')}
            className={`py-1 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
              mode === 'ADAPTIVE_COORDINATED'
                ? 'bg-[#2D5A4C] text-[#FFFFFF] shadow-xs'
                : 'text-[#615D54] hover:text-[#1C1B18]'
            }`}
          >
            UrbanFlow Smart
          </button>
        </div>
        <p className="mt-1 text-[11px] leading-tight text-[#615D54]">
          {mode === 'ADAPTIVE_COORDINATED'
            ? 'Lights adapt in real time to clear queues and prevent gridlock.'
            : 'Lights switch every 30s on a fixed schedule, ignoring traffic.'}
        </p>
      </div>

      {/* Scenario Selector */}
      <div className="shrink-0">
        <label
          htmlFor="scenario-select"
          className="block text-[10px] font-semibold uppercase tracking-wider text-[#615D54] mb-1"
        >
          Choose a Traffic Scenario
        </label>
        <select
          id="scenario-select"
          value={scenarioId}
          onChange={(e) => onChangeScenario(e.target.value as ScenarioId)}
          className="w-full bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1C1B18] focus:outline-none focus:border-[#1C1B18] cursor-pointer"
        >
          {SCENARIO_LIST.map((sc) => (
            <option key={sc.id} value={sc.id}>
              {sc.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px] leading-tight text-[#615D54] line-clamp-2">
          {activeScenario.description}
        </p>
      </div>

      {/* Playback Controls */}
      <div className="shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-[#1C1B18] text-[#F6F3EC] text-xs font-medium hover:bg-[#2B2A27] transition-colors cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Play</span>
              </>
            )}
          </button>

          <div className="flex items-center bg-[#F6F3EC] border border-[#E4DDD0] rounded-lg p-0.5">
            {([1, 2, 4] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChangeSpeed(s)}
                className={`px-2 py-1 rounded-md text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                  speed === s
                    ? 'bg-[#FFFFFF] text-[#1C1B18] font-semibold shadow-xs border border-[#E4DDD0]'
                    : 'text-[#615D54] hover:text-[#1C1B18]'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onReset}
            title="Restart simulation"
            className="p-1.5 rounded-lg border border-[#E4DDD0] bg-[#FFFFFF] text-[#615D54] hover:text-[#1C1B18] hover:bg-[#F6F3EC] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Stress-Test Actions */}
      <div className="border-t border-[#E4DDD0] pt-2.5 space-y-2 shrink-0">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#1C1B18]">
            Test Live Events
          </span>
          {closedCorridorCount > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#C84B31]/12 text-[#C84B31]">
              {closedCorridorCount} blocked
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onDispatchEmergency}
            className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg bg-[#C84B31] text-[#FFFFFF] text-xs font-semibold hover:bg-[#B23F27] transition-colors shadow-xs cursor-pointer"
          >
            <Ambulance className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">+ Send Ambulance</span>
          </button>

          <button
            type="button"
            onClick={onToggleRoadClosureMode}
            className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              roadClosureMode
                ? 'bg-[#C84B31]/10 border-[#C84B31] text-[#C84B31]'
                : 'bg-[#F6F3EC] border-[#E4DDD0] text-[#1C1B18] hover:bg-[#EFEAE0]'
            }`}
          >
            <Ban className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {roadClosureMode ? 'Blocking: ON' : 'Block Streets'}
            </span>
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between text-[11px] mb-1">
            <span className="text-[#615D54] font-medium">Traffic Volume</span>
            <span className="font-mono tabular-nums font-semibold text-[#1C1B18]">
              {demandMultiplier.toFixed(1)}x
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.5}
            step={0.1}
            value={demandMultiplier}
            onChange={(e) => onChangeDemandMultiplier(parseFloat(e.target.value))}
            aria-label="Traffic Volume Multiplier"
            className="w-full editorial-range"
          />
          <div className="flex justify-between text-[10px] text-[#615D54] mt-0.5">
            <span>Light (0.5x)</span>
            <span>Normal (1x)</span>
            <span>Heavy (2.5x)</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onRunBenchmarkShortcut}
          className="w-full py-1.5 px-3 rounded-lg border border-[#2D5A4C]/30 bg-[#2D5A4C]/8 text-[#2D5A4C] text-xs font-semibold hover:bg-[#2D5A4C]/14 transition-colors cursor-pointer"
        >
          Compare Standard vs. Smart →
        </button>
      </div>

      {/* Recent Activity */}
      <div className="border-t border-[#E4DDD0] pt-2 flex-1 min-h-[72px] flex flex-col overflow-hidden">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#1C1B18] mb-1.5 shrink-0">
          Recent Activity
        </span>
        <div className="flex-1 overflow-y-auto pr-1 space-y-1">
          {events.map((ev) => (
            <div
              key={ev.id}
              className="flex items-start gap-2 text-[11px] leading-snug text-[#1C1B18]"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${eventDotColor(
                  ev.kind
                )}`}
              />
              <span className="font-mono tabular-nums text-[#615D54] shrink-0">
                {formatSimTime(ev.simTime)}
              </span>
              <span className="text-[#1C1B18]">{ev.message}</span>
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
};
