import { randomUUID } from 'node:crypto';
import { VITAL_RESOURCES, type GameAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/games/alien-survival/content.js';
import { applyAction, applyNarration, EVENT_FLOOR, narratorOrder, resolvePlan, startWorld, type WorldState } from '../src/games/alien-survival/engine.js';
import { crewView } from '../src/games/alien-survival/views.js';

const content = loadGameContent('alien-survival');
const players = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);

type Plan = Record<string, string>;

/** The plan pooled knowledge points to, each day. */
const BEST: Plan[] = [
  { source: 'frozen-stream', treatment: 'magnet', expedition: 'two-quick' },
  { shelter: 'wreck-hull', seal: 'foam', power: 'lightning-rod' },
  { approach: 'send-team', response: 'mimic-pattern', offering: 'minerals' },
  { priority: 'reactor', parts: 'alien-alloy', crew: 'shifts' },
  { route: 'main-tunnel', light: 'chem-lights', harvest: 'blue-fungus' },
  { suspect: 'fuel', evidence: 'fuel-samples', fix: 'filter-fuel' },
  { site: 'ridge', travel: 'repair-and-drive', fuel: 'as-is' },
];

/** Plausible-looking plans a crew that doesn't talk might pick. */
const CARELESS: Plan[] = [
  { source: 'frozen-stream', treatment: 'boil', expedition: 'whole-crew' },
  { shelter: 'cave-mouth', seal: 'tarp', power: 'generator' },
  { approach: 'send-team', response: 'broadcast-mayday', offering: 'water' },
  { priority: 'reactor', parts: 'salvage-rover', crew: 'everyone' },
  { route: 'main-tunnel', light: 'torches', harvest: 'white-fungus' },
  { suspect: 'navigation', evidence: 'black-box', fix: 'recalibrate' },
  { site: 'crash-site', travel: 'rover', fuel: 'as-is' },
];

function act(state: WorldState, actor: string, action: Record<string, unknown>) {
  return applyAction(state, content, actor, { actionId: randomUUID(), ...action } as GameAction).state;
}

/** Everyone shares a clue, player 1 proposes, the crew votes it through, then everyone gets ready. */
function playDay(state: WorldState, plan: Plan): WorldState {
  const challenge = content.challenges.get(state.challenge.id)!;
  for (const p of state.players) state = act(state, p.userId, { type: 'share-clue', clueId: challenge.clues[p.roleId]![0]!.id });
  state = act(state, state.players[0]!.userId, { type: 'propose', choices: plan });
  const pid = state.challenge.proposals.at(-1)!.proposalId;
  for (const p of state.players) {
    if (state.phase !== 'challenge') break;
    state = act(state, p.userId, { type: 'vote', proposalId: pid });
  }
  // Agents may or may not narrate; the game never waits for them.
  for (const entry of state.story.filter((e) => e.narrationPending)) state = applyNarration(state, entry.id, null, null).state;
  for (const p of state.players) {
    if (state.phase !== 'debrief') break;
    state = act(state, p.userId, { type: 'ready' });
  }
  return state;
}

function playCampaign(n: number, seed: number, plans: Plan[]): WorldState {
  let { state } = startWorld(content, players(n), seed);
  for (const plan of plans) {
    if (state.phase === 'victory' || state.phase === 'defeat') break;
    state = playDay(state, plan);
  }
  return state;
}

describe('campaign', () => {
  it('runs seven challenges in order', () => {
    expect(content.challengeOrder).toHaveLength(7);
    const state = playCampaign(4, 1, BEST);
    expect(state.history.map((h) => h.challengeId)).toEqual(content.challengeOrder);
  });

  it.each([4, 5, 6, 7, 8])('a crew of %i that pools its knowledge wins (several seeds)', (n) => {
    for (const seed of [1, 2, 3, 42, 1234]) {
      const state = playCampaign(n, seed, BEST);
      expect(state.phase, `seed ${seed}: ${state.endReason}`).toBe('victory');
      expect(state.history.every((h) => h.tier === 'success')).toBe(true);
      expect(state.day).toBe(7);
    }
  });

  it.each([4, 8])('a crew of %i that never pools knowledge loses well before escape', (n) => {
    const state = playCampaign(n, 7, CARELESS);
    expect(state.phase).toBe('defeat');
    expect(state.day).toBeLessThan(7);
    expect(state.endReason).toMatch(/health|ran out/);
  });

  it('remembers earlier decisions: scrapping the rover on day 4 rules out driving on day 7', () => {
    const scrapped = [...BEST.slice(0, 3), { ...BEST[3]!, parts: 'salvage-rover' }, ...BEST.slice(4)];
    const lost = playCampaign(4, 5, scrapped);
    expect(lost.flags).toContain('rover-scrapped');
    expect(lost.history.at(-1)?.tier).toBe('failure');
    expect(lost.phase).toBe('defeat');

    // Walking still gets a battered crew out.
    const walked = playCampaign(4, 5, [...scrapped.slice(0, 6), { site: 'ridge', travel: 'walk', fuel: 'as-is' }]);
    expect(walked.history.at(-1)?.tier).toBe('partial');
    expect(walked.phase).toBe('victory');
    expect(walked.endReason).toMatch(/battered/);
  });

  it('remembers earlier decisions: an uncleaned fuel tank fails the launch', () => {
    const wrongCause = [...BEST.slice(0, 5), { suspect: 'navigation', evidence: 'black-box', fix: 'recalibrate' }, BEST[6]!];
    const state = playCampaign(4, 9, wrongCause);
    expect(state.flags).not.toContain('fuel-clean');
    expect(state.phase).toBe('defeat');
    expect(state.endReason).toMatch(/launch failed/);
  });

  it('the day-1 separator pays off on day 6', () => {
    const withSeparator = resolvePlan(content.challenges.get('crash-cause')!, 'p', BEST[5]!, ['separator-built']);
    const without = resolvePlan(content.challenges.get('crash-cause')!, 'p', BEST[5]!, []);
    expect(withSeparator.outcome.tier).toBe('success');
    expect(without.outcome.tier).toBe('partial');
  });

  it('every challenge can be won and can be lost', () => {
    const allFlags = ['separator-built', 'rover-repaired', 'fuel-clean', 'dome-friend', 'reactor-online'];
    for (const id of content.challengeOrder) {
      const ch = content.challenges.get(id)!;
      const tiers = new Set<string>();
      const walk = (i: number, plan: Plan) => {
        if (i === ch.slots.length) {
          for (const flags of [[], allFlags]) tiers.add(resolvePlan(ch, 'p', plan, flags).outcome.tier);
          return;
        }
        for (const o of ch.slots[i]!.options) walk(i + 1, { ...plan, [ch.slots[i]!.id]: o.id });
      };
      walk(0, {});
      expect(tiers, id).toContain('success');
      expect(tiers, id).toContain('failure');
    }
  });

  it('nightly upkeep scales with crew size and can end the expedition', () => {
    let { state } = startWorld(content, players(4), 3);
    state = playDay(state, BEST[0]!);
    const night = state.story.find((e) => e.kind === 'night')!;
    expect(night.delta).toEqual({ oxygen: -8, food: -8, water: -8 });

    // 15 oxygen - 10 for the trip - 8 overnight: no day-1 event can add oxygen back.
    let dying = startWorld(content, players(4), 3).state;
    dying = { ...dying, resources: { ...dying.resources, oxygen: 15 } };
    dying = playDay(dying, BEST[0]!);
    expect(dying.phase).toBe('defeat');
    expect(dying.endReason).toBe('Overnight, the crew ran out of oxygen.');
  });

  it('needs a majority to move on to the next day', () => {
    let { state } = startWorld(content, players(4), 3);
    const challenge = content.challenges.get(state.challenge.id)!;
    for (const p of state.players) state = act(state, p.userId, { type: 'share-clue', clueId: challenge.clues[p.roleId]![0]!.id });
    state = act(state, 'u1', { type: 'propose', choices: BEST[0]! });
    const pid = state.challenge.proposals[0]!.proposalId;
    for (const u of ['u1', 'u2', 'u3']) state = act(state, u, { type: 'vote', proposalId: pid });
    expect(() => act(state, 'u1', { type: 'share-clue', clueId: 'x' })).toThrow(/already over/);
    state = act(state, 'u1', { type: 'ready' });
    expect(() => act(state, 'u1', { type: 'ready' })).toThrow(/already ready/);
    state = act(state, 'u2', { type: 'ready' });
    expect(state.day).toBe(1);
    state = act(state, 'u4', { type: 'ready' });
    expect(state.day).toBe(2);
    expect(state.phase).toBe('challenge');
    expect(state.challenge).toMatchObject({ id: 'toxic-storm', sharedClues: [], proposals: [], outcome: null });
  });
});

describe('World Director', () => {
  it('picks matching events deterministically, uses each at most once, and never below the floor', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const a = playCampaign(6, seed, BEST);
      const b = playCampaign(6, seed, BEST);
      const events = a.story.filter((e) => e.kind === 'event');
      expect(events.map((e) => e.title)).toEqual(b.story.filter((e) => e.kind === 'event').map((e) => e.title));
      expect(new Set(a.usedEvents).size).toBe(a.usedEvents.length);
      expect(events.length).toBeGreaterThan(0);
    }
  });

  it('an event alone can never push a resource below the floor', () => {
    let { state } = startWorld(content, players(4), 11);
    // A failed day-1 plan with very low oxygen: "valve left open" (-10 oxygen) becomes eligible.
    state = { ...state, resources: { ...state.resources, oxygen: 18 } };
    state = playDay(state, { source: 'frozen-stream', treatment: 'boil', expedition: 'two-quick' });
    const event = state.story.find((e) => e.kind === 'event');
    if (event?.delta.oxygen) expect(18 - 10 + event.delta.oxygen).toBeGreaterThanOrEqual(EVENT_FLOOR);
    for (const k of VITAL_RESOURCES) expect(state.resources[k]).toBeGreaterThanOrEqual(0);
  });

  it('agents can only change the words, never the numbers, and only once', () => {
    let { state } = startWorld(content, players(4), 3);
    const challenge = content.challenges.get(state.challenge.id)!;
    for (const p of state.players) state = act(state, p.userId, { type: 'share-clue', clueId: challenge.clues[p.roleId]![0]!.id });
    state = act(state, 'u1', { type: 'propose', choices: BEST[0]! });
    const pid = state.challenge.proposals[0]!.proposalId;
    for (const u of ['u1', 'u2', 'u3']) state = act(state, u, { type: 'vote', proposalId: pid });
    const entry = state.story.find((e) => e.kind === 'event')!;
    expect(entry.narrationPending).toBe(true);
    const before = structuredClone(state.resources);
    const narrated = applyNarration(state, entry.id, 'The sky cracked open and rained iron.', 'u2').state;
    expect(narrated.resources).toEqual(before);
    const view = crewView('g', narrated, content, new Map([['u2', 'Ben']]));
    expect(view.story.find((e) => e.id === entry.id)).toMatchObject({ text: 'The sky cracked open and rained iron.', narratedByName: 'Ben', narrationPending: false });
    expect(() => applyNarration(narrated, entry.id, 'again', 'u3')).toThrow(/already narrated/);
  });

  it('rotates narration duty through the crew', () => {
    const { state } = startWorld(content, players(4), 3);
    expect(narratorOrder(state)[0]).toBe('u1');
    expect(narratorOrder({ ...state, day: 2 })[0]).toBe('u2');
    expect(narratorOrder({ ...state, day: 5 })[0]).toBe('u1');
  });
});
