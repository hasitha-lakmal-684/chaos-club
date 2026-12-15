import {
  ENGINE_CONTROL_KINDS,
  ENGINE_CONTROL_MAX,
  ENGINE_LOW_HULL_PERCENT,
  ENGINE_REPAIR_TEXT,
  ENGINE_REPAIRS,
  ENGINE_RULES as R,
  LEVER_POSITIONS,
  engineHullMax,
  engineHullShare,
  type EngineAction,
  type EngineRepair,
  type EngineChiefMood,
  type EngineControlKind,
  type EngineDesignStatus,
  type EngineLogEntry,
  type EnginePhase,
  type EnginePlayerStats,
  type EngineVoyage,
} from '@chaos-club/shared-contracts';

/**
 * Engine Room Panic rules. Pure: (state, input, now) -> { state, events }. Randomness comes from
 * a seeded generator stored in the state, so a game replays the same way and survives restarts.
 * Every function clones the state first; callers keep their copy.
 */

export type EngineEventType =
  | 'engine.world.created'
  | 'engine.panels.dealt'
  | 'engine.ready'
  | 'engine.countdown.started'
  | 'engine.shift.started'
  | 'engine.order.issued'
  | 'engine.order.done'
  | 'engine.order.missed'
  | 'engine.order.withdrawn'
  | 'engine.control.set'
  | 'engine.stray'
  | 'engine.shift.cleared'
  | 'engine.paused'
  | 'engine.resumed'
  | 'engine.voyage.installed'
  | 'engine.voyage.requested'
  | 'engine.voyage.failed'
  | 'engine.vote'
  | 'engine.repair.applied'
  | 'engine.spare.used'
  | 'engine.emergency.started'
  | 'engine.emergency.handled'
  | 'engine.emergency.failed'
  | 'engine.ended';

export interface EngineEvent {
  type: EngineEventType;
  actorUserId: string | null;
  payload: Record<string, unknown>;
}

export interface EngineResult {
  state: EngineState;
  events: EngineEvent[];
}

export interface Control {
  id: string;
  name: string;
  kind: EngineControlKind;
  value: number;
  /** Selector stop names. */
  stops?: string[];
}

/** One control an order or the emergency wants at a value. */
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
  /** Two-hander: a second control, on another panel, that must be right at the same time. */
  second?: OrderPart;
  /** Static: the holder sees the control's name with letters missing. */
  garbled?: boolean;
}

export type EmergencyKind = 'switches-off' | 'switches-on' | 'levers-down' | 'dials-zero';

const EMERGENCIES: { kind: EmergencyKind; control: EngineControlKind; target: number; text: string }[] = [
  { kind: 'switches-off', control: 'switch', target: 0, text: 'All switches OFF!' },
  { kind: 'switches-on', control: 'switch', target: 1, text: 'All switches ON!' },
  { kind: 'levers-down', control: 'lever', target: 2, text: 'All levers DOWN!' },
  { kind: 'dials-zero', control: 'dial', target: 0, text: 'All dials to 0!' },
];

export interface VoyageRef {
  source: 'built-in' | 'library' | 'ai';
  id: string;
  voyage: EngineVoyage;
}

export interface EngineState {
  version: number;
  rng: number;
  phase: EnginePhase;
  shift: number;
  hull: number;
  /** Full hull for this crew (engineHullMax). */
  hullMax: number;
  progress: number;
  target: number;
  /** The crew, in join order. */
  players: string[];
  panels: Record<string, Control[]>;
  stats: Record<string, EnginePlayerStats>;
  orders: Order[];
  /** When each player may get their next order. */
  nextOrderAt: Record<string, number>;
  nextOrderId: number;
  nextControlId: number;
  ready: string[];
  countdownEndsAt: number | null;
  paused: { reason: 'player' | 'crew' | 'restart'; by: string | null; at: number } | null;
  /** Shift 1's content. */
  shakedown: VoyageRef;
  /** Shifts 2+ (null until a voyage is installed; the shakedown stands in). */
  voyage: VoyageRef | null;
  chief: { line: string; mood: EngineChiefMood };
  log: EngineLogEntry[];
  nextLogId: number;
  outcome: { result: 'victory' | 'defeat'; reason: string } | null;
  /** Everyone's alarm: every listed control must reach its target before endsAt. */
  emergency: { kind: EmergencyKind; endsAt: number; totalMs: number; fixes: OrderPart[] } | null;
  /** The voyage's one emergency has happened (or had nothing to work with). */
  emergencyFired: boolean;
  /** Between shifts (after the first): each player's repair vote. */
  votes: Record<string, EngineRepair>;
  /** Extra time on every order this shift (the "slower clocks" repair). */
  slowerClocksMs: number;
  /** The next order that runs out costs nothing (the "spare hand" repair). */
  spareHand: boolean;
  /** The built-in voyage used for shifts 2+ if the host's AI doesn't deliver one in time. */
  fallback: VoyageRef | null;
  /** The host's AI designing the voyage during shift 1 (see EngineDesignStatus). */
  design: Design;
}

export interface Design {
  status: EngineDesignStatus;
  /** Whose seat (bridge) is designing it. */
  providerUserId: string | null;
  taskId: string | null;
  /** 1 for the first request, 2 for the one retry. */
  attempt: number;
}

export class EngineRoomError extends Error {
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

export function createEngineWorld(
  players: string[],
  seed: number,
  shakedown: VoyageRef,
  voyage: VoyageRef | null,
  now: number,
  fallback: VoyageRef | null = null,
): EngineResult {
  if (players.length < 1) throw new EngineRoomError('invalid_state', 'Engine Room Panic needs a crew');
  const s: EngineState = {
    version: 1,
    rng: seed | 0,
    phase: 'between',
    shift: 1,
    hull: engineHullMax(players.length),
    hullMax: engineHullMax(players.length),
    progress: 0,
    target: 0,
    players: [...players],
    panels: {},
    stats: Object.fromEntries(players.map((p) => [p, { done: 0, relayed: 0, missed: 0, strays: 0 }])),
    orders: [],
    nextOrderAt: {},
    nextOrderId: 1,
    nextControlId: 1,
    ready: [],
    countdownEndsAt: null,
    paused: null,
    shakedown,
    voyage,
    chief: { line: '', mood: 'calm' },
    log: [],
    nextLogId: 1,
    outcome: null,
    emergency: null,
    emergencyFired: false,
    votes: {},
    slowerClocksMs: 0,
    spareHand: false,
    fallback,
    design: { status: voyage ? 'library' : 'waiting', providerUserId: null, taskId: null, attempt: 0 },
  };
  const events: EngineEvent[] = [
    { type: 'engine.world.created', actorUserId: null, payload: { players: players.length, shakedown: shakedown.id, voyage: voyage?.id ?? null } },
  ];
  dealPanels(s, events);
  say(s, pick(s, activeVoyage(s).lines.shiftStart), 'calm');
  info(s, `${shiftTitle(s)}: look over your panel, then press Ready.`);
  void now;
  return { state: s, events };
}

/** Installs the voyage for shifts 2+ (e.g. written by the AI during shift 1). */
export function installVoyage(state: EngineState, ref: VoyageRef): EngineResult {
  const s = clone(state);
  if (ref.source === 'ai' && (s.shift !== 1 || isTerminal(s.phase))) {
    throw new EngineRoomError('invalid_state', 'Too late for a new voyage: shift 1 is over');
  }
  const events: EngineEvent[] = [{ type: 'engine.voyage.installed', actorUserId: null, payload: { source: ref.source, id: ref.id } }];
  s.voyage = ref;
  s.design = { ...s.design, status: ref.source === 'ai' ? 'ai' : 'library' };
  // Between shifts with the stand-in panels dealt: deal from the real voyage instead.
  if (s.phase === 'between' && s.shift >= 2) dealPanels(s, events);
  s.version++;
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------

export function applyEngineAction(state: EngineState, userId: string, action: EngineAction, now: number, online: ReadonlySet<string>): EngineResult {
  if (!state.players.includes(userId)) throw new EngineRoomError('forbidden', 'You joined after the voyage started');
  const s = clone(state);
  const events: EngineEvent[] = [];
  switch (action.type) {
    case 'set':
      setControl(s, userId, action.controlId, action.value, now, events);
      break;
    case 'ready':
      if (s.phase !== 'between') throw new EngineRoomError('invalid_state', 'Nothing to get ready for right now');
      if (workshopOpen(s) && !s.votes[userId]) throw new EngineRoomError('invalid_state', 'Pick a repair first');
      markReady(s, userId, events);
      maybeStartCountdown(s, now, online, events);
      break;
    case 'vote':
      if (!workshopOpen(s)) throw new EngineRoomError('invalid_state', 'There is nothing to vote on right now');
      if (s.votes[userId] !== action.repair) {
        s.votes[userId] = action.repair;
        events.push({ type: 'engine.vote', actorUserId: userId, payload: { repair: action.repair } });
      }
      markReady(s, userId, events);
      maybeStartCountdown(s, now, online, events);
      break;
    case 'pause':
      if (s.phase !== 'running' && s.phase !== 'countdown') throw new EngineRoomError('invalid_state', 'There is no shift to pause');
      if (s.paused) throw new EngineRoomError('invalid_state', 'Already paused');
      pause(s, 'player', userId, now, events);
      break;
    case 'resume':
      if (!s.paused) throw new EngineRoomError('invalid_state', 'Nothing is paused');
      if (onlineCrew(s, online).length < R.minOnline) throw new EngineRoomError('invalid_state', `Need at least ${R.minOnline} crew online to carry on`);
      resume(s, userId, now, events);
      break;
  }
  s.version++;
  return { state: s, events };
}

function setControl(s: EngineState, userId: string, controlId: string, value: number, now: number, events: EngineEvent[]): void {
  if (s.phase !== 'running') throw new EngineRoomError('invalid_state', 'The engine is not running');
  if (s.paused) throw new EngineRoomError('invalid_state', 'The shift is paused');
  const control = s.panels[userId]?.find((c) => c.id === controlId);
  if (!control) throw new EngineRoomError('invalid_action', 'That control is not on your panel');
  if (value > ENGINE_CONTROL_MAX[control.kind] || (control.kind === 'button' && value !== 1)) {
    throw new EngineRoomError('invalid_action', 'That control does not go there');
  }
  if (control.kind !== 'button') {
    if (control.value === value) return; // no change, no penalty
    control.value = value;
  }
  events.push({ type: 'engine.control.set', actorUserId: userId, payload: { controlId, value } });

  const fixed = s.emergency?.fixes.some((f) => f.controlId === controlId && f.target === value) ?? false;
  const order = s.orders.find((o) => partOf(o, controlId)?.target === value);
  // Half of a two-hander is no mistake: the order completes when both are right at once.
  if (order && orderSatisfied(s, order)) completeOrder(s, order, now, events);
  if (fixed) checkEmergency(s, now, events);
  if (order || fixed) return;
  s.hull = Math.max(0, s.hull - R.strayPenalty);
  s.stats[userId]!.strays++;
  events.push({ type: 'engine.stray', actorUserId: userId, payload: { controlId, hull: s.hull } });
  if (s.hull <= 0) lose(s, 'The crew fiddled the hull apart.', events);
}

function partOf(o: Order, controlId: string): OrderPart | null {
  if (o.controlId === controlId) return { owner: o.owner, controlId: o.controlId, target: o.target };
  return o.second?.controlId === controlId ? o.second : null;
}

/** All of the order's controls are where it wants them (a button counts the moment it is pressed). */
function orderSatisfied(s: EngineState, o: Order): boolean {
  if (!o.second) return true;
  return findControl(s, o.controlId)?.value === o.target && findControl(s, o.second.controlId)?.value === o.second.target;
}

function completeOrder(s: EngineState, order: Order, now: number, events: EngineEvent[]): void {
  s.orders = s.orders.filter((o) => o.id !== order.id);
  s.progress += order.second ? R.twoHanderProgress : 1;
  s.stats[order.owner]!.done++;
  if (order.second) s.stats[order.second.owner]!.done++;
  s.stats[order.holder]!.relayed++;
  s.nextOrderAt[order.holder] = now + R.nextOrderGapMs;
  events.push({ type: 'engine.order.done', actorUserId: order.owner, payload: { orderId: order.id, holder: order.holder, progress: s.progress } });
  if (order.second) log(s, 'done', "$owner and $second pulled off $holder's two-hander", order);
  else log(s, 'done', order.holder === order.owner ? '$owner sorted their own order' : "$owner did $holder's order", order);
  if (s.progress >= s.target) clearShift(s, now, events);
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------

/** Advances timers: countdown, expiries, new orders, crew checks. Returns null if nothing changed. */
export function tickEngine(state: EngineState, now: number, online: ReadonlySet<string>): EngineResult | null {
  if (state.phase === 'between') {
    // Everyone still here is ready (the last holdout may have dropped off): go.
    if (state.ready.length === 0) return null;
    const s = clone(state);
    const events: EngineEvent[] = [];
    maybeStartCountdown(s, now, online, events);
    if (events.length === 0) return null;
    s.version++;
    return { state: s, events };
  }
  if (state.paused || (state.phase !== 'countdown' && state.phase !== 'running')) return null;
  const s = clone(state);
  const events: EngineEvent[] = [];

  if (onlineCrew(s, online).length < R.minOnline) {
    pause(s, 'crew', null, now, events);
  } else if (s.phase === 'countdown') {
    if (s.countdownEndsAt !== null && now >= s.countdownEndsAt) startShift(s, now, online, events);
  } else {
    // Orders nobody can reach any more are withdrawn without penalty.
    for (const o of [...s.orders]) {
      if (!online.has(o.holder) || !online.has(o.owner) || (o.second && !online.has(o.second.owner))) {
        s.orders = s.orders.filter((x) => x.id !== o.id);
        s.nextOrderAt[o.holder] = now + R.nextOrderGapMs;
        events.push({ type: 'engine.order.withdrawn', actorUserId: null, payload: { orderId: o.id } });
      }
    }
    for (const o of [...s.orders].sort((a, b) => a.deadline - b.deadline)) {
      if (s.phase !== 'running' || o.deadline > now) continue;
      s.orders = s.orders.filter((x) => x.id !== o.id);
      s.nextOrderAt[o.holder] = now + R.nextOrderGapMs;
      if (s.spareHand) {
        s.spareHand = false;
        events.push({ type: 'engine.spare.used', actorUserId: o.holder, payload: { orderId: o.id } });
        log(s, 'info', "$holder's order ran out, but the spare hand caught it", o);
        continue;
      }
      s.hull = Math.max(0, s.hull - R.missPenalty);
      s.stats[o.holder]!.missed++;
      events.push({ type: 'engine.order.missed', actorUserId: o.holder, payload: { orderId: o.id, hull: s.hull } });
      log(s, 'missed', "$holder's order ran out", o);
      if (s.hull <= 0) lose(s, 'Too many orders ran out and the hull gave way.', events);
      else if (s.hull <= engineHullShare(s.hullMax, ENGINE_LOW_HULL_PERCENT)) say(s, pick(s, activeVoyage(s).lines.lowHull), 'panic');
    }
    if (s.phase === 'running' && s.emergency) {
      s.emergency.fixes = s.emergency.fixes.filter((f) => online.has(f.owner));
      if (now >= s.emergency.endsAt) failEmergency(s, now, events);
      else checkEmergency(s, now, events);
    } else if (s.phase === 'running' && shouldStartEmergency(s)) {
      startEmergency(s, now, online, events);
    }
    if (s.phase === 'running' && !s.emergency) {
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

function markReady(s: EngineState, userId: string, events: EngineEvent[]): void {
  if (s.ready.includes(userId)) return;
  s.ready.push(userId);
  events.push({ type: 'engine.ready', actorUserId: userId, payload: { shift: s.shift } });
}

/** Between shifts after the first, the crew votes on a repair. */
export function workshopOpen(s: EngineState): boolean {
  return s.phase === 'between' && s.shift >= 2;
}

function maybeStartCountdown(s: EngineState, now: number, online: ReadonlySet<string>, events: EngineEvent[]): void {
  const crew = onlineCrew(s, online);
  if (crew.length < Math.min(R.minOnline, s.players.length)) return;
  if (!crew.every((p) => s.ready.includes(p))) return;
  if (workshopOpen(s)) applyRepair(s, events);
  s.phase = 'countdown';
  s.countdownEndsAt = now + R.countdownMs;
  events.push({ type: 'engine.countdown.started', actorUserId: null, payload: { shift: s.shift } });
}

function startShift(s: EngineState, now: number, online: ReadonlySet<string>, events: EngineEvent[]): void {
  const crew = onlineCrew(s, online);
  s.phase = 'running';
  s.countdownEndsAt = null;
  s.progress = 0;
  s.target = R.ordersPerPlayer[s.shift - 1]! * Math.max(crew.length, R.minOnline);
  s.orders = [];
  s.ready = [];
  // Stagger the first orders so they don't all land at once.
  crew.forEach((p, i) => (s.nextOrderAt[p] = now + 300 + i * 450));
  events.push({ type: 'engine.shift.started', actorUserId: null, payload: { shift: s.shift, target: s.target, crew: crew.length } });
  say(s, pick(s, activeVoyage(s).lines.shiftStart), 'shouting');
}

function issueOrder(s: EngineState, holder: string, now: number, online: ReadonlySet<string>, events: EngineEvent[]): void {
  const taken = new Set(s.orders.flatMap((o) => (o.second ? [o.controlId, o.second.controlId] : [o.controlId])));
  const free = (owner: string) => (s.panels[owner] ?? []).filter((c) => !taken.has(c.id)).map((c) => ({ owner, c }));
  const others = s.players.filter((p) => p !== holder && online.has(p)).flatMap(free);
  const mine = free(holder);
  const pool = others.length > 0 && (mine.length === 0 || rand(s) < R.otherPanelShare) ? others : mine;
  if (pool.length === 0) return;
  const { owner, c } = pool[Math.floor(rand(s) * pool.length)]!;
  const totalMs = R.orderMsPerShift[s.shift - 1]! + s.slowerClocksMs;
  const order: Order = { id: s.nextOrderId++, holder, owner, controlId: c.id, target: targetFor(s, c), totalMs, deadline: now + totalMs };

  // Twists: a two-hander (a second control on another panel), or static on the line.
  const roll = rand(s);
  const twoShare = R.twoHanderShare[s.shift - 1] ?? 0;
  if (roll < twoShare) {
    const partners = s.players
      .filter((p) => p !== owner && online.has(p))
      .flatMap(free)
      .filter((x) => x.c.kind !== 'button' && x.c.id !== c.id);
    if (c.kind !== 'button' && partners.length > 0) {
      const p2 = pick(s, partners);
      order.second = { owner: p2.owner, controlId: p2.c.id, target: targetFor(s, p2.c) };
      order.totalMs = Math.round(totalMs * R.twoHanderTimeFactor);
      order.deadline = now + order.totalMs;
    }
  } else if (roll < twoShare + (R.staticShare[s.shift - 1] ?? 0)) {
    order.garbled = true;
  }
  s.orders.push(order);
  events.push({
    type: 'engine.order.issued',
    actorUserId: null,
    payload: { orderId: order.id, holder, owner, controlId: c.id, target: order.target, second: order.second ?? null, garbled: !!order.garbled },
  });
}

/** Any value but the one the control has now (a button: pressed). */
function targetFor(s: EngineState, c: Control): number {
  if (c.kind === 'button') return 1;
  const choices = Array.from({ length: ENGINE_CONTROL_MAX[c.kind] + 1 }, (_, v) => v).filter((v) => v !== c.value);
  return choices[Math.floor(rand(s) * choices.length)]!;
}

// ---------------------------------------------------------------------------
// The emergency (once, in the last shift) and the workshop
// ---------------------------------------------------------------------------

function shouldStartEmergency(s: EngineState): boolean {
  return !s.emergencyFired && s.shift === R.emergencyShift && s.target > 0 && s.progress >= Math.ceil(s.target * R.emergencyAtShare);
}

function startEmergency(s: EngineState, now: number, online: ReadonlySet<string>, events: EngineEvent[]): void {
  s.emergencyFired = true;
  const crew = onlineCrew(s, online);
  const options = EMERGENCIES.map((e) => ({
    e,
    fixes: crew.flatMap((p) =>
      (s.panels[p] ?? []).filter((c) => c.kind === e.control).map((c) => ({ owner: p, controlId: c.id, target: e.target, value: c.value })),
    ),
  })).filter((o) => o.fixes.filter((f) => f.value !== o.e.target).length >= Math.min(2, crew.length));
  if (options.length === 0) return; // nothing on the panels to raise an alarm about
  const { e, fixes } = pick(s, options);
  s.emergency = {
    kind: e.kind,
    endsAt: now + R.emergencyMs,
    totalMs: R.emergencyMs,
    fixes: fixes.map(({ owner, controlId, target }) => ({ owner, controlId, target })),
  };
  // Orders stand still while everyone deals with the alarm.
  for (const o of s.orders) o.deadline += R.emergencyMs;
  events.push({ type: 'engine.emergency.started', actorUserId: null, payload: { kind: e.kind, controls: fixes.length } });
  say(s, `EMERGENCY! ${e.text} Everyone, fix your own panel!`, 'panic');
  info(s, `Emergency: ${e.text}`);
}

export function emergencyText(kind: EmergencyKind): string {
  return EMERGENCIES.find((e) => e.kind === kind)!.text;
}

export function emergencyFixed(s: EngineState, f: OrderPart): boolean {
  return findControl(s, f.controlId)?.value === f.target;
}

function checkEmergency(s: EngineState, now: number, events: EngineEvent[]): void {
  const em = s.emergency;
  if (!em || !em.fixes.every((f) => emergencyFixed(s, f))) return;
  endEmergency(s, now);
  s.progress += R.emergencyBonus;
  events.push({ type: 'engine.emergency.handled', actorUserId: null, payload: { kind: em.kind, msLeft: em.endsAt - now } });
  say(s, 'Emergency handled! Back to your orders!', 'cheer');
  log(s, 'done', `Emergency handled with ${Math.ceil((em.endsAt - now) / 1000)} s to spare`);
  if (s.progress >= s.target) clearShift(s, now, events);
}

function failEmergency(s: EngineState, now: number, events: EngineEvent[]): void {
  const em = s.emergency!;
  endEmergency(s, now);
  const penalty = engineHullShare(s.hullMax, R.emergencyPenalty);
  s.hull = Math.max(0, s.hull - penalty);
  events.push({ type: 'engine.emergency.failed', actorUserId: null, payload: { kind: em.kind, hull: s.hull } });
  log(s, 'missed', `The emergency wasn't fixed in time (−${penalty} hull)`);
  if (s.hull <= 0) lose(s, 'The emergency tore the hull open.', events);
  else say(s, pick(s, activeVoyage(s).lines.lowHull), 'panic');
}

/** Ends the alarm; orders get back only the time the alarm actually took. */
function endEmergency(s: EngineState, now: number): void {
  const unused = Math.max(0, s.emergency!.endsAt - now);
  for (const o of s.orders) o.deadline -= unused;
  s.emergency = null;
}

/** The most-voted repair (ties broken by the seeded generator). No votes, no repair. */
function applyRepair(s: EngineState, events: EngineEvent[]): void {
  const counts = new Map<EngineRepair, number>();
  for (const r of Object.values(s.votes)) counts.set(r, (counts.get(r) ?? 0) + 1);
  s.votes = {};
  if (counts.size === 0) return;
  const best = Math.max(...counts.values());
  const tied = ENGINE_REPAIRS.filter((r) => counts.get(r) === best);
  const repair = tied.length === 1 ? tied[0]! : pick(s, tied);
  if (repair === 'patch') s.hull = Math.min(s.hullMax, s.hull + engineHullShare(s.hullMax, R.repairPatchHull));
  if (repair === 'clocks') s.slowerClocksMs = R.repairSlowerClocksMs;
  if (repair === 'spare') s.spareHand = true;
  events.push({ type: 'engine.repair.applied', actorUserId: null, payload: { repair, votes: best, hull: s.hull } });
  info(s, `Workshop: ${ENGINE_REPAIR_TEXT[repair].title} (${ENGINE_REPAIR_TEXT[repair].detail.toLowerCase()}).`);
}

function clearShift(s: EngineState, now: number, events: EngineEvent[]): void {
  s.orders = [];
  s.emergency = null;
  s.slowerClocksMs = 0;
  s.votes = {};
  events.push({ type: 'engine.shift.cleared', actorUserId: null, payload: { shift: s.shift, hull: s.hull } });
  if (s.shift >= R.shifts) {
    s.phase = 'victory';
    s.outcome = { result: 'victory', reason: activeVoyage(s).lines.won };
    say(s, activeVoyage(s).lines.won, 'cheer');
    events.push({ type: 'engine.ended', actorUserId: null, payload: { result: 'victory', hull: s.hull } });
    return;
  }
  say(s, pick(s, activeVoyage(s).lines.cleared), 'cheer');
  if (s.shift === 1 && !s.voyage && s.fallback) {
    // The host's AI didn't deliver during shift 1: sail on with the built-in voyage.
    s.voyage = s.fallback;
    s.design = { ...s.design, status: 'library' };
    events.push({ type: 'engine.voyage.installed', actorUserId: null, payload: { source: s.fallback.source, id: s.fallback.id, late: true } });
  }
  s.shift++;
  s.phase = 'between';
  s.ready = [];
  s.progress = 0;
  s.target = 0;
  s.nextOrderAt = {};
  dealPanels(s, events);
  info(s, `Shift ${s.shift - 1} cleared. Next: ${shiftTitle(s)}. Look over your new panel, then press Ready.`);
  void now;
}

function lose(s: EngineState, reason: string, events: EngineEvent[]): void {
  s.phase = 'defeat';
  s.orders = [];
  s.emergency = null;
  s.outcome = { result: 'defeat', reason: `${reason} ${activeVoyage(s).lines.lost}` };
  say(s, activeVoyage(s).lines.lost, 'gloom');
  events.push({ type: 'engine.ended', actorUserId: null, payload: { result: 'defeat', shift: s.shift } });
}

function pause(s: EngineState, reason: 'player' | 'crew' | 'restart', by: string | null, now: number, events: EngineEvent[]): void {
  s.paused = { reason, by, at: now };
  events.push({ type: 'engine.paused', actorUserId: by, payload: { reason } });
}

function resume(s: EngineState, by: string, now: number, events: EngineEvent[]): void {
  const gap = Math.max(0, now - s.paused!.at);
  for (const o of s.orders) o.deadline += gap;
  for (const p of Object.keys(s.nextOrderAt)) s.nextOrderAt[p]! += gap;
  if (s.countdownEndsAt !== null) s.countdownEndsAt += gap;
  if (s.emergency) s.emergency.endsAt += gap;
  s.paused = null;
  events.push({ type: 'engine.resumed', actorUserId: by, payload: { pausedMs: gap } });
}

/** Pauses a running shift (used after a host restart). */
/** Records the host's AI being asked (or no longer being asked) to design the voyage. */
export function setDesign(state: EngineState, design: Design, event?: EngineEvent): EngineResult {
  const s = clone(state);
  s.design = design;
  s.version++;
  return { state: s, events: event ? [event] : [] };
}

/** The AI won't deliver (failed twice, or no AI): the built-in voyage takes shifts 2+. */
export function useFallbackVoyage(state: EngineState, reason: string): EngineResult | null {
  if (state.voyage || !state.fallback) return null;
  const s = clone(state);
  const events: EngineEvent[] = [{ type: 'engine.voyage.failed', actorUserId: null, payload: { reason, taskId: s.design.taskId } }];
  const fallback = state.fallback;
  s.voyage = fallback;
  s.design = { ...s.design, status: 'library' };
  events.push({ type: 'engine.voyage.installed', actorUserId: null, payload: { source: fallback.source, id: fallback.id } });
  s.version++;
  return { state: s, events };
}

export function pauseForRestart(state: EngineState, now: number): EngineResult | null {
  if (state.paused || (state.phase !== 'running' && state.phase !== 'countdown')) return null;
  const s = clone(state);
  const events: EngineEvent[] = [];
  pause(s, 'restart', null, now, events);
  s.version++;
  return { state: s, events };
}

// ---------------------------------------------------------------------------
// Panels and content
// ---------------------------------------------------------------------------

export function activeVoyage(s: EngineState): EngineVoyage {
  return s.shift >= 2 && s.voyage ? s.voyage.voyage : s.shakedown.voyage;
}

export function shiftTitle(s: EngineState): string {
  if (s.shift === 1) return s.shakedown.voyage.shiftTitles[0] ?? 'Shift 1';
  return s.voyage?.voyage.shiftTitles[s.shift - 2] ?? `Shift ${s.shift}`;
}

export function controlsPerPanel(shift: number, crew: number): number {
  return Math.min(R.controlsPerShift[shift - 1]!, Math.floor(R.maxControlsTotal / Math.max(1, crew)));
}

/** Gives every player a fresh panel from the shift's voyage: mixed kinds, unique names. */
function dealPanels(s: EngineState, events: EngineEvent[]): void {
  const v = activeVoyage(s);
  const pools: Record<EngineControlKind, { name: string; stops?: string[] }[]> = {
    button: shuffle(s, v.controls.button.map((name) => ({ name }))),
    switch: shuffle(s, v.controls.switch.map((name) => ({ name }))),
    dial: shuffle(s, v.controls.dial.map((name) => ({ name }))),
    lever: shuffle(s, v.controls.lever.map((name) => ({ name }))),
    selector: shuffle(s, v.controls.selector.map((x) => ({ name: x.name, stops: [...x.stops] }))),
  };
  const n = controlsPerPanel(s.shift, s.players.length);
  s.panels = {};
  for (const p of s.players) {
    const kinds = panelKinds(s, n);
    const controls: Control[] = [];
    for (const want of kinds) {
      const kind = pools[want].length > 0 ? want : ENGINE_CONTROL_KINDS.find((k) => pools[k].length > 0);
      if (!kind) break;
      const { name, stops } = pools[kind].pop()!;
      const max = ENGINE_CONTROL_MAX[kind];
      const value = kind === 'button' ? 0 : Math.floor(rand(s) * (max + 1));
      controls.push({ id: `c${s.nextControlId++}`, name, kind, value, ...(stops ? { stops } : {}) });
    }
    s.panels[p] = controls;
  }
  events.push({ type: 'engine.panels.dealt', actorUserId: null, payload: { shift: s.shift, perPanel: n } });
}

/** Every kind once (shuffled), then random extras, so panels look different but varied. */
function panelKinds(s: EngineState, n: number): EngineControlKind[] {
  const kinds = shuffle(s, [...ENGINE_CONTROL_KINDS]);
  while (kinds.length < n) kinds.push(ENGINE_CONTROL_KINDS[Math.floor(rand(s) * ENGINE_CONTROL_KINDS.length)]!);
  return kinds.slice(0, n);
}

/** The holder's order text, with static and the second half of a two-hander. */
export function orderTextFor(s: EngineState, o: Order): string | null {
  const c = findControl(s, o.controlId);
  if (!c) return null;
  const first = orderText(o.garbled ? { ...c, name: garble(c.name) } : c, o.target);
  const c2 = o.second ? findControl(s, o.second.controlId) : null;
  if (!o.second || !c2) return first;
  const second = orderText(c2, o.second.target);
  return `${first} AND ${second.charAt(0).toLowerCase()}${second.slice(1)}`;
}

/** Static on the line: vowels go missing, except at the start of a word ("Gr_vy V_lv_"). */
export function garble(name: string): string {
  return name.replace(/\B[aeiou]/gi, '_');
}

/** What the holder reads: "Set the Boiler Pressure to 3". */
export function orderText(c: Pick<Control, 'name' | 'kind' | 'stops'>, target: number): string {
  switch (c.kind) {
    case 'button':
      return `Press the ${c.name}`;
    case 'switch':
      return `Switch the ${c.name} ${target ? 'ON' : 'OFF'}`;
    case 'dial':
      return `Set the ${c.name} to ${target}`;
    case 'lever':
      return target === 0 ? `Push the ${c.name} UP` : target === 2 ? `Pull the ${c.name} DOWN` : `Move the ${c.name} to the MIDDLE`;
    case 'selector':
      return `Turn the ${c.name} to ${c.stops?.[target] ?? target}`;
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
      return [...LEVER_POSITIONS];
    case 'selector':
      return c.stops ?? ['1', '2', '3'];
  }
}

export function findControl(s: EngineState, controlId: string): Control | null {
  for (const p of s.players) {
    const c = s.panels[p]?.find((x) => x.id === controlId);
    if (c) return c;
  }
  return null;
}

export function isTerminal(phase: EnginePhase): boolean {
  return phase === 'victory' || phase === 'defeat';
}

export function onlineCrew(s: EngineState, online: ReadonlySet<string>): string[] {
  return s.players.filter((p) => online.has(p));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clone(s: EngineState): EngineState {
  return withDefaults(structuredClone(s));
}

/** Fills fields added after a game was saved (games saved before the E3 twists). */
export function withDefaults(s: EngineState): EngineState {
  s.emergency ??= null;
  s.emergencyFired ??= false;
  s.votes ??= {};
  s.slowerClocksMs ??= 0;
  s.spareHand ??= false;
  s.fallback ??= null;
  s.hullMax ??= R.hullMax;
  s.design ??= { status: s.voyage?.source === 'ai' ? 'ai' : 'library', providerUserId: null, taskId: null, attempt: 0 };
  return s;
}

/** mulberry32 on the state's rng word. */
function rand(s: EngineState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shuffle<T>(s: EngineState, items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand(s) * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function pick<T>(s: EngineState, items: readonly T[]): T {
  return items[Math.floor(rand(s) * items.length)]!;
}

function say(s: EngineState, line: string, mood: EngineChiefMood): void {
  s.chief = { line, mood };
}

/** Log entries keep user ids as $owner/$holder placeholders; views fill in names. */
function log(s: EngineState, kind: EngineLogEntry['kind'], text: string, order?: Order): void {
  const filled = order
    ? text.replace('$owner', `@${order.owner}`).replace('$holder', `@${order.holder}`).replace('$second', `@${order.second?.owner ?? order.owner}`)
    : text;
  s.log = [...s.log, { id: s.nextLogId++, kind, text: filled }].slice(-LOG_KEEP);
}

function info(s: EngineState, text: string): void {
  log(s, 'info', text);
}
