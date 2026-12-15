import { z } from 'zod';
import { SuspectLook } from './interrogation.js';

/**
 * 3 AM Incident: the on-call crew's week. Three nights, each with its own outage (a system, the
 * fix, the change that caused it) and the clues split between the players' roles; one member of
 * staff is behind all three. The week is content (built-in JSON or the host's AI); every outcome
 * is the server's. See docs/incident-plan.md.
 */

export const INCIDENT_RULES = {
  nights: 3,
  /** The page: everyone reads the symptom (or this long). */
  pageMs: 45_000,
  /** The CTO's cap: after this long she fixes it herself and the night is lost. */
  nightMs: 600_000,
  /** The debrief between nights (or until everyone is ready). */
  debriefMs: 60_000,
  postmortemMs: 300_000,
  /** Users affected per second when the night starts, and how much that grows each minute. */
  baseRate: 30,
  growthPerMin: 30,
  /** A wrong fix: this many more users at once ("that made it worse"). */
  wrongFixUsers: 6_000,
  /** One more wrong fix than this and the CTO takes over. */
  maxWrongFixes: 2,
  /** Naming the change that caused it: the night counts this share of its users. */
  rightChangeShare: 0.8,
  /** A night the CTO had to fix: the 10-minute count plus this. */
  ctoExtraUsers: 20_000,
  /** Questions to the staff per player per night, pooled for the crew. */
  questionsPerPlayer: 2,
  /** A fix or a finding goes through when at least this share of the crew agrees (rounded up). */
  agreeShare: 0.5,
  /** The week's SLA: users affected across the three nights. */
  slaBudget: 110_000,
  systems: 6,
  staff: 5,
  minChanges: 5,
  maxChanges: 7,
  minClues: 8,
  maxClues: 16,
  /** Per role per night, so nobody drowns in reading. */
  maxCluesPerRole: 4,
  /** Waiting for the host's AI to write the week; then a built-in one comes in. */
  weekWaitMs: 180_000,
  /** A retry of the week is only worth it with at least this much of the wait left. */
  minRetryMs: 60_000,
} as const;

/** Users affected after a night has run this long (before wrong fixes). Shared with the browser's live counter. */
export function usersAffected(elapsedMs: number): number {
  const t = Math.max(0, Math.min(elapsedMs, INCIDENT_RULES.nightMs)) / 1000;
  return Math.round(INCIDENT_RULES.baseRate * t + (INCIDENT_RULES.growthPerMin * t * t) / 120);
}

export const INCIDENT_ROLES = ['backend', 'sre', 'support', 'release', 'security', 'data'] as const;
export const IncidentRole = z.enum(INCIDENT_ROLES);
export type IncidentRole = z.infer<typeof IncidentRole>;
export const INCIDENT_ROLE_TEXT: Record<IncidentRole, { name: string; dashboard: string }> = {
  backend: { name: 'Backend', dashboard: 'Logs' },
  sre: { name: 'SRE', dashboard: 'Graphs' },
  support: { name: 'Support', dashboard: 'Tickets' },
  release: { name: 'Release', dashboard: 'Deploys' },
  security: { name: 'Security', dashboard: 'Badges and access' },
  data: { name: 'Data', dashboard: 'Database' },
};

export const INCIDENT_ACTIONS = ['rollback', 'restart', 'scale-up', 'failover', 'flush-cache', 'flag-off'] as const;
export const IncidentFixAction = z.enum(INCIDENT_ACTIONS);
export type IncidentFixAction = z.infer<typeof IncidentFixAction>;
export const INCIDENT_ACTION_TEXT: Record<IncidentFixAction, string> = {
  rollback: 'Roll back',
  restart: 'Restart',
  'scale-up': 'Scale up',
  failover: 'Fail over',
  'flush-cache': 'Flush the cache',
  'flag-off': 'Turn off the feature flag',
};

export const INCIDENT_MOTIVES = ['side-project', 'optimisation', 'cover-up', 'bet', 'testing-in-prod', 'favour'] as const;
export const IncidentMotive = z.enum(INCIDENT_MOTIVES);
export type IncidentMotive = z.infer<typeof IncidentMotive>;
export const INCIDENT_MOTIVE_TEXT: Record<IncidentMotive, string> = {
  'side-project': 'A secret side project',
  optimisation: 'A well-meant "optimisation"',
  'cover-up': 'Covering up an earlier mistake',
  bet: 'A bet with a colleague',
  'testing-in-prod': 'Testing in production',
  favour: 'A favour for a friend',
};

// ---------------------------------------------------------------------------
// The week (built-in JSON, or written by the host's AI)
// ---------------------------------------------------------------------------

const MARKUP = /[<>{}]|https?:\/\/|www\./i;
const plain = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'Plain text only');

const StaffIdx = z.number().int().min(0).max(INCIDENT_RULES.staff - 1);
const SystemIdx = z.number().int().min(0).max(INCIDENT_RULES.systems - 1);
/** Night-scoped ids: "n2c5" is night 2's clue 5, "n2d3" its change 3. */
export const IncidentClueId = z.string().regex(/^n[1-3]c\d{1,2}$/);
export const IncidentChangeId = z.string().regex(/^n[1-3]d\d{1,2}$/);

export const IncidentSystem = z.object({ name: plain(2, 30), what: plain(5, 100) }).strict();

export const IncidentStaff = z
  .object({
    name: plain(2, 40),
    job: plain(2, 60),
    look: SuspectLook,
    /** How they talk (at 3 AM). */
    personality: plain(3, 120),
    /** What they say when they know nothing about what you showed them (no-AI mode). */
    shrugs: z.array(plain(5, 200)).min(2).max(4),
  })
  .strict();

export const IncidentChange = z
  .object({
    id: IncidentChangeId,
    /** When it went out, "02:41". */
    time: z.string().regex(/^0[0-3]:[0-5]\d$/),
    /** Who shipped it; null = the deploy bot. */
    author: StaffIdx.nullable(),
    what: plain(5, 140),
  })
  .strict();

export const IncidentClue = z
  .object({
    id: IncidentClueId,
    role: IncidentRole,
    text: plain(5, 200),
    /** Hidden: what the clue points at. Only the checks use it; players never see it. */
    points: z.object({ system: SystemIdx.optional(), change: IncidentChangeId.optional(), staff: StaffIdx.optional() }).strict(),
  })
  .strict();

/** What one member of staff says about one night. */
export const IncidentStaffNight = z
  .object({
    staff: StaffIdx,
    /** Their answer to "what happened tonight?" (the culprit's may leave things out). */
    story: plain(5, 300),
    /** Shown one of these clues, they admit this. */
    admissions: z.array(z.object({ clue: IncidentClueId, text: plain(5, 300) }).strict()).max(3),
  })
  .strict();

export const IncidentNight = z
  .object({
    title: plain(3, 60),
    /** What users see (public at the page). */
    symptom: plain(10, 240),
    changes: z.array(IncidentChange).min(INCIDENT_RULES.minChanges).max(INCIDENT_RULES.maxChanges),
    cause: z
      .object({
        system: SystemIdx,
        action: IncidentFixAction,
        change: IncidentChangeId,
        /** The debrief: what really happened. */
        explanation: plain(10, 400),
      })
      .strict(),
    clues: z.array(IncidentClue).min(INCIDENT_RULES.minClues).max(INCIDENT_RULES.maxClues),
    staff: z.array(IncidentStaffNight).length(INCIDENT_RULES.staff),
    /** Pinned to the week board at the debrief: a thread towards the culprit (or a red herring). */
    oddDetail: z.object({ text: plain(10, 240), staff: StaffIdx }).strict(),
  })
  .strict();

export const IncidentWeek = z
  .object({
    company: plain(2, 60),
    product: plain(2, 40),
    pitch: plain(10, 240),
    cto: z.object({ name: plain(2, 40), style: plain(3, 80) }).strict(),
    systems: z.array(IncidentSystem).length(INCIDENT_RULES.systems),
    staff: z.array(IncidentStaff).length(INCIDENT_RULES.staff),
    nights: z.array(IncidentNight).length(INCIDENT_RULES.nights),
    culprit: z.object({ staff: StaffIdx, motive: IncidentMotive, confession: plain(20, 600) }).strict(),
  })
  .strict();
export type IncidentWeek = z.infer<typeof IncidentWeek>;
export type IncidentNight = z.infer<typeof IncidentNight>;
export type IncidentClue = z.infer<typeof IncidentClue>;
export type IncidentChange = z.infer<typeof IncidentChange>;

/**
 * The host's AI answering a typed page as one member of staff (task 'incident-answer'). The reply
 * is only words: whether it counts as an admission is the server's call (only when the clue shown
 * is one that catches them out tonight).
 */
export const IncidentStaffAnswer = z
  .object({
    answer: plain(1, 400),
  })
  .strict();
export type IncidentStaffAnswer = z.infer<typeof IncidentStaffAnswer>;

/** Rules beyond the shape: every night fair and solvable, the culprit provable. Empty = fine. */
export function weekProblems(w: IncidentWeek): string[] {
  const problems: string[] = [];
  const unique = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase())).size === xs.length;
  if (!unique(w.systems.map((s) => s.name))) problems.push('system names must be unique');
  if (!unique(w.staff.map((s) => s.name))) problems.push('staff names must be unique');
  const culprit = w.culprit.staff;
  let culpritClues = 0;
  w.nights.forEach((n, i) => {
    const at = `night ${i + 1}`;
    const prefix = `n${i + 1}`;
    const changeIds = n.changes.map((c) => c.id);
    const clueIds = n.clues.map((c) => c.id);
    if (!changeIds.every((id) => id.startsWith(`${prefix}d`)) || new Set(changeIds).size !== changeIds.length) problems.push(`${at}: change ids must be unique and start with ${prefix}d`);
    if (!clueIds.every((id) => id.startsWith(`${prefix}c`)) || new Set(clueIds).size !== clueIds.length) problems.push(`${at}: clue ids must be unique and start with ${prefix}c`);
    const cause = n.changes.find((c) => c.id === n.cause.change);
    if (!cause) problems.push(`${at}: the cause's change is not in the change log`);
    else if (cause.author === culprit) problems.push(`${at}: the culprit must not openly author the change that caused it`);
    for (const c of n.clues) {
      if (c.points.change !== undefined && !changeIds.includes(c.points.change)) problems.push(`${at}: clue ${c.id} points at a change from another night`);
      if (c.points.staff === culprit) culpritClues++;
    }
    for (const role of ['backend', 'sre', 'support', 'release', 'security', 'data'] as const) {
      const n2 = n.clues.filter((c) => c.role === role).length;
      if (n2 === 0) problems.push(`${at}: every role needs a clue (${role} has none)`);
      if (n2 > INCIDENT_RULES.maxCluesPerRole) problems.push(`${at}: at most ${INCIDENT_RULES.maxCluesPerRole} clues per role (${role} has ${n2})`);
    }
    const toSystem = n.clues.filter((c) => c.points.system === n.cause.system);
    const toChange = n.clues.filter((c) => c.points.change === n.cause.change);
    if (!toSystem.length) problems.push(`${at}: no clue points at the broken system`);
    if (!toChange.length) problems.push(`${at}: no clue points at the change that caused it`);
    const roles = new Set([...toSystem, ...toChange].map((c) => c.role));
    if (roles.size < 3) problems.push(`${at}: the cause must need clues from at least 3 roles (has ${roles.size})`);
    const staffSeen = n.staff.map((s) => s.staff).sort();
    if (staffSeen.join() !== '0,1,2,3,4') problems.push(`${at}: needs one entry per member of staff`);
    for (const s of n.staff) for (const a of s.admissions) if (!clueIds.includes(a.clue)) problems.push(`${at}: an admission points at a clue from another night`);
  });
  const odd = w.nights.filter((n) => n.oddDetail.staff === culprit).length;
  if (odd < 2) problems.push('at least two odd details must point at the culprit');
  if (culpritClues < 2) problems.push('at least two clues across the week must point at the culprit');
  return problems;
}

// ---------------------------------------------------------------------------
// Player actions. Each carries an id so a retry is never applied twice, and the night, so a stale
// click is refused.
// ---------------------------------------------------------------------------

const Night = z.number().int().min(1).max(INCIDENT_RULES.nights);
const ProposalId = z.string().regex(/^[pf]\d{1,3}$/);
/** Evidence for the post-mortem: a shared clue or a night's odd detail ("o1".."o3"). */
export const IncidentEvidenceId = z.union([IncidentClueId, z.string().regex(/^o[1-3]$/)]);

export const IncidentAction = z.discriminatedUnion('type', [
  /** The page and the debrief: I've read it. */
  z.object({ type: z.literal('ready'), actionId: z.string().uuid(), night: Night }).strict(),
  /** Put one of your clues on the war-room board. */
  z.object({ type: z.literal('share'), actionId: z.string().uuid(), night: Night, clue: IncidentClueId }).strict(),
  /**
   * Page a member of staff: what happened tonight, or about a clue you can see. With the host's AI
   * the player may type the question too (the clue, if any, is shown with it).
   */
  z
    .object({
      type: z.literal('ask'),
      actionId: z.string().uuid(),
      night: Night,
      staff: StaffIdx,
      topic: z.enum(['tonight', 'clue']),
      clue: IncidentClueId.optional(),
      question: plain(2, 200).optional(),
    })
    .strict(),
  /** The game's creator stops waiting for the host's AI: a built-in week now. */
  z.object({ type: z.literal('skip'), actionId: z.string().uuid(), night: Night }).strict(),
  /** Propose a fix: the system, the action and (optionally) the change that caused it. */
  z
    .object({
      type: z.literal('propose'),
      actionId: z.string().uuid(),
      night: Night,
      system: SystemIdx,
      action: IncidentFixAction,
      change: IncidentChangeId.nullable(),
    })
    .strict(),
  /** The post-mortem finding: who, why, and two pieces of evidence. */
  z
    .object({
      type: z.literal('find'),
      actionId: z.string().uuid(),
      night: Night,
      culprit: StaffIdx,
      motive: IncidentMotive,
      evidence: z.array(IncidentEvidenceId).length(2),
    })
    .strict(),
  /** Back a fix or a finding (your backing moves to it). */
  z.object({ type: z.literal('agree'), actionId: z.string().uuid(), night: Night, proposal: ProposalId }).strict(),
]);
export type IncidentAction = z.infer<typeof IncidentAction>;

// ---------------------------------------------------------------------------
// Views. IncidentView is safe for everyone; the private view holds your roles and clues.
// ---------------------------------------------------------------------------

/** 'week': waiting for the week (the host's AI writing it). */
export type IncidentPhase = 'week' | 'page' | 'night' | 'debrief' | 'postmortem' | 'done';

export interface IncidentBoardClue {
  id: string;
  night: number;
  role: IncidentRole;
  text: string;
  byName: string;
}

export interface IncidentExchange {
  night: number;
  staff: number;
  askedBy: string;
  topic: 'tonight' | 'clue';
  /** What the player typed (with the host's AI), else null. */
  question: string | null;
  /** The clue shown, if any. */
  clueText: string | null;
  answer: string;
  /** They admitted something because of the clue. */
  admitted: boolean;
}

export interface IncidentFixView {
  id: string;
  byName: string;
  system: number;
  action: IncidentFixAction;
  change: string | null;
  agrees: string[];
}

export interface IncidentFindingView {
  id: string;
  byName: string;
  culprit: number;
  motive: IncidentMotive;
  evidence: string[];
  agrees: string[];
}

export interface IncidentNightResult {
  night: number;
  title: string;
  result: 'fixed' | 'cto';
  affected: number;
  minutes: number;
  wrongFixes: number;
  rightChange: boolean;
  cause: { system: number; action: IncidentFixAction; change: string; changeText: string; explanation: string };
  oddDetail: string;
}

export interface IncidentView {
  kind: 'incident';
  gameId: string;
  version: number;
  serverNow: number;
  phase: IncidentPhase;
  night: number;
  nights: number;
  deadline: number | null;
  week: {
    company: string;
    product: string;
    pitch: string;
    cto: { name: string; style: string };
    systems: { name: string; what: string }[];
    staff: { name: string; job: string; look: SuspectLook; personality: string }[];
  } | null;
  source: 'ai' | 'library' | null;
  aiSeat: string | null;
  writing: boolean;
  /** The host's AI answers typed questions (else topics only). */
  aiAnswers: boolean;
  /** A typed page waiting for its answer. */
  pending: { staff: number; askedBy: string } | null;
  players: { userId: string; displayName: string; roles: IncidentRole[] }[];
  /** Tonight (page, night, debrief). */
  current: {
    title: string;
    symptom: string;
    changes: { id: string; time: string; author: string; what: string }[];
    /** When the counter started (null during the page). */
    startedAt: number | null;
    /** Users added by wrong fixes. */
    penalty: number;
    wrongFixes: number;
    /** Users affected as of serverNow (the browser counts on from startedAt). */
    affected: number;
    resolved: boolean;
    proposals: IncidentFixView[];
    board: IncidentBoardClue[];
    questionsLeft: number;
  } | null;
  /** Every question asked this week. */
  transcript: IncidentExchange[];
  ready: string[];
  nightsDone: IncidentNightResult[];
  /** The post-mortem's evidence: shared clues from every night and the odd details. */
  weekBoard: { id: string; night: number; kind: 'clue' | 'odd'; text: string }[];
  findings: IncidentFindingView[];
  outcome: {
    result: 'victory' | 'defeat';
    stars: number;
    affected: number;
    budget: number;
    slaHeld: boolean;
    culpritRight: boolean;
    motiveRight: boolean;
    evidenceRight: boolean;
    culprit: string;
    motive: IncidentMotive;
    confession: string;
  } | null;
  hostId: string | null;
}

export interface IncidentPrivateView {
  roles: IncidentRole[];
  /** Tonight's clues for your roles. */
  clues: { id: string; role: IncidentRole; text: string; shared: boolean }[];
  /** The fix or finding you back. */
  agree: string | null;
}

export interface IncidentMeUpdate {
  gameId: string;
  version: number;
  me: IncidentPrivateView;
}

export interface IncidentStateResponse {
  view: IncidentView;
  me: IncidentPrivateView;
}

export interface IncidentActionResponse {
  outcome: 'applied' | 'duplicate';
  view: IncidentView;
  me: IncidentPrivateView;
}

/** Stars: the right culprit, then the motive with evidence that points at them, then the SLA. */
export function incidentStars(culpritRight: boolean, motiveAndEvidence: boolean, slaHeld: boolean): number {
  return culpritRight ? 1 + Number(motiveAndEvidence) + Number(slaHeld) : 0;
}
