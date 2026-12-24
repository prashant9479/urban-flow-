import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { soundEngine } from './audio/soundEngine';
import { BenchmarkView } from './components/BenchmarkView';
import { CityCanvas } from './components/CityCanvas';
import { ControlPanel } from './components/ControlPanel';
import { GuideView } from './components/GuideView';
import { type ActiveTab, Header } from './components/Header';
import { KpiStrip } from './components/KpiStrip';
import { runSeededABBenchmark } from './engine/benchmark';
import { UrbanFlowEngine } from './engine/simulation';
import type {
  BenchmarkResult,
  ControlMode,
  ScenarioId,
  TelemetrySnapshot,
} from './engine/types';

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('live');
  const [mode, setMode] = useState<ControlMode>('ADAPTIVE_COORDINATED');
  const [scenarioId, setScenarioId] = useState<ScenarioId>('SC-01');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [demandMultiplier, setDemandMultiplier] = useState<number>(1.0);
  const [roadClosureMode, setRoadClosureMode] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [benchmarkNonce, setBenchmarkNonce] = useState<number>(0);

  const engineRef = useRef<UrbanFlowEngine>(
    new UrbanFlowEngine({
      mode: 'ADAPTIVE_COORDINATED',
      scenarioId: 'SC-01',
      demandMultiplier: 1.0,
    })
  );

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(() =>
    engineRef.current.getTelemetrySnapshot()
  );

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

  // Deterministic 180s A/B benchmark reference for current scenario & demand
  const benchmarkResult: BenchmarkResult = useMemo(() => {
    void benchmarkNonce;
    return runSeededABBenchmark(scenarioId, 180, demandMultiplier);
  }, [scenarioId, demandMultiplier, benchmarkNonce]);

  // Fixed-timestep simulation runner (dt = 0.1s -> 100ms at 1x)
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = 100;
    const timer = window.setInterval(() => {
      const stepsPerTick = speed;
      for (let i = 0; i < stepsPerTick; i++) {
        engineRef.current.step();
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, speed]);

  // Unlock Web Audio cleanly on first user interaction anywhere on the page
  useEffect(() => {
    const unlockOnce = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true });
    window.addEventListener('keydown', unlockOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  // React polls lightweight telemetry snapshot every 250ms & syncs ambient audio
  useEffect(() => {
    const poll = window.setInterval(() => {
      const snap = engineRef.current.getTelemetrySnapshot();
      setTelemetry(snap);
      soundEngine.updateTrafficState(
        isPlaying && activeTab === 'live',
        snap.activeVehicleCount,
        snap.activeEvCount
      );
    }, 250);
    return () => window.clearInterval(poll);
  }, [isPlaying, activeTab]);

  const resetEngine = useCallback(
    (nextMode: ControlMode, nextScenario: ScenarioId, nextDemand: number) => {
      engineRef.current = new UrbanFlowEngine({
        mode: nextMode,
        scenarioId: nextScenario,
        demandMultiplier: nextDemand,
      });
      setTelemetry(engineRef.current.getTelemetrySnapshot());
    },
    []
  );

  const handleChangeMode = useCallback((nextMode: ControlMode) => {
    setMode(nextMode);
    engineRef.current.setMode(nextMode);
    setTelemetry(engineRef.current.getTelemetrySnapshot());
  }, []);

  const handleChangeScenario = useCallback(
    (nextScenario: ScenarioId) => {
      setScenarioId(nextScenario);
      resetEngine(mode, nextScenario, demandMultiplier);
    },
    [mode, demandMultiplier, resetEngine]
  );

  const handleChangeDemand = useCallback((val: number) => {
    setDemandMultiplier(val);
    engineRef.current.setDemandMultiplier(val);
    setTelemetry(engineRef.current.getTelemetrySnapshot());
  }, []);

  const handleReset = useCallback(() => {
    resetEngine(mode, scenarioId, demandMultiplier);
  }, [mode, scenarioId, demandMultiplier, resetEngine]);

  const handleToggleCorridor = useCallback(
    (corridorId: string) => {
      soundEngine.unlock();
      const res = engineRef.current.toggleCorridorStatus(corridorId);
      if (!res.ok) {
        soundEngine.playErrorBeep();
        showToast(res.message);
      } else {
        soundEngine.playRoadToggle(res.status === 'CLOSED');
      }
      setTelemetry(engineRef.current.getTelemetrySnapshot());
    },
    [showToast]
  );

  const handleDispatchEmergency = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playEmergencyDispatch();
    engineRef.current.dispatchEmergencyVehicle();
    setTelemetry(engineRef.current.getTelemetrySnapshot());
  }, []);

  const handleToggleSound = useCallback(() => {
    soundEngine.unlock();
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEngine.setEnabled(next);
      return next;
    });
  }, []);

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#F6F3EC] text-[#1C1B18]">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        simTime={telemetry.simTime}
        activeVehicles={telemetry.activeVehicleCount}
        mode={mode}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
      />

      {/* Subtle Terracotta Warning Toast (Total Isolation Guard) */}
      {toastMessage && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 bg-[#C84B31] text-[#FFFFFF] px-4 py-2.5 rounded-lg shadow-lg text-xs font-medium border border-[#FFFFFF]/20"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      <main
        className={`flex-1 max-w-[1640px] w-full mx-auto px-3 sm:px-5 py-2.5 flex flex-col min-h-0 ${
          activeTab === 'live' ? 'lg:overflow-hidden' : 'overflow-y-auto'
        }`}
      >
        {activeTab === 'live' && (
          <div className="flex-1 flex flex-col gap-2.5 min-h-0">
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_370px] gap-3 min-h-0">
              <div className="min-h-[440px] lg:min-h-0 h-full">
                <CityCanvas
                  engineRef={engineRef}
                  roadClosureMode={roadClosureMode}
                  onToggleCorridor={handleToggleCorridor}
                />
              </div>

              <div className="min-h-0 h-full">
                <ControlPanel
                  mode={mode}
                  scenarioId={scenarioId}
                  isPlaying={isPlaying}
                  speed={speed}
                  demandMultiplier={demandMultiplier}
                  roadClosureMode={roadClosureMode}
                  closedCorridorCount={telemetry.closedCorridorCount}
                  events={telemetry.recentEvents}
                  onChangeMode={handleChangeMode}
                  onChangeScenario={handleChangeScenario}
                  onTogglePlay={() => setIsPlaying((p) => !p)}
                  onChangeSpeed={setSpeed}
                  onReset={handleReset}
                  onDispatchEmergency={handleDispatchEmergency}
                  onToggleRoadClosureMode={() => setRoadClosureMode((v) => !v)}
                  onChangeDemandMultiplier={handleChangeDemand}
                  onRunBenchmarkShortcut={() => {
                    setBenchmarkNonce((n) => n + 1);
                    setActiveTab('benchmark');
                  }}
                />
              </div>
            </div>

            <KpiStrip
              telemetry={telemetry}
              referenceBenchmark={benchmarkResult}
            />
          </div>
        )}

        {activeTab === 'benchmark' && (
          <BenchmarkView
            scenarioId={scenarioId}
            demandMultiplier={demandMultiplier}
            result={benchmarkResult}
            onSelectScenario={handleChangeScenario}
            onChangeDemandMultiplier={handleChangeDemand}
            onRunBenchmark={() => setBenchmarkNonce((n) => n + 1)}
          />
        )}

        {activeTab === 'guide' && <GuideView />}
      </main>
    </div>
  );
}

export default App;
