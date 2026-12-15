import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { OMEGA_RULES, type OmegaAction, type OmegaTier } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyOmegaAction,
  createOmegaWorld,
  decisionStep,
  installScenario,
  isTerminal,
  OPTION_IDS,
  rngFor,
  type OmegaState,
} from '../src/games/omega/engine.js';
import { loadOmegaLibrary } from '../src/games/omega/library.js';

/**
 * Balance by simulation: thousands of OMEGA games on the real engine with every built-in
 * scenario. A team is modelled by how often its plan fully, partly or not at all answers a
 * challenge. Teams that found all three weaknesses name the core correctly (the reveals rule
 * the decoys out); a team that only guesses picks options and candidates at random.
 */

const LIBRARY = loadOmegaLibrary();
const CREW = ['ann', 'ben', 'cy', 'dee'];
const GAMES_PER_SCENARIO = 400;

/** How often a team's plan fully, partly or not at all answers a challenge; null = random guesses. */
interface Profile {
  name: string;
  tiers: Record<OmegaTier, number> | null;
}
const PROFILES: Profile[] = [
  { name: 'sharp', tiers: { success: 0.7, partial: 0.25, failure: 0.05 } },
  { name: 'average', tiers: { success: 0.4, partial: 0.4, failure: 0.2 } },
  { name: 'struggling', tiers: { success: 0.15, partial: 0.35, failure: 0.5 } },
  { name: 'guessing', tiers: null },
];

const act = (s: OmegaState, a: Record<string, unknown>) =>
  applyOmegaAction(s, 'ann', { actionId: randomUUID(), step: decisionStep(s), ...a } as OmegaAction).state;

function play(profile: Profile, scenarioIndex: number, seed: number): { won: boolean; rounds: number; protocol: number } {
  const rng = rngFor(seed, `sim:${profile.name}`);
  const { id, scenario } = LIBRARY[scenarioIndex]!;
  let s = installScenario(createOmegaWorld(CREW, seed).state, scenario, 'library', id).state;
  while (!isTerminal(s.phase)) {
    if (s.phase === 'confrontation') {
      const left = OPTION_IDS.filter((x) => !s.final!.wrong.includes(x));
      const core = OPTION_IDS[s.final!.order.indexOf(0)]!;
      s = act(s, { type: 'confront', candidateId: profile.tiers === null ? left[Math.floor(rng() * left.length)]! : core });
      continue;
    }
    const c = s.challenge!;
    let optionId: string;
    const t = profile.tiers;
    if (t === null) {
      optionId = OPTION_IDS[Math.floor(rng() * 3)]!;
    } else {
      const r = rng();
      const want: OmegaTier = r < t.success ? 'success' : r < t.success + t.partial ? 'partial' : 'failure';
      // Library challenges may lack a given tier among their options: take the nearest one there is.
      const order: OmegaTier[] = want === 'success' ? ['success', 'partial', 'failure'] : want === 'partial' ? ['partial', 'failure', 'success'] : ['failure', 'partial', 'success'];
      const tier = order.find((x) => c.data.options.some((o) => o.tier === x))!;
      optionId = OPTION_IDS.find((_, i) => c.data.options[c.optionOrder[i]!]!.tier === tier)!;
    }
    s = act(s, { type: 'choose', optionId });
  }
  return { won: s.phase === 'victory', rounds: s.rounds.length, protocol: s.protocol };
}

function simulate(profile: Profile) {
  const results = LIBRARY.flatMap((_, i) => Array.from({ length: GAMES_PER_SCENARIO }, (_, seed) => play(profile, i, seed + 1)));
  const rounds = results.map((r) => r.rounds).sort((a, b) => a - b);
  return {
    winRate: results.filter((r) => r.won).length / results.length,
    medianRounds: rounds[Math.floor(rounds.length / 2)]!,
    maxRounds: rounds.at(-1)!,
  };
}

describe('OMEGA balance (simulation)', () => {
  const stats = Object.fromEntries(PROFILES.map((p) => [p.name, simulate(p)]));

  // Set SIM_OUT=<file> to write the numbers (for docs/game-design.md) when tuning scenarios.
  if (process.env['SIM_OUT']) writeFileSync(process.env['SIM_OUT'], JSON.stringify(stats, null, 2));

  it('a team that pools its intel almost always wins; an average team usually does', () => {
    expect(stats['sharp']!.winRate).toBeGreaterThanOrEqual(0.9);
    expect(stats['average']!.winRate).toBeGreaterThanOrEqual(0.6);
    expect(stats['average']!.winRate).toBeLessThanOrEqual(0.9);
  });

  it('a struggling team and a team that only guesses usually lose', () => {
    expect(stats['struggling']!.winRate).toBeLessThanOrEqual(0.4);
    expect(stats['guessing']!.winRate).toBeLessThanOrEqual(0.35);
    // Talking it through is worth a lot more than luck.
    expect(stats['average']!.winRate - stats['guessing']!.winRate).toBeGreaterThanOrEqual(0.35);
  });

  it('every game ends within the protocol, in a handful of rounds', () => {
    for (const s of Object.values(stats)) {
      expect(s.maxRounds).toBeLessThanOrEqual(OMEGA_RULES.protocolMax);
      expect(s.medianRounds).toBeGreaterThanOrEqual(3);
      expect(s.medianRounds).toBeLessThanOrEqual(6);
    }
  });
});
