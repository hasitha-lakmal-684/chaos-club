import { z } from 'zod';

// ---------------------------------------------------------------------------
// Shared resources
// ---------------------------------------------------------------------------

export const RESOURCE_KEYS = ['health', 'oxygen', 'food', 'water', 'energy', 'minerals', 'equipment'] as const;
export const ResourceKey = z.enum(RESOURCE_KEYS);
export type ResourceKey = z.infer<typeof ResourceKey>;
export type Resources = Record<ResourceKey, number>;
export const RESOURCE_MAX = 100;

// ---------------------------------------------------------------------------
// Player actions (client -> host). Every action carries a client-generated id so
// a retried request can never be applied twice.
// ---------------------------------------------------------------------------

const Id = z.string().min(1).max(64).regex(/^[a-z0-9-]+$/);

export const GameAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('share-clue'), actionId: z.string().uuid(), clueId: Id }).strict(),
  z
    .object({
      type: z.literal('propose'),
      actionId: z.string().uuid(),
      /** One option id per decision slot. */
      choices: z.record(Id, Id),
    })
    .strict(),
  z.object({ type: z.literal('vote'), actionId: z.string().uuid(), proposalId: z.string().uuid() }).strict(),
  /** After a debrief: ready to move on to the next day. */
  z.object({ type: z.literal('ready'), actionId: z.string().uuid() }).strict(),
]);
export type GameAction = z.infer<typeof GameAction>;

export interface ActionResponse {
  outcome: 'applied' | 'duplicate';
  crew: CrewView;
}

// ---------------------------------------------------------------------------
// Views. CrewView is safe to show everyone; PrivateView only to its owner.
// ---------------------------------------------------------------------------

export type GamePhase = 'challenge' | 'debrief' | 'victory' | 'defeat';
/** Resources whose depletion ends the expedition. */
export const VITAL_RESOURCES: readonly ResourceKey[] = ['health', 'oxygen', 'food', 'water'];
export type Verdict = 'good' | 'risky' | 'bad';
export type OutcomeTier = 'success' | 'partial' | 'failure';

export interface RoleSummary {
  id: string;
  name: string;
  tagline: string;
}

export interface PlayerStats {
  cluesShared: number;
  proposals: number;
  /** Proposals of theirs the crew carried. */
  adopted: number;
  votes: number;
}

export interface CrewMemberView {
  userId: string;
  displayName: string;
  role: RoleSummary;
  cluesShared: number;
  stats: PlayerStats;
}

/** One finished day of the campaign. */
export interface DayRecordView {
  day: number;
  challengeTitle: string;
  plan: string;
  tier: OutcomeTier;
  delta: Partial<Resources>;
  proposedByName: string;
}

/** A World Director event or night report, newest last. */
export interface StoryEntryView {
  id: string;
  day: number;
  kind: 'event' | 'night';
  title: string;
  text: string;
  delta: Partial<Resources>;
  /** Whose field agent wrote the narration, if any. */
  narratedByName: string | null;
  /** True while an agent is still writing the narration (the fallback text is shown meanwhile). */
  narrationPending: boolean;
}

export interface DecisionOptionView {
  id: string;
  label: string;
  description: string;
}

export interface DecisionSlotView {
  id: string;
  label: string;
  options: DecisionOptionView[];
}

export interface SharedClueView {
  clueId: string;
  text: string;
  roleName: string;
  sharedBy: string;
  sharedByName: string;
}

export interface ProposalView {
  proposalId: string;
  proposedBy: string;
  proposedByName: string;
  choices: Record<string, string>;
  votes: string[];
}

export interface IntelRequirement {
  /** Distinct survivors who must share at least one clue before voting opens. */
  minContributors: number;
  /** Roles whose knowledge must be on the table (only those present in the crew). */
  requiredRoles: RoleSummary[];
  contributors: string[];
  missingRoles: RoleSummary[];
  met: boolean;
}

export interface OutcomeView {
  tier: OutcomeTier;
  proposalId: string;
  choices: Record<string, string>;
  narrative: string[];
  delta: Partial<Resources>;
}

export interface ChallengeView {
  id: string;
  title: string;
  briefing: string;
  slots: DecisionSlotView[];
  sharedClues: SharedClueView[];
  proposals: ProposalView[];
  intel: IntelRequirement;
  votesNeeded: number;
  outcome: OutcomeView | null;
}

export interface CrewView {
  gameId: string;
  version: number;
  day: number;
  totalDays: number;
  phase: GamePhase;
  resources: Resources;
  crew: CrewMemberView[];
  challenge: ChallengeView;
  history: DayRecordView[];
  story: StoryEntryView[];
  /** In debrief: who is ready for the next day. */
  ready: string[];
  readyNeeded: number;
  /** Set on victory/defeat. */
  endReason: string | null;
}

export interface PlayerSummary extends PlayerStats {
  userId: string;
  displayName: string;
  role: RoleSummary;
  agentReports: number;
  agentReportsShared: number;
}

export interface GameSummaryView {
  gameId: string;
  name: string;
  result: 'victory' | 'defeat' | 'in-progress';
  endReason: string | null;
  daysSurvived: number;
  totalDays: number;
  durationMinutes: number | null;
  finalResources: Resources;
  history: DayRecordView[];
  story: StoryEntryView[];
  players: PlayerSummary[];
}

export const FeedbackRequest = z
  .object({
    fun: z.number().int().min(1).max(5),
    difficulty: z.number().int().min(1).max(5),
    collaboration: z.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).optional(),
  })
  .strict();
export type FeedbackRequest = z.infer<typeof FeedbackRequest>;

export interface PrivateClueView {
  clueId: string;
  text: string;
  shared: boolean;
}

export interface PrivateView {
  role: RoleSummary & { description: string };
  clues: PrivateClueView[];
}

export interface GameStateResponse {
  crew: CrewView;
  me: PrivateView;
}
