import type { EngineVoyage } from '@chaos-club/shared-contracts';

/**
 * The simulated provider's Engine Room voyage: a fixed, valid voyage so games and tests can run
 * the "host's AI designs the voyage" path without any AI.
 */

const word = (a: string[], b: string[], n: number): string[] => {
  const out: string[] = [];
  for (let i = 0; out.length < n; i++) out.push(`${a[i % a.length]} ${b[Math.floor(i / a.length) % b.length]}`);
  return out;
};

export const MOCK_ENGINE_VOYAGE: EngineVoyage = {
  ship: 'The Practice Barge',
  setting: 'A simulated barge on a simulated sea, hauling crates of rubber ducks to a harbour that may not exist. (Simulated voyage: no AI.)',
  captain: { name: 'Captain Placeholder', style: 'Calm, polite and slightly unsure he is real' },
  shiftTitles: ['Duck Shoals', 'The Squeaky Fog', 'Harbour Lights'],
  controls: {
    button: word(['Duck', 'Quack', 'Splash', 'Bubble'], ['Popper', 'Horn', 'Bell'], 12),
    switch: word(['Fog', 'Deck', 'Mast', 'Bilge'], ['Lamp', 'Fan', 'Siren'], 12),
    dial: word(['Wave', 'Wind', 'Tide', 'Foam'], ['Gauge', 'Meter', 'Valve'], 12),
    lever: word(['Anchor', 'Rudder', 'Sail', 'Keel'], ['Lever', 'Crank', 'Handle'], 10),
    selector: word(['Duck', 'Crate', 'Map', 'Flag', 'Rope'], ['Mode', 'Style'], 10).map((name) => ({
      name,
      stops: ['SLOW', 'STEADY', 'SILLY'],
    })),
  },
  lines: {
    shiftStart: ['Positions, everyone. Probably.', 'Off we go, in a simulated sort of way.'],
    lowHull: ['Is that water? It looks like water.', 'The ducks are getting nervous!'],
    cleared: ['Lovely work. The ducks approve.', 'That went better than the simulation predicted.'],
    won: 'Harbour reached! Every duck delivered, squeaking with joy.',
    lost: 'The barge sinks gently. The ducks, of course, float.',
  },
};
