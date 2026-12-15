import {
  capacityFor,
  SHIPIT_CARD_KINDS,
  SHIPIT_EVENT_MIX,
  SHIPIT_MIN_CARDS,
  SHIPIT_ROLES,
  SHIPIT_RULES as R,
  shipItStars,
  ShipItEpilogue,
  ShipItStartup,
  startupProblems,
  type ShipItAction,
  type ShipItAsk,
  type ShipItCardKind,
  type ShipItChange,
  type ShipItCheckin,
  type ShipItEffect,
  type ShipItEventKind,
  type ShipItMeter,
  type ShipItMeters,
  type ShipItPhase,
  type ShipItRole,
  type ShipItSprintResult,
} from '@chaos-club/shared-contracts';

/**
 * Ship It rules. Pure: (state, input, now) -> { state, events }, seeded, no I/O. The startup is
 * content; every number comes from the tables below, nudged by the seed, so content can never make
 * a game unwinnable. Every function clones the state first.
 */

export type ShipItEventType =
  | 'shipit.world.created'
  | 'shipit.startup.requested'
  | 'shipit.startup.installed'
  | 'shipit.startup.rejected'
  | 'shipit.startup.skipped'
  | 'shipit.epilogue.requested'
  | 'shipit.epilogue.installed'
  | 'shipit.news'
  | 'shipit.ready'
  | 'shipit.voted'
  | 'shipit.event.applied'
  | 'shipit.planning'
  | 'shipit.planned'
  | 'shipit.ship'
  | 'shipit.sprint.shipped'
  | 'shipit.note.off'
  | 'shipit.note.defused'
  | 'shipit.checkin'
  | 'shipit.finished'
  | 'shipit.resumed';

export interface ShipItEvent {
  type: ShipItEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface ShipItResult {
  state: ShipItState;
  events: ShipItEvent[];
}

export class ShipItError extends Error {
  constructor(
    readonly code: 'invalid_action' | 'invalid_state' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// The tables: what each kind of card and event does. The content only names them.
// ---------------------------------------------------------------------------

/** What an event helps or hurts by. */
export const GAIN: Record<ShipItMeter, number> = { users: 600, runway: 3, morale: 2, bugs: -3, debt: -2 };
export const HURT: Record<ShipItMeter, number> = { users: -400, runway: -2, morale: -2, bugs: 3, debt: 2 };
/** A sticky note going off, by the kind of card that was shortcut (plus morale −1). */
export const NOTE_HURT: Record<'feature' | 'fix' | 'sales' | 'marketing', ShipItEffect[]> = {
  feature: [
    { meter: 'bugs', amount: 3 },
    { meter: 'users', amount: -300 },
  ],
  fix: [{ meter: 'bugs', amount: 3 }],
  sales: [{ meter: 'runway', amount: -2 }],
  marketing: [{ meter: 'users', amount: -400 }],
};
/** Investor check-ins: the bar for each ask at the first and second check-in. */
export const CHECKIN_BAR: Record<ShipItAsk, [number, number]> = { users: [600, 2500], bugs: [3, 3], features: [2, 5], debt: [3, 4] };

export interface CardState {
  /** "c4" (the startup's card 4) or "x7" (the opportunity card of the startup's event 7). */
  id: string;
  kind: ShipItCardKind;
  title: string;
  blurb: string;
  shortcut: { skip: string; bite: string } | null;
  cost: number;
  /** What the card says it does. */
  shown: ShipItEffect[];
  /** What it really does. */
  truth: ShipItEffect[];
  /** Debt a shortcut adds (1 or 2; the card says 1). */
  shortcutDebt: number;
  status: 'backlog' | 'shipped';
}

export interface NoteState {
  card: string;
  title: string;
  kind: 'feature' | 'fix' | 'sales' | 'marketing';
  bite: string;
  planted: number;
  goesOff: number;
  status: 'waiting' | 'off' | 'defused';
}

export interface ShipItOutcome {
  result: 'victory' | 'defeat';
  reason: 'demo-day' | 'out-of-money' | 'walked-out';
  stars: number;
  healthyTeam: boolean;
  cleanCode: boolean;
}

export interface ShipItState {
  kind: 'ship-it';
  version: number;
  seed: number;
  /** In join order. */
  players: string[];
  hostId: string | null;
  phase: ShipItPhase;
  /** 1-based. */
  sprint: number;
  startup: ShipItStartup | null;
  source: 'ai' | 'library' | null;
  libraryId: string | null;
  /** Whose seat's AI writes for this game, and the task writing the startup (K4). */
  aiSeat: string | null;
  writer: { taskId: string; attempt: number } | null;
  /** The six roles in a seeded order: role i is held as `holders(state, i)` says. */
  roleOrder: ShipItRole[];
  cards: CardState[];
  /** The backlog queue (card ids); unchosen cards go back to the end. */
  queue: string[];
  /** This sprint's board. */
  board: string[];
  plan: { card: string; mode: 'proper' | 'shortcut' }[];
  /** Who has pressed Ship it. */
  ship: string[];
  ready: string[];
  /** The event id for each sprint. */
  eventOrder: string[];
  votes: Record<string, 'yes' | 'no'>;
  decided: 'yes' | 'no' | null;
  meters: ShipItMeters;
  featuresShipped: number;
  notes: NoteState[];
  deadline: number | null;
  last: ShipItSprintResult | null;
  history: { sprint: number; meters: ShipItMeters }[];
  checkins: ShipItCheckin[];
  outcome: ShipItOutcome | null;
  /** The host's AI writes the Demo Day story (else the template, at once). */
  aiMode: boolean;
  epilogue: (ShipItEpilogue & { source: 'ai' | 'template' }) | null;
  /** The task writing the story. */
  epilogueTask: string | null;
}

// ---------------------------------------------------------------------------
// Creation and the startup
// ---------------------------------------------------------------------------

export function createShipItWorld(players: string[], seed: number, hostId: string | null): ShipItResult {
  if (players.length === 0) throw new ShipItError('invalid_state', 'Nobody founded this startup');
  const state: ShipItState = {
    kind: 'ship-it',
    version: 1,
    seed,
    players: [...players],
    hostId,
    phase: 'startup',
    sprint: 1,
    startup: null,
    source: null,
    libraryId: null,
    aiSeat: null,
    writer: null,
    roleOrder: shuffle(SHIPIT_ROLES, mulberry32(mix(seed, 1))),
    cards: [],
    queue: [],
    board: [],
    plan: [],
    ship: [],
    ready: [],
    eventOrder: [],
    votes: {},
    decided: null,
    meters: { ...R.start },
    featuresShipped: 0,
    notes: [],
    deadline: null,
    last: null,
    history: [],
    checkins: [],
    outcome: null,
    aiMode: false,
    epilogue: null,
    epilogueTask: null,
  };
  return { state, events: [{ type: 'shipit.world.created', actorUserId: null, payload: { players: players.length, seed } }] };
}

/** One card's numbers: its kind's table, nudged by the seed. Opportunity cards are half as good again. */
export function cardNumbers(kind: ShipItCardKind, rand: () => number, boost = 1): Pick<CardState, 'cost' | 'shown' | 'truth' | 'shortcutDebt'> {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const round50 = (n: number) => Math.round(n / 50) * 50;
  const shortcutDebt = rand() < 0.4 ? 2 : 1;
  switch (kind) {
    case 'feature': {
      const cost = 3 + Math.floor(rand() * 3);
      const est = round50(150 * cost * boost);
      const users = round50(est * pick([0.3, 0.6, 1, 1, 1.4, 2]));
      const crunch = rand() < 0.3 ? -1 : 0;
      return { cost, shown: [{ meter: 'users', amount: est }], truth: [{ meter: 'users', amount: users }, ...(crunch ? [{ meter: 'morale' as const, amount: crunch }] : [])], shortcutDebt };
    }
    case 'fix': {
      const cost = 2 + Math.floor(rand() * 2);
      return { cost, shown: [{ meter: 'bugs', amount: -3 }], truth: [{ meter: 'bugs', amount: -(2 + Math.floor(rand() * 4)) }], shortcutDebt };
    }
    case 'refactor': {
      const cost = 3 + Math.floor(rand() * 2);
      return { cost, shown: [{ meter: 'debt', amount: -2 }], truth: [{ meter: 'debt', amount: rand() < 0.5 ? -2 : -3 }], shortcutDebt };
    }
    case 'team':
      return { cost: 2, shown: [{ meter: 'morale', amount: 2 }], truth: [{ meter: 'morale', amount: 1 + Math.floor(rand() * 3) }], shortcutDebt };
    case 'sales': {
      const est = Math.round(2 * boost);
      return { cost: 3, shown: [{ meter: 'runway', amount: est }], truth: [{ meter: 'runway', amount: Math.max(1, Math.round((1 + Math.floor(rand() * 4)) * boost)) }], shortcutDebt };
    }
    case 'marketing': {
      const est = round50(400 * boost);
      return {
        cost: 2,
        shown: [
          { meter: 'users', amount: est },
          { meter: 'runway', amount: -1 },
        ],
        truth: [
          { meter: 'users', amount: round50(est * pick([0.2, 0.5, 1, 1.5, 2.2])) },
          { meter: 'runway', amount: -1 },
        ],
        shortcutDebt,
      };
    }
  }
}

/** Validates a startup (schema and rules) and starts sprint 1. Throws on a bad one. */
export function installStartup(state: ShipItState, raw: unknown, source: 'ai' | 'library', libraryId: string | null, now: number, seat: string | null = state.aiSeat): ShipItResult {
  if (state.phase !== 'startup') throw new ShipItError('invalid_state', 'The startup is already founded');
  const parsed = ShipItStartup.safeParse(raw);
  if (!parsed.success) {
    throw new ShipItError('invalid_action', `The startup is malformed: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  const problems = startupProblems(parsed.data);
  if (problems.length) throw new ShipItError('invalid_action', `The startup breaks the rules: ${problems.slice(0, 3).join('; ')}`);
  const st = parsed.data;
  const s = clone(state);
  s.startup = st;
  s.source = source;
  s.libraryId = libraryId;
  s.aiSeat = seat;
  s.aiMode = seat !== null;
  s.writer = null;
  s.cards = [
    ...st.cards.map((c, i) => ({ id: c.id, kind: c.kind, title: c.title, blurb: c.blurb, shortcut: c.shortcut ?? null, ...cardNumbers(c.kind, mulberry32(mix(s.seed, 100 + i))), status: 'backlog' as const })),
    ...st.events.flatMap((e, i) =>
      e.card ? [{ id: `x${i + 1}`, kind: e.card.kind, title: e.card.title, blurb: e.card.blurb, shortcut: e.card.shortcut ?? null, ...cardNumbers(e.card.kind, mulberry32(mix(s.seed, 300 + i)), 1.5), status: 'backlog' as const }] : [],
    ),
  ];
  // The backlog: the same number of cards of each kind in every game (the startup may write more;
  // the seed picks which), each kind spread evenly through it so every board has a mix. However the
  // content is written, the deck plays the same.
  const qrand = mulberry32(mix(s.seed, 2));
  const spread = SHIPIT_CARD_KINDS.flatMap((kind) => {
    const of = shuffle(
      st.cards.filter((c) => c.kind === kind),
      qrand,
    ).slice(0, SHIPIT_MIN_CARDS[kind]);
    return of.map((c, i) => ({ id: c.id, at: (i + 0.15 + qrand() * 0.7) / of.length }));
  });
  s.queue = spread.sort((a, b) => a.at - b.at).map((x) => x.id);
  // The news: the same mix of kinds in every game (so no startup is luckier than another), the
  // events of each kind and their order seeded, with a gentle first sprint (no setback or dilemma).
  const rand = mulberry32(mix(s.seed, 3));
  const picked = (Object.entries(SHIPIT_EVENT_MIX) as [ShipItEventKind, number][]).flatMap(([kind, n]) =>
    shuffle(
      st.events.filter((e) => e.kind === kind),
      rand,
    ).slice(0, n),
  );
  const order = shuffle(picked, rand);
  const gentle = order.findIndex((e) => e.kind === 'windfall' || e.kind === 'opportunity');
  if (gentle > 0) [order[0], order[gentle]] = [order[gentle]!, order[0]!];
  s.eventOrder = order.map((e) => e.id);
  s.meters = { ...R.start };
  s.history = [{ sprint: 0, meters: { ...s.meters } }];
  const news = startNews(s, 1, now);
  return {
    state: { ...news.state, version: state.version + 1 },
    events: [{ type: 'shipit.startup.installed', actorUserId: null, payload: { source, libraryId, company: st.company } }, ...news.events],
  };
}

/** The host's AI is founding the startup: the crew waits (at most `startupWaitMs` in all). */
export function startWriting(state: ShipItState, taskId: string, seat: string, attempt: number, now: number): ShipItResult {
  const s = clone(state);
  s.writer = { taskId, attempt };
  s.aiSeat = seat;
  s.deadline = s.deadline ?? now + R.startupWaitMs;
  s.version++;
  return { state: s, events: [] }; // the task's creation logs 'shipit.startup.requested'
}

/** In an event, a crew other than the lead waits for the lead crew's startup (a little longer than the lead). */
export function waitForLead(state: ShipItState, now: number): ShipItResult {
  const s = clone(state);
  s.deadline = now + R.startupWaitMs + 30_000;
  s.version++;
  return { state: s, events: [] };
}

/** The AI's startup failed its checks: forget the task (the module retries or uses a built-in one). */
export function rejectStartup(state: ShipItState, reason: string): ShipItResult {
  const s = clone(state);
  s.writer = null;
  s.version++;
  return { state: s, events: [{ type: 'shipit.startup.rejected', actorUserId: null, payload: { reason: reason.slice(0, 300) } }] };
}

/** No AI startup (none on the host, too slow, skipped, or rejected twice): a built-in one comes in. */
export function useLibraryStartup(state: ShipItState, raw: unknown, libraryId: string, reason: string, now: number, seat: string | null, actor: string | null = null): ShipItResult {
  const installed = installStartup(state, raw, 'library', libraryId, now, seat);
  return { state: installed.state, events: [{ type: 'shipit.startup.skipped', actorUserId: actor, payload: { reason: reason.slice(0, 300), libraryId } }, ...installed.events] };
}

// ---------------------------------------------------------------------------
// The Demo Day story
// ---------------------------------------------------------------------------

/** The facts of the game for the story: what shipped, what went off, the check-ins, the end. No player names. */
export function storyFacts(s: ShipItState) {
  const st = s.startup!;
  return {
    company: st.company,
    product: st.product,
    pitch: st.pitch,
    rival: st.rival,
    customer: st.customer,
    investors: st.investors.map((i) => ({ name: i.name, firm: i.firm, style: i.style })),
    outcome: { result: s.outcome!.result, reason: s.outcome!.reason, sprint: s.sprint, users: s.meters.users, target: R.usersTarget, stars: s.outcome!.stars },
    finalMeters: { ...s.meters },
    shipped: s.cards.filter((c) => c.status === 'shipped').map((c) => c.title),
    shortcuts: s.notes.map((n) => ({ card: n.title, wentOff: n.status === 'off', defused: n.status === 'defused', whatWentWrong: n.status === 'off' || n.status === 'waiting' ? n.bite : null })),
    checkins: s.checkins.map((c) => ({ investor: c.investor, ask: c.ask, met: c.met })),
  };
}

/** The story without AI: built from the facts. */
export function templateEpilogue(s: ShipItState): ShipItEpilogue & { source: 'template' } {
  const st = s.startup!;
  const o = s.outcome!;
  const users = s.meters.users.toLocaleString('en-GB');
  const headline =
    o.result === 'victory'
      ? `${st.company} wows Demo Day with ${users} users`
      : o.reason === 'out-of-money'
        ? `${st.company} runs out of money in sprint ${s.sprint}`
        : o.reason === 'walked-out'
          ? `The ${st.company} team walks out in sprint ${s.sprint}`
          : `${st.company} falls short at Demo Day`;
  const shipped = s.cards.filter((c) => c.status === 'shipped').length;
  const off = s.notes.filter((n) => n.status === 'off');
  const story = [
    `${st.product} set out to change the world one sprint at a time.`,
    shipped === 0
      ? 'The founders shipped nothing at all.'
      : `The founders shipped ${shipped} card${shipped === 1 ? '' : 's'}${s.notes.length ? `, ${s.notes.length} of them as shortcuts` : ', all done properly'}${off.length ? `, and ${off.length} came back to bite: ${off[0]!.title} the worst of it` : ''}.`,
    ...s.checkins.map((c) => (c.met ? `${c.investor} invested.` : `${c.investor} walked away.`)),
    o.result === 'victory'
      ? `On Demo Day the counter read ${users}, and the room applauded.`
      : o.reason === 'demo-day'
        ? `On Demo Day the counter read ${users}, short of the ${R.usersTarget.toLocaleString('en-GB')} the investors wanted.`
        : `It ended in sprint ${s.sprint}, with ${users} users.`,
  ].join(' ');
  const whereNow = [
    `${st.customer.name}: ${o.result === 'victory' ? 'still a loyal customer, and now on the advisory board' : 'went back to doing it the old way'}.`,
    `${st.rival.name}: ${o.result === 'victory' ? 'quietly copying everything' : 'sent flowers. Small ones'}.`,
    `${st.product}: ${o.result === 'victory' ? 'opening in three new towns next month' : 'the code is on a USB stick in a drawer, just in case'}.`,
  ];
  return { headline: headline.slice(0, 100), story: story.slice(0, 900), whereNow, source: 'template' };
}

/** The story task exists now. */
export function epilogueAsked(state: ShipItState, taskId: string): ShipItResult {
  const s = clone(state);
  s.epilogueTask = taskId;
  s.version++;
  return { state: s, events: [] }; // the task's creation logs 'shipit.epilogue.requested'
}

/** The AI's story arrived: checked, then shown; anything wrong and the template is used. */
export function installEpilogue(state: ShipItState, taskId: string | null, raw: unknown, reason = 'malformed'): ShipItResult | null {
  if (state.phase !== 'done' || state.epilogue || (taskId !== null && state.epilogueTask !== taskId)) return null;
  const parsed = ShipItEpilogue.safeParse(raw);
  const s = clone(state);
  s.epilogue = parsed.success ? { ...parsed.data, source: 'ai' } : templateEpilogue(s);
  s.epilogueTask = null;
  s.version++;
  return { state: s, events: [{ type: 'shipit.epilogue.installed', actorUserId: null, payload: { source: s.epilogue.source, ...(parsed.success ? {} : { reason: reason.slice(0, 300) }) } }] };
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

/** Who holds role i: one player per role, or two when there are more than six players. */
export function holders(state: ShipItState, i: number): string[] {
  const n = state.players.length;
  if (n <= SHIPIT_ROLES.length) return [state.players[i % n]!];
  return i + SHIPIT_ROLES.length < n ? [state.players[i]!, state.players[i + SHIPIT_ROLES.length]!] : [state.players[i]!];
}

export function rolesOf(state: ShipItState, userId: string): ShipItRole[] {
  return state.roleOrder.filter((_, i) => holders(state, i).includes(userId));
}

/** How many must press Ship it. */
export function needed(state: ShipItState): number {
  return Math.max(1, Math.ceil(state.players.length * R.agreeShare));
}

export function eventOf(state: ShipItState, sprint = state.sprint) {
  const id = state.eventOrder[sprint - 1];
  return id ? (state.startup?.events.find((e) => e.id === id) ?? null) : null;
}

/** What an event does: a windfall or setback at once, a dilemma if the team says yes. */
export function eventEffects(state: ShipItState, sprint = state.sprint): ShipItEffect[] {
  const e = eventOf(state, sprint);
  if (!e) return [];
  if (e.kind === 'windfall') return [{ meter: e.meter, amount: GAIN[e.meter] }];
  if (e.kind === 'setback') return [{ meter: e.meter, amount: HURT[e.meter] }];
  if (e.kind === 'dilemma') return [{ meter: e.meter, amount: GAIN[e.meter] }, { meter: e.cost!, amount: HURT[e.cost!] }];
  return [];
}

export function card(state: ShipItState, id: string): CardState {
  const c = state.cards.find((x) => x.id === id);
  if (!c) throw new ShipItError('invalid_action', 'No such card');
  return c;
}

export function costOf(c: CardState, mode: 'proper' | 'shortcut'): number {
  return mode === 'shortcut' ? Math.ceil(c.cost / 2) : c.cost;
}

export function used(state: ShipItState): number {
  return state.plan.reduce((n, p) => n + costOf(card(state, p.card), p.mode), 0);
}

export function capacity(state: ShipItState): number {
  return capacityFor(state.meters.morale);
}

/** The bar an investor's ask sets at a check-in (0 = the first). */
export function checkinBar(ask: ShipItAsk, index: number): number {
  return CHECKIN_BAR[ask][index]!;
}

function askMet(s: ShipItState, ask: ShipItAsk, bar: number): boolean {
  if (ask === 'users') return s.meters.users >= bar;
  if (ask === 'features') return s.featuresShipped >= bar;
  return s.meters[ask] <= bar;
}

// ---------------------------------------------------------------------------
// The sprints
// ---------------------------------------------------------------------------

function startNews(state: ShipItState, sprint: number, now: number): ShipItResult {
  const s = clone(state);
  s.sprint = sprint;
  s.phase = 'news';
  s.ready = [];
  s.votes = {};
  s.decided = null;
  s.board = [];
  s.plan = [];
  s.ship = [];
  s.deadline = now + R.newsMs;
  s.version++;
  return { state: s, events: [{ type: 'shipit.news', actorUserId: null, payload: { sprint, event: s.eventOrder[sprint - 1] ?? null } }] };
}

function apply(s: ShipItState, changes: ShipItChange[], effects: ShipItEffect[], reason: string): void {
  for (const e of effects) {
    if (e.amount === 0) continue;
    s.meters[e.meter] += e.amount;
    changes.push({ meter: e.meter, delta: e.amount, reason });
  }
  clamp(s);
}

function clamp(s: ShipItState): void {
  s.meters.morale = Math.max(0, Math.min(R.meterMax, s.meters.morale));
  s.meters.debt = Math.max(0, Math.min(R.meterMax, s.meters.debt));
  s.meters.bugs = Math.max(0, s.meters.bugs);
  s.meters.users = Math.max(0, s.meters.users);
}

/** The news is read: the event happens (a dilemma as voted: a tie or no votes is a no) and planning starts. */
function endNews(state: ShipItState, now: number): ShipItResult {
  const s = clone(state);
  const e = eventOf(s);
  const events: ShipItEvent[] = [];
  const changes: ShipItChange[] = [];
  if (e) {
    let effects: ShipItEffect[] = [];
    if (e.kind === 'dilemma') {
      const votes = Object.values(s.votes);
      s.decided = votes.filter((v) => v === 'yes').length > votes.filter((v) => v === 'no').length ? 'yes' : 'no';
      if (s.decided === 'yes') effects = eventEffects(s);
    } else effects = eventEffects(s);
    apply(s, changes, effects, e.title);
    events.push({ type: 'shipit.event.applied', actorUserId: null, payload: { sprint: s.sprint, event: e.id, kind: e.kind, decided: s.decided, changes } });
  }
  // The board: the next cards from the backlog, plus the opportunity's own card.
  s.board = s.queue.slice(0, R.boardSize);
  s.queue = s.queue.slice(R.boardSize);
  if (e?.kind === 'opportunity') s.board.push(`x${s.startup!.events.indexOf(e) + 1}`);
  s.phase = 'plan';
  s.ready = [];
  s.plan = [];
  s.ship = [];
  s.deadline = now + R.planMs;
  s.version++;
  events.push({ type: 'shipit.planning', actorUserId: null, payload: { sprint: s.sprint, board: [...s.board], capacity: capacity(s) } });
  return { state: s, events };
}

/** Ships the sprint as planned: cards, sticky notes, debt, users, the burn, an investor check-in. */
function shipSprint(state: ShipItState, now: number, shippedBy: 'team' | 'timer', actor: string | null): ShipItResult {
  const s = clone(state);
  const sprint = s.sprint;
  const changes: ShipItChange[] = [];
  const events: ShipItEvent[] = [];
  const result: ShipItSprintResult = { sprint, shippedBy, shipped: [], changes, notesOff: [], defused: [], checkin: null };

  // 1. The cards.
  for (const p of s.plan) {
    const c = s.cards.find((x) => x.id === p.card)!;
    c.status = 'shipped';
    result.shipped.push({ title: c.title, mode: p.mode });
    if (c.kind === 'feature') s.featuresShipped++;
    apply(s, changes, c.truth, c.title);
    if (p.mode === 'shortcut' && c.shortcut) {
      apply(s, changes, [{ meter: 'debt', amount: c.shortcutDebt }], `${c.title} (shortcut)`);
      const rand = mulberry32(mix(s.seed, 500 + sprint * 50 + s.notes.length));
      const delay = R.noteDelay.min + Math.floor(rand() * (R.noteDelay.max - R.noteDelay.min + 1)) - (s.meters.debt >= R.noteDelay.highDebt ? 1 : 0);
      s.notes.push({ card: c.id, title: c.title, kind: c.kind as NoteState['kind'], bite: c.shortcut.bite, planted: sprint, goesOff: sprint + Math.max(1, delay), status: 'waiting' });
    }
    if (c.kind === 'refactor' && p.mode === 'proper') {
      const note = s.notes.filter((n) => n.status === 'waiting').sort((a, b) => a.goesOff - b.goesOff)[0];
      if (note) {
        note.status = 'defused';
        result.defused.push({ title: note.title });
        events.push({ type: 'shipit.note.defused', actorUserId: null, payload: { sprint, card: note.card } });
      }
    }
  }
  // Unchosen cards go back to the end of the backlog (an opportunity's card is gone).
  s.queue.push(...s.board.filter((id) => id.startsWith('c') && !s.plan.some((p) => p.card === id)));

  // 2. Sticky notes going off.
  for (const n of s.notes.filter((x) => x.status === 'waiting' && x.goesOff <= sprint)) {
    n.status = 'off';
    apply(s, changes, [...NOTE_HURT[n.kind], { meter: 'morale', amount: -1 }], `Sticky note: ${n.title}`);
    result.notesOff.push({ title: n.title, bite: n.bite });
    events.push({ type: 'shipit.note.off', actorUserId: null, payload: { sprint, card: n.card, planted: n.planted } });
  }

  // 3. Debt makes bugs; 4. users grow by word of mouth and leave over bugs; 5. the burn; 6. the grind.
  apply(s, changes, [{ meter: 'bugs', amount: Math.floor(s.meters.debt / R.debtPerBug) }], 'Tech debt');
  apply(s, changes, [{ meter: 'users', amount: Math.round(s.meters.users * R.growth) }], 'Word of mouth');
  apply(s, changes, [{ meter: 'users', amount: -Math.min(s.meters.users, s.meters.bugs * R.churnPerBug) }], 'Bugs drove users away');
  apply(s, changes, [{ meter: 'runway', amount: -R.burn }], 'Salaries and servers');
  if ((R.grindSprints as readonly number[]).includes(sprint)) apply(s, changes, [{ meter: 'morale', amount: -1 }], 'The grind');

  // 7. An investor check-in.
  const ci = R.checkins.findIndex((c) => c.after === sprint);
  if (ci !== -1) {
    const inv = s.startup!.investors[ci]!;
    const threshold = checkinBar(inv.ask, ci);
    const met = askMet(s, inv.ask, threshold);
    const reward = R.checkins[ci]!.reward;
    if (met) apply(s, changes, [{ meter: 'runway', amount: reward }], `${inv.name} invests`);
    result.checkin = { sprint, investor: inv.name, ask: inv.ask, threshold, met, reward: met ? reward : 0, line: met ? inv.pleased : inv.disappointed };
    s.checkins.push(result.checkin);
    events.push({ type: 'shipit.checkin', actorUserId: null, payload: { sprint, ask: inv.ask, threshold, met } });
  }

  s.history.push({ sprint, meters: { ...s.meters } });
  s.last = result;
  s.plan = [];
  s.ship = [];
  s.board = [];
  s.ready = [];
  s.version++;
  events.unshift({ type: 'shipit.sprint.shipped', actorUserId: actor, payload: { sprint, shippedBy, shipped: result.shipped, meters: { ...s.meters } } });

  // The end: out of money, the team walks out, or Demo Day.
  const reason = s.meters.runway <= 0 ? 'out-of-money' : s.meters.morale <= 0 ? 'walked-out' : sprint === R.sprints ? 'demo-day' : null;
  if (reason) {
    const won = reason === 'demo-day' && s.meters.users >= R.usersTarget;
    const healthyTeam = s.meters.morale >= R.starMorale;
    const cleanCode = s.meters.debt <= R.starDebt && !s.notes.some((n) => n.status === 'waiting');
    const stars = shipItStars(won, healthyTeam, cleanCode);
    s.outcome = { result: won ? 'victory' : 'defeat', reason, stars, healthyTeam, cleanCode };
    s.phase = 'done';
    s.deadline = null;
    // Without the host's AI the story is the template, at once; with it the module asks for one.
    if (!s.aiMode) s.epilogue = templateEpilogue(s);
    events.push({ type: 'shipit.finished', actorUserId: null, payload: { result: s.outcome.result, reason, stars, users: s.meters.users, meters: { ...s.meters } } });
    return { state: s, events };
  }
  s.phase = 'result';
  s.deadline = now + R.resultMs;
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applyShipItAction(state: ShipItState, userId: string, action: ShipItAction, now: number): ShipItResult {
  if (!state.players.includes(userId)) throw new ShipItError('forbidden', 'You are not one of the founders');
  if (state.phase === 'done') throw new ShipItError('invalid_state', 'Demo Day is over');
  if (state.phase === 'startup' || !state.startup) throw new ShipItError('invalid_state', 'The startup has not been founded yet');
  if (action.sprint !== state.sprint) throw new ShipItError('invalid_state', 'That sprint is over');

  switch (action.type) {
    case 'ready': {
      if (state.phase !== 'news' && state.phase !== 'result') throw new ShipItError('invalid_state', 'Nothing to be ready for');
      if (state.ready.includes(userId)) return { state, events: [] };
      const s = clone(state);
      s.ready.push(userId);
      s.version++;
      const events: ShipItEvent[] = [{ type: 'shipit.ready', actorUserId: userId, payload: { sprint: s.sprint, phase: s.phase } }];
      if (!s.players.every((p) => s.ready.includes(p))) return { state: s, events };
      const next = s.phase === 'news' ? endNews(s, now) : startNews(s, s.sprint + 1, now);
      return { state: next.state, events: [...events, ...next.events] };
    }
    case 'vote': {
      if (state.phase !== 'news') throw new ShipItError('invalid_state', 'Voting is over');
      if (eventOf(state)?.kind !== 'dilemma') throw new ShipItError('invalid_state', 'There is nothing to vote on');
      if (state.votes[userId] === action.choice) return { state, events: [] };
      const s = clone(state);
      s.votes[userId] = action.choice;
      s.version++;
      return { state: s, events: [{ type: 'shipit.voted', actorUserId: userId, payload: { sprint: s.sprint, choice: action.choice } }] };
    }
    case 'plan': {
      if (state.phase !== 'plan') throw new ShipItError('invalid_state', 'Planning is over');
      if (!state.board.includes(action.card)) throw new ShipItError('invalid_action', 'That card is not on the board');
      const c = card(state, action.card);
      if (action.mode === 'shortcut' && !c.shortcut) throw new ShipItError('invalid_action', 'That card can’t be shortcut');
      const current = state.plan.find((p) => p.card === action.card)?.mode ?? null;
      if (current === action.mode) return { state, events: [] };
      const s = clone(state);
      s.plan = s.plan.filter((p) => p.card !== action.card);
      if (action.mode) s.plan.push({ card: action.card, mode: action.mode });
      if (used(s) > capacity(s)) throw new ShipItError('invalid_action', `That's more than the team can do this sprint (${capacity(s)} points)`);
      // A different plan: everyone looks again before it ships.
      s.ship = [];
      s.version++;
      return { state: s, events: [{ type: 'shipit.planned', actorUserId: userId, payload: { sprint: s.sprint, card: action.card, mode: action.mode } }] };
    }
    case 'skip':
      throw new ShipItError('invalid_state', 'The startup is already founded');
    case 'ship': {
      if (state.phase !== 'plan') throw new ShipItError('invalid_state', 'There is nothing to ship right now');
      if (state.ship.includes(userId) === action.on) return { state, events: [] };
      const s = clone(state);
      s.ship = action.on ? [...s.ship, userId] : s.ship.filter((u) => u !== userId);
      s.version++;
      const events: ShipItEvent[] = [{ type: 'shipit.ship', actorUserId: userId, payload: { sprint: s.sprint, on: action.on } }];
      if (s.ship.length < needed(s)) return { state: s, events };
      const shipped = shipSprint(s, now, 'team', userId);
      return { state: shipped.state, events: [...events, ...shipped.events] };
    }
  }
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

/** Moves time on when a deadline passes. Null: nothing due (the startup wait is the module's). */
export function tickShipIt(state: ShipItState, now: number): ShipItResult | null {
  if (state.deadline === null || now < state.deadline) return null;
  if (state.phase === 'news') return endNews(state, now);
  if (state.phase === 'plan') return shipSprint(state, now, 'timer', null);
  if (state.phase === 'result') return startNews(state, state.sprint + 1, now);
  return null;
}

/** After a host restart: whatever was counting down gets at least a little time back. */
export function resumeAfterRestart(state: ShipItState, now: number, graceMs = 30_000): ShipItResult | null {
  if (state.phase === 'startup' || state.deadline === null || state.deadline >= now + graceMs) return null;
  const s = clone(state);
  s.deadline = now + graceMs;
  s.version++;
  return { state: s, events: [{ type: 'shipit.resumed', actorUserId: null, payload: { phase: s.phase, deadline: s.deadline } }] };
}

export function isTerminal(phase: ShipItPhase): boolean {
  return phase === 'done';
}

/** Older saved games get fields added since. */
export function withDefaults(s: ShipItState): ShipItState {
  return { ...s, aiSeat: s.aiSeat ?? null, writer: s.writer ?? null, aiMode: s.aiMode ?? false, epilogue: s.epilogue ?? null, epilogueTask: s.epilogueTask ?? null };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clone(s: ShipItState): ShipItState {
  return structuredClone(s);
}

export function mix(seed: number, salt: number): number {
  return (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(salt, 0xc2b2ae35)) >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
