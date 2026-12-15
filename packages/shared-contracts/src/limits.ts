/** Platform-wide limits shared by host, bridge and web client. */
export const GAME_LIMITS = {
  minPlayers: 4,
  maxPlayers: 8,
} as const;

export const AGENT_LIMITS = {
  /** Hard ceiling for one task execution on the bridge. */
  maxExecutionMs: 45_000,
  /** Serialized JSON size limit for a task result. */
  maxResultBytes: 8 * 1024,
  /** Extra attempts the bridge makes after a provider failure. */
  maxRetries: 1,
  /** Extra time the host waits past a deadline before marking a task timed out. */
  deadlineGraceMs: 5_000,
} as const;

export interface TaskLimits {
  maxExecutionMs: number;
  maxResultBytes: number;
}

/** Task types that need more room than AGENT_LIMITS: OMEGA writes whole scenarios. */
const TASK_TYPE_LIMITS: Record<string, TaskLimits> = {
  'omega-genesis': { maxExecutionMs: 180_000, maxResultBytes: 24 * 1024 },
  'omega-turn': { maxExecutionMs: 90_000, maxResultBytes: 12 * 1024 },
  'engine-voyage': { maxExecutionMs: 150_000, maxResultBytes: 16 * 1024 },
  /** A whole case: four suspects with their lines, 12-16 cards. */
  'interrogation-case': { maxExecutionMs: 180_000, maxResultBytes: 24 * 1024 },
  /** One suspect's reply: the team is waiting, so it must be quick. */
  'interrogation-answer': { maxExecutionMs: 45_000, maxResultBytes: 4 * 1024 },
  /** Creature Lab: about 30 words, a few twists and a job; the team waits during the briefing. */
  'creature-commission': { maxExecutionMs: 85_000, maxResultBytes: 12 * 1024 },
  /** Flavour text while the team looks at the result. */
  'creature-guide': { maxExecutionMs: 45_000, maxResultBytes: 4 * 1024 },
  'creature-verdict': { maxExecutionMs: 45_000, maxResultBytes: 4 * 1024 },
  /** Launch Night: a whole product (about 50 controls with their jargon, stand-ups, lines), written during Act 1. */
  'launch-product': { maxExecutionMs: 150_000, maxResultBytes: 24 * 1024 },
  /** The post-mortem, while the team looks at the end screen. */
  'launch-postmortem': { maxExecutionMs: 45_000, maxResultBytes: 6 * 1024 },
  /** Spec Telephone: the whole client (a screen per player and the voice); the team waits at most 90 s. */
  'spec-client': { maxExecutionMs: 85_000, maxResultBytes: 24 * 1024 },
  /** The next sprint's notes and email, written during the demo. */
  'spec-sprint': { maxExecutionMs: 60_000, maxResultBytes: 12 * 1024 },
  /** 3 AM Incident: the whole week (three nights of clues, logs and staff stories); the crew waits at most 3 minutes. */
  'incident-week': { maxExecutionMs: 170_000, maxResultBytes: 40 * 1024 },
  /** One member of staff answering a page: the crew is waiting and the counter is climbing. */
  'incident-answer': { maxExecutionMs: 40_000, maxResultBytes: 4 * 1024 },
  /** Ship It: the whole startup (about 30 cards with their consequences, events, investors); the crew waits at most 3 minutes. */
  'shipit-startup': { maxExecutionMs: 170_000, maxResultBytes: 32 * 1024 },
  /** The Demo Day story, while the team looks at the stage. */
  'shipit-epilogue': { maxExecutionMs: 45_000, maxResultBytes: 6 * 1024 },
};

/** Time and size limits for one task type. */
export function taskLimits(taskType: string): TaskLimits {
  return TASK_TYPE_LIMITS[taskType] ?? { maxExecutionMs: AGENT_LIMITS.maxExecutionMs, maxResultBytes: AGENT_LIMITS.maxResultBytes };
}

export const PAIRING = {
  codeTtlMs: 120_000,
} as const;

/** Byte length of a value once serialized as JSON (UTF-8). */
export function jsonByteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}
