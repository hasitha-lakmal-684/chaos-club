import {
  ENGINE_CONTROL_KINDS,
  ENGINE_CONTROL_MAX,
  LAUNCH_LOW_UPTIME_PERCENT,
  LAUNCH_ROLES,
  LAUNCH_RULES as R,
  LAUNCH_SLIDER_STOPS,
  LAUNCH_STANDUPS,
  launchUptimeMax,
  launchUptimeShare,
  type EngineControlKind,
  type EnginePlayerStats,
  type LaunchAction,
  type LaunchCodeFreeze,
  type LaunchControls,
  type LaunchDesignStatus,
  type LaunchLogEntry,
  type LaunchMood,
  type LaunchPhase,
  type LaunchPostmortem,
  type LaunchProduct,
  type LaunchStandupId,
} from '@chaos-club/shared-contracts';

/**
 * Launch Night rules. Pure: (state, input, now) -> { state, events }. Randomness comes from a
 * seeded generator stored in the state, so a game replays the same way and survives restarts.
 * Every function clones the state first; callers keep their copy.
 *
 * The shouting core (panels, orders, merge conflicts, the pager storm, the vote between acts)
 * follows Engine Room Panic's balanced rules; see docs/launch-night-plan.md.
 */

export type LaunchEventType =
  | 'launch.world.created'
  | 'launch.panels.dealt'
  | 'launch.ready'
  | 'launch.countdown.started'
  | 'launch.act.started'
  | 'launch.order.issued'
  | 'launch.order.done'
  | 'launch.order.missed'
  | 'launch.order.withdrawn'
  | 'launch.control.set'
  | 'launch.stray'
  | 'launch.act.cleared'
  | 'launch.paused'
  | 'launch.resumed'
  | 'launch.product.installed'
  | 'launch.product.requested'
  | 'launch.product.failed'
  | 'launch.vote'
  | 'launch.standup.decided'
  | 'launch.intern.used'
  | 'launch.storm.started'
  | 'launch.storm.handled'
  | 'launch.storm.failed'
  | 'launch.flag.planted'
  | 'launch.incident.started'
  | 'launch.incident.prevented'
  | 'launch.incident.hint'
  | 'launch.incident.moved'
  | 'launch.incident.resolved'
  | 'launch.postmortem.requested'
  | 'launch.postmortem.written'
  | 'launch.ended';

export interface LaunchEvent {
  type: LaunchEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface LaunchResult {
  state: LaunchState;
  events: LaunchEvent[];
}

export interface CodeFreezeRef {
  id: string;
  pack: LaunchCodeFreeze;
}

export interface ProductRef {
  source: 'library' | 'ai';
  id: string;
  product: LaunchProduct;
}

export interface Control {
  id: string;
  name: string;
  kind: EngineControlKind;
  value: number;
  /** The control in corporate jargon. */
  buzz: string;
  /** Selector stop names. */
  stops?: string[];
}

/** One control an order or the storm wants at a value. */
export interface OrderPart {
  owner: string;
  controlId: string;
  target: number;
}

export interface Order {
  id: number;
  holder: string;
  owner: string;
  controlId: string;
  target: number;
  totalMs: number;
  deadline: number;
  /** Merge conflict: a second control, on another panel, that must be right at the same time. */
  second?: OrderPart;
  /** CEO speak: the holder reads the control's jargon instead of its name. */
  ceo?: boolean;
  /** The order that flips the planted flag during the code freeze. */
  plant?: boolean;
}

/** The flag the game plants during the code freeze: the cause of the Act 3 incident. */
export interface Plant {
  flag: string;
  /** The control on its owner's panel (moves with it across acts 1-3). */
  controlId: string | null;
  owner: string | null;
  planted: boolean;
  /** Who flipped it (null: nobody remembers, it flipped at the end of Act 1). */
  by: string | null;
}

export interface Incident {
  status: 'waiting' | 'active' | 'resolved' | 'prevented';
  startedAt: number | null;
  /** The last drain tick. */
  drainedAt: number | null;
  resolvedAt: number | null;
  resolvedBy: string | null;
  hints: number;
}

export type StormKind = 'flags-off' | 'flags-on' | 'sliders-low' | 'replicas-zero';

const STORMS: { kind: StormKind; control: EngineControlKind; target: number; text: string }[] = [
  { kind: 'flags-off', control: 'switch', target: 0, text: 'All flags OFF!' },
  { kind: 'flags-on', control: 'switch', target: 1, text: 'All flags ON!' },
  { kind: 'sliders-low', control: 'lever', target: 0, text: 'All sliders to LOW!' },
  { kind: 'replicas-zero', control: 'dial', target: 0, text: 'All replicas to 0!' },
];

export interface Design {
  status: LaunchDesignStatus;
  /** Whose seat (bridge) is writing the product. */
  providerUserId: string | null;
  taskId: string | null;
  /** 1 for the first request, 2 for the one retry. */
  attempt: number;
}

export interface LaunchState {
  version: number;
  rng: number;
  phase: LaunchPhase;
  act: number;
  uptime: number;
  uptimeMax: number;
  progress: number;
  target: number;
  /** The crew, in join order. */
  players: string[];
  roles: Record<string, string>;
  panels: Record<string, Control[]>;
  stats: Record<string, EnginePlayerStats>;
  orders: Order[];
  nextOrderAt: Record<string, number>;
  nextOrderId: number;
  nextControlId: number;
  ready: string[];
  countdownEndsAt: number | null;
  paused: { reason: 'player' | 'crew' | 'restart'; by: string | null; at: number } | null;
  /** Act 1's content. */
  codeFreeze: CodeFreezeRef;
  /** Acts 2+ (null until installed; the code freeze stands in). */
  product: ProductRef | null;
  /** The built-in product used if the host's AI doesn't deliver one during Act 1. */
  fallback: ProductRef | null;
  design: Design;
  speaker: { line: string; mood: LaunchMood };
  log: LaunchLogEntry[];
  nextLogId: number;
  outcome: { result: 'victory' | 'defeat'; reason: string } | null;
  storm: { kind: StormKind; endsAt: number; totalMs: number; fixes: OrderPart[] } | null;
  stormFired: boolean;
  /** Between acts (after the first): each player's stand-up vote. */
  votes: Record<string, LaunchStandupId>;
  /** Stand-up decisions so far, by the act they came before (for the post-mortem). */
  decisions: { beforeAct: number; option: LaunchStandupId; title: string }[];
  /** Extra time on every order this act ("push back"). */
  pushbackMs: number;
  /** The next order that runs out costs nothing ("wake the intern"). */
  intern: boolean;
  /** What the CTO says when the next act starts: the consequence of the stand-up. */
  afterLine: string | null;
  plant: Plant;
  /** Every flag flipped by an order during the code freeze (the incident's suspects). */
  changeLog: { by: string | null; name: string; on: boolean }[];
  incident: Incident;
  /** Written at the end: the template at once, then the host's AI's version if it delivers. */
  postmortem: Postmortem | null;
}

export interface Postmortem {
  source: 'template' | 'ai';
  /** Texts keep user ids as @placeholders (the template names people; the AI uses roles). */
  text: LaunchPostmortem;
  /** The AI task writing it (null when not asked). */
  taskId: string | null;
  providerUserId: string | null;
}

export class LaunchNightError extends Error {
  constructor(
    readonly code: 'invalid_action' | 'invalid_state' | 'forbidden',
    message: string,
  ) {
    super(message);
  }
}

const LOG_KEEP = 12;

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export function createLaunchWorld(
  players: string[],
  seed: number,
  codeFreeze: CodeFreezeRef,
  product: ProductRef | null,
  fallback: ProductRef | null,
): LaunchResult {
  if (players.length < 1) throw new LaunchNightError('invalid_state', 'Launch Night needs a team');
  const s: LaunchState = {
    version: 1,
    rng: seed | 0,
    phase: 'between',
    act: 1,
    uptime: launchUptimeMax(players.length),
    uptimeMax: launchUptimeMax(players.length),
    progress: 0,
    target: 0,
    players: [...players],
    roles: Object.fromEntries(players.map((p, i) => [p, LAUNCH_ROLES[i % LAUNCH_ROLES.length]!])),
    panels: {},
    stats: Object.fromEntries(players.map((p) => [p, { done: 0, relayed: 0, missed: 0, strays: 0 }])),
    orders: [],
    nextOrderAt: {},
    nextOrderId: 1,
    nextControlId: 1,
    ready: [],
    countdownEndsAt: null,
    paused: null,
    codeFreeze,
    product,
    fallback,
    design: { status: product ? 'library' : 'waiting', providerUserId: null, taskId: null, attempt: 0 },
    speaker: { line: '', mood: 'calm' },
    log: [],
    nextLogId: 1,
    outcome: null,
    storm: null,
    stormFired: false,
    votes: {},
    decisions: [],
    pushbackMs: 0,
    intern: false,
    afterLine: null,
    plant: { flag: '', controlId: null, owner: null, planted: false, by: null },
    changeLog: [],
    incident: { status: 'waiting', startedAt: null, drainedAt: null, resolvedAt: null, resolvedBy: null, hints: 0 },
    postmortem: null,
  };
  s.plant.flag = pick(s, codeFreeze.pack.plantable).flag;
  const events: LaunchEvent[] = [
    { type: 'launch.world.created', actorUserId: null, payload: { players: players.length, product: product?.id ?? null, plant: s.plant.flag } },
  ];
  dealPanels(s, events);
  say(s, pick(s, lines(s).actStart), 'calm');
  info(s, `${actTitle(s)}: look over your panel, then press Ready.`);
  return { state: s, events };
}

/** Installs the product for acts 2+ (written by the AI during Act 1, or built in). */
export function installProduct(state: LaunchState, ref: ProductRef): LaunchResult {
  const s = clone(state);
  if (ref.source === 'ai' && (s.act !== 1 || isTerminal(s.phase))) {
    throw new LaunchNightError('invalid_state', 'Too late for a new product: Act 1 is over');
  }
  const events: LaunchEvent[] = [{ type: 'launch.product.installed', actorUserId: null, payload: { source: ref.source, id: ref.id } }];
  s.product = ref;
  s.design = { ...s.design, status: ref.source === 'ai' ? 'ai' : 'library' };
  // Between acts with the stand-in panels dealt: deal from the real product instead.
  if (s.phase === 'between' && s.act >= 2) dealPanels(s, events);
  s.version++;
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applyLaunchAction(state: LaunchState, userId: string, action: LaunchAction, now: number, online: ReadonlySet<string>): LaunchResult {
  if (!state.players.includes(userId)) throw new LaunchNightError('forbidden', 'You joined after the launch started');
  const s = clone(state);
  const events: LaunchEvent[] = [];
  switch (action.type) {
    case 'set':
      setControl(s, userId, action.controlId, action.value, now, events);
      break;
    case 'ready':
      if (s.phase !== 'between') throw new LaunchNightError('invalid_state', 'Nothing to get ready for right now');
      if (standupOpen(s) && !s.votes[userId]) throw new LaunchNightError('invalid_state', 'Vote at the stand-up first');
      markReady(s, userId, events);
      maybeStartCountdown(s, now, online, events);
      break;
    case 'vote':
      if (!standupOpen(s)) throw new LaunchNightError('invalid_state', 'There is no stand-up right now');
      if (s.votes[userId] !== action.option) {
        s.votes[userId] = action.option;
        events.push({ type: 'launch.vote', actorUserId: userId, payload: { option: action.option } });
      }
      markReady(s, userId, events);
      maybeStartCountdown(s, now, online, events);
      break;
    case 'pause':
      if (s.phase !== 'running' && s.phase !== 'countdown') throw new LaunchNightError('invalid_state', 'There is no act to pause');
      if (s.paused) throw new LaunchNightError('invalid_state', 'Already paused');
      pause(s, 'player', userId, now, events);
      break;
    case 'resume':
      if (!s.paused) throw new LaunchNightError('invalid_state', 'Nothing is paused');
      if (onlineCrew(s, online).length < R.minOnline) throw new LaunchNightError('invalid_state', `Need at least ${R.minOnline} of the team online to carry on`);
      resume(s, userId, now, events);
      break;
  }
  s.version++;
  return { state: s, events };
}

function setControl(s: LaunchState, userId: string, controlId: string, value: number, now: number, events: LaunchEvent[]): void {
  if (s.phase !== 'running') throw new LaunchNightError('invalid_state', 'The act is not running');
  if (s.paused) throw new LaunchNightError('invalid_state', 'The act is paused');
  const control = s.panels[userId]?.find((c) => c.id === controlId);
  if (!control) throw new LaunchNightError('invalid_action', 'That control is not on your panel');
  if (value > ENGINE_CONTROL_MAX[control.kind] || (control.kind === 'button' && value !== 1)) {
    throw new LaunchNightError('invalid_action', 'That control does not go there');
  }
  if (control.kind !== 'button') {
    if (control.value === value) return; // no change, no penalty
    control.value = value;
  }
  events.push({ type: 'launch.control.set', actorUserId: userId, payload: { controlId, value } });

  // The planted flag flipped back during the incident: root cause found.
  if (controlId === s.plant.controlId && s.incident.status === 'active' && value === 0) {
    resolveIncident(s, userId, now, events);
    return;
  }

  const fixed = s.storm?.fixes.some((f) => f.controlId === controlId && f.target === value) ?? false;
  const order = s.orders.find((o) => partOf(o, controlId)?.target === value);
  // Half of a merge conflict is no mistake: the order completes when both are right at once.
  if (order && orderSatisfied(s, order)) completeOrder(s, order, now, events);
  if (fixed) checkStorm(s, now, events);
  if (order || fixed) return;
  // Flipping the planted flag ON yourself during the code freeze plants it (and is still a stray).
  if (controlId === s.plant.controlId && s.act === 1 && !s.plant.planted && value === 1) plantFlag(s, userId, events);
  else if (s.act === 1 && control.kind === 'switch') s.changeLog.push({ by: userId, name: control.name, on: value === 1 });
  s.uptime = Math.max(0, s.uptime - R.strayPenalty);
  s.stats[userId]!.strays++;
  events.push({ type: 'launch.stray', actorUserId: userId, payload: { controlId, uptime: s.uptime } });
  if (s.uptime <= 0) lose(s, 'The team clicked the site into the ground.', events);
}

function partOf(o: Order, controlId: string): OrderPart | null {
  if (o.controlId === controlId) return { owner: o.owner, controlId: o.controlId, target: o.target };
  return o.second?.controlId === controlId ? o.second : null;
}

/** All of the order's controls are where it wants them (a button counts the moment it is pressed). */
function orderSatisfied(s: LaunchState, o: Order): boolean {
  if (!o.second) return true;
  return findControl(s, o.controlId)?.value === o.target && findControl(s, o.second.controlId)?.value === o.second.target;
}

function completeOrder(s: LaunchState, order: Order, now: number, events: LaunchEvent[]): void {
  s.orders = s.orders.filter((o) => o.id !== order.id);
  // The code freeze's change log: every flag an order flipped. One of them is the planted one.
  if (s.act === 1) {
    for (const part of [{ owner: order.owner, controlId: order.controlId, target: order.target }, ...(order.second ? [order.second] : [])]) {
      const c = findControl(s, part.controlId);
      if (!c || c.kind !== 'switch') continue;
      if (order.plant) plantFlag(s, part.owner, events);
      else s.changeLog.push({ by: part.owner, name: c.name, on: part.target === 1 });
    }
  }
  s.progress += order.second ? R.mergeProgress : 1;
  s.stats[order.owner]!.done++;
  if (order.second) s.stats[order.second.owner]!.done++;
  s.stats[order.holder]!.relayed++;
  s.nextOrderAt[order.holder] = now + R.nextOrderGapMs;
  events.push({ type: 'launch.order.done', actorUserId: order.owner, payload: { orderId: order.id, holder: order.holder, progress: s.progress } });
  if (order.second) log(s, 'done', "$owner and $second resolved $holder's merge conflict", order);
  else log(s, 'done', order.holder === order.owner ? '$owner sorted their own order' : "$owner did $holder's order", order);
  if (s.progress >= s.target && !incidentOpen(s)) clearAct(s, now, events);
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------

/** Advances timers: countdown, expiries, new orders, team checks. Returns null if nothing changed. */
export function tickLaunch(state: LaunchState, now: number, online: ReadonlySet<string>): LaunchResult | null {
  if (state.phase === 'between') {
    // Everyone still here is ready (the last holdout may have dropped off): go.
    if (state.ready.length === 0) return null;
    const s = clone(state);
    const events: LaunchEvent[] = [];
    maybeStartCountdown(s, now, online, events);
    if (events.length === 0) return null;
    s.version++;
    return { state: s, events };
  }
  if (state.paused || (state.phase !== 'countdown' && state.phase !== 'running')) return null;
  const s = clone(state);
  const events: LaunchEvent[] = [];

  if (onlineCrew(s, online).length < R.minOnline) {
    pause(s, 'crew', null, now, events);
  } else if (s.phase === 'countdown') {
    if (s.countdownEndsAt !== null && now >= s.countdownEndsAt) startAct(s, now, online, events);
  } else {
    // Orders nobody can reach any more are withdrawn without penalty.
    for (const o of [...s.orders]) {
      if (!online.has(o.holder) || !online.has(o.owner) || (o.second && !online.has(o.second.owner))) {
        s.orders = s.orders.filter((x) => x.id !== o.id);
        s.nextOrderAt[o.holder] = now + R.nextOrderGapMs;
        events.push({ type: 'launch.order.withdrawn', actorUserId: null, payload: { orderId: o.id } });
      }
    }
    for (const o of [...s.orders].sort((a, b) => a.deadline - b.deadline)) {
      if (s.phase !== 'running' || o.deadline > now) continue;
      s.orders = s.orders.filter((x) => x.id !== o.id);
      s.nextOrderAt[o.holder] = now + R.nextOrderGapMs;
      if (s.intern) {
        s.intern = false;
        events.push({ type: 'launch.intern.used', actorUserId: o.holder, payload: { orderId: o.id } });
        log(s, 'info', "$holder's order ran out, but the intern caught it", o);
        continue;
      }
      s.uptime = Math.max(0, s.uptime - R.missPenalty);
      s.stats[o.holder]!.missed++;
      events.push({ type: 'launch.order.missed', actorUserId: o.holder, payload: { orderId: o.id, uptime: s.uptime } });
      log(s, 'missed', "$holder's order timed out", o);
      if (s.uptime <= 0) lose(s, 'Too many orders timed out and the site went down.', events);
      else if (s.uptime <= launchUptimeShare(s.uptimeMax, LAUNCH_LOW_UPTIME_PERCENT)) say(s, pick(s, lines(s).lowUptime), 'panic');
    }
    if (s.phase === 'running') tickIncident(s, now, online, events);
    if (s.phase === 'running' && s.storm) {
      s.storm.fixes = s.storm.fixes.filter((f) => online.has(f.owner));
      if (now >= s.storm.endsAt) failStorm(s, now, events);
      else checkStorm(s, now, events);
    } else if (s.phase === 'running' && shouldStartStorm(s)) {
      startStorm(s, now, online, events);
    }
    // Once the act's orders are done and only the incident holds it open, no new orders: everyone on the incident.
    const waitingOnIncident = incidentOpen(s) && s.progress >= s.target;
    if (s.phase === 'running' && !s.storm && !waitingOnIncident) {
      for (const p of onlineCrew(s, online)) {
        if (s.orders.some((o) => o.holder === p)) continue;
        if (now < (s.nextOrderAt[p] ?? 0)) continue;
        issueOrder(s, p, now, online, events);
      }
    }
  }
  if (events.length === 0) return null;
  s.version++;
  return { state: s, events };
}

function markReady(s: LaunchState, userId: string, events: LaunchEvent[]): void {
  if (s.ready.includes(userId)) return;
  s.ready.push(userId);
  events.push({ type: 'launch.ready', actorUserId: userId, payload: { act: s.act } });
}

/** Between acts after the first, the team holds a stand-up and votes. */
export function standupOpen(s: LaunchState): boolean {
  return s.phase === 'between' && s.act >= 2;
}

function maybeStartCountdown(s: LaunchState, now: number, online: ReadonlySet<string>, events: LaunchEvent[]): void {
  const crew = onlineCrew(s, online);
  if (crew.length < Math.min(R.minOnline, s.players.length)) return;
  if (!crew.every((p) => s.ready.includes(p))) return;
  if (standupOpen(s)) decideStandup(s, events);
  s.phase = 'countdown';
  s.countdownEndsAt = now + R.countdownMs;
  events.push({ type: 'launch.countdown.started', actorUserId: null, payload: { act: s.act } });
}

function startAct(s: LaunchState, now: number, online: ReadonlySet<string>, events: LaunchEvent[]): void {
  const crew = onlineCrew(s, online);
  s.phase = 'running';
  s.countdownEndsAt = null;
  s.progress = 0;
  s.target = R.ordersPerPlayer[s.act - 1]! * Math.max(crew.length, R.minOnline);
  s.orders = [];
  s.ready = [];
  // Stagger the first orders so they don't all land at once.
  crew.forEach((p, i) => (s.nextOrderAt[p] = now + 300 + i * 450));
  events.push({ type: 'launch.act.started', actorUserId: null, payload: { act: s.act, target: s.target, crew: crew.length } });
  say(s, s.afterLine ?? pick(s, lines(s).actStart), 'shouting');
  s.afterLine = null;
}

function issueOrder(s: LaunchState, holder: string, now: number, online: ReadonlySet<string>, events: LaunchEvent[]): void {
  if (shouldPlant(s, online)) {
    issuePlantOrder(s, holder, now, events);
    return;
  }
  const taken = new Set(s.orders.flatMap((o) => (o.second ? [o.controlId, o.second.controlId] : [o.controlId])));
  // The planted flag is never part of an ordinary order: only the plant and the fix touch it.
  const free = (owner: string) =>
    (s.panels[owner] ?? []).filter((c) => !taken.has(c.id) && c.id !== s.plant.controlId).map((c) => ({ owner, c }));
  const others = s.players.filter((p) => p !== holder && online.has(p)).flatMap(free);
  const mine = free(holder);
  const pool = others.length > 0 && (mine.length === 0 || rand(s) < R.otherPanelShare) ? others : mine;
  if (pool.length === 0) return;
  const { owner, c } = pool[Math.floor(rand(s) * pool.length)]!;
  const totalMs = R.orderMsPerAct[s.act - 1]! + s.pushbackMs;
  const order: Order = { id: s.nextOrderId++, holder, owner, controlId: c.id, target: targetFor(s, c), totalMs, deadline: now + totalMs };

  // Merge conflict (a second control on another panel, both right at once), or CEO speak.
  const roll = rand(s);
  const mergeShare = R.mergeShare[s.act - 1] ?? 0;
  if (roll >= mergeShare && roll < mergeShare + (R.ceoShare[s.act - 1] ?? 0)) order.ceo = true;
  if (roll < mergeShare) {
    const partners = s.players
      .filter((p) => p !== owner && online.has(p))
      .flatMap(free)
      .filter((x) => x.c.kind !== 'button' && x.c.id !== c.id);
    if (c.kind !== 'button' && partners.length > 0) {
      const p2 = pick(s, partners);
      order.second = { owner: p2.owner, controlId: p2.c.id, target: targetFor(s, p2.c) };
      order.totalMs = Math.round(totalMs * R.mergeTimeFactor);
      order.deadline = now + order.totalMs;
    }
  }
  s.orders.push(order);
  events.push({
    type: 'launch.order.issued',
    actorUserId: null,
    payload: { orderId: order.id, holder, owner, controlId: c.id, target: order.target, second: order.second ?? null, ceo: !!order.ceo },
  });
}

// ---------------------------------------------------------------------------
// The plant (Act 1) and the incident (Act 3)
// ---------------------------------------------------------------------------

/** Act 1, far enough in, the planted flag not flipped yet and no order for it open: this order plants it. */
function shouldPlant(s: LaunchState, online: ReadonlySet<string>): boolean {
  const p = s.plant;
  return (
    s.act === 1 &&
    !p.planted &&
    !!p.controlId &&
    !!p.owner &&
    online.has(p.owner) &&
    s.target > 0 &&
    s.progress >= Math.ceil(s.target * R.plantAtShare) &&
    !s.orders.some((o) => o.plant)
  );
}

function issuePlantOrder(s: LaunchState, holder: string, now: number, events: LaunchEvent[]): void {
  const totalMs = R.orderMsPerAct[0]! + s.pushbackMs;
  const order: Order = { id: s.nextOrderId++, holder, owner: s.plant.owner!, controlId: s.plant.controlId!, target: 1, totalMs, deadline: now + totalMs, plant: true };
  s.orders.push(order);
  events.push({
    type: 'launch.order.issued',
    actorUserId: null,
    payload: { orderId: order.id, holder, owner: order.owner, controlId: order.controlId, target: 1, second: null, plant: true },
  });
}

/** The planted flag is now ON. Nobody is told; it's one more line in the change log. */
function plantFlag(s: LaunchState, by: string | null, events: LaunchEvent[]): void {
  s.plant.planted = true;
  s.plant.by = by;
  s.changeLog.push({ by, name: s.plant.flag, on: true });
  events.push({ type: 'launch.flag.planted', actorUserId: by, payload: { flag: s.plant.flag, controlId: s.plant.controlId } });
}

/** The Act 3 incident is open: uptime drains and the act can't finish. */
export function incidentOpen(s: LaunchState): boolean {
  return s.incident.status === 'active';
}

/** The incident's title and symptom: the product's own version, or the planted flag's. */
export function incidentText(s: LaunchState): { title: string; symptom: string } {
  const own = s.product?.product.incident;
  if (own) return own;
  const entry = s.codeFreeze.pack.plantable.find((x) => x.flag === s.plant.flag);
  return { title: entry?.title ?? 'Something is very wrong', symptom: entry?.symptom ?? 'Production is melting and nobody knows why.' };
}

/** The hint for the given level: whose panel (1), then the flag itself (2). User ids stay as @placeholders. */
export function incidentHint(s: LaunchState, level: number): string | null {
  if (level <= 0 || !s.plant.owner) return null;
  if (level === 1) return `Dashboards say it's something on @${s.plant.owner}'s panel. Check the change log!`;
  return `It's ${s.plant.flag}! Flip it back OFF!`;
}

function tickIncident(s: LaunchState, now: number, online: ReadonlySet<string>, events: LaunchEvent[]): void {
  const inc = s.incident;
  if (s.act === R.incidentAct && inc.status === 'waiting' && s.target > 0 && s.progress >= Math.ceil(s.target * R.incidentAtShare)) {
    const flag = s.plant.controlId ? findControl(s, s.plant.controlId) : null;
    if (!flag || flag.value !== 1) {
      // Someone flipped it back without knowing why: the incident never happens.
      inc.status = 'prevented';
      events.push({ type: 'launch.incident.prevented', actorUserId: null, payload: { flag: s.plant.flag } });
      info(s, 'Quiet dashboards. Whatever was going to break tonight, someone already fixed it without noticing.');
      return;
    }
    inc.status = 'active';
    inc.startedAt = now;
    inc.drainedAt = now;
    const text = incidentText(s);
    events.push({ type: 'launch.incident.started', actorUserId: null, payload: { flag: s.plant.flag } });
    say(s, `INCIDENT: ${text.title}! ${text.symptom} Something changed in the code freeze. Find it!`, 'panic');
    info(s, `Incident: ${text.title}. Uptime is draining until someone finds the cause.`);
    return;
  }
  if (inc.status !== 'active') return;

  // The flag's owner is offline: move it to someone who can flip it.
  const owner = s.plant.owner;
  if (owner && !online.has(owner) && s.plant.controlId) {
    const to = s.players.find((p) => online.has(p));
    const control = s.panels[owner]?.find((c) => c.id === s.plant.controlId);
    if (to && control) {
      s.panels[owner] = s.panels[owner]!.filter((c) => c.id !== control.id);
      s.panels[to] = [...(s.panels[to] ?? []), control];
      s.plant.owner = to;
      events.push({ type: 'launch.incident.moved', actorUserId: null, payload: { from: owner, to } });
      info(s, `@${owner} is offline: their ${control.name} flag moved to @${to}'s panel.`);
    }
  }

  while (inc.drainedAt !== null && now - inc.drainedAt >= R.incidentDrainEveryMs && s.phase === 'running') {
    inc.drainedAt += R.incidentDrainEveryMs;
    s.uptime = Math.max(0, s.uptime - R.incidentDrain);
    if (s.uptime <= 0) lose(s, 'The incident drained the last of the uptime.', events);
  }
  if (s.phase !== 'running') return;
  const level = R.incidentHintMs.filter((ms) => now - inc.startedAt! >= ms).length;
  if (level > inc.hints) {
    inc.hints = level;
    events.push({ type: 'launch.incident.hint', actorUserId: null, payload: { level } });
    say(s, incidentHint(s, level)!, 'panic');
  }
}

function resolveIncident(s: LaunchState, by: string, now: number, events: LaunchEvent[]): void {
  const inc = s.incident;
  inc.status = 'resolved';
  inc.resolvedAt = now;
  inc.resolvedBy = by;
  s.progress += R.incidentBonus;
  const tookS = Math.round((now - (inc.startedAt ?? now)) / 1000);
  events.push({ type: 'launch.incident.resolved', actorUserId: by, payload: { flag: s.plant.flag, ms: now - (inc.startedAt ?? now), hints: inc.hints } });
  say(s, `Root cause found: ${s.plant.flag}, flipped during the code freeze. Graphs are recovering!`, 'cheer');
  log(s, 'done', `@${by} flipped ${s.plant.flag} back OFF after ${tookS} s: incident resolved`);
  if (s.progress >= s.target) clearAct(s, now, events);
}

/** Any value but the one the control has now (a button: pressed). */
function targetFor(s: LaunchState, c: Control): number {
  if (c.kind === 'button') return 1;
  const choices = Array.from({ length: ENGINE_CONTROL_MAX[c.kind] + 1 }, (_, v) => v).filter((v) => v !== c.value);
  return choices[Math.floor(rand(s) * choices.length)]!;
}

// ---------------------------------------------------------------------------
// The pager storm (once, in the last act) and the stand-up
// ---------------------------------------------------------------------------

function shouldStartStorm(s: LaunchState): boolean {
  return !s.stormFired && s.act === R.stormAct && s.target > 0 && s.progress >= Math.ceil(s.target * R.stormAtShare);
}

function startStorm(s: LaunchState, now: number, online: ReadonlySet<string>, events: LaunchEvent[]): void {
  s.stormFired = true;
  const crew = onlineCrew(s, online);
  const options = STORMS.map((e) => ({
    e,
    fixes: crew.flatMap((p) =>
      (s.panels[p] ?? []).filter((c) => c.kind === e.control).map((c) => ({ owner: p, controlId: c.id, target: e.target, value: c.value })),
    ),
  })).filter((o) => o.fixes.filter((f) => f.value !== o.e.target).length >= Math.min(2, crew.length));
  if (options.length === 0) return; // nothing on the panels to page anyone about
  const { e, fixes } = pick(s, options);
  s.storm = {
    kind: e.kind,
    endsAt: now + R.stormMs,
    totalMs: R.stormMs,
    fixes: fixes.map(({ owner, controlId, target }) => ({ owner, controlId, target })),
  };
  // Orders stand still while everyone deals with the pager.
  for (const o of s.orders) o.deadline += R.stormMs;
  events.push({ type: 'launch.storm.started', actorUserId: null, payload: { kind: e.kind, controls: fixes.length } });
  say(s, `PAGER STORM! ${e.text} Everyone, fix your own panel!`, 'panic');
  info(s, `Pager storm: ${e.text}`);
}

export function stormText(kind: StormKind): string {
  return STORMS.find((e) => e.kind === kind)!.text;
}

export function stormFixed(s: LaunchState, f: OrderPart): boolean {
  return findControl(s, f.controlId)?.value === f.target;
}

function checkStorm(s: LaunchState, now: number, events: LaunchEvent[]): void {
  const st = s.storm;
  if (!st || !st.fixes.every((f) => stormFixed(s, f))) return;
  endStorm(s, now);
  s.progress += R.stormBonus;
  events.push({ type: 'launch.storm.handled', actorUserId: null, payload: { kind: st.kind, msLeft: st.endsAt - now } });
  say(s, 'Pagers are quiet. Back to your orders!', 'cheer');
  log(s, 'done', `Pager storm handled with ${Math.ceil((st.endsAt - now) / 1000)} s to spare`);
  if (s.progress >= s.target && !incidentOpen(s)) clearAct(s, now, events);
}

function failStorm(s: LaunchState, now: number, events: LaunchEvent[]): void {
  const st = s.storm!;
  endStorm(s, now);
  const penalty = launchUptimeShare(s.uptimeMax, R.stormPenalty);
  s.uptime = Math.max(0, s.uptime - penalty);
  events.push({ type: 'launch.storm.failed', actorUserId: null, payload: { kind: st.kind, uptime: s.uptime } });
  log(s, 'missed', `The pager storm wasn't handled in time (−${penalty} uptime)`);
  if (s.uptime <= 0) lose(s, 'The pager storm took the site down.', events);
  else say(s, pick(s, lines(s).lowUptime), 'panic');
}

/** Ends the storm; orders get back only the time it actually took. */
function endStorm(s: LaunchState, now: number): void {
  const unused = Math.max(0, s.storm!.endsAt - now);
  for (const o of s.orders) o.deadline -= unused;
  s.storm = null;
}

/** The most-voted option (ties broken by the seeded generator). No votes, no decision. */
function decideStandup(s: LaunchState, events: LaunchEvent[]): void {
  const counts = new Map<LaunchStandupId, number>();
  for (const r of Object.values(s.votes)) counts.set(r, (counts.get(r) ?? 0) + 1);
  s.votes = {};
  if (counts.size === 0) return;
  const best = Math.max(...counts.values());
  const tied = LAUNCH_STANDUPS.filter((r) => counts.get(r) === best);
  const option = tied.length === 1 ? tied[0]! : pick(s, tied);
  if (option === 'hotfix') s.uptime = Math.min(s.uptimeMax, s.uptime + launchUptimeShare(s.uptimeMax, R.hotfixUptime));
  if (option === 'pushback') s.pushbackMs = R.pushbackMs;
  if (option === 'intern') s.intern = true;
  const text = standupFor(s)?.options[option];
  const title = text?.title ?? option;
  s.decisions.push({ beforeAct: s.act, option, title });
  s.afterLine = text?.after ?? null;
  events.push({ type: 'launch.standup.decided', actorUserId: null, payload: { option, votes: best, uptime: s.uptime } });
  info(s, `Stand-up: ${title}.`);
}

function clearAct(s: LaunchState, now: number, events: LaunchEvent[]): void {
  s.orders = [];
  s.storm = null;
  s.pushbackMs = 0;
  s.votes = {};
  events.push({ type: 'launch.act.cleared', actorUserId: null, payload: { act: s.act, uptime: s.uptime } });
  if (s.act >= R.acts) {
    s.phase = 'victory';
    s.outcome = { result: 'victory', reason: lines(s).won };
    say(s, lines(s).won, 'cheer');
    writeTemplatePostmortem(s);
    events.push({ type: 'launch.ended', actorUserId: null, payload: { result: 'victory', uptime: s.uptime } });
    return;
  }
  say(s, pick(s, lines(s).cleared), 'cheer');
  if (s.act === 1 && !s.plant.planted && s.plant.controlId) {
    // Nobody got round to it: the flag flips anyway, and nobody remembers who did it.
    const flag = findControl(s, s.plant.controlId);
    if (flag) flag.value = 1;
    plantFlag(s, null, events);
  }
  if (s.act === 1 && !s.product && s.fallback) {
    // The host's AI didn't deliver during Act 1: launch the built-in product.
    s.product = s.fallback;
    s.design = { ...s.design, status: 'library' };
    events.push({ type: 'launch.product.installed', actorUserId: null, payload: { source: s.fallback.source, id: s.fallback.id, late: true } });
  }
  s.act++;
  s.phase = 'between';
  s.ready = [];
  s.progress = 0;
  s.target = 0;
  s.nextOrderAt = {};
  dealPanels(s, events);
  info(s, `Act ${s.act - 1} done. Next: ${actTitle(s)}. Stand-up first: look over your new panel and vote.`);
  void now;
}

function lose(s: LaunchState, reason: string, events: LaunchEvent[]): void {
  s.phase = 'defeat';
  s.orders = [];
  s.storm = null;
  s.outcome = { result: 'defeat', reason: `${reason} ${lines(s).lost}` };
  say(s, lines(s).lost, 'gloom');
  writeTemplatePostmortem(s);
  events.push({ type: 'launch.ended', actorUserId: null, payload: { result: 'defeat', act: s.act } });
}

function pause(s: LaunchState, reason: 'player' | 'crew' | 'restart', by: string | null, now: number, events: LaunchEvent[]): void {
  s.paused = { reason, by, at: now };
  events.push({ type: 'launch.paused', actorUserId: by, payload: { reason } });
}

function resume(s: LaunchState, by: string, now: number, events: LaunchEvent[]): void {
  const gap = Math.max(0, now - s.paused!.at);
  for (const o of s.orders) o.deadline += gap;
  for (const p of Object.keys(s.nextOrderAt)) s.nextOrderAt[p]! += gap;
  if (s.countdownEndsAt !== null) s.countdownEndsAt += gap;
  if (s.storm) s.storm.endsAt += gap;
  if (s.incident.status === 'active') {
    s.incident.startedAt! += gap;
    s.incident.drainedAt! += gap;
  }
  s.paused = null;
  events.push({ type: 'launch.resumed', actorUserId: by, payload: { pausedMs: gap } });
}

/** Pauses a running act (used after a host restart). */
export function pauseForRestart(state: LaunchState, now: number): LaunchResult | null {
  if (state.paused || (state.phase !== 'running' && state.phase !== 'countdown')) return null;
  const s = clone(state);
  const events: LaunchEvent[] = [];
  pause(s, 'restart', null, now, events);
  s.version++;
  return { state: s, events };
}

/** Records the host's AI being asked (or no longer being asked) to write the product. */
export function setDesign(state: LaunchState, design: Design, event?: LaunchEvent): LaunchResult {
  const s = clone(state);
  s.design = design;
  s.version++;
  return { state: s, events: event ? [event] : [] };
}

/** The AI won't deliver (failed twice, or no AI): the built-in product takes acts 2+. */
export function useFallbackProduct(state: LaunchState, reason: string): LaunchResult | null {
  if (state.product || !state.fallback) return null;
  const s = clone(state);
  const fallback = state.fallback;
  const events: LaunchEvent[] = [
    { type: 'launch.product.failed', actorUserId: null, payload: { reason, taskId: s.design.taskId } },
    { type: 'launch.product.installed', actorUserId: null, payload: { source: fallback.source, id: fallback.id } },
  ];
  s.product = fallback;
  s.design = { ...s.design, status: 'library' };
  s.version++;
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// The post-mortem
// ---------------------------------------------------------------------------

export function productName(s: LaunchState): string {
  return s.product?.product.product.name ?? 'The platform';
}

/** The built-in post-mortem, from the facts alone. People appear as @placeholders. */
export function templatePostmortem(s: LaunchState): LaunchPostmortem {
  const name = productName(s);
  const won = s.phase === 'victory';
  const pct = Math.round((100 * s.uptime) / s.uptimeMax);
  const inc = s.incident;
  const took = inc.resolvedAt !== null && inc.startedAt !== null ? Math.round((inc.resolvedAt - inc.startedAt) / 1000) : null;
  const totals = s.players.map((p) => ({ p, ...s.stats[p]! }));
  const missed = totals.reduce((n, t) => n + t.missed, 0);
  const strays = totals.reduce((n, t) => n + t.strays, 0);
  const busiest = [...totals].sort((a, b) => b.done - a.done)[0];

  const well: string[] = [];
  if (took !== null) well.push(`@${inc.resolvedBy} flipped ${s.plant.flag} back and ended the incident after ${took} s.`);
  if (busiest && busiest.done > 0) well.push(`@${busiest.p} did ${busiest.done} orders on their own panel.`);
  if (s.decisions.length > 0) well.push(`The stand-ups decided: ${s.decisions.map((d) => d.title).join('; ')}.`.slice(0, 160));
  if (well.length === 0) well.push('Everyone turned up. That counts.');

  const wrong: string[] = [];
  if (missed > 0) wrong.push(`${missed} order${missed === 1 ? '' : 's'} timed out.`);
  if (strays > 0) wrong.push(`${strays} stray click${strays === 1 ? '' : 's'} on controls nobody asked for.`);
  if (inc.hints > 0) wrong.push(`Finding the root cause took ${inc.hints} hint${inc.hints === 1 ? '' : 's'}.`);
  if (wrong.length === 0) wrong.push('Nothing worth a meeting.');

  const by = s.plant.by ? `by @${s.plant.by}` : 'by someone nobody can remember';
  const rootCause =
    inc.status === 'resolved' || inc.status === 'active'
      ? `${s.plant.flag} was flipped ON during the code freeze ${by}, and nobody switched it back until the incident.`
      : inc.status === 'prevented'
        ? `${s.plant.flag} was flipped ON during the code freeze ${by}, but it was switched back before it could do any harm.`
        : `${s.plant.flag} was flipped ON during the code freeze ${by}. The night ended before anyone found out what it does.`;

  return {
    title: won ? `${name} survived launch night` : `${name} went down in act ${s.act}`,
    summary: won
      ? `The team kept ${name} up through all four acts and finished the night with ${pct}% uptime.`
      : `Uptime ran out during act ${s.act}, ${actTitle(s)}, after ${s.act - 1} act${s.act === 2 ? '' : 's'} survived.`,
    wentWell: well.slice(0, 3),
    wentWrong: wrong.slice(0, 3),
    rootCause,
    quote: won ? lines(s).won : lines(s).lost,
  };
}

function writeTemplatePostmortem(s: LaunchState): void {
  s.postmortem = { source: 'template', text: templatePostmortem(s), taskId: null, providerUserId: null };
}

/** The host's AI was asked to write the post-mortem. */
export function postmortemAsked(state: LaunchState, taskId: string, providerUserId: string): LaunchResult | null {
  if (!state.postmortem || state.postmortem.source !== 'template' || state.postmortem.taskId) return null;
  const s = clone(state);
  s.postmortem = { ...s.postmortem!, taskId, providerUserId };
  s.version++;
  return { state: s, events: [] };
}

/** The AI's post-mortem replaces the template (checked against the schema by the caller). */
export function setPostmortem(state: LaunchState, taskId: string, text: LaunchPostmortem): LaunchResult | null {
  if (!state.postmortem || state.postmortem.taskId !== taskId || state.postmortem.source === 'ai') return null;
  const s = clone(state);
  s.postmortem = { ...s.postmortem!, source: 'ai', text };
  s.version++;
  return { state: s, events: [{ type: 'launch.postmortem.written', actorUserId: null, payload: { taskId } }] };
}

/** The AI won't write it: the template stays (and stops showing "writing"). */
export function postmortemFailed(state: LaunchState, taskId: string): LaunchResult | null {
  if (!state.postmortem || state.postmortem.taskId !== taskId || state.postmortem.source === 'ai') return null;
  const s = clone(state);
  s.postmortem = { ...s.postmortem!, taskId: null };
  s.version++;
  return { state: s, events: [] };
}

// ---------------------------------------------------------------------------
// Panels and content
// ---------------------------------------------------------------------------

/** Act 1 is the code freeze; acts 2+ are the product (the code freeze stands in until it's installed). */
function activeControls(s: LaunchState): LaunchControls {
  return s.act >= 2 && s.product ? s.product.product.controls : s.codeFreeze.pack.controls;
}

export function lines(s: LaunchState): LaunchCodeFreeze['lines'] {
  return s.act >= 2 && s.product ? s.product.product.lines : s.codeFreeze.pack.lines;
}

/** Who is talking: the on-call lead during the code freeze, then the product's CTO. */
export function speakerName(s: LaunchState): string {
  return s.act >= 2 && s.product ? s.product.product.cto.name : s.codeFreeze.pack.lead.name;
}

export function actTitle(s: LaunchState): string {
  if (s.act === 1) return s.codeFreeze.pack.title;
  return s.product?.product.actTitles[s.act - 2] ?? `Act ${s.act}`;
}

/** The stand-up before the current act (acts 2-4). */
export function standupFor(s: LaunchState): LaunchProduct['standups'][number] | null {
  return s.act >= 2 ? (s.product?.product.standups[s.act - 2] ?? null) : null;
}

export function controlsPerPanel(act: number, crew: number): number {
  return Math.min(R.controlsPerAct[act - 1]!, Math.floor(R.maxControlsTotal / Math.max(1, crew)));
}

/** Gives every player a fresh panel from the act's content: mixed kinds, unique names. */
function dealPanels(s: LaunchState, events: LaunchEvent[]): void {
  const v = activeControls(s);
  // The planted flag stays on its owner's panel until the incident is over.
  const keep =
    s.act >= 2 && s.act <= R.incidentAct && s.plant.owner && (s.incident.status === 'waiting' || s.incident.status === 'active')
      ? (s.panels[s.plant.owner]?.find((c) => c.id === s.plant.controlId) ?? null)
      : null;
  const notKept = <T extends { name: string }>(list: T[]) => list.filter((c) => c.name !== keep?.name);
  const pools: Record<EngineControlKind, { name: string; buzz: string; stops?: string[] }[]> = {
    button: shuffle(s, notKept(v.button).map((c) => ({ ...c }))),
    switch: shuffle(s, notKept(v.switch).map((c) => ({ ...c }))),
    dial: shuffle(s, notKept(v.dial).map((c) => ({ ...c }))),
    lever: shuffle(s, notKept(v.lever).map((c) => ({ ...c }))),
    selector: shuffle(s, notKept(v.selector).map((c) => ({ ...c, stops: [...c.stops] }))),
  };
  const n = controlsPerPanel(s.act, s.players.length);
  s.panels = {};
  for (const p of s.players) {
    const kinds = panelKinds(s, n);
    const controls: Control[] = [];
    for (const want of kinds) {
      const kind = pools[want].length > 0 ? want : ENGINE_CONTROL_KINDS.find((k) => pools[k].length > 0);
      if (!kind) break;
      const { name, buzz, stops } = pools[kind].pop()!;
      const max = ENGINE_CONTROL_MAX[kind];
      const value = kind === 'button' ? 0 : Math.floor(rand(s) * (max + 1));
      controls.push({ id: `c${s.nextControlId++}`, name, buzz, kind, value, ...(stops ? { stops } : {}) });
    }
    s.panels[p] = controls;
  }
  if (keep && s.plant.owner) {
    const mine = s.panels[s.plant.owner]!;
    s.panels[s.plant.owner] = [...mine.slice(0, Math.max(0, mine.length - 1)), keep];
  } else if (s.act === 1) {
    placePlant(s);
  } else if (s.act > R.incidentAct || s.incident.status === 'resolved' || s.incident.status === 'prevented') {
    s.plant.controlId = null;
  }
  events.push({ type: 'launch.panels.dealt', actorUserId: null, payload: { act: s.act, perPanel: n } });
}

/** Act 1: make sure the planted flag is on someone's panel, switched OFF. */
function placePlant(s: LaunchState): void {
  const entry = s.codeFreeze.pack.controls.switch.find((c) => c.name === s.plant.flag);
  if (!entry) return;
  let owner = s.players.find((p) => s.panels[p]!.some((c) => c.name === entry.name)) ?? null;
  if (!owner) {
    // Not dealt: it takes the place of a seeded player's flag.
    const withFlag = s.players.filter((p) => s.panels[p]!.some((c) => c.kind === 'switch'));
    if (withFlag.length === 0) return;
    owner = pick(s, withFlag);
    const flag = s.panels[owner]!.find((c) => c.kind === 'switch')!;
    flag.name = entry.name;
    flag.buzz = entry.buzz;
  }
  const control = s.panels[owner]!.find((c) => c.name === entry.name)!;
  control.value = 0;
  s.plant.controlId = control.id;
  s.plant.owner = owner;
}

/** Every kind once (shuffled), then random extras, so panels look different but varied. */
function panelKinds(s: LaunchState, n: number): EngineControlKind[] {
  const kinds = shuffle(s, [...ENGINE_CONTROL_KINDS]);
  while (kinds.length < n) kinds.push(ENGINE_CONTROL_KINDS[Math.floor(rand(s) * ENGINE_CONTROL_KINDS.length)]!);
  return kinds.slice(0, n);
}

/** The holder's order text, with the second half of a merge conflict. */
export function orderTextFor(s: LaunchState, o: Order): string | null {
  const c = findControl(s, o.controlId);
  if (!c) return null;
  const first = orderText(o.ceo ? { ...c, name: buzzName(c.buzz) } : c, o.target);
  const c2 = o.second ? findControl(s, o.second.controlId) : null;
  if (!o.second || !c2) return first;
  const second = orderText(c2, o.second.target);
  return `${first} AND ${second.charAt(0).toLowerCase()}${second.slice(1)}`;
}

/** A control's jargon as it fits after "the": "the low-luminance experience" -> "low-luminance experience". */
export function buzzName(buzz: string): string {
  return buzz.replace(/^the\s+/i, '');
}

/** What the holder reads: "Switch the Dark Mode ON", "Slide the Fan Speed to HIGH". */
export function orderText(c: Pick<Control, 'name' | 'kind' | 'stops'>, target: number): string {
  switch (c.kind) {
    case 'button':
      return `Press the ${c.name}`;
    case 'switch':
      return `Switch the ${c.name} ${target ? 'ON' : 'OFF'}`;
    case 'dial':
      return `Scale the ${c.name} to ${target}`;
    case 'lever':
      return `Slide the ${c.name} to ${LAUNCH_SLIDER_STOPS[target] ?? target}`;
    case 'selector':
      return `Set the ${c.name} to ${c.stops?.[target] ?? target}`;
  }
}

export function controlLabels(c: Pick<Control, 'kind' | 'stops'>): string[] {
  switch (c.kind) {
    case 'button':
      return ['PRESS'];
    case 'switch':
      return ['OFF', 'ON'];
    case 'dial':
      return ['0', '1', '2', '3', '4'];
    case 'lever':
      return [...LAUNCH_SLIDER_STOPS];
    case 'selector':
      return c.stops ?? ['1', '2', '3'];
  }
}

export function findControl(s: LaunchState, controlId: string): Control | null {
  for (const p of s.players) {
    const c = s.panels[p]?.find((x) => x.id === controlId);
    if (c) return c;
  }
  return null;
}

export function isTerminal(phase: LaunchPhase): boolean {
  return phase === 'victory' || phase === 'defeat';
}

export function onlineCrew(s: LaunchState, online: ReadonlySet<string>): string[] {
  return s.players.filter((p) => online.has(p));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clone(s: LaunchState): LaunchState {
  return withDefaults(structuredClone(s));
}

/** Fills fields added after a game was saved (games saved before L2 have no incident). */
export function withDefaults(s: LaunchState): LaunchState {
  s.plant ??= { flag: '', controlId: null, owner: null, planted: true, by: null };
  s.changeLog ??= [];
  s.incident ??= { status: 'prevented', startedAt: null, drainedAt: null, resolvedAt: null, resolvedBy: null, hints: 0 };
  s.postmortem ??= null;
  return s;
}

/** mulberry32 on the state's rng word. */
function rand(s: LaunchState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shuffle<T>(s: LaunchState, items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand(s) * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function pick<T>(s: LaunchState, items: readonly T[]): T {
  return items[Math.floor(rand(s) * items.length)]!;
}

function say(s: LaunchState, line: string, mood: LaunchMood): void {
  s.speaker = { line, mood };
}

/** Log entries keep user ids as $owner/$holder placeholders; views fill in names. */
function log(s: LaunchState, kind: LaunchLogEntry['kind'], text: string, order?: Order): void {
  const filled = order
    ? text.replace('$owner', `@${order.owner}`).replace('$holder', `@${order.holder}`).replace('$second', `@${order.second?.owner ?? order.owner}`)
    : text;
  s.log = [...s.log, { id: s.nextLogId++, kind, text: filled }].slice(-LOG_KEEP);
}

function info(s: LaunchState, text: string): void {
  log(s, 'info', text);
}
