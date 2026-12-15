import { z } from 'zod';

/**
 * The Interrogation (docs/interrogation-plan.md). Cooperative deduction: the team questions four
 * suspects (played by the host's AI, or pre-written answers), shares evidence, and makes one
 * accusation. The case's truth is fixed when it is written and judged by the server alone.
 */

export const INTERROGATION_RULES = {
  rounds: 3,
  /** Questions per player per round, pooled for the whole crew. */
  questionsPerPlayer: 2,
  suspects: 4,
  minEvidence: 12,
  maxEvidence: 16,
  questionMaxChars: 200,
  /** Share of the crew (rounded up) who must confirm the accusation. */
  confirmShare: 0.5,
} as const;

// ---------------------------------------------------------------------------
// The case (built-in JSON, or written by the host's AI). Strict, plain text only.
// ---------------------------------------------------------------------------

const MARKUP = /[<>{}]|https?:\/\/|www\./i;
const plain = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'Plain text only');

export const SUSPECT_IDS = ['s1', 's2', 's3', 's4'] as const;
export const SuspectId = z.enum(SUSPECT_IDS);
export type SuspectId = z.infer<typeof SuspectId>;

/** Portrait traits, from fixed lists so the screen can draw every suspect (no generated images). */
export const SuspectLook = z
  .object({
    face: z.enum(['round', 'long', 'square', 'heart']),
    hair: z.enum(['bald', 'short', 'curly', 'long', 'bun', 'mohawk', 'wild']),
    hairColour: z.enum(['black', 'brown', 'blond', 'red', 'grey', 'white', 'blue', 'pink']),
    skin: z.enum(['light', 'tan', 'brown', 'dark', 'green', 'lilac']),
    accessory: z.enum(['none', 'glasses', 'monocle', 'hat', 'bow', 'headphones', 'eyepatch', 'moustache']),
    outfit: z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'grey', 'white']),
  })
  .strict();
export type SuspectLook = z.infer<typeof SuspectLook>;

export const INTERROGATION_TOPICS = ['alibi', 'incident', 'others'] as const;
export const InterrogationTopic = z.enum(INTERROGATION_TOPICS);
export type InterrogationTopic = z.infer<typeof InterrogationTopic>;

const FactId = z.string().regex(/^f\d{1,2}$/);
const EvidenceId = z.string().regex(/^e\d{1,2}$/);
const MotiveId = z.string().regex(/^m[1-4]$/);

export const CaseSuspect = z
  .object({
    id: SuspectId,
    name: plain(2, 40),
    /** Who they are here, e.g. "The head baker". */
    role: plain(2, 60),
    look: SuspectLook,
    /** How they talk. */
    personality: plain(3, 120),
    /** What they claim they were doing (public from the start). */
    alibi: plain(10, 240),
    /** What they are hiding. The culprit's is the crime; the others' are embarrassing red herrings. */
    secret: plain(10, 240),
    /** Things they will tell if asked well (each tied to a topic for the no-AI mode). */
    knows: z.array(z.object({ id: FactId, topic: InterrogationTopic, text: plain(5, 200) }).strict()).min(2).max(5),
    /** Pre-written answers for the no-AI mode. */
    lines: z
      .object({
        alibi: plain(5, 300),
        incident: plain(5, 300),
        others: plain(5, 300),
        /** Shown a card that breaks their story: they crack and admit their secret. */
        crack: plain(5, 300),
        /** Shown a card that doesn't touch them. */
        deny: plain(5, 300),
      })
      .strict(),
  })
  .strict();
export type CaseSuspect = z.infer<typeof CaseSuspect>;

export const CaseEvidence = z
  .object({
    id: EvidenceId,
    title: plain(3, 50),
    text: plain(10, 240),
    /** Suspects whose story this card breaks (showing it to them makes them crack). */
    contradicts: z.array(SuspectId).max(2),
    /** One of the cards that together prove the culprit. */
    key: z.boolean(),
  })
  .strict();
export type CaseEvidence = z.infer<typeof CaseEvidence>;

export const InterrogationCase = z
  .object({
    title: plain(3, 60),
    setting: plain(10, 300),
    /** What happened and what everyone already knows. */
    incident: plain(10, 400),
    suspects: z.array(CaseSuspect).length(4),
    motives: z.array(z.object({ id: MotiveId, text: plain(5, 120) }).strict()).length(4),
    evidence: z.array(CaseEvidence).min(INTERROGATION_RULES.minEvidence).max(INTERROGATION_RULES.maxEvidence),
    culpritId: SuspectId,
    motiveId: MotiveId,
    /** The full story, shown after the accusation. */
    solution: plain(20, 600),
    /** What the culprit says when caught. */
    confession: plain(10, 300),
  })
  .strict();
export type InterrogationCase = z.infer<typeof InterrogationCase>;

/**
 * Rules a case must keep beyond its shape: one of each suspect, unique ids, the culprit can be
 * proved (at least two key cards, at least one card that breaks the culprit's story), and every
 * suspect can be cracked by some card. Returns the problems found (empty = fine).
 */
export function caseProblems(c: InterrogationCase): string[] {
  const problems: string[] = [];
  const ids = c.suspects.map((s) => s.id);
  if (new Set(ids).size !== 4) problems.push('suspects must be s1–s4, once each');
  const facts = c.suspects.flatMap((s) => s.knows.map((k) => k.id));
  if (new Set(facts).size !== facts.length) problems.push('fact ids must be unique');
  const ev = c.evidence.map((e) => e.id);
  if (new Set(ev).size !== ev.length) problems.push('evidence ids must be unique');
  if (new Set(c.motives.map((m) => m.id)).size !== 4) problems.push('motive ids must be unique');
  if (!c.motives.some((m) => m.id === c.motiveId)) problems.push('the motive must be one of the motives');
  if (c.evidence.filter((e) => e.key).length < 2) problems.push('at least two key cards are needed');
  if (!c.evidence.some((e) => e.contradicts.includes(c.culpritId))) problems.push("some card must break the culprit's story");
  for (const s of ids) if (!c.evidence.some((e) => e.contradicts.includes(s))) problems.push(`some card must break ${s}'s story`);
  const names = c.suspects.map((s) => s.name.toLowerCase());
  if (new Set(names).size !== 4) problems.push('suspect names must differ');
  return problems;
}

/** What the host's AI writes for one question: the suspect's reply, in their voice. */
export const SuspectAnswer = z
  .object({
    answer: plain(1, 600),
    /** 0 calm … 3 sweating. */
    stress: z.number().int().min(0).max(3),
    /** The suspect is lying in this reply (the portrait looks away). */
    lying: z.boolean(),
    /** Facts from their own list they let slip. */
    revealedFactIds: z.array(FactId).max(3),
  })
  .strict();
export type SuspectAnswer = z.infer<typeof SuspectAnswer>;

// ---------------------------------------------------------------------------
// Player actions. Every action carries an id so a retry is never applied twice.
// ---------------------------------------------------------------------------

export const InterrogationAction = z.discriminatedUnion('type', [
  /** Question a suspect: typed (AI mode) or a topic (no-AI mode), optionally showing a card. */
  z
    .object({
      type: z.literal('ask'),
      actionId: z.string().uuid(),
      suspectId: SuspectId,
      question: z.string().trim().min(3).max(INTERROGATION_RULES.questionMaxChars).optional(),
      topic: InterrogationTopic.optional(),
      evidenceId: EvidenceId.optional(),
    })
    .strict(),
  /** Put one of your cards on the team board. */
  z.object({ type: z.literal('share'), actionId: z.string().uuid(), evidenceId: EvidenceId }).strict(),
  /** End the interview round (anyone; the last round leads to the accusation). */
  z.object({ type: z.literal('end-round'), actionId: z.string().uuid(), round: z.number().int().min(1).max(3) }).strict(),
  /** Propose the accusation: who, why, and the two cards that prove it. Allowed during the interviews too. */
  z
    .object({
      type: z.literal('propose'),
      actionId: z.string().uuid(),
      suspectId: SuspectId,
      motiveId: MotiveId,
      evidenceIds: z.array(EvidenceId).length(2),
    })
    .strict(),
  /** Agree with the current proposal (enough agreements lock it in and end the interviews). */
  z.object({ type: z.literal('confirm'), actionId: z.string().uuid(), proposalId: z.number().int().min(1) }).strict(),
]);
export type InterrogationAction = z.infer<typeof InterrogationAction>;

// ---------------------------------------------------------------------------
// Views. InterrogationView is safe for everyone; the private view holds your own cards.
// ---------------------------------------------------------------------------

export type InterrogationPhase = 'case' | 'interview' | 'accusation' | 'solved' | 'unsolved';

export interface InterrogationEvidenceView {
  id: string;
  title: string;
  text: string;
}

export interface InterrogationSuspectView {
  id: SuspectId;
  name: string;
  role: string;
  look: SuspectLook;
  personality: string;
  alibi: string;
  stress: number;
  cracked: boolean;
  /** Facts they have let slip so far. */
  revealed: string[];
}

export interface InterrogationExchange {
  id: number;
  round: number;
  askerName: string;
  suspectId: SuspectId;
  question: string;
  shownEvidence: InterrogationEvidenceView | null;
  /** Null while the suspect is still answering. */
  answer: string | null;
  stress: number;
  lying: boolean;
  cracked: boolean;
}

export interface InterrogationView {
  kind: 'interrogation';
  gameId: string;
  version: number;
  phase: InterrogationPhase;
  round: number;
  roundsTotal: number;
  questionsLeft: number;
  questionsPerRound: number;
  /** True while typed questions go to the AI (topics work too); false: topics only. */
  aiMode: boolean;
  /** Who wrote the case: the host's AI or a built-in one (null while it is being written). */
  caseSource: 'ai' | 'library' | null;
  /** Whose seat's AI writes the case or plays the suspects (display name), if any. */
  aiSeat: string | null;
  case: { title: string; setting: string; incident: string; motives: { id: string; text: string }[] } | null;
  suspects: InterrogationSuspectView[];
  transcript: InterrogationExchange[];
  /** Cards on the team board. */
  board: (InterrogationEvidenceView & { sharedBy: string })[];
  /** How many cards each player still holds privately. */
  hands: { userId: string; displayName: string; cards: number }[];
  accusation: {
    proposalId: number;
    proposedBy: string;
    suspectId: SuspectId;
    motiveId: string;
    evidence: InterrogationEvidenceView[];
    confirmedBy: string[];
    needed: number;
  } | null;
  outcome: {
    solved: boolean;
    stars: number;
    culpritId: SuspectId;
    motive: string;
    keyEvidence: InterrogationEvidenceView[];
    solution: string;
    confession: string;
    secrets: { suspectId: SuspectId; secret: string }[];
  } | null;
}

export interface InterrogationPrivateView {
  hand: InterrogationEvidenceView[];
}

/** Pushed to one player only (their own socket room). */
export interface InterrogationMeUpdate {
  gameId: string;
  version: number;
  me: InterrogationPrivateView;
}

export interface InterrogationStateResponse {
  view: InterrogationView;
  me: InterrogationPrivateView;
}

export interface InterrogationActionResponse {
  outcome: 'applied' | 'duplicate';
  view: InterrogationView;
  me: InterrogationPrivateView;
}
