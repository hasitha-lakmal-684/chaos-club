import {
  caseProblems,
  INTERROGATION_RULES as R,
  InterrogationCase,
  SuspectAnswer,
  SUSPECT_IDS,
  type InterrogationAction,
  type InterrogationPhase,
  type InterrogationTopic,
  type SuspectId,
} from '@chaos-club/shared-contracts';

/**
 * The Interrogation rules. Pure: (state, input) -> { state, events }, seeded, no I/O. The case's
 * truth (culprit, motive, which card breaks whose story) is fixed when the case is installed;
 * the AI only writes suspects' replies, and the server decides what a reply may change.
 */

export type InterrogationEventType =
  | 'interrogation.world.created'
  | 'interrogation.case.requested'
  | 'interrogation.case.installed'
  | 'interrogation.case.rejected'
  | 'interrogation.question.asked'
  | 'interrogation.question.answered'
  | 'interrogation.question.dropped'
  | 'interrogation.question.requested'
  | 'interrogation.evidence.shared'
  | 'interrogation.round.ended'
  | 'interrogation.accusation.proposed'
  | 'interrogation.accusation.confirmed'
  | 'interrogation.mode.topics'
  | 'interrogation.ended';

export interface InterrogationEvent {
  type: InterrogationEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface InterrogationResult {
  state: InterrogationState;
  events: InterrogationEvent[];
}

export interface Exchange {
  id: number;
  round: number;
  askerId: string;
  suspectId: SuspectId;
  question: string;
  topic: InterrogationTopic | null;
  evidenceId: string | null;
  /** Null while the AI is answering. */
  answer: string | null;
  stress: number;
  lying: boolean;
  cracked: boolean;
  revealed: string[];
  source: 'ai' | 'topic';
}

export interface SuspectState {
  stress: number;
  cracked: boolean;
  revealed: string[];
}

export interface InterrogationState {
  kind: 'interrogation';
  version: number;
  seed: number;
  phase: InterrogationPhase;
  round: number;
  /** In join order. */
  players: string[];
  case: InterrogationCase | null;
  source: 'ai' | 'library' | null;
  libraryId: string | null;
  /** Typed questions go to the AI (topics work too); false: players pick topics only. */
  aiMode: boolean;
  /** Whose seat's AI writes the case and plays the suspects (a user id), if any. */
  aiSeat: string | null;
  /** The host's AI writing the case (phase 'case'). */
  writer: { taskId: string | null; attempt: number } | null;
  hands: Record<string, string[]>;
  board: { evidenceId: string; userId: string; round: number }[];
  questionsLeft: number;
  suspects: Record<SuspectId, SuspectState>;
  transcript: Exchange[];
  nextExchangeId: number;
  /** A typed question waiting for the AI (one at a time), and the task answering it. */
  pending: { exchangeId: number; taskId: string | null; attempt: number } | null;
  accusation: { proposalId: number; proposedBy: string; suspectId: SuspectId; motiveId: string; evidenceIds: string[]; confirmedBy: string[] } | null;
  nextProposalId: number;
  outcome: { solved: boolean; stars: number; culpritRight: boolean; motiveRight: boolean; keyCards: number } | null;
}

export class InterrogationError extends Error {
  constructor(
    readonly code: 'invalid_action' | 'invalid_state' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

export const TOPIC_LABELS: Record<InterrogationTopic, string> = {
  alibi: 'Where were you?',
  incident: 'What do you know about what happened?',
  others: 'What can you tell us about the others?',
};

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export function createInterrogationWorld(players: string[], seed: number, aiMode = false): InterrogationResult {
  if (players.length < 1) throw new InterrogationError('invalid_state', 'The Interrogation needs a team');
  const s: InterrogationState = {
    kind: 'interrogation',
    version: 1,
    seed,
    phase: 'case',
    round: 0,
    players: [...players],
    case: null,
    source: null,
    libraryId: null,
    aiMode,
    aiSeat: null,
    writer: null,
    hands: Object.fromEntries(players.map((p) => [p, []])),
    board: [],
    questionsLeft: 0,
    suspects: Object.fromEntries(SUSPECT_IDS.map((id) => [id, { stress: 0, cracked: false, revealed: [] }])) as unknown as Record<SuspectId, SuspectState>,
    transcript: [],
    nextExchangeId: 1,
    pending: null,
    accusation: null,
    nextProposalId: 1,
    outcome: null,
  };
  return { state: s, events: [{ type: 'interrogation.world.created', actorUserId: null, payload: { players: players.length } }] };
}

/** Snapshots written before I4 lack the AI fields. */
export function withDefaults(s: InterrogationState): InterrogationState {
  const p = s.pending as (Partial<NonNullable<InterrogationState['pending']>> & { exchangeId: number }) | null;
  const pending = p ? { exchangeId: p.exchangeId, taskId: p.taskId ?? null, attempt: p.attempt ?? 1 } : null;
  return { ...s, aiSeat: s.aiSeat ?? null, writer: s.writer ?? null, pending };
}

export interface InstallOptions {
  /** Typed questions go to the host's AI from now on. */
  aiMode?: boolean;
  /** Whose seat that is. */
  aiSeat?: string | null;
}

/** Checks and installs the case, deals every card out, and opens round 1. */
export function installCase(
  state: InterrogationState,
  raw: unknown,
  source: 'ai' | 'library',
  libraryId: string | null = null,
  opts: InstallOptions = {},
): InterrogationResult {
  if (state.phase !== 'case' || state.case) throw new InterrogationError('invalid_state', 'The case is already set');
  const parsed = InterrogationCase.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new InterrogationError('invalid_action', `Case rejected: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim());
  }
  const problems = caseProblems(parsed.data);
  if (problems.length) throw new InterrogationError('invalid_action', `Case rejected: ${problems.join('; ')}`);
  const s = next(state);
  s.case = parsed.data;
  s.source = source;
  s.libraryId = libraryId;
  s.writer = null;
  if (opts.aiMode !== undefined) s.aiMode = opts.aiMode;
  if (opts.aiSeat !== undefined) s.aiSeat = opts.aiSeat;
  // Deal every card, round-robin after a seeded shuffle, so the crew holds the whole case between them.
  const order = shuffle(parsed.data.evidence.map((e) => e.id), mulberry32(s.seed));
  s.hands = Object.fromEntries(s.players.map((p) => [p, [] as string[]]));
  order.forEach((id, i) => s.hands[s.players[i % s.players.length]!]!.push(id));
  s.phase = 'interview';
  s.round = 1;
  s.questionsLeft = questionsPerRound(s);
  s.version++;
  return { state: s, events: [{ type: 'interrogation.case.installed', actorUserId: null, payload: { source, libraryId, title: parsed.data.title } }] };
}

/** The host's AI starts (or retries) writing the case. */
export function startWriting(state: InterrogationState, taskId: string, aiSeat: string, attempt: number): InterrogationResult {
  if (state.phase !== 'case' || state.case) throw new InterrogationError('invalid_state', 'The case is already set');
  const s = next(state);
  s.writer = { taskId, attempt };
  s.aiSeat = aiSeat;
  s.version++;
  return { state: s, events: [] }; // the task's own 'requested' event records it
}

/** The AI's case failed (refused by the checks, an error or a timeout): the writer is free again. */
export function rejectCase(state: InterrogationState, reason: string): InterrogationResult {
  if (state.phase !== 'case' || state.case) throw new InterrogationError('invalid_state', 'The case is already set');
  const s = next(state);
  s.writer = { taskId: null, attempt: s.writer?.attempt ?? 0 };
  s.version++;
  return { state: s, events: [{ type: 'interrogation.case.rejected', actorUserId: null, payload: { reason: reason.slice(0, 300) } }] };
}

/** The pending question was handed to the host's AI. */
export function startAnswering(state: InterrogationState, exchangeId: number, taskId: string, attempt: number): InterrogationResult {
  if (!state.pending || state.pending.exchangeId !== exchangeId) throw new InterrogationError('invalid_state', 'No such question is waiting');
  const s = next(state);
  s.pending = { exchangeId, taskId, attempt };
  s.version++;
  return { state: s, events: [] }; // the task's own 'requested' event records it
}

export function questionsPerRound(s: InterrogationState): number {
  return R.questionsPerPlayer * s.players.length;
}

export function confirmationsNeeded(s: InterrogationState): number {
  return Math.max(1, Math.ceil(s.players.length * R.confirmShare));
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applyInterrogationAction(state: InterrogationState, userId: string, action: InterrogationAction): InterrogationResult {
  if (!state.players.includes(userId)) throw new InterrogationError('forbidden', 'You joined after the interviews started');
  const s = next(state);
  const events: InterrogationEvent[] = [];
  switch (action.type) {
    case 'ask':
      ask(s, userId, action, events);
      break;
    case 'share': {
      requirePhase(s, 'interview', 'accusation');
      const hand = s.hands[userId] ?? [];
      if (!hand.includes(action.evidenceId)) throw new InterrogationError('invalid_action', 'That card is not in your hand');
      s.hands[userId] = hand.filter((id) => id !== action.evidenceId);
      s.board.push({ evidenceId: action.evidenceId, userId, round: s.round });
      events.push({ type: 'interrogation.evidence.shared', actorUserId: userId, payload: { evidenceId: action.evidenceId } });
      break;
    }
    case 'end-round':
      requirePhase(s, 'interview');
      if (action.round !== s.round) throw new InterrogationError('invalid_state', 'That round is already over');
      if (s.pending) throw new InterrogationError('invalid_state', 'Wait for the suspect to answer first');
      events.push({ type: 'interrogation.round.ended', actorUserId: userId, payload: { round: s.round, questionsLeft: s.questionsLeft } });
      if (s.round >= R.rounds) {
        s.phase = 'accusation';
        s.questionsLeft = 0;
      } else {
        s.round++;
        s.questionsLeft = questionsPerRound(s);
      }
      break;
    case 'propose': {
      // Allowed during the interviews too ("accuse now"): agreement ends them early.
      requirePhase(s, 'interview', 'accusation');
      if (s.pending) throw new InterrogationError('invalid_state', 'Wait for the suspect to answer first');
      const c = s.case!;
      if (!c.suspects.some((x) => x.id === action.suspectId)) throw new InterrogationError('invalid_action', 'No such suspect');
      if (!c.motives.some((m) => m.id === action.motiveId)) throw new InterrogationError('invalid_action', 'No such motive');
      const ids = [...new Set(action.evidenceIds)];
      if (ids.length !== 2 || !ids.every((id) => c.evidence.some((e) => e.id === id))) throw new InterrogationError('invalid_action', 'Pick two different cards');
      s.accusation = { proposalId: s.nextProposalId++, proposedBy: userId, suspectId: action.suspectId, motiveId: action.motiveId, evidenceIds: ids, confirmedBy: [userId] };
      events.push({ type: 'interrogation.accusation.proposed', actorUserId: userId, payload: { proposalId: s.accusation.proposalId, suspectId: action.suspectId } });
      maybeJudge(s, events);
      break;
    }
    case 'confirm':
      requirePhase(s, 'interview', 'accusation');
      if (s.pending) throw new InterrogationError('invalid_state', 'Wait for the suspect to answer first');
      if (!s.accusation || s.accusation.proposalId !== action.proposalId) throw new InterrogationError('invalid_state', 'That proposal has changed');
      if (!s.accusation.confirmedBy.includes(userId)) {
        s.accusation.confirmedBy.push(userId);
        events.push({ type: 'interrogation.accusation.confirmed', actorUserId: userId, payload: { proposalId: action.proposalId } });
      }
      maybeJudge(s, events);
      break;
  }
  s.version++;
  return { state: s, events };
}

function ask(s: InterrogationState, userId: string, action: Extract<InterrogationAction, { type: 'ask' }>, events: InterrogationEvent[]): void {
  requirePhase(s, 'interview');
  if (s.pending) throw new InterrogationError('invalid_state', 'Wait for the suspect to answer first');
  if (s.questionsLeft <= 0) throw new InterrogationError('invalid_state', 'No questions left this round: end the round when you are ready');
  const c = s.case!;
  const suspect = c.suspects.find((x) => x.id === action.suspectId)!;
  const evidenceId = action.evidenceId ?? null;
  if (evidenceId && !(s.hands[userId] ?? []).includes(evidenceId) && !s.board.some((b) => b.evidenceId === evidenceId)) {
    throw new InterrogationError('invalid_action', 'You can only show your own cards or cards on the board');
  }
  const card = evidenceId ? c.evidence.find((e) => e.id === evidenceId)! : null;
  const exchange: Exchange = {
    id: s.nextExchangeId++,
    round: s.round,
    askerId: userId,
    suspectId: suspect.id,
    question: '',
    topic: null,
    evidenceId,
    answer: null,
    stress: s.suspects[suspect.id].stress,
    lying: false,
    cracked: false,
    revealed: [],
    source: 'topic',
  };

  if (action.question && !s.aiMode) throw new InterrogationError('invalid_action', 'Typed questions need the host\'s AI: pick a topic');
  if (action.question) {
    exchange.question = action.question;
    exchange.source = 'ai';
    s.pending = { exchangeId: exchange.id, taskId: null, attempt: 1 };
  } else {
    // A topic and the suspect's pre-written answer, decided right here (with or without AI).
    if (!action.topic) throw new InterrogationError('invalid_action', 'Type a question or pick a topic');
    exchange.source = 'topic';
    exchange.topic = action.topic;
    exchange.question = TOPIC_LABELS[action.topic];
    const breaks = !!card && card.contradicts.includes(suspect.id);
    if (breaks) {
      crack(s, exchange);
      exchange.answer = suspect.lines.crack;
    } else if (card) {
      exchange.answer = suspect.lines.deny;
    } else {
      exchange.answer = suspect.lines[action.topic];
      reveal(s, exchange, suspect.knows.filter((k) => k.topic === action.topic).map((k) => k.id));
      // Asked about their own alibi, the guilty one gets nervous.
      if (action.topic === 'alibi' && suspect.id === c.culpritId) bumpStress(s, exchange, 1);
    }
  }
  s.questionsLeft--;
  s.transcript.push(exchange);
  events.push({
    type: 'interrogation.question.asked',
    actorUserId: userId,
    payload: { exchangeId: exchange.id, suspectId: suspect.id, evidenceId, topic: exchange.topic, typed: exchange.source === 'ai' },
  });
  if (exchange.answer !== null) {
    events.push({ type: 'interrogation.question.answered', actorUserId: null, payload: { exchangeId: exchange.id, cracked: exchange.cracked, source: 'topic' } });
  }
}

// ---------------------------------------------------------------------------
// AI answers (I4) and losing the AI
// ---------------------------------------------------------------------------

/**
 * Applies the AI's reply to the pending question. The server decides the consequences: a suspect
 * cracks exactly when the card shown breaks their story; they can only reveal facts they know.
 */
export function resolveAnswer(state: InterrogationState, exchangeId: number, raw: unknown): InterrogationResult {
  if (!state.pending || state.pending.exchangeId !== exchangeId) throw new InterrogationError('invalid_state', 'No such question is waiting');
  const reply = SuspectAnswer.parse(raw);
  const s = next(state);
  const exchange = s.transcript.find((e) => e.id === exchangeId)!;
  const suspect = s.case!.suspects.find((x) => x.id === exchange.suspectId)!;
  const card = exchange.evidenceId ? s.case!.evidence.find((e) => e.id === exchange.evidenceId)! : null;
  exchange.answer = reply.answer;
  exchange.lying = reply.lying;
  if (card?.contradicts.includes(suspect.id)) {
    crack(s, exchange);
  } else {
    s.suspects[suspect.id].stress = reply.stress;
    exchange.stress = reply.stress;
  }
  const known = new Set(suspect.knows.map((k) => k.id));
  reveal(s, exchange, reply.revealedFactIds.filter((id) => known.has(id)));
  s.pending = null;
  s.version++;
  return { state: s, events: [{ type: 'interrogation.question.answered', actorUserId: null, payload: { exchangeId, cracked: exchange.cracked, source: 'ai' } }] };
}

/** The pending question is withdrawn and given back (the AI didn't answer); typed questions stay on. */
export function giveBack(state: InterrogationState, reason: string): InterrogationResult {
  const s = next(state);
  const events: InterrogationEvent[] = [];
  dropPending(s, reason, events);
  s.version++;
  return { state: s, events };
}

/** The AI can't answer (failed twice, or gone): the question is given back and the game continues with topics. */
export function dropToTopics(state: InterrogationState, reason: string): InterrogationResult {
  const s = next(state);
  const events: InterrogationEvent[] = [];
  dropPending(s, reason, events);
  if (s.aiMode) {
    s.aiMode = false;
    events.push({ type: 'interrogation.mode.topics', actorUserId: null, payload: { reason } });
  }
  s.version++;
  return { state: s, events };
}

/** The pending question, with what the suspect needs to answer it (for the AI prompt). */
export function pendingQuestion(s: InterrogationState): Exchange | null {
  return s.pending ? (s.transcript.find((e) => e.id === s.pending!.exchangeId) ?? null) : null;
}

export function isTerminal(phase: InterrogationPhase): boolean {
  return phase === 'solved' || phase === 'unsolved';
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function dropPending(s: InterrogationState, reason: string, events: InterrogationEvent[]): void {
  if (!s.pending) return;
  const id = s.pending.exchangeId;
  s.transcript = s.transcript.filter((e) => e.id !== id);
  s.pending = null;
  // Questions given back can't outlast the round they were asked in.
  if (s.phase === 'interview') s.questionsLeft++;
  events.push({ type: 'interrogation.question.dropped', actorUserId: null, payload: { exchangeId: id, reason } });
}

function crack(s: InterrogationState, exchange: Exchange): void {
  exchange.cracked = true;
  exchange.lying = false;
  exchange.stress = 3;
  s.suspects[exchange.suspectId].stress = 3;
  s.suspects[exchange.suspectId].cracked = true;
}

function reveal(s: InterrogationState, exchange: Exchange, factIds: string[]): void {
  const known = s.suspects[exchange.suspectId].revealed;
  for (const id of factIds) {
    if (!exchange.revealed.includes(id)) exchange.revealed.push(id);
    if (!known.includes(id)) known.push(id);
  }
}

function bumpStress(s: InterrogationState, exchange: Exchange, by: number): void {
  const st = s.suspects[exchange.suspectId];
  st.stress = Math.min(3, st.stress + by);
  exchange.stress = st.stress;
}

function maybeJudge(s: InterrogationState, events: InterrogationEvent[]): void {
  const a = s.accusation!;
  if (a.confirmedBy.length < confirmationsNeeded(s)) return;
  const c = s.case!;
  const culpritRight = a.suspectId === c.culpritId;
  const motiveRight = a.motiveId === c.motiveId;
  const keyCards = a.evidenceIds.filter((id) => c.evidence.find((e) => e.id === id)?.key).length;
  const stars = culpritRight ? 1 + (motiveRight ? 1 : 0) + (keyCards === 2 ? 1 : 0) : 0;
  s.outcome = { solved: culpritRight, stars, culpritRight, motiveRight, keyCards };
  s.phase = culpritRight ? 'solved' : 'unsolved';
  events.push({ type: 'interrogation.ended', actorUserId: null, payload: { solved: culpritRight, stars, suspectId: a.suspectId } });
}

function requirePhase(s: InterrogationState, ...phases: InterrogationPhase[]): void {
  if (!phases.includes(s.phase)) {
    // Why the action doesn't fit the phase the game is in now.
    const why: Partial<Record<InterrogationPhase, string>> = {
      case: 'The case is still being written',
      interview: 'It is not time to accuse anyone yet',
      accusation: 'The interviews are over',
      solved: 'The case is closed',
      unsolved: 'The case is closed',
    };
    throw new InterrogationError('invalid_state', why[s.phase] ?? 'Not now');
  }
}

function next(s: InterrogationState): InterrogationState {
  return structuredClone(s);
}

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    let t = (a = (a + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
