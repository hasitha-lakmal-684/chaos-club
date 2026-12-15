import { z } from 'zod';

/**
 * Creature Lab (docs/creature-lab-plan.md). Everyone secretly draws one body part of a secret
 * word; the parts become one creature; the team decodes it part by part while each artist stays
 * silent. Which word belongs to which part is fixed by the server when it deals; the decode is
 * judged by the server alone.
 */

export const CREATURE_RULES = {
  creatures: 2,
  drawMs: 90_000,
  spotlightMs: 45_000,
  /** How long a decoded part's answer stays up before the next spotlight. */
  revealMs: 4_000,
  /** Each part is drawn in a square frame of this many units. */
  frame: 300,
  maxStrokes: 120,
  maxPoints: 2_000,
  /** Share of the non-artists (rounded up) who must agree on a word to lock it. */
  lockShare: 0.5,
  /** The artist can't send reactions faster than this. */
  reactionGapMs: 1_200,
  reactionsKept: 8,
  /** Words in a commission: enough for two creatures of 8 plus decoys. */
  minWords: 24,
  maxWords: 48,
  /** The Job Interview finale. */
  applyMs: 30_000,
  answerMs: 90_000,
  voteMs: 45_000,
  answerMaxChars: 200,
  /** The creature sent to the interview gets the job if the team decoded at least this share of its own parts. */
  hireShare: 0.6,
  /** How long the team waits for the host's AI to write the commission before a built-in one. */
  commissionWaitMs: 90_000,
} as const;

/** What kind of round each creature is (1-based creature number - 1). */
export const CREATURE_ROUNDS = ['specimen', 'hybrid'] as const;
export type CreatureRound = (typeof CREATURE_ROUNDS)[number];

/** Parts in the order crews grow into them (2 players: head and body; 8: all of them). */
export const CREATURE_PARTS = ['head', 'body', 'legs', 'tail', 'arms', 'wings', 'crest', 'feet'] as const;
export const CreaturePart = z.enum(CREATURE_PARTS);
export type CreaturePart = z.infer<typeof CreaturePart>;

export function partsForCrew(players: number): CreaturePart[] {
  return CREATURE_PARTS.slice(0, Math.max(1, Math.min(CREATURE_PARTS.length, players)));
}

/** Fixed palette (index = stroke colour). The last one is paper white, so it works as an eraser. */
export const CREATURE_PALETTE = ['#1f2430', '#d93f3f', '#ef7d22', '#f2c12e', '#3d9a50', '#3567d6', '#8a4fc4', '#fbf7ee'] as const;
/** Brush widths in frame units (index = stroke width). */
export const CREATURE_WIDTHS = [5, 14] as const;

export const CREATURE_REACTIONS = ['warmer', 'colder', 'agony'] as const;
export const CreatureReaction = z.enum(CREATURE_REACTIONS);
export type CreatureReaction = z.infer<typeof CreatureReaction>;

// ---------------------------------------------------------------------------
// Drawings: strokes, not images. Whole-number points inside the part's frame.
// ---------------------------------------------------------------------------

export const CreatureStroke = z
  .object({
    c: z.number().int().min(0).max(CREATURE_PALETTE.length - 1),
    w: z.number().int().min(0).max(CREATURE_WIDTHS.length - 1),
    /** Flat x,y pairs. */
    p: z
      .array(z.number().int().min(0).max(CREATURE_RULES.frame))
      .min(2)
      .max(CREATURE_RULES.maxPoints * 2)
      .refine((p) => p.length % 2 === 0, 'Points come in x,y pairs'),
  })
  .strict();
export type CreatureStroke = z.infer<typeof CreatureStroke>;

export const CreatureDrawing = z
  .array(CreatureStroke)
  .max(CREATURE_RULES.maxStrokes)
  .refine((d) => d.reduce((n, s) => n + s.p.length / 2, 0) <= CREATURE_RULES.maxPoints, `At most ${CREATURE_RULES.maxPoints} points per part`);
export type CreatureDrawing = z.infer<typeof CreatureDrawing>;

// ---------------------------------------------------------------------------
// The commission (built-in JSON, or written by the host's AI). Strict, plain text only.
// ---------------------------------------------------------------------------

const MARKUP = /[<>{}]|https?:\/\/|www\./i;
const plain = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'Plain text only');

/** A secret word: 1–5 words, at most 30 characters. */
export const CreatureWord = plain(2, 30).refine((s) => s.split(/\s+/).length <= 5, 'At most five words');

export const CreatureCommission = z
  .object({
    title: plain(3, 60),
    /** Who ordered the creature. */
    client: plain(3, 60),
    /** What they want, in a sentence or two. */
    brief: plain(10, 300),
    words: z.array(CreatureWord).min(CREATURE_RULES.minWords).max(CREATURE_RULES.maxWords),
    /** Shared twists for the Hybrid round: every part is the "pirate" version of its word. */
    hybrids: z.array(CreatureWord).min(2).max(8),
    /** The Job Interview finale: the job the creature applies for, and the panel's questions. */
    job: z
      .object({
        title: plain(3, 60),
        questions: z.array(plain(10, 160)).min(8).max(12),
      })
      .strict(),
  })
  .strict();
export type CreatureCommission = z.infer<typeof CreatureCommission>;

/** Rules beyond the shape: unique words (ignoring case and spacing). Empty = fine. */
/**
 * The main noun of a secret word, singular: the last word before any "in / with / on ..." ("a
 * sleepy owl" -> "owl", "a giraffe in a scarf" -> "giraffe", "a stack of pancakes" -> "pancake").
 * Two words with the same noun would be drawn alike and can't be decoded.
 */
export function mainNoun(word: string): string {
  const head = word.toLowerCase().replace(/[^a-z\- ]/g, ' ').split(/\s+(?:in|with|on|wearing|holding|under|inside)\s+/)[0]!;
  const last = head.trim().split(/\s+/).at(-1) ?? '';
  if (last.endsWith('sses')) return last.slice(0, -2);
  return last.length > 3 && last.endsWith('s') && !/(ss|us)$/.test(last) ? last.slice(0, -1) : last;
}

export function commissionProblems(c: CreatureCommission): string[] {
  const problems: string[] = [];
  const norm = (w: string) => w.toLowerCase().replace(/\s+/g, ' ');
  const words = c.words.map(norm);
  if (new Set(words).size !== words.length) problems.push('words must be unique');
  const nouns = words.map(mainNoun);
  const twin = nouns.find((n, i) => nouns.indexOf(n) !== i);
  if (twin) problems.push(`two words share the main noun "${twin}", so their drawings can't be told apart`);
  if (c.hybrids.some((h) => words.includes(norm(h)))) problems.push('a hybrid word must not also be a secret word');
  if (new Set(c.job.questions.map(norm)).size !== c.job.questions.length) problems.push('interview questions must be unique');
  return problems;
}

/** An answer typed in the Job Interview: plain text, one line or a few. */
export const CreatureAnswerText = plain(1, CREATURE_RULES.answerMaxChars);

/** What the host's AI writes after a creature is decoded (flavour only: nothing scored depends on it). */
export const CreatureAiGuide = z
  .object({
    name: plain(3, 80),
    latin: plain(3, 60),
    habitat: plain(5, 200),
    diet: plain(5, 200),
    weakness: plain(5, 200),
    entry: plain(10, 400),
  })
  .strict();
export type CreatureAiGuide = z.infer<typeof CreatureAiGuide>;

/** What the host's AI writes after the Job Interview vote: the panel's letter. */
export const CreatureAiVerdict = z.object({ letter: plain(40, 800) }).strict();
export type CreatureAiVerdict = z.infer<typeof CreatureAiVerdict>;

// ---------------------------------------------------------------------------
// Player actions. Every action carries an id so a retry is never applied twice.
// ---------------------------------------------------------------------------

const Creature = z.number().int().min(1).max(CREATURE_RULES.creatures);
const OptionId = z.string().regex(/^o\d{1,2}$/);

export const CreatureAction = z.discriminatedUnion('type', [
  /** Hand in your part (once per creature). */
  z.object({ type: z.literal('draw'), actionId: z.string().uuid(), creature: Creature, strokes: CreatureDrawing }).strict(),
  /**
   * Put a word on the part in the spotlight (not your own). The same word again means you agree;
   * a different word replaces it. Enough agreement locks it.
   */
  z.object({ type: z.literal('pin'), actionId: z.string().uuid(), creature: Creature, part: CreaturePart, optionId: OptionId }).strict(),
  /** The artist of the part in the spotlight squirms (they can't talk). */
  z.object({ type: z.literal('react'), actionId: z.string().uuid(), creature: Creature, part: CreaturePart, reaction: CreatureReaction }).strict(),
  /** After a creature is decoded: on to the next one, or to the results. */
  z.object({ type: z.literal('next'), actionId: z.string().uuid(), creature: Creature }).strict(),
  /** Finale: which of the creatures applies for the job (anyone; the first pick counts). */
  z.object({ type: z.literal('apply'), actionId: z.string().uuid(), creature: Creature, pick: Creature }).strict(),
  /** Finale: your answer to your interview question, in the creature's voice (once). */
  z.object({ type: z.literal('answer'), actionId: z.string().uuid(), creature: Creature, text: CreatureAnswerText }).strict(),
  /** Finale: vote for the best answer (not your own when three or more play). */
  z.object({ type: z.literal('vote'), actionId: z.string().uuid(), creature: Creature, userId: z.string().min(1).max(64) }).strict(),
  /** Stop waiting for the host's AI and use a built-in commission (anyone, while it is being written). */
  z.object({ type: z.literal('skip'), actionId: z.string().uuid(), creature: Creature }).strict(),
  /** The game's creator hides a part (it drops out of the decode, no penalty). */
  z.object({ type: z.literal('veil'), actionId: z.string().uuid(), creature: Creature, part: CreaturePart }).strict(),
]);
export type CreatureAction = z.infer<typeof CreatureAction>;

// ---------------------------------------------------------------------------
// Views. CreatureView is safe for everyone; the private view holds your own word and drawing.
// ---------------------------------------------------------------------------

/** 'commission': waiting for the commission (the host's AI writing it). 'interview': the finale. */
export type CreaturePhase = 'commission' | 'drawing' | 'decode' | 'review' | 'interview' | 'done';

export interface CreaturePartResult {
  correct: boolean;
  /** The word the team locked (null: time ran out with nothing pinned). */
  guessed: string | null;
  actual: string;
}

export interface CreaturePartView {
  part: CreaturePart;
  artistId: string;
  artist: string;
  /** Null while the drawing is still secret. An empty list is a part nobody drew. */
  strokes: CreatureStroke[] | null;
  submitted: boolean;
  /** Set once the part has been decoded. */
  result: CreaturePartResult | null;
  /** Hidden by the game's creator: no drawing, no score. */
  veiled: boolean;
}

/** A dry nature-documentary entry for a decoded creature. */
export interface CreatureFieldGuide {
  name: string;
  latin: string;
  habitat: string;
  diet: string;
  weakness: string;
  entry: string;
  source: 'ai' | 'template';
}

export interface CreatureSpotlightView {
  part: CreaturePart;
  /** 1-based position in this creature's decode order. */
  index: number;
  of: number;
  stage: 'guessing' | 'revealed';
  pinned: { optionId: string; text: string; byName: string } | null;
  /** User ids who agree with the pinned word (the pinner first). */
  agreed: string[];
  needed: number;
  /** The artist's latest reactions, oldest first. */
  reactions: { id: number; reaction: CreatureReaction; at: number }[];
}

export interface CreatureRecordView {
  creature: number;
  round: CreatureRound;
  hybrid: string | null;
  parts: CreaturePartView[];
  decoded: number;
  total: number;
  guide: CreatureFieldGuide | null;
}

export interface CreatureInterviewView {
  stage: 'apply' | 'answer' | 'vote';
  job: string;
  /** Which creature applies (null until picked). */
  applicant: number | null;
  /** Who has answered / voted so far (user ids). */
  answered: string[];
  voted: string[];
  /** The answers, once everyone has answered (vote stage): question, answer and votes. */
  answers: { userId: string; name: string; question: string; text: string; votes: number }[];
}

export interface CreatureVerdict {
  applicant: number;
  applicantName: string;
  job: string;
  hired: boolean;
  /** The answer the team voted best (null: nobody answered). */
  best: { name: string; question: string; text: string; votes: number } | null;
  letter: string;
  source: 'ai' | 'template';
}

export interface CreatureView {
  kind: 'creature-lab';
  gameId: string;
  version: number;
  /** The server's clock when this view was made (the client corrects its countdowns with it). */
  serverNow: number;
  phase: CreaturePhase;
  /** 1-based. */
  creature: number;
  creaturesTotal: number;
  commission: { title: string; client: string; brief: string } | null;
  source: 'ai' | 'library' | null;
  /** Whose seat's AI writes for this game (display name), if any. */
  aiSeat: string | null;
  /** The host's AI is writing the commission right now. */
  writing: boolean;
  /** When the drawing time or the current spotlight stage ends. */
  deadline: number | null;
  players: { userId: string; displayName: string }[];
  round: CreatureRound;
  /** The Hybrid round's shared twist ("pirate"), everyone knows it. */
  hybrid: string | null;
  /** This creature's parts. */
  parts: CreaturePartView[];
  /** The decode list: every real word plus decoys, shuffled. Empty while drawing. */
  options: { id: string; text: string; used: boolean }[];
  spotlight: CreatureSpotlightView | null;
  /** Creatures already decoded in this game. */
  history: CreatureRecordView[];
  score: { decoded: number; total: number };
  interview: CreatureInterviewView | null;
  outcome: { stars: number; decoded: number; total: number; verdict: CreatureVerdict | null } | null;
  /** The game's creator (who may veil parts). */
  hostId: string | null;
}

export interface CreaturePrivateView {
  part: CreaturePart | null;
  word: string | null;
  submitted: boolean;
  /** What you handed in for this creature. */
  drawing: CreatureStroke[] | null;
  /** Finale: your interview question, your answer and whom you voted for. */
  question: string | null;
  answer: string | null;
  votedFor: string | null;
}

/** One creature in the lab's gallery (games you played in). */
export interface CreatureGalleryItem {
  gameId: string;
  gameName: string;
  creature: number;
  parts: CreaturePartView[];
  name: string | null;
  decoded: number;
  total: number;
  finishedAt: string;
}

/** Pushed to one player only (their own socket room). */
export interface CreatureMeUpdate {
  gameId: string;
  version: number;
  me: CreaturePrivateView;
}

export interface CreatureStateResponse {
  view: CreatureView;
  me: CreaturePrivateView;
}

export interface CreatureActionResponse {
  outcome: 'applied' | 'duplicate';
  view: CreatureView;
  me: CreaturePrivateView;
}

/** 0–3 stars from the share of parts decoded. */
export function creatureStars(decoded: number, total: number): number {
  if (total <= 0) return 0;
  const share = decoded / total;
  return share >= 0.85 ? 3 : share >= 0.6 ? 2 : share >= 0.35 ? 1 : 0;
}
