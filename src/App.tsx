import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { CityStage } from './components/CityStage';
import { Dock } from './components/Dock';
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
  const [blockMode, setBlockMode] = useState(false);
  const [previewRoad, setPreviewRoad] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [talking, setTalking] = useState(true);
  const [race, setRace] = useState(0);
  const [racing, setRacing] = useState(false);
  const endRace = useCallback(() => setRacing(false), []);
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
  const sendAmbulance = () => {
    // one ambulance at a time, so the stopwatches mean something
    if (racing) return say('The ambulance is still on its way');
    setRacing(true);
    setRace((n) => n + 1);
    soundEngine.unlock();
    soundEngine.playEmergencyDispatch();
    say(twin.sendAmbulance().message);
    refresh();
  };
  const toggleSound = () => {
    soundEngine.unlock();
    soundEngine.setEnabled(!soundOn);
    setSoundOn(!soundOn);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col lg:h-[100dvh] lg:overflow-hidden">
      <Header activeTab={activeTab} onSelectTab={setActiveTab} soundOn={soundOn} onToggleSound={toggleSound} />

      {activeTab === 'city' && (
        <main className="flex min-h-0 flex-1 flex-col">
          <CityStage twin={twin} blockMode={blockMode} previewRoad={previewRoad} race={racing ? race : 0} talking={talking} onRaceEnd={endRace} onRoadClick={toggleRoad} />
          <Dock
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
            onTogglePlay={() => {
              twin.playing = !playing;
              setPlaying(!playing);
            }}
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
            onAmbulance={sendAmbulance}
            talking={talking}
            onToggleTalking={() => setTalking(!talking)}
          />
        </main>
      )}

      {activeTab !== 'city' && (
        <main className="min-h-0 flex-1 overflow-y-auto p-4">
          {activeTab === 'results' ? (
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
