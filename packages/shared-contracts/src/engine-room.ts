import { z } from 'zod';

/**
 * Engine Room Panic. A real-time cooperative shouting game.
 *
 * Each player has a panel of controls and one order at a time. Orders usually name a control on
 * someone else's panel, so the team has to talk. The host's engine owns everything that matters:
 * panels, orders, timers, hull and progress. Content (control names, the ship, the captain's
 * lines) comes from a voyage: built-in, or written by the host's AI (strict schema below).
 */

// ---------------------------------------------------------------------------
// Rules. Numbers live here so the UI, the engine and the docs agree.
// ---------------------------------------------------------------------------

export const ENGINE_RULES = {
  shifts: 4,
  /** Hull for a crew of four. The hull scales with the crew (hullPerPlayer), see engineHullMax. */
  hullMax: 100,
  /** Hull per crew member: more crew means more orders, so more misses, so a bigger hull. */
  hullPerPlayer: 25,
  /** Controls per panel, by shift (capped for big crews so the names go round). */
  controlsPerShift: [5, 6, 6, 7],
  /** Most controls a whole crew can have at once (the voyage pools are sized for it). */
  maxControlsTotal: 48,
  /** How long an order lasts, by shift. */
  orderMsPerShift: [15_000, 13_000, 11_000, 9_000],
  /** Orders the crew must complete to clear a shift, per online player, by shift. */
  ordersPerPlayer: [6, 7, 8, 9],
  missPenalty: 8,
  strayPenalty: 1,
  /** Pause before a player gets their next order. */
  nextOrderGapMs: 900,
  countdownMs: 3_000,
  /** Share of orders that name a control on someone else's panel (when there is someone else). */
  otherPanelShare: 0.8,
  /** Players online needed to keep a shift running. */
  minOnline: 2,

  // Twists (E3)
  /** Share of orders that are two-handers (two controls on two panels, both right at once), by shift. */
  twoHanderShare: [0, 0.15, 0.2, 0.25],
  /** A two-hander gets this much more time, and counts this much towards the shift. */
  twoHanderTimeFactor: 1.6,
  twoHanderProgress: 2,
  /** Share of orders that arrive with static (vowels missing from the control's name), by shift. */
  staticShare: [0, 0, 0.25, 0.3],
  /** The emergency: once, in this shift, when the crew is this far through it. */
  emergencyShift: 4,
  emergencyAtShare: 0.4,
  emergencyMs: 10_000,
  /** Percent of the hull an unfixed emergency costs. */
  emergencyPenalty: 15,
  /** Progress for handling the emergency in time. */
  emergencyBonus: 2,
  /** Workshop repairs between shifts. */
  /** Percent of the hull the patch repair gives back. */
  repairPatchHull: 20,
  repairSlowerClocksMs: 2_000,
} as const;

/** The hull for a crew of this size (25 per player, at least two players' worth). */
export function engineHullMax(crew: number): number {
  return ENGINE_RULES.hullPerPlayer * Math.max(2, crew);
}

/** A share of the hull, in hull points (for the patch, the emergency and the low-hull alarm). */
export function engineHullShare(hullMax: number, percent: number): number {
  return Math.round((hullMax * percent) / 100);
}

/** Below this share the alarm sounds and the captain panics. */
export const ENGINE_LOW_HULL_PERCENT = 35;

/** Repairs the crew can vote for between shifts. */
export const ENGINE_REPAIRS = ['patch', 'clocks', 'spare'] as const;
export type EngineRepair = (typeof ENGINE_REPAIRS)[number];
export const ENGINE_REPAIR_TEXT: Record<EngineRepair, { title: string; detail: string }> = {
  patch: { title: 'Patch the hull', detail: `+${ENGINE_RULES.repairPatchHull}% hull, right now` },
  clocks: { title: 'Slower clocks', detail: `+${ENGINE_RULES.repairSlowerClocksMs / 1000} s on every order next shift` },
  spare: { title: 'A spare hand', detail: 'The next order that runs out costs nothing' },
};

export const ENGINE_CONTROL_KINDS = ['button', 'switch', 'dial', 'lever', 'selector'] as const;
export type EngineControlKind = (typeof ENGINE_CONTROL_KINDS)[number];

/** Highest value per kind (values run from 0). A button has no lasting value: pressing it is the action. */
export const ENGINE_CONTROL_MAX: Record<EngineControlKind, number> = {
  button: 1,
  switch: 1,
  dial: 4,
  lever: 2,
  selector: 2,
};

export const LEVER_POSITIONS = ['UP', 'MIDDLE', 'DOWN'] as const;

// ---------------------------------------------------------------------------
// Voyage content (built-in JSON, or written by the host's AI). Strict, plain text only.
// ---------------------------------------------------------------------------

const MARKUP = /[<>{}]|https?:\/\/|www\./i;
const plain = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'Plain text only');

export const EngineControlName = plain(3, 24);
export const EngineSelector = z
  .object({
    name: EngineControlName,
    /** Three stops, shown in order (e.g. MILD, WARM, VOLCANIC). */
    stops: z.array(plain(2, 12)).length(3),
  })
  .strict();
export type EngineSelector = z.infer<typeof EngineSelector>;

/** Pool minimums: enough names for the biggest crew at the most controls (maxControlsTotal). */
export const ENGINE_POOL_MIN = { button: 10, switch: 10, dial: 10, lever: 9, selector: 9 } as const;

const uniqueNames = (names: string[]) => new Set(names.map((n) => n.toLowerCase())).size === names.length;

/** A voyage's fields; `titles` is how many shift titles it carries. */
const voyageShape = (titles: z.ZodArray<z.ZodType<string>>) =>
  z
    .object({
      ship: plain(3, 40),
      /** One or two sentences: where the ship is and why it is in trouble. */
      setting: plain(10, 300),
      captain: z.object({ name: plain(2, 40), style: plain(3, 80) }).strict(),
      /** Titles for the shifts this voyage covers (the shakedown covers one, a full voyage three). */
      shiftTitles: titles,
      controls: z
        .object({
          button: z.array(EngineControlName).min(ENGINE_POOL_MIN.button).max(30),
          switch: z.array(EngineControlName).min(ENGINE_POOL_MIN.switch).max(30),
          dial: z.array(EngineControlName).min(ENGINE_POOL_MIN.dial).max(30),
          lever: z.array(EngineControlName).min(ENGINE_POOL_MIN.lever).max(30),
          selector: z.array(EngineSelector).min(ENGINE_POOL_MIN.selector).max(30),
        })
        .strict(),
      /** The captain's lines, in their voice. */
      lines: z
        .object({
          shiftStart: z.array(plain(3, 140)).min(1).max(8),
          lowHull: z.array(plain(3, 140)).min(1).max(8),
          cleared: z.array(plain(3, 140)).min(1).max(8),
          won: plain(3, 200),
          lost: plain(3, 200),
        })
        .strict(),
    })
    .strict()
    .refine((v) => {
      const all = [
        ...v.controls.button,
        ...v.controls.switch,
        ...v.controls.dial,
        ...v.controls.lever,
        ...v.controls.selector.map((x) => x.name),
      ];
      return uniqueNames(all);
    }, 'Control names must be unique');

export const EngineVoyage = voyageShape(z.array(plain(3, 40)).min(1).max(4));
/** What the host's AI writes: a full voyage for shifts 2–4 (exactly three shift titles). */
export const EngineAiVoyage = voyageShape(z.array(plain(3, 40)).length(3));
export type EngineVoyage = z.infer<typeof EngineVoyage>;

// ---------------------------------------------------------------------------
// Player actions (client -> host). Every action carries an id so a retry is never applied twice.
// ---------------------------------------------------------------------------

export const EngineAction = z.discriminatedUnion('type', [
  /** Set a control on your own panel (a button press is value 1). */
  z
    .object({
      type: z.literal('set'),
      actionId: z.string().uuid(),
      controlId: z.string().regex(/^c\d{1,3}$/),
      value: z.number().int().min(0).max(4),
    })
    .strict(),
  /** Between shifts: ready for the next one. */
  z.object({ type: z.literal('ready'), actionId: z.string().uuid() }).strict(),
  /** Between shifts (after the first): vote for a repair. Voting also means you're ready. */
  z.object({ type: z.literal('vote'), actionId: z.string().uuid(), repair: z.enum(ENGINE_REPAIRS) }).strict(),
  z.object({ type: z.literal('pause'), actionId: z.string().uuid() }).strict(),
  z.object({ type: z.literal('resume'), actionId: z.string().uuid() }).strict(),
]);
export type EngineAction = z.infer<typeof EngineAction>;

// ---------------------------------------------------------------------------
// Views. EngineView is safe for everyone; EnginePrivateView only for its owner.
// Times are durations plus the server's clock, so laptop clocks don't matter.
// ---------------------------------------------------------------------------

export type EnginePhase = 'between' | 'countdown' | 'running' | 'victory' | 'defeat';
export type EngineChiefMood = 'calm' | 'shouting' | 'panic' | 'cheer' | 'gloom';

export interface EngineCrewView {
  userId: string;
  displayName: string;
  online: boolean;
  /** Whether they hold an order right now, and how long it has left. */
  order: { remainingMs: number; totalMs: number } | null;
  stats: EnginePlayerStats;
}

export interface EnginePlayerStats {
  /** Orders this player completed on their panel. */
  done: number;
  /** Orders this player was given that the crew completed. */
  relayed: number;
  /** Orders this player was given that ran out. */
  missed: number;
  /** Changes that matched no order. */
  strays: number;
}

export interface EngineLogEntry {
  id: number;
  kind: 'done' | 'missed' | 'stray' | 'info';
  text: string;
}

export interface EngineView {
  kind: 'engine-room';
  gameId: string;
  version: number;
  /** The server's clock when this view was made (ms since epoch). */
  serverNow: number;
  phase: EnginePhase;
  paused: { reason: 'player' | 'crew' | 'restart'; byName: string | null } | null;
  shift: number;
  shiftsTotal: number;
  shiftTitle: string;
  ship: { name: string; setting: string; captain: string; source: 'built-in' | 'library' | 'ai' };
  hull: number;
  hullMax: number;
  progress: number;
  target: number;
  countdownMs: number | null;
  crew: EngineCrewView[];
  /** Between shifts: who is ready. */
  ready: string[];
  chief: { line: string; mood: EngineChiefMood };
  log: EngineLogEntry[];
  outcome: { result: 'victory' | 'defeat'; reason: string } | null;
  /** Between shifts (after the first): the repair vote. */
  workshop: { options: { id: EngineRepair; title: string; detail: string; votes: string[] }[] } | null;
  /** Everyone's alarm: fix your own panel before the time runs out. */
  emergency: { text: string; remainingMs: number; totalMs: number; fixed: number; total: number } | null;
  /** Repairs in force: extra order time this shift, and the spare hand. */
  boosts: { slowerClocksMs: number; spareHand: boolean };
  /**
   * Where shifts 2–4 come from. waiting: no AI seat yet. designing: the host's AI is writing it.
   * ai: it did (byName's seat). library: a built-in voyage (no AI, or it was too slow or invalid).
   */
  design: { status: EngineDesignStatus; byName: string | null };
}

export type EngineDesignStatus = 'waiting' | 'designing' | 'ai' | 'library';

export interface EngineControlView {
  id: string;
  name: string;
  kind: EngineControlKind;
  value: number;
  /** Labels for each value (switch OFF/ON, lever UP/MIDDLE/DOWN, selector stops, dial 0-4). */
  labels: string[];
}

export interface EngineOrderView {
  id: number;
  /** two-hander: two controls on two panels, both right at once. static: letters missing. */
  kind: 'normal' | 'two-hander' | 'static';
  text: string;
  remainingMs: number;
  totalMs: number;
}

export interface EnginePrivateView {
  panel: EngineControlView[];
  order: EngineOrderView | null;
  /** During an emergency: how many of your controls still need fixing. */
  emergencyLeft: number | null;
}

export interface EngineStateResponse {
  view: EngineView;
  me: EnginePrivateView;
}

export interface EngineActionResponse {
  outcome: 'applied' | 'duplicate';
  view: EngineView;
  me: EnginePrivateView;
}

/** Pushed to one player only (their own socket room). */
export interface EngineMeUpdate {
  gameId: string;
  version: number;
  serverNow: number;
  me: EnginePrivateView;
}
