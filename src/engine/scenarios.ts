import type { ScenarioDefinition, ScenarioId } from './types';

export const SCENARIOS: Record<ScenarioId, ScenarioDefinition> = {
  'SC-01': {
    id: 'SC-01',
    name: 'Morning Rush Hour',
    shortLabel: 'Rush Hour',
    seed: 202601,
    description:
      '3× more traffic heading East–West than North–South, testing how smart signals handle uneven rush hour waves.',
    ewArrivalRate: 1.5, // ~90 veh/min total across E/W
    nsArrivalRate: 0.48, // ~29 veh/min total across N/S (~3.1x asymmetry)
    expectedOutcome:
      'Cuts waiting car lines by at least 25% and shortens trips by at least 18% compared to standard 30s timers.',
  },
  'SC-02': {
    id: 'SC-02',
    name: 'Sudden Road Closure',
    shortLabel: 'Road Closure',
    seed: 202602,
    description:
      'Steady city traffic where the main central street (E-05) closes unexpectedly after 30s, forcing cars to detour.',
    ewArrivalRate: 0.96,
    nsArrivalRate: 0.96,
    scriptedClosureAt: 30,
    scriptedClosureCorridorId: 'E-05',
    expectedOutcome:
      'Cars automatically reroute around the blockage while nearby traffic lights adjust to prevent gridlock.',
  },
  'SC-03': {
    id: 'SC-03',
    name: 'Ambulance Emergency',
    shortLabel: 'Emergency',
    seed: 202603,
    description:
      'Busy city streets with an ambulance crossing diagonally from top-left to bottom-right at 45s.',
    ewArrivalRate: 0.95,
    nsArrivalRate: 0.95,
    scriptedEvAt: 45,
    scriptedEvOrigin: 'PE-W0-IN',
    scriptedEvDest: 'P-E3',
    expectedOutcome:
      'Clears a green-light path ahead of the ambulance, cutting emergency trip time by at least 35%.',
  },
};

export const SCENARIO_LIST: ScenarioDefinition[] = [
  SCENARIOS['SC-01'],
  SCENARIOS['SC-02'],
  SCENARIOS['SC-03'],
];
