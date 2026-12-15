import { z } from 'zod';
import { ENGINE_POOL_MIN, type EngineChiefMood, type EngineControlView, type EnginePlayerStats } from './engine-room.js';

/**
 * Launch Night. A real-time cooperative shouting game set on a software team's launch night.
 *
 * Each player looks after one part of the system and has a panel of controls; each holds one
 * order at a time, usually for a control on someone else's panel. The host's engine owns
 * everything that matters (panels, orders, timers, uptime, progress). Content comes from packs:
 * the built-in code freeze (Act 1) and a product for acts 2-4 (built-in, or written by the host's
 * AI in L4). Controls use Engine Room Panic's five kinds, so the panel widgets are shared.
 */

// ---------------------------------------------------------------------------
// Rules. Numbers live here so the UI, the engine and the docs agree.
// ---------------------------------------------------------------------------

export const LAUNCH_RULES = {
  acts: 4,
  /** Uptime per crew member (at least two players' worth). */
  uptimePerPlayer: 25,
  /** Controls per panel, by act (capped for big crews so the names go round). */
  controlsPerAct: [5, 6, 6, 7],
  maxControlsTotal: 48,
  orderMsPerAct: [15_000, 13_000, 11_000, 9_000],
  /** Orders the crew must complete to clear an act, per online player, by act. */
  ordersPerPlayer: [6, 7, 8, 9],
  missPenalty: 8,
  strayPenalty: 1,
  nextOrderGapMs: 900,
  countdownMs: 3_000,
  /** Share of orders that name a control on someone else's panel (when there is someone else). */
  otherPanelShare: 0.8,
  minOnline: 2,

  /** Merge conflict: two controls on two panels, both right at once. Share of orders, by act. */
  mergeShare: [0, 0.15, 0.2, 0.25],
  mergeTimeFactor: 1.6,
  mergeProgress: 2,

  /** Pager storm: once, in this act, when the crew is this far through it. */
  stormAct: 4,
  stormAtShare: 0.4,
  stormMs: 10_000,
  /** Percent of the uptime an unhandled storm costs. */
  stormPenalty: 15,
  stormBonus: 2,

  /** Stand-up effects. */
  hotfixUptime: 20,
  pushbackMs: 2_000,

  /** CEO speak: the order names the control in corporate jargon. Share of orders, by act. */
  ceoShare: [0, 0, 0.25, 0.3],

  /** The plant: once Act 1 is this far through, an order flips the planted flag. */
  plantAtShare: 0.3,
  /** The incident: in this act, once the team is this far through it. */
  incidentAct: 3,
  incidentAtShare: 0.25,
  /** While the incident is open, uptime drains by this much this often. */
  incidentDrainEveryMs: 3_000,
  incidentDrain: 1,
  /** Hints: whose panel it's on, then the flag's name. */
  incidentHintMs: [30_000, 60_000],
  /** Progress for finding the cause. */
  incidentBonus: 3,
} as const;

/** Full uptime for a crew of this size. */
export function launchUptimeMax(crew: number): number {
  return LAUNCH_RULES.uptimePerPlayer * Math.max(2, crew);
}

/** A share of the uptime, in points (hotfix, pager storm, low-uptime alarm). */
export function launchUptimeShare(max: number, percent: number): number {
  return Math.round((max * percent) / 100);
}

/** Below this share of uptime the CTO panics. */
export const LAUNCH_LOW_UPTIME_PERCENT = 35;

/** Each player's part of the system, in join order. It names their panel; the rules are the same. */
export const LAUNCH_ROLES = ['Backend', 'Frontend', 'Database', 'DevOps', 'QA', 'Security', 'Support', 'Data'] as const;

/** The three stand-up options. The product names them; the effect is fixed. */
export const LAUNCH_STANDUPS = ['hotfix', 'pushback', 'intern'] as const;
export type LaunchStandupId = (typeof LAUNCH_STANDUPS)[number];
export const LAUNCH_STANDUP_EFFECT: Record<LaunchStandupId, string> = {
  hotfix: `+${LAUNCH_RULES.hotfixUptime}% uptime, right now`,
  pushback: `+${LAUNCH_RULES.pushbackMs / 1000} s on every order next act`,
  intern: 'The next order that runs out costs nothing',
};

/** What each control kind is called in this game (the kinds are Engine Room's). */
export const LAUNCH_KIND_NAMES = { button: 'button', switch: 'flag', dial: 'replicas', lever: 'slider', selector: 'selector' } as const;
export const LAUNCH_SLIDER_STOPS = ['LOW', 'MID', 'HIGH'] as const;

// ---------------------------------------------------------------------------
// Content (built-in JSON, or written by the host's AI). Strict, plain text only.
// ---------------------------------------------------------------------------

const MARKUP = /[<>{}]|https?:\/\/|www\./i;
const plain = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'Plain text only');

export const LaunchControlName = plain(3, 24);
/** A control and its "CEO speak": the same thing in corporate jargon (an order twist from Act 3). */
export const LaunchControl = z.object({ name: LaunchControlName, buzz: plain(6, 60) }).strict();
export const LaunchSelector = z.object({ name: LaunchControlName, buzz: plain(6, 60), stops: z.array(plain(2, 12)).length(3) }).strict();
export type LaunchControl = z.infer<typeof LaunchControl>;
export type LaunchSelector = z.infer<typeof LaunchSelector>;

const uniqueNames = (names: string[]) => new Set(names.map((n) => n.toLowerCase())).size === names.length;

const LaunchControls = z
  .object({
    button: z.array(LaunchControl).min(ENGINE_POOL_MIN.button).max(30),
    switch: z.array(LaunchControl).min(ENGINE_POOL_MIN.switch).max(30),
    dial: z.array(LaunchControl).min(ENGINE_POOL_MIN.dial).max(30),
    lever: z.array(LaunchControl).min(ENGINE_POOL_MIN.lever).max(30),
    selector: z.array(LaunchSelector).min(ENGINE_POOL_MIN.selector).max(30),
  })
  .strict()
  .refine((c) => uniqueNames(Object.values(c).flatMap((pool) => pool.map((x) => x.name))), 'Control names must be unique');
export type LaunchControls = z.infer<typeof LaunchControls>;

const lineList = z.array(plain(3, 140)).min(1).max(8);
const LaunchLines = z
  .object({
    actStart: lineList,
    lowUptime: lineList,
    cleared: lineList,
    won: plain(3, 200),
    lost: plain(3, 200),
  })
  .strict();

/** One stand-up: the situation, and this product's name for each fixed option. */
const StandupOption = z.object({ title: plain(3, 60), after: plain(3, 160) }).strict();
export const LaunchStandup = z
  .object({
    situation: plain(10, 240),
    options: z.object({ hotfix: StandupOption, pushback: StandupOption, intern: StandupOption }).strict(),
  })
  .strict();
export type LaunchStandup = z.infer<typeof LaunchStandup>;

/** Act 1: the platform's usual controls, the on-call lead, and the flags the game may plant. */
export const LaunchCodeFreeze = z
  .object({
    title: plain(3, 40),
    lead: z.object({ name: plain(2, 40), style: plain(3, 80) }).strict(),
    controls: LaunchControls,
    lines: LaunchLines,
    /** Flags (switches above) that can cause the Act 3 incident, each with its symptom. */
    plantable: z
      .array(z.object({ flag: LaunchControlName, title: plain(3, 60), symptom: plain(10, 200) }).strict())
      .min(4)
      .max(20),
  })
  .strict()
  .refine((p) => p.plantable.every((x) => p.controls.switch.some((c) => c.name === x.flag)), 'Every plantable flag must be a switch');
export type LaunchCodeFreeze = z.infer<typeof LaunchCodeFreeze>;

const productShape = <I extends z.ZodType>(incident: I) =>
  z
    .object({
      product: z.object({ name: plain(2, 40), company: plain(2, 40), pitch: plain(10, 240) }).strict(),
      cto: z.object({ name: plain(2, 40), style: plain(3, 80) }).strict(),
      /** Titles for acts 2-4. */
      actTitles: z.array(plain(3, 40)).length(3),
      controls: LaunchControls,
      /** The stand-ups before acts 2, 3 and 4. */
      standups: z.array(LaunchStandup).length(3),
      lines: LaunchLines,
      /** This product's version of the planted flag's incident (the AI writes one; built-in products use the flag's). */
      incident: incident,
    })
    .strict();

const LaunchIncidentText = z.object({ title: plain(3, 60), symptom: plain(10, 200) }).strict();
export const LaunchProduct = productShape(LaunchIncidentText.optional());
/** What the host's AI writes: a product with its own incident text. */
export const LaunchAiProduct = productShape(LaunchIncidentText);
export type LaunchProduct = z.infer<typeof LaunchProduct>;

/** The post-mortem: words only. The facts (result, incident, decisions, figures) come from the engine. */
export const LaunchPostmortem = z
  .object({
    title: plain(3, 80),
    summary: plain(20, 600),
    wentWell: z.array(plain(3, 160)).min(1).max(3),
    wentWrong: z.array(plain(3, 160)).min(1).max(3),
    rootCause: plain(10, 240),
    /** The CTO's last word on the night. */
    quote: plain(3, 200),
  })
  .strict();
export type LaunchPostmortem = z.infer<typeof LaunchPostmortem>;

// ---------------------------------------------------------------------------
// Player actions (client -> host). Every action carries an id so a retry is never applied twice.
// ---------------------------------------------------------------------------

export const LaunchAction = z.discriminatedUnion('type', [
  /** Set a control on your own panel (a button press is value 1). */
  z
    .object({
      type: z.literal('set'),
      actionId: z.string().uuid(),
      controlId: z.string().regex(/^c\d{1,3}$/),
      value: z.number().int().min(0).max(4),
    })
    .strict(),
  z.object({ type: z.literal('ready'), actionId: z.string().uuid() }).strict(),
  /** Between acts (after the first): vote at the stand-up. Voting also means you're ready. */
  z.object({ type: z.literal('vote'), actionId: z.string().uuid(), option: z.enum(LAUNCH_STANDUPS) }).strict(),
  z.object({ type: z.literal('pause'), actionId: z.string().uuid() }).strict(),
  z.object({ type: z.literal('resume'), actionId: z.string().uuid() }).strict(),
]);
export type LaunchAction = z.infer<typeof LaunchAction>;

// ---------------------------------------------------------------------------
// Views. LaunchView is safe for everyone; LaunchPrivateView only for its owner.
// ---------------------------------------------------------------------------

export type LaunchPhase = 'between' | 'countdown' | 'running' | 'victory' | 'defeat';
export type LaunchMood = EngineChiefMood;
export type LaunchContentSource = 'built-in' | 'library' | 'ai';
export type LaunchDesignStatus = 'waiting' | 'designing' | 'ai' | 'library';

export interface LaunchCrewView {
  userId: string;
  displayName: string;
  role: string;
  online: boolean;
  order: { remainingMs: number; totalMs: number } | null;
  stats: EnginePlayerStats;
}

export interface LaunchLogEntry {
  id: number;
  kind: 'done' | 'missed' | 'stray' | 'info';
  text: string;
}

export interface LaunchView {
  kind: 'launch-night';
  gameId: string;
  version: number;
  serverNow: number;
  phase: LaunchPhase;
  paused: { reason: 'player' | 'crew' | 'restart'; byName: string | null } | null;
  act: number;
  actsTotal: number;
  actTitle: string;
  /** Act 1 shows the code freeze; the product is revealed at the first stand-up. */
  product: { name: string; company: string; pitch: string; source: LaunchContentSource } | null;
  /** Who is talking: the on-call lead in Act 1, then the product's CTO. */
  speaker: { name: string; line: string; mood: LaunchMood };
  uptime: number;
  uptimeMax: number;
  progress: number;
  target: number;
  countdownMs: number | null;
  crew: LaunchCrewView[];
  ready: string[];
  log: LaunchLogEntry[];
  outcome: { result: 'victory' | 'defeat'; reason: string } | null;
  /** Between acts (after the first): the stand-up vote. */
  standup: { situation: string; options: { id: LaunchStandupId; title: string; effect: string; votes: string[] }[] } | null;
  /** The pager storm: fix your own panel before the time runs out. */
  storm: { text: string; remainingMs: number; totalMs: number; fixed: number; total: number } | null;
  /** Stand-up effects in force. */
  boosts: { pushbackMs: number; intern: boolean };
  /** Where acts 2-4 come from (see LaunchDesignStatus). */
  design: { status: LaunchDesignStatus; byName: string | null };
  /** The Act 3 incident, from the moment it starts (null before, and if it never happened). */
  incident: LaunchIncidentView | null;
  /** After the night: built in at once (template), replaced by the host's AI's version if it writes one. */
  postmortem: (LaunchPostmortem & { source: 'template' | 'ai'; byName: string | null; writing: boolean }) | null;
}

export interface LaunchIncidentView {
  /** active: uptime is draining; resolved: the team flipped the cause back. */
  status: 'active' | 'resolved';
  title: string;
  symptom: string;
  /** How long it has been open (or took), in ms. */
  openMs: number;
  /** The latest hint, if the team needed one. */
  hint: string | null;
  hints: number;
  /** Every flag flipped during the code freeze, in order: the suspects. */
  changeLog: { who: string; flag: string; value: 'ON' | 'OFF' }[];
  /** Once resolved: which flag it was and who flipped it back. */
  cause: { flag: string; by: string } | null;
}

export interface LaunchOrderView {
  id: number;
  /** merge: two controls on two panels, both right at once. ceo: the control named in corporate jargon. */
  kind: 'normal' | 'merge' | 'ceo';
  text: string;
  remainingMs: number;
  totalMs: number;
}

export interface LaunchPrivateView {
  role: string;
  panel: EngineControlView[];
  order: LaunchOrderView | null;
  /** During a pager storm: how many of your controls still need fixing. */
  stormLeft: number | null;
}

export interface LaunchStateResponse {
  view: LaunchView;
  me: LaunchPrivateView;
}

export interface LaunchActionResponse {
  outcome: 'applied' | 'duplicate';
  view: LaunchView;
  me: LaunchPrivateView;
}

/** Pushed to one player only (their own socket room). */
export interface LaunchMeUpdate {
  gameId: string;
  version: number;
  serverNow: number;
  me: LaunchPrivateView;
}
