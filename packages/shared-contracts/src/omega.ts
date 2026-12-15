import { z } from 'zod';

/**
 * OMEGA: The Last Protocol. A cooperative game against an AI antagonist.
 *
 * OMEGA (an AI on a player's bridge, or the built-in library) writes the story: its scenario,
 * challenges and reactions, in the strict shapes below. The host's deterministic engine owns
 * the rules: the Protocol meter, weakness discovery, victory and defeat.
 */

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export const OMEGA_ROLES = ['strategist', 'hacker', 'scientist', 'field-agent'] as const;
export const OmegaRoleId = z.enum(OMEGA_ROLES);
export type OmegaRoleId = z.infer<typeof OmegaRoleId>;

export const OMEGA_ROLE_INFO: Record<OmegaRoleId, { name: string; brief: string }> = {
  strategist: { name: 'Strategist', brief: "Reads OMEGA's plans and keeps the team on one plan." },
  hacker: { name: 'Hacker', brief: 'Digs through digital systems, signals and messages.' },
  scientist: { name: 'Scientist', brief: "Analyses OMEGA's technology and finds what can break." },
  'field-agent': { name: 'Field Agent', brief: 'Investigates physical places and gathers evidence.' },
};

// ---------------------------------------------------------------------------
// Rules. Numbers live here so the UI, the engine and the docs agree.
// ---------------------------------------------------------------------------

export const OMEGA_RULES = {
  protocolMax: 10,
  weaknesses: 3,
  finalAttempts: 2,
  wrongFinalPenalty: 3,
  /** An opportunity round is offered when the protocol is this high... */
  opportunityAtProtocol: 7,
  /** ...and fewer than this many weaknesses have been found. */
  opportunityBelowFound: 2,
  protocolGain: {
    normal: { success: 1, partial: 2, failure: 3 },
    opportunity: { success: 0, partial: 1, failure: 2 },
  },
  decisionMaxChars: 300,
} as const;

export type OmegaTier = 'success' | 'partial' | 'failure';

/** The look of a game, picked by OMEGA to fit its setting. Purely visual: no rules depend on it. */
export const OMEGA_THEMES = ['ice', 'neon', 'jungle', 'deep-sea', 'desert', 'orbital'] as const;
export const OmegaTheme = z.enum(OMEGA_THEMES);
export type OmegaTheme = z.infer<typeof OmegaTheme>;
/** For games written before themes existed. */
export const DEFAULT_OMEGA_THEME: OmegaTheme = 'neon';
export const OmegaTier = z.enum(['success', 'partial', 'failure']);

// ---------------------------------------------------------------------------
// Content written by OMEGA. Strict: unknown fields are rejected. Plain text only.
// ---------------------------------------------------------------------------

const MARKUP = /[<>]|https?:\/\/|www\./i;
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'must be plain text without links or markup');

export const OmegaIntel = z
  .object({
    strategist: text(280),
    hacker: text(280),
    scientist: text(280),
    'field-agent': text(280),
  })
  .strict();
export type OmegaIntel = z.infer<typeof OmegaIntel>;

export const OmegaOption = z.object({ text: text(160), tier: OmegaTier }).strict();
export type OmegaOption = z.infer<typeof OmegaOption>;

/** One obstacle guarding one of OMEGA's weaknesses. */
export const OmegaChallenge = z
  .object({
    title: text(80),
    situation: text(600),
    objective: text(200),
    /** Private, one line per role. */
    intel: OmegaIntel,
    /** Secret: what a good plan must address. OMEGA judges free-text decisions against these. */
    criteria: z.array(text(160)).min(2).max(3),
    /** Secret: one plan that works, proving the challenge is achievable. */
    solution: text(300),
    /** Fixed choices, used when OMEGA can't judge free text. Tiers are secret. */
    options: z.array(OmegaOption).length(3),
  })
  .strict();
export type OmegaChallenge = z.infer<typeof OmegaChallenge>;

const Named = z.object({ name: text(60), description: text(240) }).strict();

export const OmegaWeakness = z
  .object({
    name: text(60),
    /** Shown to the crew when they find this weakness. */
    reveal: text(300),
    /** Index of the decoy this discovery rules out (its reveal must name it), or null. */
    eliminates: z.union([z.literal(0), z.literal(1), z.null()]),
  })
  .strict();
export type OmegaWeakness = z.infer<typeof OmegaWeakness>;

export const OmegaReactions = z
  .object({
    success: z.array(text(400)).min(1).max(3),
    partial: z.array(text(400)).min(1).max(3),
    failure: z.array(text(400)).min(1).max(3),
  })
  .strict();
export type OmegaReactions = z.infer<typeof OmegaReactions>;

/** A complete game, written once at the start. Objective, core, decoys and weaknesses never change. */
export const OmegaScenario = z
  .object({
    codename: text(40),
    personality: z.object({ archetype: text(40), voice: text(240) }).strict(),
    /** Secret: what OMEGA is really trying to do. */
    objective: text(300),
    /** Secret: OMEGA's opening plan. */
    strategy: text(300),
    mission: z.object({ name: text(60), briefing: text(600) }).strict(),
    /** The setting's look: ice (frozen places), neon (cities, networks), jungle, deep-sea, desert, orbital (space). */
    theme: OmegaTheme,
    openingMessage: text(500),
    /** Secret: the true kill switch the crew must name in the final confrontation. */
    core: Named,
    /** Shown in the final confrontation next to the core. */
    decoys: z.array(Named).length(2),
    weaknesses: z.array(OmegaWeakness).length(3),
    /** One or two challenges per weakness, in weakness order. */
    challenges: z.array(z.array(OmegaChallenge).min(1).max(2)).length(3),
    finale: z.object({ confrontation: text(500), victory: text(500), defeat: text(500) }).strict(),
    /** In-character lines for rounds OMEGA can't voice live. */
    reactions: OmegaReactions.optional(),
  })
  .strict();
export type OmegaScenario = z.infer<typeof OmegaScenario>;

/** OMEGA's answer to one team decision. */
export const OmegaTurnResult = z
  .object({
    /** Indexes into the current challenge's criteria that the team's plan addressed. */
    criteriaMet: z.array(z.number().int().min(0).max(2)).max(3),
    /** Why, in one or two sentences. Shown in the history. */
    assessment: text(300),
    /** OMEGA's in-character reaction to the crew. */
    reaction: text(500),
    /** OMEGA's private note on how it adapts. Fed back into later turns. */
    adaptation: text(240),
    /** Optional rewrite of the next challenge, adapted to what just happened. */
    nextChallenge: OmegaChallenge.nullable(),
  })
  .strict();
export type OmegaTurnResult = z.infer<typeof OmegaTurnResult>;

// ---------------------------------------------------------------------------
// Player actions. Every action carries a client-generated id (idempotent).
// ---------------------------------------------------------------------------

export const OmegaOptionId = z.enum(['a', 'b', 'c']);
export type OmegaOptionId = z.infer<typeof OmegaOptionId>;

/**
 * Team decisions carry the `step` (OmegaView.step) the player was looking at. If someone else
 * decided first, the step has moved on and the late decision is refused instead of landing on
 * a challenge its sender never saw.
 */
const Step = z.number().int().min(0);

export const OmegaAction = z.discriminatedUnion('type', [
  /** The team's agreed plan in their own words. */
  z
    .object({
      type: z.literal('decide'),
      actionId: z.string().uuid(),
      step: Step,
      text: z.string().trim().min(3).max(OMEGA_RULES.decisionMaxChars),
    })
    .strict(),
  /** The team picks one of the challenge's fixed options. */
  z.object({ type: z.literal('choose'), actionId: z.string().uuid(), step: Step, optionId: OmegaOptionId }).strict(),
  /** Final confrontation: name OMEGA's core. */
  z.object({ type: z.literal('confront'), actionId: z.string().uuid(), step: Step, candidateId: OmegaOptionId }).strict(),
  /** Pin your role's current intel to the team board (handy for screen sharing). */
  z.object({ type: z.literal('share-intel'), actionId: z.string().uuid() }).strict(),
]);
export type OmegaAction = z.infer<typeof OmegaAction>;

// ---------------------------------------------------------------------------
// Views. OmegaView is safe for everyone; OmegaPrivateView only for its owner.
// ---------------------------------------------------------------------------

export type OmegaPhase = 'genesis' | 'investigation' | 'deliberation' | 'confrontation' | 'victory' | 'defeat';

export type OmegaTransmissionKind =
  | 'opening'
  | 'reaction'
  | 'link-lost'
  | 'confrontation'
  | 'taunt'
  | 'victory'
  | 'defeat';

export interface OmegaTransmissionView {
  id: string;
  round: number;
  kind: OmegaTransmissionKind;
  text: string;
}

export interface OmegaCrewMemberView {
  userId: string;
  displayName: string;
  roleId: OmegaRoleId;
  roleName: string;
}

export interface OmegaChallengeView {
  round: number;
  title: string;
  situation: string;
  objective: string;
  options: { id: OmegaOptionId; text: string }[];
  /** OMEGA eases off this round (the meter rises more slowly). */
  opportunity: boolean;
}

export interface OmegaDiscoveryView {
  round: number;
  name: string;
  reveal: string;
}

export interface OmegaRoundView {
  round: number;
  title: string;
  decidedBy: string | null;
  decision: string;
  tier: OmegaTier;
  protocolBefore: number;
  protocolAfter: number;
  weaknessFound: string | null;
  assessment: string | null;
}

export interface OmegaFinalView {
  candidates: { id: OmegaOptionId; name: string; description: string }[];
  attemptsLeft: number;
  wrongPicks: OmegaOptionId[];
}

/** OMEGA's secrets, revealed once the game is over. */
export interface OmegaDossierView {
  codename: string;
  archetype: string;
  objective: string;
  strategy: string;
  core: { name: string; description: string };
  decoys: { name: string; description: string }[];
  weaknesses: { name: string; reveal: string; found: boolean }[];
  source: 'ai' | 'library';
}

export interface OmegaView {
  kind: 'omega';
  gameId: string;
  /** Increases with every change; clients drop updates older than what they have. */
  version: number;
  phase: OmegaPhase;
  round: number;
  /** Team decisions made so far; send it back with the next decision. */
  step: number;
  protocol: number;
  protocolMax: number;
  weaknessesFound: number;
  weaknessesTotal: number;
  omega: { codename: string; archetype: string; theme: OmegaTheme } | null;
  mission: { name: string; briefing: string } | null;
  challenge: OmegaChallengeView | null;
  /** False when OMEGA can't judge free text (no AI link): pick an option instead. */
  freeTextAllowed: boolean;
  /** OMEGA is writing the scenario or answering the team. */
  omegaThinking: boolean;
  pending: { userId: string; displayName: string; text: string } | null;
  transmissions: OmegaTransmissionView[];
  discoveries: OmegaDiscoveryView[];
  sharedIntel: { userId: string; displayName: string; roleName: string; round: number; text: string }[];
  rounds: OmegaRoundView[];
  crew: OmegaCrewMemberView[];
  final: OmegaFinalView | null;
  outcome: { result: 'victory' | 'defeat'; reason: string } | null;
  dossier: OmegaDossierView | null;
}

export interface OmegaPrivateView {
  roleId: OmegaRoleId;
  roleName: string;
  roleBrief: string;
  /** Other players sharing your role (5–8 player games). */
  partners: string[];
  /** Your role's intel for the current challenge (more than one line only in crews under four). */
  intel: string[];
  intelShared: boolean;
}

export interface OmegaStateResponse {
  view: OmegaView;
  me: OmegaPrivateView;
}

export interface OmegaActionResponse {
  outcome: 'applied' | 'duplicate';
  view: OmegaView;
}
