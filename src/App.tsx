import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { CityStage, type StageMode } from './components/CityStage';
import { ButterflyView } from './components/ButterflyView';
import { DriverView } from './components/DriverView';
import { ControlRoom } from './components/ControlRoom';
import { Dock } from './components/Dock';
import { Tour, tourSeen } from './components/Tour';
import { GuideView } from './components/GuideView';
import { type ActiveTab, Header } from './components/Header';
import { ResultsView } from './components/ResultsView';
import type { ScenarioId } from './engine/types';
import type { Speed } from './sim/contract';
import { junctionName, roadName } from './sim/names';
import { TwinSim } from './sim/twin';

// The plan: sound starts off
soundEngine.setEnabled(false);

/** Engine log lines use codes like I-05 and E-05; show street names instead */
const plainEvent = (text: string) =>
  text
    .replace(/\s*\([^)]*(P-|UrbanFlow|Standard)[^)]*\)/g, '')
    .replace(/PE-[NSEW]\d-IN/g, 'the city edge')
    .replace(/\bI-\d{2}\b/g, (id) => junctionName(id))
    .replace(/\bE-\d{2}\b/g, (id) => roadName(id));

export function App() {
  const [twin] = useState(() => new TwinSim('SC-01', 1));
  const [activeTab, setActiveTab] = useState<ActiveTab>('city');
  const [scenarioId, setScenarioId] = useState<ScenarioId>('SC-01');
  const [demand, setDemand] = useState(1);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<Speed>(1);
  const [extra, setExtra] = useState<'car' | 'butterfly' | null>(null);
  const [cameraNode, setCameraNode] = useState('I-05');
  const [blockMode, setBlockMode] = useState(false);
  const [previewRoad, setPreviewRoad] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [talking, setTalking] = useState(true);
  const [tour, setTour] = useState(() => !tourSeen());
  // the cities wait while the tour is being read
  useEffect(() => {
    if (!tour) return;
    twin.playing = false;
    return () => {
      twin.playing = true;
    };
  }, [tour, twin]);
  const [mode, setMode] = useState<StageMode>('live');
  const leaveMode = useCallback(() => setMode('live'), []);
  const [race, setRace] = useState(0);
  const [racing, setRacing] = useState(false);
  const endRace = useCallback(() => setRacing(false), []);
  const [twoRace, setTwoRace] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [, setRevision] = useState(0);
  const messageTimer = useRef<number | undefined>(undefined);

  const refresh = useCallback(() => setRevision((n) => n + 1), []);
  const say = useCallback((text: string) => {
    setMessage(text);
    window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setMessage(null), 4000);
  }, []);

  // Closed roads and the recent list change on their own (scripted events)
  useEffect(() => {
    const poll = window.setInterval(refresh, 500);
    return () => window.clearInterval(poll);
  }, [refresh]);

  const changeScenario = (id: ScenarioId) => {
    setScenarioId(id);
    twin.reset(id, demand);
    // this situation brings its own ambulance, so chase that one
    if (id === 'SC-03') {
      setRacing(true);
      setTwoRace(false);
      setRace((n) => n + 1);
    }
    refresh();
  };
  const changeDemand = (value: number) => {
    setDemand(value);
    twin.setDemand(value);
  };
  const toggleRoad = (corridorId: string) => {
    soundEngine.unlock();
    const result = twin.toggleRoad(corridorId);
    if (result.ok) soundEngine.playRoadToggle(twin.closedRoads().includes(corridorId));
    else soundEngine.playErrorBeep();
    say(result.message);
    refresh();
  };
  const sendAmbulance = (two: boolean) => {
    // one race at a time, so the stopwatches mean something
    if (racing) return say(twoRace ? 'The ambulances are still on their way' : 'The ambulance is still on its way');
    setRacing(true);
    setTwoRace(two);
    setRace((n) => n + 1);
    soundEngine.unlock();
    soundEngine.playEmergencyDispatch();
    say((two ? twin.sendTwoAmbulances() : twin.sendAmbulance()).message);
    refresh();
  };
  const togglePlay = () => {
    twin.playing = !playing;
    setPlaying(!playing);
  };
  const openCameras = useCallback((nodeId: string) => {
    setCameraNode(nodeId);
    setActiveTab('control');
  }, []);
  const toggleSound = () => {
    soundEngine.unlock();
    soundEngine.setEnabled(!soundOn);
    setSoundOn(!soundOn);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col lg:h-[100dvh] lg:overflow-hidden">
      {tour && <Tour onClose={() => setTour(false)} />}
      <Header activeTab={activeTab} onSelectTab={(tab) => {
          setMode('live');
          setExtra(null);
          setActiveTab(tab);
        }} soundOn={soundOn} onToggleSound={toggleSound} />

      {activeTab === 'city' && !extra && (
        <main className="flex min-h-0 flex-1 flex-col">
          <CityStage twin={twin} mode={mode} onLeaveMode={leaveMode} blockMode={blockMode} previewRoad={previewRoad} race={racing ? race : 0} twoRace={twoRace} talking={talking} onRaceEnd={endRace} onRoadClick={toggleRoad} onOpenCameras={openCameras} />
          {mode === 'live' && <Dock
            scenarioId={scenarioId}
            demand={demand}
            playing={playing}
            speed={speed}
            blockMode={blockMode}
            closed={twin.closedRoads()}
            recent={twin.smart.engine.getTelemetrySnapshot().recentEvents.slice(0, 5).map((e) => plainEvent(e.message))}
            message={message}
            onScenario={changeScenario}
            onDemand={changeDemand}
            onTogglePlay={togglePlay}
            onSpeed={(s) => {
              twin.speed = s;
              setSpeed(s);
            }}
            onRestart={() => {
              twin.reset();
              refresh();
            }}
            onToggleBlockMode={() => {
              setBlockMode(!blockMode);
              setPreviewRoad(null);
            }}
            onToggleRoad={toggleRoad}
            onPreviewRoad={setPreviewRoad}
            onAmbulance={() => sendAmbulance(false)}
            onTwoAmbulances={() => sendAmbulance(true)}
            talking={talking}
            onToggleTalking={() => setTalking(!talking)}
            onGame={() => {
              setRacing(false);
              setBlockMode(false);
              setMode('game');
            }}
            onFlood={() => {
              setRacing(false);
              setBlockMode(false);
              setMode('flood');
            }}
            onDriver={() => {
              setRacing(false);
              setExtra('car');
            }}
            onButterfly={() => {
              setRacing(false);
              setExtra('butterfly');
            }}
            onStress={() => {
              setRacing(false);
              setBlockMode(false);
              setMode('stress');
            }}
          />}
        </main>
      )}

      {activeTab === 'city' && extra && (
        <main className="min-h-0 flex-1 overflow-y-auto p-4">
          {extra === 'car' ? (
            <DriverView twin={twin} onLeave={() => setExtra(null)} />
          ) : (
            <ButterflyView demand={demand} onLeave={() => setExtra(null)} />
          )}
        </main>
      )}

      {activeTab !== 'city' && (
        <main className="min-h-0 flex-1 overflow-y-auto p-4">
          {activeTab === 'control' ? (
            <ControlRoom twin={twin} playing={playing} onTogglePlay={togglePlay} nodeId={cameraNode} onSelectNode={setCameraNode} />
          ) : activeTab === 'results' ? (
            <ResultsView
              scenarioId={scenarioId}
              demand={demand}
              onScenarioChange={changeScenario}
              onDemandChange={changeDemand}
            />
          ) : (
            <GuideView />
          )}
        </main>
      )}
    </div>
  );
}

export default App;
