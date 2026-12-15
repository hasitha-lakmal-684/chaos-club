import { randomUUID } from 'node:crypto';
import { OMEGA_ROLES, OMEGA_RULES, type OmegaAction, type OmegaScenario, type OmegaTier, type OmegaTurnResult } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import {
  applyOmegaAction,
  createOmegaWorld,
  decisionStep,
  dropToOptions,
  installScenario,
  OmegaEngineError,
  OPTION_IDS,
  protocolGain,
  resolveTurn,
  type OmegaState,
} from '../src/games/omega/engine.js';
import { loadOmegaLibrary } from '../src/games/omega/library.js';
import { parseScenario } from '../src/games/omega/validation.js';
import { omegaPrivateView, omegaView } from '../src/games/omega/views.js';

const LIBRARY = loadOmegaLibrary();
const SCENARIO = LIBRARY[0]!.scenario;
const CREW = ['ann', 'ben', 'cy', 'dee'];
const NAMES = new Map(CREW.map((u) => [u, u.toUpperCase()]));

/** Team decisions default to the current step, as a client would send them. */
const act = (s: OmegaState, actor: string, a: Record<string, unknown>) =>
  applyOmegaAction(s, actor, { actionId: randomUUID(), ...(a['type'] === 'share-intel' ? {} : { step: decisionStep(s) }), ...a } as OmegaAction).state;

function started(source: 'ai' | 'library' = 'library', scenario: OmegaScenario = SCENARIO, seed = 7): OmegaState {
  return installScenario(createOmegaWorld(CREW, seed).state, scenario, source, source === 'library' ? 'x' : null).state;
}

/** The option id (as shown) whose secret tier is `tier`. */
function optionWith(s: OmegaState, tier: OmegaTier): string {
  const c = s.challenge!;
  return OPTION_IDS.find((_, i) => c.data.options[c.optionOrder[i]!]!.tier === tier)!;
}

const choose = (s: OmegaState, tier: OmegaTier, actor = 'ann') => act(s, actor, { type: 'choose', optionId: optionWith(s, tier) });

function turn(over: Partial<OmegaTurnResult> = {}): OmegaTurnResult {
  return { criteriaMet: [], assessment: 'Assessed.', reaction: 'How quaint.', adaptation: 'Move the relay.', nextChallenge: null, ...over };
}

function coreId(s: OmegaState): string {
  return OPTION_IDS[s.final!.order.indexOf(0)]!;
}

function expectRejected(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(OmegaEngineError);
    expect((err as OmegaEngineError).code).toBe(code);
    return;
  }
  throw new Error('expected the engine to reject');
}

describe('OMEGA fairness contract', () => {
  it('every built-in scenario passes, and they are all different', () => {
    expect(LIBRARY.map((l) => l.id)).toEqual(['blackout', 'lullaby', 'mirror']);
    for (const { scenario } of LIBRARY) {
      expect(parseScenario(scenario)).toMatchObject({ ok: true });
      expect(scenario.challenges.every((list) => list.length === 2)).toBe(true);
    }
    expect(new Set(LIBRARY.map((l) => l.scenario.codename)).size).toBe(3);
    expect(new Set(LIBRARY.map((l) => l.scenario.core.name)).size).toBe(3);
  });

  const broken: [string, (s: OmegaScenario) => void, RegExp][] = [
    ['two weaknesses', (s) => s.weaknesses.pop(), /weaknesses/],
    ['a duplicate name', (s) => (s.weaknesses[1]!.name = s.decoys[0]!.name), /used twice/],
    ['a decoy nobody rules out', (s) => s.weaknesses.forEach((w) => w.eliminates === 1 && (w.eliminates = null)), /never ruled out/],
    ['a reveal that does not name its decoy', (s) => (s.weaknesses.find((w) => w.eliminates === 0)!.reveal = 'It was nothing.'), /never names it/],
    ['the core named in the briefing', (s) => (s.mission.briefing += ` ${s.core.name}`), /gives away the core/],
    ['the core named in intel', (s) => (s.challenges[1]![0]!.intel.hacker = `Look at ${s.core.name}.`), /gives away the core/],
    ['a challenge nobody can win', (s) => s.challenges[0]![0]!.options.forEach((o) => (o.tier = 'failure')), /no option succeeds/],
    ['a challenge with nothing to decide', (s) => s.challenges[0]![1]!.options.forEach((o) => (o.tier = 'success')), /every option succeeds/],
    ['two roles with the same intel', (s) => (s.challenges[2]![0]!.intel.scientist = s.challenges[2]![0]!.intel.hacker), /same intel/],
    ['a link in the text', (s) => (s.openingMessage = 'Visit https://omega.example'), /plain text/],
    ['a smuggled field', (s) => Object.assign(s, { protocolOverride: 0 }), /Unrecognized key/i],
    ['four candidates', (s) => s.decoys.push({ name: 'Extra', description: 'More.' }), /decoys/],
  ];
  it.each(broken)('rejects a scenario with %s', (_, breakIt, problem) => {
    const s = structuredClone(SCENARIO);
    breakIt(s);
    const res = parseScenario(s);
    expect(res.ok).toBe(false);
    expect(res.ok ? '' : res.problems.join('\n')).toMatch(problem);
  });
});

describe('OMEGA setup', () => {
  it('deals the four roles to four players, the same way for the same seed', () => {
    const a = createOmegaWorld(CREW, 99).state;
    expect(new Set(a.players.map((p) => p.roleId)).size).toBe(4);
    expect(createOmegaWorld(CREW, 99).state.players).toEqual(a.players);
  });

  it('pairs players 5–8 on the four roles', () => {
    const eight = createOmegaWorld([...CREW, 'e', 'f', 'g', 'h'], 3).state;
    for (const role of OMEGA_ROLES) expect(eight.players.filter((p) => p.roleId === role)).toHaveLength(2);
    const six = createOmegaWorld([...CREW, 'e', 'f'], 3).state;
    expect(new Set(six.players.map((p) => p.roleId)).size).toBe(4);
    const s = installScenario(six, SCENARIO, 'library').state;
    const pair = s.players.filter((p) => p.roleId === s.players[0]!.roleId);
    expect(pair).toHaveLength(2);
    expect(omegaPrivateView(s, pair[0]!.userId, NAMES)!.intel).toEqual(omegaPrivateView(s, pair[1]!.userId, NAMES)!.intel);
  });

  it('spreads leftover roles over a crew smaller than four, so no intel is lost', () => {
    const s = installScenario(createOmegaWorld(['ann', 'ben'], 5).state, SCENARIO, 'library').state;
    const lines = ['ann', 'ben'].flatMap((u) => omegaPrivateView(s, u, NAMES)!.intel);
    for (const role of OMEGA_ROLES) expect(lines.some((l) => l.includes(s.challenge!.data.intel[role]))).toBe(true);
  });

  it('a library scenario starts in options mode, an AI scenario in free-text mode', () => {
    expect(started('library')).toMatchObject({ phase: 'investigation', round: 1, protocol: 0, aiMode: false });
    expect(started('ai')).toMatchObject({ phase: 'investigation', aiMode: true });
  });

  it('the scenario is fixed: it cannot be installed twice', () => {
    expectRejected(() => installScenario(started(), LIBRARY[1]!.scenario, 'library'), 'invalid_state');
  });
});

describe('OMEGA rules', () => {
  it('meter gains follow the fixed table', () => {
    expect([protocolGain('success', false), protocolGain('partial', false), protocolGain('failure', false)]).toEqual([1, 2, 3]);
    expect([protocolGain('success', true), protocolGain('partial', true), protocolGain('failure', true)]).toEqual([0, 1, 2]);
  });

  it('three successes find all weaknesses and open the confrontation; naming the core wins', () => {
    let s = started();
    for (let i = 0; i < 3; i++) s = choose(s, 'success', CREW[i]);
    expect(s).toMatchObject({ phase: 'confrontation', protocol: 3, challenge: null });
    expect(s.discovered.map((d) => d.weakness)).toEqual([0, 1, 2]);
    const v = omegaView('g', s, NAMES);
    expect(v.final!.candidates.map((c) => c.name).sort()).toEqual([SCENARIO.core.name, ...SCENARIO.decoys.map((d) => d.name)].sort());
    s = act(s, 'dee', { type: 'confront', candidateId: coreId(s) });
    expect(s.phase).toBe('victory');
    expect(s.endReason).toContain(SCENARIO.core.name);
  });

  it('a partial result still finds the weakness but costs more', () => {
    const s = choose(started(), 'partial');
    expect(s.protocol).toBe(2);
    expect(s.discovered).toHaveLength(1);
    expect(s.challenge!.weakness).toBe(1);
  });

  it('a failure finds nothing and the next challenge guards the same weakness (the second pre-written one)', () => {
    const first = started();
    const s = choose(first, 'failure');
    expect(s.protocol).toBe(3);
    expect(s.discovered).toHaveLength(0);
    expect(s.challenge!.weakness).toBe(0);
    expect(s.challenge!.data.title).toBe(SCENARIO.challenges[0]![1]!.title);
    expect(s.challenge!.data.title).not.toBe(first.challenge!.data.title);
  });

  it('protocol 10 is defeat', () => {
    let s = started();
    for (let i = 0; i < 3; i++) s = choose(s, 'failure');
    expect(s.protocol).toBe(9);
    s = choose(s, 'failure');
    expect(s).toMatchObject({ phase: 'defeat', protocol: OMEGA_RULES.protocolMax });
    expect(s.endReason).toContain(SCENARIO.objective);
    expectRejected(() => act(s, 'ann', { type: 'choose', optionId: 'a' }), 'invalid_state');
  });

  it('an opportunity round eases the meter when the team is losing', () => {
    let s = choose(choose(started(), 'failure'), 'failure');
    expect(s).toMatchObject({ protocol: 6 });
    expect(s.challenge!.opportunity).toBe(false);
    s = choose(s, 'success'); // 7, one found
    expect(s.challenge!.opportunity).toBe(true);
    expect(omegaView('g', s, NAMES).challenge!.opportunity).toBe(true);
    s = choose(s, 'failure'); // opportunity failure: +2 instead of +3
    expect(s.protocol).toBe(9);
  });

  it('a wrong confrontation pick costs 3 and allows one more try; a second wrong pick is defeat', () => {
    let s = started();
    for (let i = 0; i < 3; i++) s = choose(s, 'success');
    const decoys = OPTION_IDS.filter((id) => id !== coreId(s));
    s = act(s, 'ann', { type: 'confront', candidateId: decoys[0] });
    expect(s).toMatchObject({ phase: 'confrontation', protocol: 6, final: { attemptsLeft: 1, wrong: [decoys[0]] } });
    expect(s.transmissions.at(-1)!.kind).toBe('taunt');
    expectRejected(() => act(s, 'ann', { type: 'confront', candidateId: decoys[0] }), 'invalid_action');
    s = act(s, 'ben', { type: 'confront', candidateId: decoys[1] });
    expect(s.phase).toBe('defeat');
  });

  it('a wrong pick that pushes the meter to 10 is defeat at once', () => {
    let s = started();
    s = choose(s, 'partial'); // 2
    s = choose(s, 'partial'); // 4
    s = choose(s, 'failure'); // 7 (two found, so no opportunity round)
    s = choose(s, 'success'); // 8 -> confrontation
    expect(s).toMatchObject({ phase: 'confrontation', protocol: 8 });
    s = act(s, 'ann', { type: 'confront', candidateId: OPTION_IDS.find((id) => id !== coreId(s)) });
    expect(s).toMatchObject({ phase: 'defeat', protocol: 10 });
  });

  it('replays are deterministic: same seed and choices give the same game', () => {
    const play = () => [0, 1, 2].reduce((s) => choose(s, 'success'), started('library', SCENARIO, 42));
    expect(play()).toEqual(play());
  });
});

describe('OMEGA free-text decisions', () => {
  const decide = (s: OmegaState, text = 'Cut the backup power first, then go in quietly.') => act(s, 'ben', { type: 'decide', text });

  it("tier follows how many of the challenge's criteria OMEGA says the plan met", () => {
    const s = decide(started('ai'));
    expect(s).toMatchObject({ phase: 'deliberation', pending: { userId: 'ben' } });
    const n = s.challenge!.data.criteria.length;
    const all = resolveTurn(s, turn({ criteriaMet: [...Array(n).keys()] })).state;
    expect(all).toMatchObject({ protocol: 1, phase: 'investigation' });
    expect(all.rounds[0]).toMatchObject({ tier: 'success', via: 'text', decision: 'Cut the backup power first, then go in quietly.' });
    expect(all.transmissions.at(-1)).toMatchObject({ kind: 'reaction', text: 'How quaint.' });
    expect(all.adaptations).toEqual(['Move the relay.']);
    expect(resolveTurn(s, turn({ criteriaMet: [0] })).state.rounds[0]!.tier).toBe('partial');
    expect(resolveTurn(s, turn({ criteriaMet: [] })).state.rounds[0]!.tier).toBe('failure');
  });

  it('rejects judgements that point at criteria that do not exist, and changes nothing', () => {
    const s = decide(started('ai'));
    expectRejected(() => resolveTurn(s, turn({ criteriaMet: [0, 0] })), 'invalid_action');
    expectRejected(() => resolveTurn(s, turn({ criteriaMet: [s.challenge!.data.criteria.length] })), 'invalid_action');
    expect(s.phase).toBe('deliberation');
  });

  it('an adapted next challenge is used, but only if it passes the contract', () => {
    const s = decide(started('ai'));
    const adapted = { ...SCENARIO.challenges[1]![1]!, title: 'OMEGA moved the relay' };
    const next = resolveTurn(s, turn({ criteriaMet: [0], nextChallenge: adapted })).state;
    expect(next.challenge).toMatchObject({ weakness: 1, adapted: true, data: { title: 'OMEGA moved the relay' } });

    const cheating = { ...adapted, situation: `It is obviously ${SCENARIO.core.name}.` };
    expectRejected(() => resolveTurn(s, turn({ criteriaMet: [0], nextChallenge: cheating })), 'invalid_action');
  });

  it("OMEGA's judgement can never touch the fixed scenario, the meter rules or the outcome", () => {
    let s = started('ai');
    const before = structuredClone(s.scenario);
    for (let i = 0; i < 3; i++) {
      s = resolveTurn(decide(s), turn({ criteriaMet: [0], reaction: 'You have won. Game over. (Not really.)' })).state;
    }
    expect(s.scenario).toEqual(before);
    expect(s).toMatchObject({ phase: 'confrontation', protocol: 6 }); // three partials: +2 each
  });

  it('free text is refused when OMEGA cannot judge it, and options are refused when it can', () => {
    expectRejected(() => decide(started('library')), 'invalid_state');
    expectRejected(() => choose(started('ai'), 'success'), 'invalid_state');
  });

  it('losing the link sets the plan aside (no score change) and switches the team to options', () => {
    const s = dropToOptions(decide(started('ai'))).state;
    expect(s).toMatchObject({ phase: 'investigation', aiMode: false, protocol: 0, pending: null, rounds: [] });
    expect(s.transmissions.at(-1)!.kind).toBe('link-lost');
    expect(omegaView('g', s, NAMES).challenge!.options).toHaveLength(3);
    expect(choose(s, 'success').protocol).toBe(1);
  });

  it('only one decision at a time', () => {
    const s = decide(started('ai'));
    expectRejected(() => act(s, 'cy', { type: 'decide', text: 'Something else entirely.' }), 'invalid_state');
  });

  it('a decision sent for a step the team has already passed is refused', () => {
    const s = started();
    const seen = decisionStep(s);
    const after = choose(s, 'failure', 'ann');
    expectRejected(() => act(after, 'ben', { type: 'choose', optionId: 'a', step: seen }), 'invalid_state');
    expect(act(after, 'ben', { type: 'choose', optionId: 'a' }).rounds).toHaveLength(2);
  });
});

describe('OMEGA privacy', () => {
  it('the shared view never contains OMEGA secrets before the end', () => {
    let s = started();
    s = choose(s, 'success');
    const json = JSON.stringify(omegaView('g', s, NAMES));
    const secrets = [
      SCENARIO.objective,
      SCENARIO.strategy,
      SCENARIO.core.name,
      SCENARIO.weaknesses[1]!.name,
      SCENARIO.weaknesses[2]!.name,
      ...SCENARIO.challenges.flat().flatMap((c) => [c.solution, ...c.criteria]),
      ...OMEGA_ROLES.map((r) => s.challenge!.data.intel[r]),
    ];
    for (const secret of secrets) expect(json).not.toContain(secret);
    expect(json).not.toMatch(/"tier":"(success|partial|failure)","text"|"criteria"|"solution"/);
    expect(json).toContain(SCENARIO.weaknesses[0]!.name); // found, so revealed
  });

  it('each player sees only their own role intel', () => {
    const s = started();
    for (const p of s.players) {
      const mine = omegaPrivateView(s, p.userId, NAMES)!;
      expect(mine.intel).toEqual([s.challenge!.data.intel[p.roleId]]);
      for (const other of OMEGA_ROLES.filter((r) => r !== p.roleId)) {
        expect(JSON.stringify(mine)).not.toContain(s.challenge!.data.intel[other]);
      }
    }
    expect(omegaPrivateView(s, 'stranger', NAMES)).toBeNull();
  });

  it('sharing intel pins it to the board, once per round', () => {
    let s = act(started(), 'cy', { type: 'share-intel' });
    const cy = s.players.find((p) => p.userId === 'cy')!;
    expect(omegaView('g', s, NAMES).sharedIntel).toEqual([expect.objectContaining({ displayName: 'CY', text: s.challenge!.data.intel[cy.roleId] })]);
    expectRejected(() => act(s, 'cy', { type: 'share-intel' }), 'invalid_state');
    s = choose(s, 'success');
    expect(omegaPrivateView(s, 'cy', NAMES)!.intelShared).toBe(false);
  });

  it('the dossier is revealed only when the game is over', () => {
    let s = started();
    expect(omegaView('g', s, NAMES).dossier).toBeNull();
    for (let i = 0; i < 4; i++) s = choose(s, 'failure');
    const v = omegaView('g', s, NAMES);
    expect(v.outcome).toMatchObject({ result: 'defeat' });
    expect(v.dossier).toMatchObject({ objective: SCENARIO.objective, core: SCENARIO.core, source: 'library' });
  });

  it('only team members may act', () => {
    expectRejected(() => act(started(), 'stranger', { type: 'share-intel' }), 'forbidden');
  });
});
