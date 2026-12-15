import {
  commissionProblems,
  CreatureAiGuide,
  CreatureAiVerdict,
  CreatureCommission,
  creatureStars,
  CREATURE_ROUNDS,
  CREATURE_RULES as R,
  partsForCrew,
  type CreatureAction,
  type CreatureFieldGuide,
  type CreaturePart,
  type CreaturePhase,
  type CreatureReaction,
  type CreatureRound,
  type CreatureStroke,
  type CreatureVerdict,
} from '@chaos-club/shared-contracts';

/**
 * Creature Lab rules. Pure: (state, input, now) -> { state, events }, seeded, no I/O. Which word
 * goes with which part is fixed when the commission is dealt; the decode is judged here alone.
 * Time only moves through `tickCreature` (drawing time, spotlights and the finale's stages).
 * Field guides and the verdict letter are filled from templates here; the host's AI may replace
 * them with its own text later (flavour only, nothing scored depends on it).
 */

export type CreatureEventType =
  | 'creature.world.created'
  | 'creature.commission.requested'
  | 'creature.commission.installed'
  | 'creature.commission.rejected'
  | 'creature.commission.skipped'
  | 'creature.drawing.started'
  | 'creature.drawing.submitted'
  | 'creature.decode.started'
  | 'creature.spotlight.started'
  | 'creature.word.pinned'
  | 'creature.part.decoded'
  | 'creature.part.veiled'
  | 'creature.reaction'
  | 'creature.finished'
  | 'creature.guide.requested'
  | 'creature.guide.written'
  | 'creature.verdict.requested'
  | 'creature.interview.started'
  | 'creature.interview.applied'
  | 'creature.interview.answered'
  | 'creature.interview.voting'
  | 'creature.interview.voted'
  | 'creature.verdict.written'
  | 'creature.resumed'
  | 'creature.ended';

export interface CreatureEvent {
  type: CreatureEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface CreatureResult {
  state: CreatureState;
  events: CreatureEvent[];
}

/** One part of one creature: who draws it, and the index of their secret word. */
export interface DealtPart {
  part: CreaturePart;
  userId: string;
  word: number;
}

/** One entry of a creature's decode list (a real word or a decoy). */
export interface DealtOption {
  id: string;
  word: number;
}

export interface Deal {
  parts: DealtPart[];
  options: DealtOption[];
  /** Index into the commission's hybrids (Hybrid round), else null. */
  hybrid: number | null;
}

export interface PartOutcome {
  part: CreaturePart;
  /** The option the team locked; null when time ran out with nothing pinned. */
  guessed: string | null;
  correct: boolean;
  /** How long the spotlight took. */
  ms: number;
}

export interface CreatureRecord {
  creature: number;
  drawings: Record<string, CreatureStroke[]>;
  results: PartOutcome[];
  veiled: CreaturePart[];
  guide: CreatureFieldGuide;
}

export interface InterviewState {
  stage: 'apply' | 'answer' | 'vote';
  applicant: number | null;
  /** Each player's question (index into the commission's job questions). */
  questions: Record<string, number>;
  answers: Record<string, { text: string; at: number }>;
  /** Voter -> the player whose answer they picked. */
  votes: Record<string, string>;
}

/** The verdict as stored: the best answer by user id (the view puts the name in). */
export type VerdictRecord = Omit<CreatureVerdict, 'best'> & { best: { userId: string; question: string; text: string; votes: number } | null };

export interface CreatureState {
  kind: 'creature-lab';
  version: number;
  seed: number;
  /** In join order. */
  players: string[];
  /** The game's creator (may veil parts). */
  hostId: string | null;
  phase: CreaturePhase;
  /** 1-based. */
  creature: number;
  commission: CreatureCommission | null;
  source: 'ai' | 'library' | null;
  libraryId: string | null;
  /** One per creature, dealt when the commission is installed. */
  deals: Deal[];
  /** The current creature's handed-in parts, by artist. */
  drawings: Record<string, CreatureStroke[]>;
  /** The current creature's veiled parts. */
  veiled: CreaturePart[];
  deadline: number | null;
  /** The current creature's decode order. */
  order: CreaturePart[];
  spot: number;
  stage: 'guessing' | 'revealed';
  spotStartedAt: number;
  pinned: { optionId: string; by: string } | null;
  agreed: string[];
  reactions: { id: number; reaction: CreatureReaction; at: number }[];
  reactionSeq: number;
  lastReactionAt: number;
  /** The current creature's decoded parts, in decode order. */
  results: PartOutcome[];
  history: CreatureRecord[];
  interview: InterviewState | null;
  outcome: { stars: number; decoded: number; total: number; verdict: VerdictRecord | null } | null;
  /** Whose seat's AI writes for this game (the event host's or the creator's, on the server's machine). */
  aiSeat: string | null;
  /** The commission task in flight (null: not asked, or the last one failed). */
  writer: { taskId: string | null; attempt: number } | null;
  /** AI flavour text asked for: field guides by creature number, and the verdict letter (task ids). */
  aiText: { guides: Record<string, string>; verdict: string | null };
}

export class CreatureError extends Error {
  constructor(
    readonly code: 'invalid_action' | 'invalid_state' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

const fail = (code: CreatureError['code'], message: string): never => {
  throw new CreatureError(code, message);
};

export function isTerminal(phase: CreaturePhase): boolean {
  return phase === 'done';
}

export function roundOf(creature: number): CreatureRound {
  return CREATURE_ROUNDS[creature - 1] ?? 'specimen';
}

export function createCreatureWorld(players: string[], seed: number, hostId: string | null = null): CreatureResult {
  const state: CreatureState = {
    kind: 'creature-lab',
    version: 1,
    seed,
    players: [...players],
    hostId,
    phase: 'commission',
    creature: 1,
    commission: null,
    source: null,
    libraryId: null,
    deals: [],
    drawings: {},
    veiled: [],
    deadline: null,
    order: [],
    spot: 0,
    stage: 'guessing',
    spotStartedAt: 0,
    pinned: null,
    agreed: [],
    reactions: [],
    reactionSeq: 0,
    lastReactionAt: 0,
    results: [],
    history: [],
    interview: null,
    outcome: null,
    aiSeat: null,
    writer: null,
    aiText: { guides: {}, verdict: null },
  };
  return { state, events: [{ type: 'creature.world.created', actorUserId: null, payload: { players: players.length, seed } }] };
}

/** Old snapshots (before C3) lack some fields. */
export function withDefaults(s: CreatureState): CreatureState {
  return {
    ...s,
    hostId: s.hostId ?? null,
    veiled: s.veiled ?? [],
    interview: s.interview ?? null,
    deals: s.deals.map((d) => ({ ...d, hybrid: d.hybrid ?? null })),
    history: s.history.map((h) => ({ ...h, veiled: h.veiled ?? [], guide: h.guide ?? templateGuide(s, h.creature, h.results, h.veiled ?? []) })),
    outcome: s.outcome ? { ...s.outcome, verdict: s.outcome.verdict ?? null } : null,
    aiSeat: s.aiSeat ?? null,
    writer: s.writer ?? null,
    aiText: s.aiText ?? { guides: {}, verdict: null },
  };
}

/** Checks a commission's shape and rules; returns it or throws. */
export function checkCommission(raw: unknown): CreatureCommission {
  const parsed = CreatureCommission.safeParse(raw);
  if (!parsed.success) fail('invalid_action', `Commission rejected: ${parsed.error!.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const problems = commissionProblems(parsed.data!);
  if (problems.length) fail('invalid_action', `Commission rejected: ${problems.join('; ')}`);
  return parsed.data!;
}

/**
 * Checks a commission (built-in or the AI's), deals every creature's words and parts from the
 * seed, and starts the first drawing. Throws on a commission that breaks the schema or rules.
 */
export function installCommission(
  state: CreatureState,
  raw: unknown,
  source: 'ai' | 'library',
  libraryId: string | null,
  now: number,
  aiSeat: string | null = state.aiSeat,
): CreatureResult {
  if (state.phase !== 'commission') fail('invalid_state', 'The commission is already in');
  const commission = checkCommission(raw);
  const deals = dealAll(state.seed, state.players, commission.words.length, commission.hybrids.length);
  const s: CreatureState = { ...state, commission, source, libraryId, deals, writer: null, aiSeat, version: state.version + 1 };
  const started = startDrawing(s, now);
  return {
    state: started.state,
    events: [{ type: 'creature.commission.installed', actorUserId: null, payload: { source, libraryId, title: commission.title, words: commission.words.length } }, ...started.events],
  };
}

/** A commission that failed (AI): logged; the writer is free to be asked again. */
export function rejectCommission(state: CreatureState, reason: string): CreatureResult {
  const writer = state.writer ? { ...state.writer, taskId: null } : null;
  return { state: { ...state, writer, version: state.version + 1 }, events: [{ type: 'creature.commission.rejected', actorUserId: null, payload: { reason: reason.slice(0, 500) } }] };
}

/**
 * The host's AI starts writing the commission. The team waits at most `commissionWaitMs` from the
 * first request (the module then installs a built-in one). No event: the task logs its own.
 */
export function startWriting(state: CreatureState, taskId: string, seat: string, attempt: number, now: number): CreatureResult {
  if (state.phase !== 'commission') fail('invalid_state', 'The commission is already in');
  return {
    state: { ...state, writer: { taskId, attempt }, aiSeat: seat, deadline: state.deadline ?? now + R.commissionWaitMs, version: state.version + 1 },
    events: [],
  };
}

/** The AI's field guide for a filed creature replaces the template one (flavour only). */
export function setGuide(state: CreatureState, creature: number, raw: unknown): CreatureResult {
  const parsed = CreatureAiGuide.safeParse(raw);
  if (!parsed.success) fail('invalid_action', `Field guide rejected: ${parsed.error!.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const idx = state.history.findIndex((h) => h.creature === creature);
  if (idx < 0) fail('invalid_state', 'No such creature');
  const history = state.history.map((h, i) => (i === idx ? { ...h, guide: { ...parsed.data!, source: 'ai' as const } } : h));
  return { state: { ...state, history, version: state.version + 1 }, events: [{ type: 'creature.guide.written', actorUserId: null, payload: { creature, source: 'ai' } }] };
}

/** The AI's verdict letter replaces the template one (who got hired is the server's decision). */
export function setVerdictLetter(state: CreatureState, raw: unknown): CreatureResult {
  const parsed = CreatureAiVerdict.safeParse(raw);
  if (!parsed.success) fail('invalid_action', `Verdict rejected: ${parsed.error!.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const verdict = state.outcome?.verdict ?? fail('invalid_state', 'No verdict yet');
  const outcome = { ...state.outcome!, verdict: { ...verdict, letter: parsed.data!.letter, source: 'ai' as const } };
  return { state: { ...state, outcome, version: state.version + 1 }, events: [{ type: 'creature.verdict.written', actorUserId: null, payload: { source: 'ai' } }] };
}

/** Remembers that the AI was asked for a guide (by creature number) or the verdict, so it is asked once. */
export function markAiAsked(state: CreatureState, what: { guide: number } | { verdict: true }, taskId: string): CreatureResult {
  const aiText = 'guide' in what ? { ...state.aiText, guides: { ...state.aiText.guides, [String(what.guide)]: taskId } } : { ...state.aiText, verdict: taskId };
  return { state: { ...state, aiText, version: state.version + 1 }, events: [] };
}

/**
 * Every creature takes its own slice of the shuffled word list: one real word per part and about
 * half as many decoys. Crews of the same size with the same seed get the same words on the same
 * parts (events), whoever draws them.
 */
export function dealAll(seed: number, players: string[], wordCount: number, hybridCount = 1): Deal[] {
  const parts = partsForCrew(players.length);
  const n = parts.length;
  const decoys = Math.ceil(n / 2);
  const pool = shuffle(
    Array.from({ length: wordCount }, (_, i) => i),
    mulberry32(seed),
  );
  const deals: Deal[] = [];
  for (let k = 0; k < R.creatures; k++) {
    const slice = pool.slice(k * (n + decoys), (k + 1) * (n + decoys));
    const artists = shuffle(players, mulberry32(mix(seed, k + 1)));
    deals.push({
      parts: parts.map((part, i) => ({ part, userId: artists[i % artists.length]!, word: slice[i]! })),
      options: shuffle(slice, mulberry32(mix(seed, 100 + k))).map((word, i) => ({ id: `o${i + 1}`, word })),
      hybrid: roundOf(k + 1) === 'hybrid' ? mix(seed, 300 + k) % Math.max(1, hybridCount) : null,
    });
  }
  return deals;
}

function startDrawing(state: CreatureState, now: number): CreatureResult {
  const s: CreatureState = {
    ...state,
    phase: 'drawing',
    drawings: {},
    veiled: [],
    deadline: now + R.drawMs,
    order: [],
    spot: 0,
    stage: 'guessing',
    pinned: null,
    agreed: [],
    reactions: [],
    results: [],
  };
  return {
    state: s,
    events: [{ type: 'creature.drawing.started', actorUserId: null, payload: { creature: s.creature, round: roundOf(s.creature), parts: deal(s).parts.length } }],
  };
}

export function deal(s: CreatureState): Deal {
  return s.deals[s.creature - 1] ?? fail('invalid_state', 'No words dealt yet');
}

/** The Hybrid round's shared word for a creature (null for a Specimen). */
export function hybridOf(s: CreatureState, creature = s.creature): string | null {
  const h = s.deals[creature - 1]?.hybrid;
  return h === null || h === undefined ? null : (s.commission?.hybrids[h] ?? null);
}

/** The part a player draws for the current creature (null: more players than parts). */
export function partOf(s: CreatureState, userId: string): DealtPart | null {
  return s.deals[s.creature - 1]?.parts.find((p) => p.userId === userId) ?? null;
}

export function currentPart(s: CreatureState): DealtPart | null {
  if (s.phase !== 'decode') return null;
  return deal(s).parts.find((p) => p.part === s.order[s.spot]) ?? null;
}

/** The option that is the real word of a part. */
export function answerOf(s: CreatureState, d: Deal, part: CreaturePart): DealtOption {
  const p = d.parts.find((x) => x.part === part)!;
  return d.options.find((o) => o.word === p.word)!;
}

/** Agreement needed to lock a word: half the non-artists, rounded up (at least one). */
export function needed(s: CreatureState): number {
  const artist = currentPart(s)?.userId;
  const others = s.players.filter((p) => p !== artist).length;
  return Math.max(1, Math.ceil(others * R.lockShare));
}

export function applyCreatureAction(state: CreatureState, userId: string, action: CreatureAction, now: number): CreatureResult {
  if (action.type === 'veil') return veil(state, userId, action.creature, action.part, now);
  if (!state.players.includes(userId)) fail('forbidden', 'You are not in this lab');
  if (action.type === 'skip') return skip(state, userId, now);
  if (action.creature !== state.creature) fail('invalid_state', `That was creature ${action.creature}; the lab is on creature ${state.creature}`);
  switch (action.type) {
    case 'draw':
      return submitDrawing(state, userId, action.strokes, now);
    case 'pin':
      return pin(state, userId, action.part, action.optionId, now);
    case 'react':
      return react(state, userId, action.part, action.reaction, now);
    case 'next':
      return next(state, userId, now);
    case 'apply':
      return apply(state, userId, action.pick, now);
    case 'answer':
      return answer(state, userId, action.text, now);
    case 'vote':
      return vote(state, userId, action.userId, now);
  }
}

/** Stop waiting for the AI's commission: the wait ends now (the module installs a built-in one). */
function skip(state: CreatureState, userId: string, now: number): CreatureResult {
  if (state.phase !== 'commission') fail('invalid_state', 'The commission is already in');
  return { state: { ...state, deadline: now, version: state.version + 1 }, events: [{ type: 'creature.commission.skipped', actorUserId: userId, payload: {} }] };
}

function submitDrawing(state: CreatureState, userId: string, strokes: CreatureStroke[], now: number): CreatureResult {
  if (state.phase !== 'drawing') fail('invalid_state', 'Drawing time is over');
  const mine = partOf(state, userId) ?? fail('invalid_state', 'You have no part to draw this time');
  if (state.drawings[userId]) fail('invalid_state', 'You already handed in your part');
  let s: CreatureState = { ...state, drawings: { ...state.drawings, [userId]: strokes }, version: state.version + 1 };
  const events: CreatureEvent[] = [
    { type: 'creature.drawing.submitted', actorUserId: userId, payload: { creature: s.creature, part: mine.part, strokes: strokes.length, points: strokes.reduce((n, x) => n + x.p.length / 2, 0) } },
  ];
  if (deal(s).parts.every((p) => s.drawings[p.userId])) {
    const started = startDecode(s, now);
    s = started.state;
    events.push(...started.events);
  }
  return { state: s, events };
}

function startDecode(state: CreatureState, now: number): CreatureResult {
  const d = deal(state);
  // A part nobody handed in is an empty stump; it is still decoded.
  const drawings = { ...state.drawings };
  const stumps = d.parts.filter((p) => !drawings[p.userId]).map((p) => p.part);
  for (const p of d.parts) drawings[p.userId] ??= [];
  const order = shuffle(
    d.parts.map((p) => p.part),
    mulberry32(mix(state.seed, 200 + state.creature)),
  );
  const s: CreatureState = { ...state, phase: 'decode', drawings, order, spot: 0, results: [] };
  const spot = startSpotlight(s, now);
  return { state: spot.state, events: [{ type: 'creature.decode.started', actorUserId: null, payload: { creature: s.creature, stumps } }, ...spot.events] };
}

function startSpotlight(state: CreatureState, now: number): CreatureResult {
  const s: CreatureState = { ...state, stage: 'guessing', spotStartedAt: now, pinned: null, agreed: [], reactions: [], deadline: now + R.spotlightMs };
  return { state: s, events: [{ type: 'creature.spotlight.started', actorUserId: null, payload: { creature: s.creature, part: s.order[s.spot], index: s.spot + 1 } }] };
}

function requireSpotlight(state: CreatureState, part: CreaturePart): DealtPart {
  if (state.phase !== 'decode' || state.stage !== 'guessing') fail('invalid_state', 'No part is being decoded right now');
  const current = currentPart(state)!;
  if (current.part !== part) fail('invalid_state', `The spotlight is on the ${current.part} now`);
  return current;
}

function pin(state: CreatureState, userId: string, part: CreaturePart, optionId: string, now: number): CreatureResult {
  const current = requireSpotlight(state, part);
  if (current.userId === userId) fail('forbidden', 'You drew this one: no hints, only reactions');
  const option = deal(state).options.find((o) => o.id === optionId) ?? fail('invalid_action', 'That word is not on the list');
  if (state.results.some((r) => answerOf(state, deal(state), r.part).id === option.id)) fail('invalid_state', 'That word is already used');
  const same = state.pinned?.optionId === optionId;
  if (same && state.agreed.includes(userId)) return { state: { ...state, version: state.version + 1 }, events: [] };
  let s: CreatureState = {
    ...state,
    pinned: same ? state.pinned : { optionId, by: userId },
    agreed: same ? [...state.agreed, userId] : [userId],
    version: state.version + 1,
  };
  const events: CreatureEvent[] = [{ type: 'creature.word.pinned', actorUserId: userId, payload: { creature: s.creature, part, optionId, agree: same } }];
  if (s.agreed.length >= needed(s)) {
    const done = resolve(s, now);
    s = done.state;
    events.push(...done.events);
  }
  return { state: s, events };
}

/** Locks the pinned word (or nothing) for the part in the spotlight and shows the answer. */
function resolve(state: CreatureState, now: number): CreatureResult {
  const current = currentPart(state)!;
  const answer = answerOf(state, deal(state), current.part);
  const guessed = state.pinned?.optionId ?? null;
  const outcome: PartOutcome = { part: current.part, guessed, correct: guessed === answer.id, ms: now - state.spotStartedAt };
  const s: CreatureState = { ...state, results: [...state.results, outcome], stage: 'revealed', deadline: now + R.revealMs };
  return {
    state: s,
    events: [{ type: 'creature.part.decoded', actorUserId: null, payload: { creature: s.creature, part: current.part, guessed, actual: answer.id, correct: outcome.correct, ms: outcome.ms, agreed: state.agreed.length } }],
  };
}

function react(state: CreatureState, userId: string, part: CreaturePart, reaction: CreatureReaction, now: number): CreatureResult {
  const current = requireSpotlight(state, part);
  if (current.userId !== userId) fail('forbidden', 'Only the artist reacts; everyone else can talk');
  if (now - state.lastReactionAt < R.reactionGapMs) fail('invalid_state', 'Easy: one reaction at a time');
  const id = state.reactionSeq + 1;
  const s: CreatureState = {
    ...state,
    reactions: [...state.reactions, { id, reaction, at: now }].slice(-R.reactionsKept),
    reactionSeq: id,
    lastReactionAt: now,
    version: state.version + 1,
  };
  return { state: s, events: [{ type: 'creature.reaction', actorUserId: userId, payload: { creature: s.creature, part, reaction, pinned: state.pinned?.optionId ?? null } }] };
}

function next(state: CreatureState, userId: string, now: number): CreatureResult {
  if (state.phase !== 'review') fail('invalid_state', 'This creature is not finished yet');
  const s: CreatureState = { ...state, creature: state.creature + 1, version: state.version + 1 };
  const started = startDrawing(s, now);
  started.events[0]!.actorUserId = userId;
  return started;
}

/** After the spotlight on the current part: the next part, or the creature is done. */
function advance(state: CreatureState, now: number): CreatureResult {
  return state.spot + 1 < state.order.length ? startSpotlight({ ...state, spot: state.spot + 1 }, now) : finishCreature(state, now);
}

/** Files the decoded creature with its field guide; on to the review, or the finale after the last one. */
function finishCreature(state: CreatureState, now: number): CreatureResult {
  const guide = templateGuide(state, state.creature, state.results, state.veiled);
  const record: CreatureRecord = { creature: state.creature, drawings: state.drawings, results: state.results, veiled: state.veiled, guide };
  const history = [...state.history, record];
  const decoded = state.results.filter((r) => r.correct).length;
  const events: CreatureEvent[] = [{ type: 'creature.finished', actorUserId: null, payload: { creature: state.creature, decoded, total: state.results.length, veiled: state.veiled.length } }];
  const filed: CreatureState = { ...state, history, results: [], order: [], spot: 0, pinned: null, agreed: [], reactions: [] };
  if (state.creature < R.creatures) return { state: { ...filed, phase: 'review', deadline: null }, events };
  const interview = startInterview(filed, now);
  return { state: interview.state, events: [...events, ...interview.events] };
}

// ---------------------------------------------------------------------------
// Veiling: the game's creator hides a part. It drops out of the decode without a penalty.
// ---------------------------------------------------------------------------

function veil(state: CreatureState, userId: string, creature: number, part: CreaturePart, now: number): CreatureResult {
  if (!state.hostId || userId !== state.hostId) fail('forbidden', "Only the game's creator can veil a part");
  const d = state.deals[creature - 1] ?? fail('invalid_action', 'No such creature');
  const dealt = d.parts.find((p) => p.part === part) ?? fail('invalid_action', 'No such part');
  const event: CreatureEvent = { type: 'creature.part.veiled', actorUserId: userId, payload: { creature, part } };
  // A creature already filed: hide its drawing (and, before the end, drop its score).
  const filedIdx = state.history.findIndex((h) => h.creature === creature);
  if (filedIdx >= 0) {
    const h = state.history[filedIdx]!;
    if (h.veiled.includes(part)) fail('invalid_state', 'That part is already veiled');
    const record: CreatureRecord = {
      ...h,
      veiled: [...h.veiled, part],
      drawings: { ...h.drawings, [dealt.userId]: [] },
      results: state.phase === 'done' ? h.results : h.results.filter((r) => r.part !== part),
    };
    const history = state.history.map((x, i) => (i === filedIdx ? record : x));
    return { state: { ...state, history, version: state.version + 1 }, events: [event] };
  }
  if (creature !== state.creature || state.phase !== 'decode') fail('invalid_state', 'Parts can be veiled once everyone can see them');
  if (state.veiled.includes(part)) fail('invalid_state', 'That part is already veiled');
  const isCurrent = state.order[state.spot] === part;
  const s: CreatureState = {
    ...state,
    veiled: [...state.veiled, part],
    drawings: { ...state.drawings, [dealt.userId]: [] },
    results: state.results.filter((r) => r.part !== part),
    version: state.version + 1,
  };
  const at = s.order.indexOf(part);
  if (at > s.spot) return { state: { ...s, order: s.order.filter((p) => p !== part) }, events: [event] };
  if (!isCurrent) return { state: s, events: [event] }; // already decoded: its score is dropped
  // The part in the spotlight: skip straight to the next one.
  const order = s.order.filter((p) => p !== part);
  const moved = s.spot < order.length ? startSpotlight({ ...s, order }, now) : finishCreature({ ...s, order, spot: Math.max(0, order.length - 1) }, now);
  return { state: moved.state, events: [event, ...moved.events] };
}

// ---------------------------------------------------------------------------
// The Job Interview finale
// ---------------------------------------------------------------------------

function startInterview(state: CreatureState, now: number): CreatureResult {
  const qs = state.commission!.job.questions;
  const order = shuffle(
    qs.map((_, i) => i),
    mulberry32(mix(state.seed, 400)),
  );
  const questions: Record<string, number> = {};
  state.players.forEach((p, i) => (questions[p] = order[i % order.length]!));
  const s: CreatureState = {
    ...state,
    phase: 'interview',
    interview: { stage: 'apply', applicant: null, questions, answers: {}, votes: {} },
    deadline: now + R.applyMs,
  };
  return { state: s, events: [{ type: 'creature.interview.started', actorUserId: null, payload: { job: state.commission!.job.title } }] };
}

function requireStage(state: CreatureState, stage: InterviewState['stage']): InterviewState {
  if (state.phase !== 'interview' || state.interview?.stage !== stage) fail('invalid_state', stage === 'apply' ? 'The applicant is already chosen' : `Not the time to ${stage}`);
  return state.interview!;
}

function apply(state: CreatureState, userId: string | null, pick: number, now: number): CreatureResult {
  const iv = requireStage(state, 'apply');
  if (!state.history.some((h) => h.creature === pick)) fail('invalid_action', 'No such creature');
  const s: CreatureState = { ...state, interview: { ...iv, applicant: pick, stage: 'answer' }, deadline: now + R.answerMs, version: state.version + 1 };
  return { state: s, events: [{ type: 'creature.interview.applied', actorUserId: userId, payload: { applicant: pick } }] };
}

function answer(state: CreatureState, userId: string, text: string, now: number): CreatureResult {
  const iv = requireStage(state, 'answer');
  if (iv.answers[userId]) fail('invalid_state', 'You already answered');
  const answers = { ...iv.answers, [userId]: { text, at: now } };
  let s: CreatureState = { ...state, interview: { ...iv, answers }, version: state.version + 1 };
  const events: CreatureEvent[] = [{ type: 'creature.interview.answered', actorUserId: userId, payload: { chars: text.length } }];
  if (state.players.every((p) => answers[p])) {
    const v = startVote(s, now);
    s = v.state;
    events.push(...v.events);
  }
  return { state: s, events };
}

function startVote(state: CreatureState, now: number): CreatureResult {
  const iv = state.interview!;
  if (!Object.keys(iv.answers).length) return finishGame(state);
  return {
    state: { ...state, interview: { ...iv, stage: 'vote' }, deadline: now + R.voteMs },
    events: [{ type: 'creature.interview.voting', actorUserId: null, payload: { answers: Object.keys(iv.answers).length } }],
  };
}

function vote(state: CreatureState, userId: string, target: string, now: number): CreatureResult {
  const iv = requireStage(state, 'vote');
  void now;
  if (!iv.answers[target]) fail('invalid_action', 'That player gave no answer');
  if (target === userId && state.players.length >= 3) fail('forbidden', 'Vote for someone else’s answer');
  const votes = { ...iv.votes, [userId]: target };
  let s: CreatureState = { ...state, interview: { ...iv, votes }, version: state.version + 1 };
  const events: CreatureEvent[] = [{ type: 'creature.interview.voted', actorUserId: userId, payload: { changed: !!iv.votes[userId] } }];
  if (state.players.every((p) => votes[p])) {
    const done = finishGame(s);
    s = done.state;
    events.push(...done.events);
  }
  return { state: s, events };
}

/** Votes per answer; the best is the most voted, ties to whoever answered first. */
export function tally(iv: InterviewState): { userId: string; votes: number; at: number }[] {
  return Object.entries(iv.answers)
    .map(([userId, a]) => ({ userId, votes: Object.values(iv.votes).filter((v) => v === userId).length, at: a.at }))
    .sort((a, b) => b.votes - a.votes || a.at - b.at);
}

function finishGame(state: CreatureState): CreatureResult {
  const all = state.history.flatMap((h) => h.results);
  const won = all.filter((r) => r.correct).length;
  const stars = creatureStars(won, all.length);
  const verdict = templateVerdict(state);
  const outcome = { stars, decoded: won, total: all.length, verdict };
  return {
    state: { ...state, phase: 'done', deadline: null, outcome },
    events: [
      { type: 'creature.verdict.written', actorUserId: null, payload: { source: 'template', hired: verdict?.hired ?? null } },
      { type: 'creature.ended', actorUserId: null, payload: { stars, decoded: won, total: all.length } },
    ],
  };
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/** Moves time on: drawing ends, a spotlight runs out, a shown answer gives way, a finale stage ends. Null: nothing due. */
export function tickCreature(state: CreatureState, now: number): CreatureResult | null {
  if (state.deadline === null || now < state.deadline) return null;
  let r: CreatureResult;
  if (state.phase === 'drawing') r = startDecode(state, now);
  else if (state.phase === 'decode' && state.stage === 'guessing') r = resolve(state, now);
  else if (state.phase === 'decode') r = advance(state, now);
  else if (state.phase === 'interview' && state.interview?.stage === 'apply') r = apply(state, null, bestCreature(state), now);
  else if (state.phase === 'interview' && state.interview?.stage === 'answer') r = startVote(state, now);
  else if (state.phase === 'interview') r = finishGame(state);
  else return null;
  return { state: { ...r.state, version: state.version + 1 }, events: r.events };
}

/** Nobody picked an applicant in time: the creature the team decoded best (the later one on a tie). */
function bestCreature(state: CreatureState): number {
  return [...state.history].sort((a, b) => b.results.filter((r) => r.correct).length - a.results.filter((r) => r.correct).length || b.creature - a.creature)[0]!.creature;
}

/** After a host restart: whatever was counting down gets at least a little time back. */
export function resumeAfterRestart(state: CreatureState, now: number, graceMs = 15_000): CreatureResult | null {
  if (state.deadline === null || state.deadline >= now + graceMs) return null;
  const deadline = now + graceMs;
  return { state: { ...state, deadline, version: state.version + 1 }, events: [{ type: 'creature.resumed', actorUserId: null, payload: { phase: state.phase, deadline } }] };
}

/** Parts decoded and tried so far, over the whole game. */
export function score(s: CreatureState): { decoded: number; total: number } {
  const all = [...s.history.flatMap((h) => h.results), ...(s.phase === 'decode' ? s.results : [])];
  return { decoded: all.filter((r) => r.correct).length, total: all.length };
}

// ---------------------------------------------------------------------------
// Flavour text from templates (the host's AI may write its own instead)
// ---------------------------------------------------------------------------

const PLURAL = new Set<CreaturePart>(['legs', 'arms', 'wings', 'feet']);
const NOUNS = ['Gremlin', 'Lurker', 'Snark', 'Wobbler', 'Creeper', 'Muncher', 'Bogle', 'Galumph', 'Skulker', 'Fidget'];
const HABITATS = [
  'the back of the stationery cupboard',
  'open-plan offices, usually near the printer',
  'the third floor, between meetings',
  'under the desk of whoever is on holiday',
  'the car park, after dark',
  'the staff kitchen, mostly on Fridays',
  'the lift, between floors',
  'the shared drive, in a folder called "misc"',
];

function emptyGuide(): CreatureFieldGuide {
  return { name: 'An unnamed creature', latin: 'Incognita incognita', habitat: 'Unknown.', diet: 'Unknown.', weakness: 'Unknown.', entry: '', source: 'template' };
}

/** "a printer jam" -> "printer jam". */
function core(w: string): string {
  return w.replace(/^(a|an|the)\s+/i, '').trim();
}

function title(w: string): string {
  return core(w).replace(/(^|[\s-])(\p{L})/gu, (_, sp: string, ch: string) => sp + ch.toUpperCase());
}

function latin(w: string, end: string): string {
  const stem = (core(w).split(/\s+/)[0] ?? 'res').toLowerCase().replace(/[^a-z]/g, '') || 'res';
  return stem.replace(/[aeiouy]+$/, '') + end;
}

export function templateGuide(s: CreatureState, creature: number, results: PartOutcome[], veiled: CreaturePart[]): CreatureFieldGuide {
  const c = s.commission;
  const d = s.deals[creature - 1];
  if (!c || !d) return emptyGuide();
  const rand = mulberry32(mix(s.seed, 500 + creature));
  const wordOf = (p: DealtPart) => c.words[p.word]!;
  const shown = d.parts.filter((p) => !veiled.includes(p.part));
  const pick = (parts: CreaturePart[]) => shown.find((p) => parts.includes(p.part)) ?? shown[0] ?? d.parts[0]!;
  const head = wordOf(pick(['head', 'crest']));
  const body = wordOf(pick(['body', 'arms']));
  const legs = wordOf(pick(['legs', 'tail', 'feet', 'wings']));
  const decoy = d.options.map((o) => o.word).find((w) => !d.parts.some((p) => p.word === w));
  const hybrid = hybridOf(s, creature);
  const noun = NOUNS[Math.floor(rand() * NOUNS.length)]!;
  const name = `The ${hybrid ? title(hybrid) + ' ' : ''}${title(head)} ${noun}`;
  const genus = latin(head, 'us');
  const species = latin(body, 'ii');
  const wrong = results.find((r) => !r.correct);
  const actual = (part: CreaturePart) => c.words[d.parts.find((p) => p.part === part)!.word]!;
  const guessed = (r: PartOutcome) => (r.guessed ? c.words[d.options.find((o) => o.id === r.guessed)!.word]! : null);
  let entry: string;
  if (!results.length) entry = 'Nobody got a good look at it.';
  else if (!wrong) entry = 'Every part was identified at first glance, which has made it insufferable at parties.';
  else if (guessed(wrong)) entry = `The team believed its ${wrong.part} ${PLURAL.has(wrong.part) ? 'were' : 'was'} “${guessed(wrong)}”. It was “${actual(wrong.part)}”. The creature has not forgiven them.`;
  else entry = `Nobody could name its ${wrong.part}. It was “${actual(wrong.part)}”. It still won't talk about it.`;
  if (hybrid) entry = `A ${hybrid} specimen. ${entry}`;
  if (veiled.length) entry += ' Parts of it have been redacted by the Ethics Board.';
  return {
    name: name.slice(0, 80),
    latin: `${genus.charAt(0).toUpperCase()}${genus.slice(1)} ${species}`.slice(0, 60),
    habitat: `Found in ${HABITATS[Math.floor(rand() * HABITATS.length)]}, and lately near ${c.client}.`,
    diet: `Feeds on ${core(body)}${decoy !== undefined ? ` and the occasional ${core(c.words[decoy]!)}` : ''}.`,
    weakness: `Helpless against ${core(legs)}.`,
    entry,
    source: 'template',
  };
}

/** The applicant is judged on its own parts: did the team recognise enough of the creature it sent? */
export function applicantDecoded(record: CreatureRecord): { decoded: number; total: number; hired: boolean } {
  const decoded = record.results.filter((r) => r.correct).length;
  const total = record.results.length;
  return { decoded, total, hired: total > 0 && decoded / total >= R.hireShare };
}

function templateVerdict(s: CreatureState): VerdictRecord | null {
  const iv = s.interview;
  const c = s.commission;
  if (!iv || !c || iv.applicant === null) return null;
  const record = s.history.find((h) => h.creature === iv.applicant)!;
  const name = record.guide.name;
  const job = c.job.title;
  const { decoded, total, hired } = applicantDecoded(record);
  const top = tally(iv)[0];
  const best = top
    ? { userId: top.userId, question: c.job.questions[iv.questions[top.userId]!]!, text: iv.answers[top.userId]!.text, votes: top.votes }
    : null;
  const quote = best ? `your answer to “${best.question}”: “${best.text}”` : 'your silence, which was at least consistent';
  const letter = hired
    ? `Dear ${name},\n\nThank you for interviewing for the role of ${job}. The panel was particularly struck by ${quote}\n\nWe are delighted to offer you the position, starting Monday. Please bring your own snacks.\n\nThe Interview Panel`
    : `Dear ${name},\n\nThank you for interviewing for the role of ${job}. The panel enjoyed ${quote}\n\nUnfortunately the panel could only make out ${decoded} of your ${total} parts, and the client would like a ${job} people can recognise. We will keep your file on record, mostly as a warning.\n\nThe Interview Panel`;
  return {
    applicant: iv.applicant,
    applicantName: name,
    job,
    hired,
    best,
    letter,
    source: 'template',
  };
}

// ---------------------------------------------------------------------------
// Seeded randomness (deterministic replays)
// ---------------------------------------------------------------------------

function mix(seed: number, salt: number): number {
  return (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
}

function mulberry32(seed: number): () => number {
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
