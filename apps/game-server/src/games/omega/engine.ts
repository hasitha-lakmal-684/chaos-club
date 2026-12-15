import {
  OMEGA_ROLE_INFO,
  OMEGA_ROLES,
  OMEGA_RULES,
  type OmegaAction,
  type OmegaChallenge,
  type OmegaOptionId,
  type OmegaPhase,
  type OmegaRoleId,
  type OmegaScenario,
  type OmegaTier,
  type OmegaTransmissionKind,
  type OmegaTurnResult,
} from '@chaos-club/shared-contracts';
import { parseChallenge, parseScenario } from './validation.js';

/**
 * The OMEGA rules engine. Pure: every function takes a state and returns a new one plus the
 * events describing what happened, or throws OmegaEngineError and changes nothing.
 *
 * OMEGA (AI or library) only ever supplies validated content: a scenario at the start, and per
 * free-text decision the list of criteria the plan addressed, its reaction and optionally an
 * adapted next challenge. The meter, discoveries, confrontation and outcome are decided here.
 */

export const OPTION_IDS: readonly OmegaOptionId[] = ['a', 'b', 'c'];

export type OmegaEngineErrorCode = 'forbidden' | 'invalid_action' | 'invalid_state';
export class OmegaEngineError extends Error {
  constructor(
    readonly code: OmegaEngineErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OmegaEngineError';
  }
}

export type OmegaEventType =
  | 'omega.world.created'
  | 'omega.scenario.installed'
  | 'omega.intel.shared'
  | 'omega.decision.submitted'
  | 'omega.round.resolved'
  | 'omega.weakness.found'
  | 'omega.confrontation.started'
  | 'omega.confronted'
  | 'omega.link.lost'
  | 'game.ended';

export interface OmegaEvent {
  type: OmegaEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface OmegaPlayer {
  userId: string;
  roleId: OmegaRoleId;
  /** Roles nobody else holds in crews smaller than four (testing only). */
  extraRoles: OmegaRoleId[];
}

export interface ActiveChallenge {
  round: number;
  /** Index of the weakness this challenge guards. */
  weakness: number;
  data: OmegaChallenge;
  /** Display order: option id a/b/c → index into data.options. */
  optionOrder: number[];
  opportunity: boolean;
  /** Written by OMEGA during play rather than at the start. */
  adapted: boolean;
}

export interface PendingDecision {
  round: number;
  userId: string;
  text: string;
}

export interface RoundRecord {
  round: number;
  title: string;
  weakness: number;
  userId: string;
  decision: string;
  via: 'text' | 'option';
  tier: OmegaTier;
  criteriaMet: number[] | null;
  assessment: string | null;
  protocolBefore: number;
  protocolAfter: number;
  found: boolean;
}

export interface Transmission {
  id: string;
  round: number;
  kind: OmegaTransmissionKind;
  text: string;
}

export interface SharedIntel {
  userId: string;
  round: number;
  text: string;
}

export interface FinalState {
  /** Display order: candidate id a/b/c → 0 core, 1 first decoy, 2 second decoy. */
  order: number[];
  attemptsLeft: number;
  wrong: OmegaOptionId[];
}

/** The one OMEGA request in flight. OMEGA only ever runs on the host's bridge. */
export interface LinkTask {
  taskId: string;
  kind: 'genesis' | 'turn';
  providerUserId: string;
  /** 1 = first try, 2 = the retry. */
  attempt: number;
}

export interface OmegaState {
  kind: 'omega';
  version: number;
  seed: number;
  phase: OmegaPhase;
  players: OmegaPlayer[];
  source: 'ai' | 'library' | null;
  libraryId: string | null;
  /** True while OMEGA can judge free-text plans. Once the link is lost the crew picks options. */
  aiMode: boolean;
  scenario: OmegaScenario | null;
  protocol: number;
  round: number;
  discovered: { weakness: number; round: number }[];
  /** Failed attempts per weakness (selects the next pre-written challenge). */
  attempts: number[];
  challenge: ActiveChallenge | null;
  pending: PendingDecision | null;
  rounds: RoundRecord[];
  transmissions: Transmission[];
  sharedIntel: SharedIntel[];
  /** OMEGA's private notes on how it adapts; fed back into its later turns. */
  adaptations: string[];
  final: FinalState | null;
  endReason: string | null;
  link: { task: LinkTask | null };
}

export interface OmegaResult {
  state: OmegaState;
  events: OmegaEvent[];
}

const TERMINAL: readonly OmegaPhase[] = ['victory', 'defeat'];
export const isTerminal = (phase: OmegaPhase): boolean => TERMINAL.includes(phase);

const DEFAULT_REACTIONS: Record<OmegaTier, string[]> = {
  success: ['You found it. I will not let that happen twice.', 'Noted. Recalculating.'],
  partial: ['Close. Close is not enough.', 'You have scratched me. Scratches heal.'],
  failure: ['Predictable. My protocol advances.', 'Thank you. That was exactly what I needed you to do.'],
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

/** A new game waiting for its scenario. Roles are dealt now; 5–8 players pair up on the four roles. */
export function createOmegaWorld(userIds: string[], seed: number): OmegaResult {
  const roles = shuffle([...OMEGA_ROLES], rngFor(seed, 'roles'));
  const players: OmegaPlayer[] = userIds.map((userId, i) => ({
    userId,
    roleId: roles[i % roles.length]!,
    // With fewer than four players, leftover roles are spread over the crew.
    extraRoles: roles.filter((_, r) => r >= userIds.length && r % userIds.length === i),
  }));
  const state: OmegaState = {
    kind: 'omega',
    version: 1,
    seed,
    phase: 'genesis',
    players,
    source: null,
    libraryId: null,
    aiMode: true,
    scenario: null,
    protocol: 0,
    round: 0,
    discovered: [],
    attempts: [0, 0, 0],
    challenge: null,
    pending: null,
    rounds: [],
    transmissions: [],
    sharedIntel: [],
    adaptations: [],
    final: null,
    endReason: null,
    link: { task: null },
  };
  return { state, events: [{ type: 'omega.world.created', actorUserId: null, payload: { roles: players.map((p) => p.roleId) } }] };
}

/** Starts play with a validated scenario. It can never be replaced afterwards. */
export function installScenario(state: OmegaState, raw: unknown, source: 'ai' | 'library', libraryId: string | null = null): OmegaResult {
  if (state.phase !== 'genesis' || state.scenario) throw new OmegaEngineError('invalid_state', 'The scenario is already set');
  const parsed = parseScenario(raw);
  if (!parsed.ok) throw new OmegaEngineError('invalid_action', `Scenario rejected: ${parsed.problems.join('; ')}`);
  const s = next(state);
  s.scenario = parsed.value;
  s.source = source;
  s.libraryId = libraryId;
  s.aiMode = source === 'ai';
  s.link.task = null;
  s.round = 1;
  s.challenge = makeChallenge(s, 0, null);
  s.phase = 'investigation';
  transmit(s, 'opening', parsed.value.openingMessage);
  return {
    state: s,
    events: [{ type: 'omega.scenario.installed', actorUserId: null, payload: { source, libraryId, codename: parsed.value.codename } }],
  };
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applyOmegaAction(state: OmegaState, actorId: string, action: OmegaAction): OmegaResult {
  const actor = state.players.find((p) => p.userId === actorId);
  if (!actor) throw new OmegaEngineError('forbidden', 'You are not part of this team');
  if (isTerminal(state.phase)) throw new OmegaEngineError('invalid_state', 'The game is over');

  if (action.type !== 'share-intel' && action.step !== decisionStep(state)) {
    throw new OmegaEngineError('invalid_state', 'The team already decided this one');
  }

  switch (action.type) {
    case 'share-intel': {
      if (!state.challenge || (state.phase !== 'investigation' && state.phase !== 'deliberation')) {
        throw new OmegaEngineError('invalid_state', 'There is no intel to share right now');
      }
      if (state.sharedIntel.some((i) => i.userId === actorId && i.round === state.round)) {
        throw new OmegaEngineError('invalid_state', 'You already shared your intel this round');
      }
      const text = intelFor(state, actorId).join('\n');
      const s = next(state);
      s.sharedIntel.push({ userId: actorId, round: s.round, text });
      return { state: s, events: [{ type: 'omega.intel.shared', actorUserId: actorId, payload: { round: s.round } }] };
    }

    case 'decide': {
      requireInvestigation(state);
      if (!state.aiMode) throw new OmegaEngineError('invalid_state', "OMEGA's link is down: choose one of the options instead");
      const s = next(state);
      s.pending = { round: s.round, userId: actorId, text: action.text.trim() };
      s.phase = 'deliberation';
      return {
        state: s,
        events: [{ type: 'omega.decision.submitted', actorUserId: actorId, payload: { round: s.round, via: 'text', text: s.pending.text } }],
      };
    }

    case 'choose': {
      requireInvestigation(state);
      if (state.aiMode) throw new OmegaEngineError('invalid_state', 'Describe your plan in your own words: OMEGA is listening');
      const challenge = state.challenge!;
      const option = challenge.data.options[challenge.optionOrder[OPTION_IDS.indexOf(action.optionId)]!]!;
      const submitted: OmegaEvent = {
        type: 'omega.decision.submitted',
        actorUserId: actorId,
        payload: { round: state.round, via: 'option', optionId: action.optionId },
      };
      const resolved = resolveRound(state, {
        userId: actorId,
        decision: option.text,
        via: 'option',
        tier: option.tier,
        criteriaMet: null,
        assessment: null,
        reaction: null,
        adaptation: null,
        nextChallenge: null,
      });
      return { state: resolved.state, events: [submitted, ...resolved.events] };
    }

    case 'confront': {
      if (state.phase !== 'confrontation' || !state.final) throw new OmegaEngineError('invalid_state', 'The final confrontation has not started');
      if (state.final.wrong.includes(action.candidateId)) throw new OmegaEngineError('invalid_action', 'You already tried that one');
      const s = next(state);
      const final = s.final!;
      const candidate = final.order[OPTION_IDS.indexOf(action.candidateId)]!;
      const scenario = s.scenario!;
      const events: OmegaEvent[] = [
        { type: 'omega.confronted', actorUserId: actorId, payload: { candidateId: action.candidateId, correct: candidate === 0 } },
      ];
      if (candidate === 0) {
        events.push(...end(s, 'victory', `The team named OMEGA's core: ${scenario.core.name}.`));
        return { state: s, events };
      }
      final.wrong.push(action.candidateId);
      final.attemptsLeft -= 1;
      s.protocol = Math.min(OMEGA_RULES.protocolMax, s.protocol + OMEGA_RULES.wrongFinalPenalty);
      if (s.protocol >= OMEGA_RULES.protocolMax) {
        events.push(...end(s, 'defeat', `The strike hit a decoy and OMEGA completed its protocol: ${scenario.objective}`));
      } else if (final.attemptsLeft <= 0) {
        events.push(...end(s, 'defeat', `Both strikes hit decoys. OMEGA's core was ${scenario.core.name}.`));
      } else {
        const decoy = scenario.decoys[candidate - 1]!;
        transmit(s, 'taunt', `${decoy.name}? A decoy. ${pick(reactionsOf(scenario).failure, s.seed, `final:${final.attemptsLeft}`)}`);
      }
      return { state: s, events };
    }
  }
}

// ---------------------------------------------------------------------------
// OMEGA's answers
// ---------------------------------------------------------------------------

/** Applies OMEGA's judgement of the pending free-text decision. Throws if the judgement is invalid. */
export function resolveTurn(state: OmegaState, turn: OmegaTurnResult): OmegaResult {
  if (state.phase !== 'deliberation' || !state.pending || !state.challenge) throw new OmegaEngineError('invalid_state', 'No decision is waiting for OMEGA');
  const criteria = state.challenge.data.criteria.length;
  const met = turn.criteriaMet;
  if (new Set(met).size !== met.length || met.some((i) => i < 0 || i >= criteria)) {
    throw new OmegaEngineError('invalid_action', `criteriaMet must be distinct indexes below ${criteria}`);
  }
  let nextChallenge: OmegaChallenge | null = null;
  if (turn.nextChallenge) {
    const parsed = parseChallenge(turn.nextChallenge, state.scenario!);
    if (!parsed.ok) throw new OmegaEngineError('invalid_action', `Next challenge rejected: ${parsed.problems.join('; ')}`);
    nextChallenge = parsed.value;
  }
  const tier: OmegaTier = met.length === criteria ? 'success' : met.length > 0 ? 'partial' : 'failure';
  return resolveRound(state, {
    userId: state.pending.userId,
    decision: state.pending.text,
    via: 'text',
    tier,
    criteriaMet: [...met].sort(),
    assessment: turn.assessment,
    reaction: turn.reaction,
    adaptation: turn.adaptation,
    nextChallenge,
  });
}

/**
 * No provider can judge the pending free-text plan: the link is lost for the rest of the game.
 * The plan is set aside (it changes nothing) and the crew picks one of the fixed options.
 */
export function dropToOptions(state: OmegaState): OmegaResult {
  if (state.phase !== 'deliberation' || !state.pending) throw new OmegaEngineError('invalid_state', 'No decision is waiting for OMEGA');
  const s = next(state);
  s.pending = null;
  s.phase = 'investigation';
  s.aiMode = false;
  s.link.task = null;
  transmit(s, 'link-lost', "[Signal lost. Without OMEGA's voice nobody can weigh a free-form plan. Your plan was set aside: choose one of the options.]");
  return { state: s, events: [{ type: 'omega.link.lost', actorUserId: null, payload: { round: s.round, during: 'turn' } }] };
}

/** Records OMEGA's next (or retried) request. */
export function assignLink(state: OmegaState, task: LinkTask): OmegaResult {
  const s = next(state);
  s.link.task = task;
  return { state: s, events: [] };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

interface RoundInput {
  userId: string;
  decision: string;
  via: 'text' | 'option';
  tier: OmegaTier;
  criteriaMet: number[] | null;
  assessment: string | null;
  reaction: string | null;
  adaptation: string | null;
  nextChallenge: OmegaChallenge | null;
}

/** The meter rise for a tier. Exported for tests and the rules table. */
export function protocolGain(tier: OmegaTier, opportunity: boolean): number {
  return OMEGA_RULES.protocolGain[opportunity ? 'opportunity' : 'normal'][tier];
}

function resolveRound(state: OmegaState, r: RoundInput): OmegaResult {
  const s = next(state);
  const scenario = s.scenario!;
  const challenge = s.challenge!;
  const before = s.protocol;
  s.protocol = Math.min(OMEGA_RULES.protocolMax, before + protocolGain(r.tier, challenge.opportunity));
  const found = r.tier !== 'failure';
  if (found) s.discovered.push({ weakness: challenge.weakness, round: challenge.round });
  else s.attempts[challenge.weakness] = (s.attempts[challenge.weakness] ?? 0) + 1;

  s.rounds.push({
    round: challenge.round,
    title: challenge.data.title,
    weakness: challenge.weakness,
    userId: r.userId,
    decision: r.decision,
    via: r.via,
    tier: r.tier,
    criteriaMet: r.criteriaMet,
    assessment: r.assessment,
    protocolBefore: before,
    protocolAfter: s.protocol,
    found,
  });
  s.pending = null;
  s.link.task = null;
  if (r.adaptation) s.adaptations.push(r.adaptation);
  transmit(s, 'reaction', r.reaction ?? pick(reactionsOf(scenario)[r.tier], s.seed, `react:${challenge.round}`));

  const events: OmegaEvent[] = [
    {
      type: 'omega.round.resolved',
      actorUserId: r.userId,
      payload: { round: challenge.round, via: r.via, tier: r.tier, protocolBefore: before, protocolAfter: s.protocol },
    },
  ];
  if (found) {
    events.push({ type: 'omega.weakness.found', actorUserId: null, payload: { round: challenge.round, weakness: challenge.weakness } });
  }

  if (s.protocol >= OMEGA_RULES.protocolMax) {
    events.push(...end(s, 'defeat', `OMEGA completed its protocol: ${scenario.objective}`));
  } else if (s.discovered.length >= OMEGA_RULES.weaknesses) {
    events.push(...startConfrontation(s));
  } else {
    s.round += 1;
    const nextWeakness = [0, 1, 2].find((w) => !s.discovered.some((d) => d.weakness === w))!;
    s.challenge = makeChallenge(s, nextWeakness, r.nextChallenge);
    s.phase = 'investigation';
  }
  return { state: s, events };
}

function startConfrontation(s: OmegaState): OmegaEvent[] {
  s.round += 1;
  s.challenge = null;
  s.phase = 'confrontation';
  s.final = { order: shuffle([0, 1, 2], rngFor(s.seed, 'final')), attemptsLeft: OMEGA_RULES.finalAttempts, wrong: [] };
  transmit(s, 'confrontation', s.scenario!.finale.confrontation);
  return [{ type: 'omega.confrontation.started', actorUserId: null, payload: { round: s.round } }];
}

function end(s: OmegaState, result: 'victory' | 'defeat', reason: string): OmegaEvent[] {
  s.phase = result;
  s.endReason = reason;
  s.challenge = null;
  s.pending = null;
  s.link.task = null;
  transmit(s, result, s.scenario!.finale[result]);
  return [{ type: 'game.ended', actorUserId: null, payload: { result, reason, protocol: s.protocol } }];
}

function makeChallenge(s: OmegaState, weakness: number, adapted: OmegaChallenge | null): ActiveChallenge {
  const list = s.scenario!.challenges[weakness]!;
  const data = adapted ?? list[(s.attempts[weakness] ?? 0) % list.length]!;
  return {
    round: s.round,
    weakness,
    data,
    optionOrder: shuffle([0, 1, 2], rngFor(s.seed, `options:${s.round}`)),
    opportunity: s.protocol >= OMEGA_RULES.opportunityAtProtocol && s.discovered.length < OMEGA_RULES.opportunityBelowFound,
    adapted: adapted !== null,
  };
}

function requireInvestigation(state: OmegaState): void {
  if (state.phase === 'deliberation') throw new OmegaEngineError('invalid_state', 'OMEGA is still answering the last decision');
  if (state.phase !== 'investigation' || !state.challenge) throw new OmegaEngineError('invalid_state', 'There is no challenge to decide right now');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** How many team decisions have been made: resolved rounds, pending plans and final picks. */
export function decisionStep(state: OmegaState): number {
  return state.rounds.length + (state.pending ? 1 : 0) + (state.final?.wrong.length ?? 0);
}

/** The intel lines a player sees this round: their role's, plus any extra roles they cover. */
export function intelFor(state: OmegaState, userId: string): string[] {
  const player = state.players.find((p) => p.userId === userId);
  const challenge = state.challenge;
  if (!player || !challenge) return [];
  const own = challenge.data.intel[player.roleId];
  const extra = player.extraRoles.map((r) => `${OMEGA_ROLE_INFO[r].name}: ${challenge.data.intel[r]}`);
  return [own, ...extra];
}

function reactionsOf(scenario: OmegaScenario): Record<OmegaTier, string[]> {
  return scenario.reactions ?? DEFAULT_REACTIONS;
}

function transmit(s: OmegaState, kind: OmegaTransmissionKind, text: string): void {
  s.transmissions.push({ id: `t${s.transmissions.length + 1}`, round: s.round, kind, text });
}

function next(state: OmegaState): OmegaState {
  const s = structuredClone(state);
  s.version += 1;
  return s;
}

function pick<T>(list: readonly T[], seed: number, salt: string): T {
  return list[Math.floor(rngFor(seed, salt)() * list.length)]!;
}

export function shuffle<T>(items: T[], rng: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** A deterministic random stream per (game seed, purpose): replays always deal the same way. */
export function rngFor(seed: number, salt: string): () => number {
  let h = seed >>> 0;
  for (let i = 0; i < salt.length; i++) h = Math.imul(h ^ salt.charCodeAt(i), 2654435761) >>> 0;
  let t = h;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
