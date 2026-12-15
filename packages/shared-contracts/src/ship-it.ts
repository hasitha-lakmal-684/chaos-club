import { z } from 'zod';
import { SuspectLook } from './interrogation.js';

/**
 * Ship It: the founding crew of a fictional startup has ten sprints until Demo Day. Each sprint
 * they plan cards onto a board, properly or as shortcuts; shortcuts plant sticky notes that go off
 * later. The startup (names, cards, events, the consequence of each shortcut) is content, written
 * by the host's AI or built in; every number and outcome is the server's. See docs/ship-it-plan.md.
 */

export const SHIPIT_RULES = {
  sprints: 10,
  /** Waiting for the host's AI to found the startup; then a built-in one comes in. */
  startupWaitMs: 180_000,
  minRetryMs: 60_000,
  /** The news: read it (and vote on a dilemma), or this long. */
  newsMs: 30_000,
  /** Planning: when it ends, the sprint ships as it stands. */
  planMs: 120_000,
  /** The sprint's result: read it, or this long. */
  resultMs: 30_000,
  /** Capacity per sprint at full morale; lower morale means less (see `capacityFor`). */
  capacity: 10,
  /** Cards on the board each sprint (plus an opportunity's own card). */
  boardSize: 6,
  start: { runway: 12, users: 200, morale: 7, debt: 1, bugs: 1 },
  /** Weeks of money each sprint costs. */
  burn: 2,
  /** Users grow by this share each sprint (word of mouth)… */
  growth: 0.08,
  /** …and every open bug loses this many. */
  churnPerBug: 40,
  /** New bugs each sprint: one per this much tech debt. */
  debtPerBug: 3,
  /** "The grind": morale −1 after these sprints. */
  grindSprints: [3, 6, 9],
  /** Investor check-ins: after which sprint, and the runway (weeks) a met ask brings. */
  checkins: [
    { after: 3, reward: 6 },
    { after: 7, reward: 8 },
  ],
  /** Demo Day: the users the team must reach to win. */
  usersTarget: 10_000,
  /** A shortcut's sticky note goes off this many sprints later (sooner with high debt). */
  noteDelay: { min: 2, max: 4, highDebt: 7 },
  /** A sprint ships when at least this share of the crew presses Ship it (rounded up). */
  agreeShare: 0.5,
  /** Stars beyond the win: a healthy team (morale at least) and a clean codebase (debt at most, no notes left). */
  starMorale: 5,
  starDebt: 3,
  meterMax: 10,
  minCards: 26,
  maxCards: 34,
  minEvents: 12,
  maxEvents: 16,
} as const;

/** How much the team can do this sprint: tired people do less. */
export function capacityFor(morale: number): number {
  return Math.round(SHIPIT_RULES.capacity * (0.6 + 0.04 * Math.max(0, Math.min(10, morale))));
}

export const SHIPIT_ROLES = ['ceo', 'cto', 'designer', 'growth', 'support', 'people'] as const;
export const ShipItRole = z.enum(SHIPIT_ROLES);
export type ShipItRole = z.infer<typeof ShipItRole>;
export const SHIPIT_ROLE_TEXT: Record<ShipItRole, { name: string; sees: string }> = {
  ceo: { name: 'CEO', sees: 'What the next investor will ask for, and the runway ahead' },
  cto: { name: 'CTO', sees: 'The sticky notes on the wall and when they go off, and the true debt of each card' },
  designer: { name: 'Designer', sees: 'Which features users really want' },
  growth: { name: 'Growth', sees: 'Next sprint’s news, and what marketing will really bring' },
  support: { name: 'Support', sees: 'What fixes will really fix, and trouble coming next sprint' },
  people: { name: 'People', sees: 'What each card really does to morale' },
};

export const SHIPIT_CARD_KINDS = ['feature', 'fix', 'refactor', 'team', 'sales', 'marketing'] as const;
export const ShipItCardKind = z.enum(SHIPIT_CARD_KINDS);
export type ShipItCardKind = z.infer<typeof ShipItCardKind>;
/** Card kinds that can be shortcut (refactors and team things can't). */
export const SHORTCUT_KINDS: readonly ShipItCardKind[] = ['feature', 'fix', 'sales', 'marketing'];
/** How many cards of each kind a startup needs at least. */
export const SHIPIT_MIN_CARDS: Record<ShipItCardKind, number> = { feature: 8, fix: 5, refactor: 4, team: 3, sales: 3, marketing: 3 };

export const SHIPIT_METERS = ['runway', 'users', 'morale', 'debt', 'bugs'] as const;
export const ShipItMeter = z.enum(SHIPIT_METERS);
export type ShipItMeter = z.infer<typeof ShipItMeter>;

export const SHIPIT_EVENT_KINDS = ['windfall', 'setback', 'opportunity', 'dilemma'] as const;
export const ShipItEventKind = z.enum(SHIPIT_EVENT_KINDS);
export type ShipItEventKind = z.infer<typeof ShipItEventKind>;
/** Every game's ten sprints of news have this mix of kinds; a startup needs at least this many of each. */
export const SHIPIT_EVENT_MIX: Record<ShipItEventKind, number> = { windfall: 3, setback: 3, opportunity: 2, dilemma: 2 };

export const SHIPIT_ASKS = ['users', 'bugs', 'features', 'debt'] as const;
export const ShipItAsk = z.enum(SHIPIT_ASKS);
export type ShipItAsk = z.infer<typeof ShipItAsk>;

// ---------------------------------------------------------------------------
// The startup (built-in JSON, or written by the host's AI)
// ---------------------------------------------------------------------------

const MARKUP = /[<>{}]|https?:\/\/|www\./i;
const plain = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !MARKUP.test(s), 'Plain text only');

/** What a shortcut skips, and what goes wrong later because of it. */
export const ShipItShortcut = z.object({ skip: plain(5, 120), bite: plain(10, 240) }).strict();

const CardBody = {
  kind: ShipItCardKind,
  title: plain(3, 50),
  blurb: plain(5, 160),
  shortcut: ShipItShortcut.optional(),
};
export const ShipItCard = z
  .object({ id: z.string().regex(/^c\d{1,2}$/), ...CardBody })
  .strict();
export type ShipItCard = z.infer<typeof ShipItCard>;

export const ShipItEvent = z
  .object({
    id: z.string().regex(/^e\d{1,2}$/),
    kind: ShipItEventKind,
    title: plain(3, 60),
    text: plain(10, 280),
    /** Windfall and dilemma: the meter it helps. Setback: the meter it hurts. Opportunity: unused. */
    meter: ShipItMeter,
    /** Dilemma: the meter that pays for it. */
    cost: ShipItMeter.optional(),
    /** Dilemma: the two answers. */
    yes: plain(2, 60).optional(),
    no: plain(2, 60).optional(),
    /** Opportunity: the extra card it puts on this sprint's board (a feature, sales or marketing). */
    card: z.object(CardBody).strict().optional(),
  })
  .strict();
export type ShipItEvent = z.infer<typeof ShipItEvent>;

export const ShipItInvestor = z
  .object({
    name: plain(2, 40),
    firm: plain(2, 60),
    /** How they talk. */
    style: plain(3, 100),
    look: SuspectLook,
    /** What they care about at their check-in. */
    ask: ShipItAsk,
    /** What they say when they visit (the CEO hears it a sprint early). */
    visit: plain(10, 240),
    pleased: plain(5, 200),
    disappointed: plain(5, 200),
  })
  .strict();

export const ShipItStartup = z
  .object({
    company: plain(2, 60),
    product: plain(2, 40),
    pitch: plain(10, 240),
    rival: z.object({ name: plain(2, 60), product: plain(2, 120) }).strict(),
    customer: z.object({ name: plain(2, 60), about: plain(5, 160) }).strict(),
    /** Investor 1 visits after sprint 3, investor 2 after sprint 7. */
    investors: z.array(ShipItInvestor).length(SHIPIT_RULES.checkins.length),
    cards: z.array(ShipItCard).min(SHIPIT_RULES.minCards).max(SHIPIT_RULES.maxCards),
    events: z.array(ShipItEvent).min(SHIPIT_RULES.minEvents).max(SHIPIT_RULES.maxEvents),
  })
  .strict();
export type ShipItStartup = z.infer<typeof ShipItStartup>;

/** The Demo Day story (task 'shipit-epilogue'), written from the game's facts; a template without AI. */
export const ShipItEpilogue = z
  .object({
    headline: plain(5, 100),
    story: plain(40, 900),
    /** "Where are they now": 2–4 short lines. */
    whereNow: z.array(plain(5, 160)).min(2).max(4),
  })
  .strict();
export type ShipItEpilogue = z.infer<typeof ShipItEpilogue>;

/** Rules beyond the shape: enough of everything, every shortcut has its consequence. Empty = fine. */
export function startupProblems(st: ShipItStartup): string[] {
  const problems: string[] = [];
  const unique = (xs: string[]) => new Set(xs.map((x) => x.toLowerCase())).size === xs.length;
  if (!unique(st.cards.map((c) => c.id))) problems.push('card ids must be unique');
  if (!unique(st.events.map((e) => e.id))) problems.push('event ids must be unique');
  const titles = [...st.cards.map((c) => c.title), ...st.events.flatMap((e) => (e.card ? [e.card.title] : []))];
  if (!unique(titles)) problems.push('card titles must be unique');
  for (const kind of SHIPIT_CARD_KINDS) {
    const n = st.cards.filter((c) => c.kind === kind).length;
    if (n < SHIPIT_MIN_CARDS[kind]) problems.push(`at least ${SHIPIT_MIN_CARDS[kind]} ${kind} cards (has ${n})`);
  }
  const checkCard = (c: { kind: ShipItCardKind; title: string; shortcut?: unknown }) => {
    const can = SHORTCUT_KINDS.includes(c.kind);
    if (can && !c.shortcut) problems.push(`"${c.title}" (${c.kind}) needs a shortcut and its consequence`);
    if (!can && c.shortcut) problems.push(`"${c.title}" (${c.kind}) can't be shortcut`);
  };
  st.cards.forEach(checkCard);
  for (const kind of SHIPIT_EVENT_KINDS) {
    const n = st.events.filter((e) => e.kind === kind).length;
    if (n < SHIPIT_EVENT_MIX[kind]) problems.push(`at least ${SHIPIT_EVENT_MIX[kind]} ${kind} events (has ${n})`);
  }
  for (const e of st.events) {
    if (e.kind === 'dilemma') {
      if (!e.yes || !e.no || !e.cost) problems.push(`dilemma "${e.title}" needs yes, no and cost`);
      else if (e.cost === e.meter) problems.push(`dilemma "${e.title}" must cost a different meter than it helps`);
    } else if (e.yes || e.no || e.cost) problems.push(`only dilemmas have yes, no and cost ("${e.title}")`);
    if (e.kind === 'opportunity') {
      if (!e.card) problems.push(`opportunity "${e.title}" needs a card`);
      else if (!['feature', 'sales', 'marketing'].includes(e.card.kind)) problems.push(`opportunity "${e.title}": its card must be a feature, sales or marketing`);
      else checkCard(e.card);
    } else if (e.card) problems.push(`only opportunities bring a card ("${e.title}")`);
  }
  if (st.investors[0]!.ask === st.investors[1]!.ask) problems.push('the two investors must ask for different things');
  if (!unique(st.investors.map((i) => i.name))) problems.push('investor names must be unique');
  return problems;
}

// ---------------------------------------------------------------------------
// Player actions. Each carries an id so a retry is never applied twice, and the sprint, so a stale
// click is refused.
// ---------------------------------------------------------------------------

const Sprint = z.number().int().min(1).max(SHIPIT_RULES.sprints);
const CardId = z.string().regex(/^(c|x)\d{1,2}$/);

export const ShipItAction = z.discriminatedUnion('type', [
  /** The news and the sprint's result: I've read it. */
  z.object({ type: z.literal('ready'), actionId: z.string().uuid(), sprint: Sprint }).strict(),
  /** A dilemma in the news: your vote (you can change it). */
  z.object({ type: z.literal('vote'), actionId: z.string().uuid(), sprint: Sprint, choice: z.enum(['yes', 'no']) }).strict(),
  /** Put a card in the sprint (properly or as a shortcut), or take it out (null). */
  z.object({ type: z.literal('plan'), actionId: z.string().uuid(), sprint: Sprint, card: CardId, mode: z.enum(['proper', 'shortcut']).nullable() }).strict(),
  /** Press (or release) Ship it. Any change to the plan releases everyone's. */
  z.object({ type: z.literal('ship'), actionId: z.string().uuid(), sprint: Sprint, on: z.boolean() }).strict(),
  /** The game's creator stops waiting for the host's AI: a built-in startup now. */
  z.object({ type: z.literal('skip'), actionId: z.string().uuid(), sprint: Sprint }).strict(),
]);
export type ShipItAction = z.infer<typeof ShipItAction>;

// ---------------------------------------------------------------------------
// Views. ShipItView is safe for everyone; the private view holds what your roles see.
// ---------------------------------------------------------------------------

/** 'startup': waiting for the startup (the host's AI writing it). */
export type ShipItPhase = 'startup' | 'news' | 'plan' | 'result' | 'done';

export type ShipItMeters = Record<ShipItMeter, number>;

export interface ShipItEffect {
  meter: ShipItMeter;
  /** Signed: users +600, bugs −3, runway −1. */
  amount: number;
}

export interface ShipItBoardCard {
  id: string;
  kind: ShipItCardKind;
  title: string;
  blurb: string;
  cost: number;
  /** What it says it does (the roles may know better). */
  effects: ShipItEffect[];
  /** Null: this card can't be shortcut. */
  shortcut: { cost: number; skip: string } | null;
  /** Refactors take one sticky note off the wall. */
  defuses: boolean;
  /** Brought by this sprint's opportunity. */
  extra: boolean;
}

export interface ShipItChange {
  meter: ShipItMeter;
  delta: number;
  reason: string;
}

export interface ShipItCheckin {
  sprint: number;
  investor: string;
  ask: ShipItAsk;
  threshold: number;
  met: boolean;
  reward: number;
  line: string;
}

export interface ShipItSprintResult {
  sprint: number;
  shippedBy: 'team' | 'timer';
  shipped: { title: string; mode: 'proper' | 'shortcut' }[];
  changes: ShipItChange[];
  notesOff: { title: string; bite: string }[];
  defused: { title: string }[];
  checkin: ShipItCheckin | null;
}

export interface ShipItView {
  kind: 'ship-it';
  gameId: string;
  version: number;
  serverNow: number;
  phase: ShipItPhase;
  sprint: number;
  sprints: number;
  deadline: number | null;
  startup: {
    company: string;
    product: string;
    pitch: string;
    rival: { name: string; product: string };
    customer: { name: string; about: string };
    investors: { name: string; firm: string; style: string; look: SuspectLook }[];
  } | null;
  source: 'ai' | 'library' | null;
  aiSeat: string | null;
  writing: boolean;
  players: { userId: string; displayName: string; roles: ShipItRole[] }[];
  meters: ShipItMeters;
  target: number;
  /** This sprint's capacity and how much of it the plan uses. */
  capacity: number;
  used: number;
  event: {
    id: string;
    kind: ShipItEventKind;
    title: string;
    text: string;
    /** What it does, once known (windfall and setback at once; a dilemma's two sides). */
    effects: ShipItEffect[];
    yes: string | null;
    no: string | null;
    votes: { yes: string[]; no: string[] };
    decided: 'yes' | 'no' | null;
  } | null;
  board: ShipItBoardCard[];
  plan: { card: string; mode: 'proper' | 'shortcut' }[];
  /** Who has pressed Ship it (names). */
  ship: string[];
  ready: string[];
  /** The sticky notes on the wall: everyone sees them, only the CTO knows when they go off. */
  wall: { title: string; planted: number }[];
  last: ShipItSprintResult | null;
  /** The meters after each sprint. */
  history: { sprint: number; meters: ShipItMeters }[];
  checkins: ShipItCheckin[];
  outcome: {
    result: 'victory' | 'defeat';
    reason: 'demo-day' | 'out-of-money' | 'walked-out';
    stars: number;
    users: number;
    target: number;
    healthyTeam: boolean;
    cleanCode: boolean;
    /** Sticky notes still on the wall at the end, read out at Demo Day. */
    notesLeft: { title: string; bite: string }[];
  } | null;
  /** The Demo Day story; null while the host's AI is still writing it. */
  epilogue: (ShipItEpilogue & { source: 'ai' | 'template' }) | null;
  hostId: string | null;
}

/** What one role knows about a card on the board that the card doesn't say. */
export interface ShipItCardInsight {
  card: string;
  role: ShipItRole;
  meter: ShipItMeter;
  /** The true amount (for a shortcut's debt: how much debt the shortcut adds). */
  amount: number;
  shortcut: boolean;
}

export interface ShipItPrivateView {
  roles: ShipItRole[];
  cards: ShipItCardInsight[];
  /** CEO: the next investor check-in, and the runway at the end of each coming sprint if nothing changes. */
  nextCheckin: { sprint: number; investor: string; ask: ShipItAsk; threshold: number; visit: string } | null;
  forecast: number[] | null;
  /** CTO: the sticky notes, and in how many sprints each goes off. */
  notes: { title: string; inSprints: number }[] | null;
  /** Growth: next sprint's news. */
  nextEvent: { title: string; kind: ShipItEventKind } | null;
  /** Support: trouble coming next sprint (what it will hurt). */
  trouble: { meter: ShipItMeter; count: number }[] | null;
}

export interface ShipItMeUpdate {
  gameId: string;
  version: number;
  me: ShipItPrivateView;
}

export interface ShipItStateResponse {
  view: ShipItView;
  me: ShipItPrivateView;
}

export interface ShipItActionResponse {
  outcome: 'applied' | 'duplicate';
  view: ShipItView;
  me: ShipItPrivateView;
}

/** Stars: reaching the target wins (one star); one more each for a healthy team and a clean codebase. */
export function shipItStars(won: boolean, healthyTeam: boolean, cleanCode: boolean): number {
  return won ? 1 + Number(healthyTeam) + Number(cleanCode) : 0;
}
