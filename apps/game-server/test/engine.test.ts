import { randomUUID } from 'node:crypto';
import type { GameAction } from '@chaos-club/shared-contracts';
import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/games/alien-survival/content.js';
import { applyAction, applyDelta, EngineError, resolvePlan, startWorld, type WorldState } from '../src/games/alien-survival/engine.js';
import { crewView, privateView } from '../src/games/alien-survival/views.js';

const content = loadGameContent('alien-survival');
const challenge = content.challenges.get('clean-water')!;
const BEST = { source: 'frozen-stream', treatment: 'magnet', expedition: 'two-quick' };
const players = (n: number) => Array.from({ length: n }, (_, i) => `u${i + 1}`);

/** Omit that distributes over the action union. */
type ActionInput = GameAction extends infer A ? (A extends GameAction ? Omit<A, 'actionId'> : never) : never;

function act(state: WorldState, actor: string, action: ActionInput) {
  return applyAction(state, content, actor, { actionId: randomUUID(), ...action } as GameAction);
}

/** Who holds a given role in this world. */
const holder = (state: WorldState, roleId: string) => state.players.find((p) => p.roleId === roleId)!.userId;
const firstClue = (roleId: string) => challenge.clues[roleId]![0]!.id;

/** Shares one clue from each of the given roles. */
function shareFrom(state: WorldState, roles: string[]): WorldState {
  for (const r of roles) state = act(state, holder(state, r), { type: 'share-clue', clueId: firstClue(r) }).state;
  return state;
}

describe('content', () => {
  it('loads and cross-validates the Alien Survival content', () => {
    expect(content.roleOrder.slice(0, 4)).toEqual(['scientist', 'engineer', 'explorer', 'commander']);
    expect(challenge.slots.map((s) => s.id)).toEqual(['source', 'treatment', 'expedition']);
  });
});

describe('roles', () => {
  it.each([4, 5, 6, 7, 8])('gives %i players distinct roles, always including the four core roles', (n) => {
    const { state } = startWorld(content, players(n), 42);
    const roles = state.players.map((p) => p.roleId);
    expect(new Set(roles).size).toBe(n);
    for (const core of ['scientist', 'engineer', 'explorer', 'commander']) expect(roles).toContain(core);
  });

  it('is deterministic for a seed and varies across seeds', () => {
    const a = startWorld(content, players(6), 7).state.players;
    const b = startWorld(content, players(6), 7).state.players;
    expect(a).toEqual(b);
    const seeds = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => JSON.stringify(startWorld(content, players(6), s).state.players)));
    expect(seeds.size).toBeGreaterThan(1);
  });
});

describe('privacy', () => {
  it('never puts an unshared clue in the crew view', () => {
    let { state } = startWorld(content, players(4), 1);
    state = shareFrom(state, ['scientist']);
    const json = JSON.stringify(crewView('g', state, content, new Map()));
    expect(json).toContain(challenge.clues['scientist']![0]!.text);
    for (const [role, clues] of Object.entries(challenge.clues)) {
      for (const c of clues) if (!(role === 'scientist' && c.id === firstClue('scientist'))) expect(json).not.toContain(c.text);
    }
  });

  it('shows each player only their own role clues', () => {
    const { state } = startWorld(content, players(4), 1);
    for (const p of state.players) {
      const me = privateView(state, content, p.userId)!;
      expect(me.role.id).toBe(p.roleId);
      expect(me.clues.map((c) => c.clueId)).toEqual(challenge.clues[p.roleId]!.map((c) => c.id));
    }
    expect(privateView(state, content, 'stranger')).toBeNull();
  });
});

describe('actions', () => {
  it('rejects invalid actions without changing anything', () => {
    const { state } = startWorld(content, players(4), 1);
    const before = structuredClone(state);
    const sci = holder(state, 'scientist');
    const eng = holder(state, 'engineer');
    const expectError = (fn: () => unknown, code: string) => {
      try {
        fn();
        throw new Error('expected EngineError');
      } catch (err) {
        expect(err).toBeInstanceOf(EngineError);
        expect((err as EngineError).code).toBe(code);
      }
    };
    expectError(() => act(state, 'stranger', { type: 'share-clue', clueId: firstClue('scientist') }), 'forbidden');
    expectError(() => act(state, eng, { type: 'share-clue', clueId: firstClue('scientist') }), 'invalid_action');
    expectError(() => act(state, sci, { type: 'share-clue', clueId: 'no-such-clue' }), 'invalid_action');
    expectError(() => act(state, sci, { type: 'propose', choices: { source: 'frozen-stream' } }), 'invalid_action');
    expectError(() => act(state, sci, { type: 'propose', choices: { ...BEST, source: 'ocean' } }), 'invalid_action');
    expectError(() => act(state, sci, { type: 'propose', choices: { ...BEST, extra: 'x' } }), 'invalid_action');
    expectError(() => act(state, sci, { type: 'vote', proposalId: randomUUID() }), 'invalid_action');
    expect(state).toEqual(before);
  });

  it('refuses to share the same clue twice', () => {
    let { state } = startWorld(content, players(4), 1);
    state = shareFrom(state, ['scientist']);
    expect(() => act(state, holder(state, 'scientist'), { type: 'share-clue', clueId: firstClue('scientist') })).toThrow(/already shared/);
  });

  it('keeps voting closed until three survivors including scientist, engineer and explorer have shared', () => {
    let { state } = startWorld(content, players(4), 1);
    const cmd = holder(state, 'commander');
    const proposal = act(state, cmd, { type: 'propose', choices: BEST });
    state = proposal.state;
    const pid = state.challenge.proposals[0]!.proposalId;

    // Three contributors, but the Engineer is missing.
    state = shareFrom(state, ['scientist', 'explorer', 'commander']);
    expect(() => act(state, cmd, { type: 'vote', proposalId: pid })).toThrow(/Engineer/);
    state = shareFrom(state, ['engineer']);
    expect(act(state, cmd, { type: 'vote', proposalId: pid }).state.challenge.votes[cmd]).toBe(pid);
  });

  it('replacing your proposal drops the votes it had', () => {
    let { state } = startWorld(content, players(4), 1);
    state = shareFrom(state, ['scientist', 'engineer', 'explorer']);
    const sci = holder(state, 'scientist');
    state = act(state, sci, { type: 'propose', choices: BEST }).state;
    const first = state.challenge.proposals[0]!.proposalId;
    state = act(state, sci, { type: 'vote', proposalId: first }).state;
    state = act(state, sci, { type: 'propose', choices: { ...BEST, treatment: 'boil' } }).state;
    expect(state.challenge.proposals).toHaveLength(1);
    expect(state.challenge.votes).toEqual({});
  });
});

describe('resolution', () => {
  function playToEnd(choices: Record<string, string>, n = 4) {
    let { state } = startWorld(content, players(n), 3);
    state = shareFrom(state, ['scientist', 'engineer', 'explorer']);
    const proposer = state.players[0]!.userId;
    state = act(state, proposer, { type: 'propose', choices }).state;
    const pid = state.challenge.proposals[0]!.proposalId;
    const events = [];
    for (const p of state.players) {
      if (state.phase !== 'challenge') break;
      const r = act(state, p.userId, { type: 'vote', proposalId: pid });
      state = r.state;
      events.push(...r.events);
    }
    return { state, events };
  }

  it('resolves on a majority vote and applies the outcome to shared resources', () => {
    const { state, events } = playToEnd(BEST);
    expect(state.phase).toBe('debrief');
    expect(state.challenge.outcome).toMatchObject({ tier: 'success', delta: { water: 50, energy: -15, equipment: -10, oxygen: -10 } });
    // Outcome first, then whatever the World Director's event did that night.
    const afterOutcome = applyDelta(content.startingResources, state.challenge.outcome!.delta);
    const eventDelta = state.story.find((e) => e.kind === 'event')?.delta ?? {};
    expect(state.resources).toEqual(applyDelta(afterOutcome, eventDelta));
    expect(state.resources.water).toBe(70);
    expect(state.flags).toEqual(['separator-built']);
    expect(state.history).toHaveLength(1);
    // 4 players: majority is 3 votes, so resolution happens on the third vote.
    expect(events.filter((e) => e.type === 'vote.cast')).toHaveLength(3);
    expect(events.map((e) => e.type)).toContain('challenge.resolved');
  });

  it('accepts no further actions once resolved', () => {
    const { state } = playToEnd(BEST);
    expect(() => act(state, state.players[3]!.userId, { type: 'share-clue', clueId: firstClue('commander') })).toThrow(/already over/);
  });

  it('has exactly one fully successful plan, which needs every core role to find', () => {
    const results: { choices: Record<string, string>; tier: string }[] = [];
    const [source, treatment, expedition] = challenge.slots;
    for (const s of source!.options) for (const t of treatment!.options) for (const e of expedition!.options) {
      const choices = { source: s.id, treatment: t.id, expedition: e.id };
      results.push({ choices, tier: resolvePlan(challenge, 'p', choices).outcome.tier });
    }
    expect(results.filter((r) => r.tier === 'success').map((r) => r.choices)).toEqual([BEST]);
    // Without the Scientist's knowledge, boiling the stream looks reasonable, and fails.
    expect(resolvePlan(challenge, 'p', { ...BEST, treatment: 'boil' }).outcome.tier).toBe('failure');
    // Without the Commander's, sending everyone looks reasonable, and is only partial.
    expect(resolvePlan(challenge, 'p', { ...BEST, expedition: 'whole-crew' }).outcome.tier).toBe('partial');
    // Without the Explorer's, the clean cave water looks perfect, and is only partial.
    expect(resolvePlan(challenge, 'p', { ...BEST, source: 'cave-drip', treatment: 'none' }).outcome.tier).toBe('partial');
  });

  it('clamps resources and declares defeat when one runs out', () => {
    let { state } = startWorld(content, players(4), 3);
    state = { ...state, resources: { ...state.resources, health: 30 } };
    state = shareFrom(state, ['scientist', 'engineer', 'explorer']);
    state = act(state, state.players[0]!.userId, { type: 'propose', choices: { source: 'crater-pool', treatment: 'none', expedition: 'two-quick' } }).state;
    const pid = state.challenge.proposals[0]!.proposalId;
    for (const p of state.players.slice(0, 3)) state = act(state, p.userId, { type: 'vote', proposalId: pid }).state;
    expect(state.resources.health).toBe(0);
    expect(state.phase).toBe('defeat');
  });

  it('is deterministic: the same actions give the same world', () => {
    const run = () => playToEnd({ source: 'cave-drip', treatment: 'charcoal', expedition: 'rover' }, 6).state;
    const a = run();
    const b = run();
    // Proposal ids are random per run; everything else must match.
    const strip = (s: WorldState) => ({
      ...s,
      challenge: { ...s.challenge, proposals: [], votes: {}, outcome: { ...s.challenge.outcome!, proposalId: '' } },
      history: s.history.map((h) => ({ ...h, proposalId: '' })),
    });
    expect(strip(a)).toEqual(strip(b));
  });
});
