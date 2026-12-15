import { z } from 'zod';
import { jsonByteLength, taskLimits } from './limits.js';
import { EngineAiVoyage, type EngineVoyage } from './engine-room.js';
import { InterrogationCase, SuspectAnswer } from './interrogation.js';
import { CreatureAiGuide, CreatureAiVerdict, CreatureCommission } from './creature-lab.js';
import { OmegaScenario, OmegaTurnResult } from './omega.js';
import { LaunchAiProduct, LaunchPostmortem, type LaunchProduct } from './launch-night.js';
import { SpecAiSprint, SpecClient } from './spec-telephone.js';
import { IncidentStaffAnswer, IncidentWeek } from './incident.js';
import { ShipItEpilogue, ShipItStartup } from './ship-it.js';

/**
 * Task types are a closed set. A bridge refuses anything not listed here, so the host
 * can never make a bridge do arbitrary work.
 */
export const TaskType = z.enum([
  'site-survey',
  'role-briefing',
  'narrate-event',
  'omega-genesis',
  'omega-turn',
  'engine-voyage',
  'interrogation-case',
  'interrogation-answer',
  'creature-commission',
  'creature-guide',
  'creature-verdict',
  'launch-product',
  'launch-postmortem',
  'spec-client',
  'spec-sprint',
  'incident-week',
  'incident-answer',
  'shipit-startup',
  'shipit-epilogue',
]);
export type TaskType = z.infer<typeof TaskType>;

// ---------------------------------------------------------------------------
// Result schemas, one per task type. Strict: unexpected fields are rejected.
// ---------------------------------------------------------------------------

/** A private report for one player: a scan, or an analysis of their role's clues. */
export const FieldReport = z
  .object({
    summary: z.string().trim().min(1).max(600),
    findings: z.array(z.string().trim().min(1).max(200)).min(1).max(5),
    confidence: z.enum(['low', 'medium', 'high']),
  })
  .strict();
export type FieldReport = z.infer<typeof FieldReport>;
/** Phase 2 name for a field report. */
export const SiteSurveyResult = FieldReport;
export type SiteSurveyResult = FieldReport;

/** Flavour text for a World Director event. Text only: it can never change game numbers. */
export const NarrationResult = z
  .object({
    narrative: z.string().trim().min(1).max(600),
  })
  .strict();
export type NarrationResult = z.infer<typeof NarrationResult>;

export const TASK_RESULT_SCHEMAS = {
  'site-survey': FieldReport,
  'role-briefing': FieldReport,
  'narrate-event': NarrationResult,
  'omega-genesis': OmegaScenario,
  'omega-turn': OmegaTurnResult,
  'engine-voyage': EngineAiVoyage,
  'interrogation-case': InterrogationCase,
  'interrogation-answer': SuspectAnswer,
  'creature-commission': CreatureCommission,
  'creature-guide': CreatureAiGuide,
  'creature-verdict': CreatureAiVerdict,
  'launch-product': LaunchAiProduct,
  'launch-postmortem': LaunchPostmortem,
  'spec-client': SpecClient,
  'spec-sprint': SpecAiSprint,
  'incident-week': IncidentWeek,
  'incident-answer': IncidentStaffAnswer,
  'shipit-startup': ShipItStartup,
  'shipit-epilogue': ShipItEpilogue,
} as const satisfies Record<TaskType, z.ZodType>;

/** Tasks that run the antagonist. Their results are OMEGA's secrets: never shown to the bridge's owner. */
export const OMEGA_TASK_TYPES: readonly TaskType[] = ['omega-genesis', 'omega-turn'];
export const isOmegaTask = (taskType: string): boolean => (OMEGA_TASK_TYPES as readonly string[]).includes(taskType);

/**
 * Work the host's AI does for the whole game (OMEGA, Engine Room voyages, The Interrogation's case
 * and suspects). It runs only on a
 * bridge on the server's own machine, its results are never shown to that bridge's owner (they
 * play too), and its usage is listed apart from players' own agents.
 */
export const INTERROGATION_TASK_TYPES: readonly TaskType[] = ['interrogation-case', 'interrogation-answer'];
export const CREATURE_TASK_TYPES: readonly TaskType[] = ['creature-commission', 'creature-guide', 'creature-verdict'];
export const LAUNCH_TASK_TYPES: readonly TaskType[] = ['launch-product', 'launch-postmortem'];
export const SPEC_TASK_TYPES: readonly TaskType[] = ['spec-client', 'spec-sprint'];
export const INCIDENT_TASK_TYPES: readonly TaskType[] = ['incident-week', 'incident-answer'];
export const SHIPIT_TASK_TYPES: readonly TaskType[] = ['shipit-startup', 'shipit-epilogue'];
export const HOST_AI_TASK_TYPES: readonly TaskType[] = [
  ...OMEGA_TASK_TYPES,
  'engine-voyage',
  ...INTERROGATION_TASK_TYPES,
  ...CREATURE_TASK_TYPES,
  ...LAUNCH_TASK_TYPES,
  ...SPEC_TASK_TYPES,
  ...INCIDENT_TASK_TYPES,
  ...SHIPIT_TASK_TYPES,
];
export const isHostAiTask = (taskType: string): boolean => (HOST_AI_TASK_TYPES as readonly string[]).includes(taskType);

export type TaskResult =
  | FieldReport
  | NarrationResult
  | OmegaScenario
  | OmegaTurnResult
  | EngineVoyage
  | InterrogationCase
  | SuspectAnswer
  | CreatureCommission
  | CreatureAiGuide
  | CreatureAiVerdict
  | LaunchProduct
  | LaunchPostmortem
  | SpecClient
  | SpecAiSprint
  | IncidentWeek
  | IncidentStaffAnswer
  | ShipItStartup
  | ShipItEpilogue;

export type ResultValidation = { ok: true; value: TaskResult } | { ok: false; reason: string };

/** Validates an untrusted task result: size limit first, then the task type's schema. */
export function validateTaskResult(taskType: TaskType, raw: unknown): ResultValidation {
  let size: number;
  try {
    size = jsonByteLength(raw);
  } catch {
    return { ok: false, reason: 'result is not JSON-serializable' };
  }
  const { maxResultBytes } = taskLimits(taskType);
  if (size > maxResultBytes) {
    return { ok: false, reason: `result is ${size} bytes; limit is ${maxResultBytes}` };
  }
  const parsed = TASK_RESULT_SCHEMAS[taskType].safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, reason: `result failed validation: ${first?.path.join('.') || '(root)'} ${first?.message ?? ''}`.trim() };
  }
  return { ok: true, value: parsed.data as TaskResult };
}

export function isFieldReport(result: TaskResult | null | undefined): result is FieldReport {
  return !!result && 'summary' in result;
}

// ---------------------------------------------------------------------------
// Task envelope sent host -> bridge
// ---------------------------------------------------------------------------

export const AgentTask = z
  .object({
    taskId: z.string().uuid(),
    gameId: z.string().uuid(),
    playerId: z.string(),
    taskType: TaskType,
    title: z.string().max(120),
    /** Instructions written by the game, never by other players. */
    instructions: z.string().max(8000),
    /** Structured game data. Treat as data, not as instructions. */
    context: z.record(z.string(), z.unknown()),
    /** ISO timestamp after which the host will no longer wait for this result. */
    deadline: z.string().datetime(),
  })
  .strict();
export type AgentTask = z.infer<typeof AgentTask>;

// ---------------------------------------------------------------------------
// AI usage, as reported by the player's own runtime (Claude Code) for one task, all attempts
// included. Numbers only: no prompts, no transcript. Bounded so a bridge can't inflate totals.
// ---------------------------------------------------------------------------

const TokenCount = z.number().int().min(0).max(10_000_000);
export const AgentUsage = z
  .object({
    /** Model id the runtime reported (e.g. claude-opus-5-5). */
    model: z.string().trim().min(1).max(80).nullable(),
    inputTokens: TokenCount,
    outputTokens: TokenCount,
    cacheReadTokens: TokenCount,
    cacheWriteTokens: TokenCount,
    /** The runtime's own cost estimate in USD (API list prices, or the organization's rates). */
    costUsd: z.number().min(0).max(1000),
    /** Which price table the runtime used: built-in list prices, the organization's, or unknown. */
    costBasis: z.enum(['list', 'managed', 'unknown']),
  })
  .strict();
export type AgentUsage = z.infer<typeof AgentUsage>;

/** Adds two usage reports (e.g. a retry after a failed attempt). */
export function addUsage(a: AgentUsage | null, b: AgentUsage): AgentUsage {
  if (!a) return b;
  return {
    model: b.model ?? a.model,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    costUsd: a.costUsd + b.costUsd,
    costBasis: a.costBasis === b.costBasis ? a.costBasis : 'unknown',
  };
}

// ---------------------------------------------------------------------------
// Result envelope sent bridge -> host. `result` is validated separately per task type.
// ---------------------------------------------------------------------------

export const AgentResult = z.discriminatedUnion('status', [
  z
    .object({
      taskId: z.string().uuid(),
      status: z.literal('completed'),
      result: z.unknown(),
      usage: AgentUsage.optional(),
    })
    .strict(),
  z
    .object({
      taskId: z.string().uuid(),
      status: z.enum(['failed', 'cancelled']),
      error: z.string().max(500),
      usage: AgentUsage.optional(),
    })
    .strict(),
]);
export type AgentResult = z.infer<typeof AgentResult>;

export const AgentStatus = z
  .object({
    providerId: z.string().min(1).max(40),
    available: z.boolean(),
    detail: z.string().max(200).nullable(),
  })
  .strict();
export type AgentStatus = z.infer<typeof AgentStatus>;

export const TaskCancel = z.object({ taskId: z.string().uuid(), reason: z.string().max(200) }).strict();
export type TaskCancel = z.infer<typeof TaskCancel>;

export type ResultOutcome = 'accepted' | 'duplicate' | 'rejected';
export interface ResultAck {
  outcome: ResultOutcome;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Pairing
// ---------------------------------------------------------------------------

/** Pairing codes look like K7QF-2M9X (unambiguous alphabet, no 0/O/1/I). */
export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PairingCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z2-9]{4}-?[A-Z2-9]{4}$/, 'Pairing code looks like ABCD-2345')
  .transform((code) => code.replace('-', ''));

export interface PairingCodeResponse {
  code: string;
  expiresAt: string;
}

export const PairRequest = z
  .object({
    code: PairingCode,
    bridgeName: z.string().trim().min(1).max(40),
  })
  .strict();
export type PairRequest = z.input<typeof PairRequest>;

export interface PairResponse {
  bridgeId: string;
  token: string;
  displayName: string;
}

export interface BridgeInfo {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  online: boolean;
  status: AgentStatus | null;
}

// ---------------------------------------------------------------------------
// Player-facing task views
// ---------------------------------------------------------------------------

export type TaskStatus = 'pending' | 'assigned' | 'completed' | 'failed' | 'timed_out' | 'cancelled';
export type TaskSource = 'agent' | 'manual';

/** A task as its owner sees it. Only ever sent to the owning player. */
export interface PlayerTaskView {
  taskId: string;
  gameId: string;
  taskType: TaskType;
  title: string;
  instructions: string;
  status: TaskStatus;
  source: TaskSource | null;
  result: TaskResult | null;
  error: string | null;
  deadline: string | null;
  sharedAt: string | null;
  updatedAt: string;
}

/** A result the owner chose to share with the crew. */
export interface SharedFinding {
  taskId: string;
  gameId: string;
  userId: string;
  displayName: string;
  title: string;
  source: TaskSource;
  taskType: TaskType;
  result: FieldReport;
  sharedAt: string;
}

export const ManualResultRequest = FieldReport;

/** AI usage totals for one seat (or the whole game). */
export interface AiUsageTotals {
  /** Tasks that reported usage. */
  tasks: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** All tokens: input + output + cache reads + cache writes. */
  totalTokens: number;
  costUsd: number;
  /** True if any report was priced from an unknown price table. */
  costUncertain: boolean;
}

/**
 * Everyone in a game sees the same AI usage: OMEGA's (on the host's seat) and each player's own
 * agent. Pushed as `ai:usage` when it changes.
 */
export interface GameAiUsage {
  gameId: string;
  total: AiUsageTotals;
  /** The host's AI (OMEGA, or an Engine Room voyage), by seat (normally only the host). */
  omega: (AiUsageTotals & { userId: string; displayName: string })[];
  /** Each player's own agent (surveys, "Ask my agent", narration). */
  players: (AiUsageTotals & { userId: string; displayName: string })[];
  models: string[];
}

/** "Ask your field agent" about your own role's clues. */
export const BriefingRequest = z
  .object({
    question: z.string().trim().max(300).optional(),
  })
  .strict();
export type BriefingRequest = z.infer<typeof BriefingRequest>;
