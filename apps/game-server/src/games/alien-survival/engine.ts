import {
  RESOURCE_KEYS,
  RESOURCE_MAX,
  VITAL_RESOURCES,
  type GameAction,
  type GamePhase,
  type OutcomeTier,
  type PlayerStats,
  type ResourceKey,
  type Resources,
  type Verdict,
} from '@chaos-club/shared-contracts';
import type { ChallengeDef, EventDef, GameContent } from './content.js';

/**
 * The deterministic core of a game. Pure functions only: no I/O, no clock, no Math.random.
 * The server persists `WorldState` and is the only caller. AI output never decides anything
 * here: agents can only supply narration text for an event the engine already applied.
 */

export interface WorldState {
  /** Bumped on every change. */
  version: number;
  seed: number;
  day: number;
  phase: GamePhase;
  resources: Resources;
  /** In join order. */
  players: { userId: string; roleId: string; stats: PlayerStats }[];
  challenge: ChallengeState;
  /** Lasting consequences of earlier decisions, checked by later challenges and events. */
  flags: string[];
  history: DayRecord[];
  story: StoryEntry[];
  usedEvents: string[];
  /** In debrief: survivors ready for the next day. */
  ready: string[];
  endReason: string | null;
}

export interface ChallengeState {
  id: string;
  sharedClues: { clueId: string; userId: string }[];
  proposals: { proposalId: string; userId: string; choices: Record<string, string> }[];
  /** userId -> proposalId */
  votes: Record<string, string>;
  outcome: Outcome | null;
}

export interface Outcome {
  tier: OutcomeTier;
  proposalId: string;
  choices: Record<string, string>;
  narrative: string[];
  delta: Partial<Resources>;
}

export interface DayRecord {
  day: number;
  challengeId: string;
  proposalId: string;
  proposedBy: string;
  choices: Record<string, string>;
  tier: OutcomeTier;
  delta: Partial<Resources>;
}

export interface StoryEntry {
  id: string;
  day: number;
  kind: 'event' | 'night';
  eventId: string | null;
  title: string;
  text: string;
  delta: Partial<Resources>;
  narratedBy: string | null;
  narrationPending: boolean;
}

export type EngineEventType =
  | 'world.started'
  | 'clue.shared'
  | 'plan.proposed'
  | 'vote.cast'
  | 'challenge.resolved'
  | 'director.event'
  | 'player.ready'
  | 'day.advanced'
  | 'game.ended'
  | 'narration.applied';

export interface EngineEvent {
  type: EngineEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export type EngineErrorCode = 'forbidden' | 'invalid_action' | 'invalid_state';

export class EngineError extends Error {
  constructor(
    readonly code: EngineErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

type Result = { state: WorldState; events: EngineEvent[] };

/** Events can sting, but never push a resource below this on their own. */
export const EVENT_FLOOR = 5;

const emptyStats = (): PlayerStats => ({ cluesShared: 0, proposals: 0, adopted: 0, votes: 0 });
const newChallenge = (id: string): ChallengeState => ({ id, sharedClues: [], proposals: [], votes: {}, outcome: null });

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

/** Assigns roles (core roles first, extras for bigger crews) in a seed-determined order. */
export function startWorld(content: GameContent, playerIds: string[], seed: number): Result {
  if (playerIds.length === 0) throw new EngineError('invalid_state', 'No players');
  if (playerIds.length > content.roleOrder.length) throw new EngineError('invalid_state', 'Too many players for the available roles');
  const roles = shuffle(content.roleOrder.slice(0, playerIds.length), mulberry32(seed));
  const players = playerIds.map((userId, i) => ({ userId, roleId: roles[i]!, stats: emptyStats() }));
  const state: WorldState = {
    version: 1,
    seed,
    day: 1,
    phase: 'challenge',
    resources: { ...content.startingResources },
    players,
    challenge: newChallenge(content.firstChallenge),
    flags: [],
    history: [],
    story: [],
    usedEvents: [],
    ready: [],
    endReason: null,
  };
  return {
    state,
    events: [
      { type: 'world.started', actorUserId: null, payload: { roles: players.map(({ userId, roleId }) => ({ userId, roleId })), challengeId: content.firstChallenge, seed } },
    ],
  };
}

/** Fills fields added after a world was first saved (older snapshots stay playable). */
export function normalizeWorld(raw: WorldState): WorldState {
  const s = structuredClone(raw);
  s.players = s.players.map((p) => ({ ...p, stats: p.stats ?? emptyStats() }));
  s.flags ??= [];
  s.history ??= [];
  s.story ??= [];
  s.usedEvents ??= [];
  s.ready ??= [];
  s.endReason ??= null;
  return s;
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

/**
 * Validates and applies one player action. Returns a new state (the input is never mutated)
 * and the events describing what happened. Throws EngineError if the action is not allowed;
 * in that case nothing changes.
 */
export function applyAction(state: WorldState, content: GameContent, actorId: string, action: GameAction): Result {
  const actor = state.players.find((p) => p.userId === actorId);
  if (!actor) throw new EngineError('forbidden', 'You are not part of this crew');
  if (state.phase === 'victory' || state.phase === 'defeat') throw new EngineError('invalid_state', 'The expedition is over');
  const next = structuredClone(state);
  const me = next.players.find((p) => p.userId === actorId)!;
  const events: EngineEvent[] = [];

  if (action.type === 'ready') {
    if (next.phase !== 'debrief') throw new EngineError('invalid_state', 'There is nothing to move on from yet');
    if (next.ready.includes(actorId)) throw new EngineError('invalid_action', 'You are already ready');
    next.ready.push(actorId);
    events.push({ type: 'player.ready', actorUserId: actorId, payload: { ready: next.ready.length } });
    if (next.ready.length >= votesNeeded(next)) advanceDay(next, content, events);
    next.version = state.version + 1;
    return { state: next, events };
  }

  if (next.phase !== 'challenge') throw new EngineError('invalid_state', "Today's challenge is already over");
  const challenge = getChallenge(content, next.challenge.id);

  switch (action.type) {
    case 'share-clue': {
      const own = challenge.clues[actor.roleId] ?? [];
      if (!own.some((c) => c.id === action.clueId)) throw new EngineError('invalid_action', 'That is not one of your clues');
      if (next.challenge.sharedClues.some((c) => c.clueId === action.clueId)) throw new EngineError('invalid_action', 'You already shared that clue');
      next.challenge.sharedClues.push({ clueId: action.clueId, userId: actorId });
      me.stats.cluesShared++;
      events.push({ type: 'clue.shared', actorUserId: actorId, payload: { clueId: action.clueId } });
      break;
    }

    case 'propose': {
      validateChoices(challenge, action.choices);
      // One live proposal per survivor: a new one replaces your previous one and its votes.
      const previous = next.challenge.proposals.find((p) => p.userId === actorId);
      if (previous) {
        next.challenge.proposals = next.challenge.proposals.filter((p) => p !== previous);
        for (const [voter, pid] of Object.entries(next.challenge.votes)) if (pid === previous.proposalId) delete next.challenge.votes[voter];
      }
      const choices = Object.fromEntries(challenge.slots.map((s) => [s.id, action.choices[s.id]!]));
      next.challenge.proposals.push({ proposalId: action.actionId, userId: actorId, choices });
      me.stats.proposals++;
      events.push({ type: 'plan.proposed', actorUserId: actorId, payload: { proposalId: action.actionId, choices, replaces: previous?.proposalId ?? null } });
      break;
    }

    case 'vote': {
      const proposal = next.challenge.proposals.find((p) => p.proposalId === action.proposalId);
      if (!proposal) throw new EngineError('invalid_action', 'That proposal no longer exists');
      const intel = intelStatus(next, content);
      if (!intel.met) throw new EngineError('invalid_state', intel.reason);
      if (next.challenge.votes[actorId] === proposal.proposalId) throw new EngineError('invalid_action', 'You already voted for that plan');
      next.challenge.votes[actorId] = proposal.proposalId;
      me.stats.votes++;
      events.push({ type: 'vote.cast', actorUserId: actorId, payload: { proposalId: proposal.proposalId } });
      const support = Object.values(next.challenge.votes).filter((pid) => pid === proposal.proposalId).length;
      if (support >= votesNeeded(next)) resolveChallenge(next, content, challenge, proposal, events);
      break;
    }
  }

  next.version = state.version + 1;
  return { state: next, events };
}

// ---------------------------------------------------------------------------
// Day cycle
// ---------------------------------------------------------------------------

function resolveChallenge(
  next: WorldState,
  content: GameContent,
  challenge: ChallengeDef,
  proposal: ChallengeState['proposals'][number],
  events: EngineEvent[],
): void {
  const { outcome, setFlags } = resolvePlan(challenge, proposal.proposalId, proposal.choices, next.flags);
  next.challenge.outcome = outcome;
  next.resources = applyDelta(next.resources, outcome.delta);
  for (const f of setFlags) if (!next.flags.includes(f)) next.flags.push(f);
  const proposer = next.players.find((p) => p.userId === proposal.userId);
  if (proposer) proposer.stats.adopted++;
  next.history.push({
    day: next.day,
    challengeId: challenge.id,
    proposalId: proposal.proposalId,
    proposedBy: proposal.userId,
    choices: { ...proposal.choices },
    tier: outcome.tier,
    delta: outcome.delta,
  });
  events.push({
    type: 'challenge.resolved',
    actorUserId: null,
    payload: { day: next.day, challengeId: challenge.id, proposalId: proposal.proposalId, tier: outcome.tier, delta: outcome.delta, flags: setFlags },
  });

  const depleted = depletedVital(next.resources);
  if (depleted) return endGame(next, 'defeat', depletionReason(depleted, false), events);

  if (next.day >= content.challengeOrder.length) {
    if (outcome.tier === 'failure') return endGame(next, 'defeat', 'The launch failed. The crew is stranded for good.', events);
    const how = outcome.tier === 'success' ? 'with everyone aboard and the engines singing' : 'battered, but with everyone aboard';
    return endGame(next, 'victory', `The ship cleared the atmosphere ${how}.`, events);
  }

  next.phase = 'debrief';
  next.ready = [];
  const event = pickEvent(next, content, outcome.tier);
  if (event) applyDirectorEvent(next, event, events);
}

/** Night falls: the crew consumes supplies, then the next day's challenge begins. */
function advanceDay(next: WorldState, content: GameContent, events: EngineEvent[]): void {
  const delta = upkeepFor(content, next.players.length);
  next.resources = applyDelta(next.resources, delta);
  next.story.push({
    id: `night-${next.day}`,
    day: next.day,
    kind: 'night',
    eventId: null,
    title: `Night ${next.day}`,
    text: `Overnight the crew got through ${describeUse(delta)}.`,
    delta,
    narratedBy: null,
    narrationPending: false,
  });
  const depleted = depletedVital(next.resources);
  if (depleted) return endGame(next, 'defeat', depletionReason(depleted, true), events);

  next.day++;
  next.challenge = newChallenge(content.challengeOrder[next.day - 1]!);
  next.phase = 'challenge';
  next.ready = [];
  events.push({ type: 'day.advanced', actorUserId: null, payload: { day: next.day, challengeId: next.challenge.id, upkeep: delta } });
}

function endGame(next: WorldState, phase: 'victory' | 'defeat', reason: string, events: EngineEvent[]): void {
  next.phase = phase;
  next.endReason = reason;
  next.ready = [];
  events.push({ type: 'game.ended', actorUserId: null, payload: { result: phase, reason, day: next.day } });
}

export function upkeepFor(content: GameContent, crewSize: number): Partial<Resources> {
  const delta: Partial<Resources> = {};
  for (const k of RESOURCE_KEYS) {
    const use = (content.upkeep.flat[k] ?? 0) + (content.upkeep.perPlayer[k] ?? 0) * crewSize;
    if (use > 0) delta[k] = -use;
  }
  return delta;
}

function describeUse(delta: Partial<Resources>): string {
  const parts = (Object.entries(delta) as [ResourceKey, number][]).map(([k, v]) => `${-v} ${k}`);
  return parts.length ? parts.join(', ') : 'nothing at all';
}

function depletedVital(resources: Resources): ResourceKey | null {
  return VITAL_RESOURCES.find((k) => resources[k] <= 0) ?? null;
}

function depletionReason(resource: ResourceKey, overnight: boolean): string {
  const when = overnight ? 'Overnight, the' : 'The';
  return resource === 'health' ? `${when} crew's health gave out.` : `${when} crew ran out of ${resource}.`;
}

// ---------------------------------------------------------------------------
// World Director
// ---------------------------------------------------------------------------

/** Deterministically picks an unused event whose conditions match the current world. */
export function pickEvent(state: WorldState, content: GameContent, lastTier: OutcomeTier): EventDef | null {
  const candidates = content.events.filter((e) => !state.usedEvents.includes(e.id) && eventMatches(e, state, lastTier));
  if (candidates.length === 0) return null;
  const total = candidates.reduce((sum, e) => sum + e.weight, 0);
  let roll = mulberry32((state.seed ^ Math.imul(state.day, 0x9e3779b1)) >>> 0)() * total;
  for (const e of candidates) {
    roll -= e.weight;
    if (roll < 0) return e;
  }
  return candidates[candidates.length - 1]!;
}

function eventMatches(e: EventDef, state: WorldState, lastTier: OutcomeTier): boolean {
  const w = e.when;
  if (w.minDay !== undefined && state.day < w.minDay) return false;
  if (w.maxDay !== undefined && state.day > w.maxDay) return false;
  if (w.lastTier && !w.lastTier.includes(lastTier)) return false;
  for (const [k, v] of Object.entries(w.resourceAbove ?? {}) as [ResourceKey, number][]) if (!(state.resources[k] > v)) return false;
  for (const [k, v] of Object.entries(w.resourceBelow ?? {}) as [ResourceKey, number][]) if (!(state.resources[k] < v)) return false;
  for (const f of w.flags ?? []) if (!state.flags.includes(f)) return false;
  return true;
}

function applyDirectorEvent(next: WorldState, event: EventDef, events: EngineEvent[]): void {
  // Fairness: an event alone never pushes a resource below EVENT_FLOOR.
  const delta: Partial<Resources> = {};
  for (const [k, v] of Object.entries(event.effects) as [ResourceKey, number][]) {
    const current = next.resources[k];
    const applied = v < 0 ? -Math.min(-v, Math.max(0, current - EVENT_FLOOR)) : v;
    if (applied !== 0) delta[k] = applied;
  }
  next.resources = applyDelta(next.resources, delta);
  next.usedEvents.push(event.id);
  const entry: StoryEntry = {
    id: `event-${next.day}-${event.id}`,
    day: next.day,
    kind: 'event',
    eventId: event.id,
    title: event.title,
    text: event.text,
    delta,
    narratedBy: null,
    narrationPending: true,
  };
  next.story.push(entry);
  events.push({ type: 'director.event', actorUserId: null, payload: { entryId: entry.id, eventId: event.id, delta } });
}

/** Replaces an event's fallback text with an agent's narration. Text only: numbers never change. */
export function applyNarration(state: WorldState, entryId: string, text: string | null, narratorId: string | null): Result {
  const entry = state.story.find((e) => e.id === entryId);
  if (!entry) throw new EngineError('invalid_action', 'Unknown story entry');
  if (!entry.narrationPending) throw new EngineError('invalid_state', 'This entry is already narrated');
  const next = structuredClone(state);
  const target = next.story.find((e) => e.id === entryId)!;
  target.narrationPending = false;
  if (text !== null && narratorId !== null) {
    target.text = text;
    target.narratedBy = narratorId;
  }
  next.version = state.version + 1;
  return {
    state: next,
    events: [{ type: 'narration.applied', actorUserId: narratorId, payload: { entryId, narrated: text !== null } }],
  };
}

/** Who narrates today's event: players in a rotating order, so no single seat pays for everyone. */
export function narratorOrder(state: WorldState): string[] {
  const ids = state.players.map((p) => p.userId);
  const shift = (state.day - 1) % ids.length;
  return [...ids.slice(shift), ...ids.slice(0, shift)];
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

export function votesNeeded(state: WorldState): number {
  return Math.floor(state.players.length / 2) + 1;
}

export interface IntelStatus {
  contributors: string[];
  requiredRoles: string[];
  missingRoles: string[];
  minContributors: number;
  met: boolean;
  reason: string;
}

/** Voting opens only once enough survivors (and the key roles) have put intel on the table. */
export function intelStatus(state: WorldState, content: GameContent): IntelStatus {
  const challenge = getChallenge(content, state.challenge.id);
  const contributors = [...new Set(state.challenge.sharedClues.map((c) => c.userId))];
  const minContributors = Math.min(challenge.minContributors, state.players.length);
  const presentRoles = new Set(state.players.map((p) => p.roleId));
  const requiredRoles = challenge.requiredRoles.filter((r) => presentRoles.has(r));
  const contributingRoles = new Set(state.players.filter((p) => contributors.includes(p.userId)).map((p) => p.roleId));
  const missingRoles = requiredRoles.filter((r) => !contributingRoles.has(r));
  const met = contributors.length >= minContributors && missingRoles.length === 0;
  const reason = met
    ? ''
    : contributors.length < minContributors
      ? `Voting opens once at least ${minContributors} survivors have shared a clue (${contributors.length} so far)`
      : `Voting opens once these roles have shared a clue: ${missingRoles.map((r) => content.roles.get(r)?.name ?? r).join(', ')}`;
  return { contributors, requiredRoles, missingRoles, minContributors, met, reason };
}

const VERDICT_RANK: Record<Verdict, number> = { good: 0, risky: 1, bad: 2 };
const TIER: Record<Verdict, OutcomeTier> = { good: 'success', risky: 'partial', bad: 'failure' };

/**
 * Deterministic outcome of a plan: option costs + every matching rule (rules may depend on
 * flags from earlier days); the worst verdict wins.
 */
export function resolvePlan(
  challenge: ChallengeDef,
  proposalId: string,
  choices: Record<string, string>,
  flags: readonly string[] = [],
): { outcome: Outcome; setFlags: string[] } {
  const delta: Partial<Resources> = {};
  const setFlags: string[] = [];
  const add = (effects: Partial<Resources>) => {
    for (const [k, v] of Object.entries(effects) as [ResourceKey, number][]) delta[k] = (delta[k] ?? 0) + v;
  };
  for (const slot of challenge.slots) {
    const option = slot.options.find((o) => o.id === choices[slot.id]);
    if (!option) continue;
    add(option.effects);
    setFlags.push(...(option.setFlags ?? []));
  }
  let worst: Verdict | null = null;
  const narrative: string[] = [];
  for (const rule of challenge.rules) {
    const matches =
      Object.entries(rule.when).every(([slotId, optionIds]) => optionIds.includes(choices[slotId] ?? '')) &&
      (rule.whenFlags ?? []).every((f) => flags.includes(f)) &&
      !(rule.whenNotFlags ?? []).some((f) => flags.includes(f));
    if (!matches) continue;
    add(rule.effects);
    setFlags.push(...(rule.setFlags ?? []));
    narrative.push(rule.narrative);
    if (worst === null || VERDICT_RANK[rule.verdict] > VERDICT_RANK[worst]) worst = rule.verdict;
  }
  if (worst === null) {
    worst = 'risky';
    narrative.push('Nobody is quite sure whether it worked.');
  }
  for (const k of Object.keys(delta) as ResourceKey[]) if (delta[k] === 0) delete delta[k];
  return { outcome: { tier: TIER[worst], proposalId, choices, narrative, delta }, setFlags: [...new Set(setFlags)] };
}

export function applyDelta(resources: Resources, delta: Partial<Resources>): Resources {
  const next = { ...resources };
  for (const k of RESOURCE_KEYS) next[k] = Math.max(0, Math.min(RESOURCE_MAX, next[k] + (delta[k] ?? 0)));
  return next;
}

function validateChoices(challenge: ChallengeDef, choices: Record<string, string>): void {
  const slotIds = new Set(challenge.slots.map((s) => s.id));
  for (const key of Object.keys(choices)) if (!slotIds.has(key)) throw new EngineError('invalid_action', `Unknown decision "${key}"`);
  for (const slot of challenge.slots) {
    const choice = choices[slot.id];
    if (!choice) throw new EngineError('invalid_action', `Choose an option for "${slot.label}"`);
    if (!slot.options.some((o) => o.id === choice)) throw new EngineError('invalid_action', `"${choice}" is not an option for "${slot.label}"`);
  }
}

export function getChallenge(content: GameContent, id: string): ChallengeDef {
  const challenge = content.challenges.get(id);
  if (!challenge) throw new EngineError('invalid_state', `Unknown challenge "${id}"`);
  return challenge;
}

// ---------------------------------------------------------------------------
// Seeded randomness (deterministic replays)
// ---------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
