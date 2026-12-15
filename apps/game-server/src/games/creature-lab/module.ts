import { randomInt } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  CreatureAction,
  CREATURE_RULES,
  CREATURE_TASK_TYPES,
  type AgentStatus,
  type CreatureActionResponse,
  type CreatureGalleryItem,
  type CreatureMeUpdate,
  type CreatureStateResponse,
  type CreatureView,
  type EventStanding,
  type PlayerTaskView,
} from '@chaos-club/shared-contracts';
import type { TaskRow, TaskService } from '../../agents/task-service.js';
import { AppError, notFound } from '../../errors.js';
import { eventLinkOf } from '../../events/event-link.js';
import type { GameModule } from '../../game-engine/module.js';
import type { LobbyService, Member } from '../../lobby/lobby-service.js';
import type { Db, DbOrTx, Tx } from '../../persistence/db.js';
import { appendEvent } from '../../persistence/events.js';
import { gameActions, gamePlayers, games, worldStates } from '../../persistence/schema.js';
import {
  applyCreatureAction,
  createCreatureWorld,
  CreatureError,
  installCommission,
  isTerminal,
  markAiAsked,
  rejectCommission,
  setGuide,
  setVerdictLetter,
  startWriting,
  resumeAfterRestart,
  score,
  tickCreature,
  withDefaults,
  type CreatureResult,
  type CreatureState,
} from './engine.js';
import type { LibraryCommission } from './library.js';
import { COMMISSION_INSTRUCTIONS, commissionContext, GUIDE_INSTRUCTIONS, guideContext, VERDICT_INSTRUCTIONS, verdictContext } from './prompts.js';
import { creaturePrivateView, creatureView, recordView } from './views.js';

export interface CreatureNotifier {
  /** Shared view, to everyone watching the game. */
  stateChanged(view: CreatureView): void;
  /** One player's own word and drawing, to that player only. */
  meChanged(userId: string, update: CreatureMeUpdate): void;
  /** The game finished (lobby lists and summaries change). */
  statusChanged(gameId: string): void;
}

/** Who may write for the lab: the same rule as OMEGA, the Engine Room voyages and The Interrogation. */
export interface CreatureLinkOptions {
  providerStatus(userId: string): AgentStatus | null;
  /** Only a bridge on the host's own machine runs work for the whole game. */
  onServerMachine(userId: string): boolean;
  /** Off: only the simulated provider writes; real AI providers are not asked. */
  liveAi: boolean;
}

/** Providers that are not real AI (always allowed, cost nothing). */
const SIMULATED_PROVIDERS = new Set(['mock']);
const COMMISSION_TASK = 'creature-commission';
const GUIDE_TASK = 'creature-guide';
const VERDICT_TASK = 'creature-verdict';
/** One retry for the commission, then a built-in one. */
const MAX_ATTEMPTS = 2;

export interface CreatureClockOptions {
  /** How often running timers are checked. */
  tickMs: number;
  /** Tests drive `tick()` themselves. */
  manual?: boolean;
}

/**
 * Creature Lab. The world is one JSON snapshot written with its events in one transaction per
 * change (the same pattern as the other games). While drawing time or a spotlight runs, a clock
 * checks the deadline every `tickMs` and writes only when one passes. C1: built-in commissions;
 * the host's AI comes in C4.
 */
export class CreatureLabModule implements GameModule {
  readonly type = 'creature-lab' as const;
  /** Games with a deadline running. */
  private readonly live = new Set<string>();
  private clock: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly library: LibraryCommission[],
    private readonly notifier: CreatureNotifier,
    private readonly now: () => number,
    private readonly clockOptions: CreatureClockOptions,
    private readonly tasks: TaskService | null = null,
    private readonly link: CreatureLinkOptions | null = null,
    private readonly seed: () => number = () => randomInt(0, 2 ** 31),
  ) {
    tasks?.onSettled((row) => {
      if (row.taskType === COMMISSION_TASK) this.commissionSettled(row);
      else if (row.taskType === GUIDE_TASK) this.guideSettled(row);
      else if (row.taskType === VERDICT_TASK) this.verdictSettled(row);
    });
  }

  // -------------------------------------------------------------------------
  // GameModule
  // -------------------------------------------------------------------------

  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seedOverride?: number): void {
    const seed = seedOverride ?? this.seed();
    const hostId = this.lobby.getGame(game.id)?.hostUserId ?? null;
    const created = createCreatureWorld(
      crew.map((m) => m.userId),
      seed,
      hostId,
    );
    let state = created.state;
    const events = [...created.events];
    if (!this.tasks || !this.link) {
      // No AI at all on this host: a built-in commission straight away.
      const pick = this.pick(seed);
      const installed = installCommission(state, pick.commission, 'library', pick.id, now);
      state = installed.state;
      events.push(...installed.events);
    }
    tx.insert(worldStates).values({ gameId: game.id, version: state.version, state, updatedAt: now }).run();
    for (const e of events) appendEvent(tx, game.id, e.type, e.actorUserId, e.payload, now);
  }

  afterStart(gameId: string): void {
    const world = this.loadWorld(this.db, gameId);
    if (!world) return;
    this.broadcast(gameId, world.state);
    this.track(gameId, world.state);
    this.requestCommission(gameId);
  }

  /** A bridge came (back): a commission waiting for a writer may ask it now. */
  providerReady(): void {
    for (const id of this.activeGameIds()) {
      const s = this.loadWorld(this.db, id)?.state;
      if (s?.phase === 'commission' && !s.writer?.taskId) this.requestCommission(id);
    }
  }

  getState(gameId: string, userId: string): CreatureStateResponse {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    if (!state.players.includes(userId)) throw new AppError('forbidden', 'You joined after the lab opened');
    return { view: this.view(gameId, state), me: creaturePrivateView(state, userId) };
  }

  act(gameId: string, userId: string, raw: unknown): CreatureActionResponse {
    const action = CreatureAction.parse(raw);
    this.lobby.requireMember(gameId, userId);
    if (action.type === 'skip') {
      const link = eventLinkOf(this.db, gameId);
      if (link && !link.isLead) throw new AppError('invalid_state', 'The whole event plays one commission: it is on its way');
    }
    const now = this.now();
    const result = this.db.transaction((tx) => {
      const world = this.requireWorld(tx, gameId);
      const seen = tx
        .select({ actionId: gameActions.actionId })
        .from(gameActions)
        .where(and(eq(gameActions.gameId, gameId), eq(gameActions.actionId, action.actionId)))
        .get();
      if (seen) return { outcome: 'duplicate' as const, state: world.state, ended: false };
      let applied: CreatureResult;
      try {
        applied = applyCreatureAction(world.state, userId, action, now);
      } catch (err) {
        throw toAppError(err);
      }
      tx.insert(gameActions).values({ gameId, actionId: action.actionId, userId, type: action.type, createdAt: now }).run();
      const ended = this.write(tx, gameId, world.version, world.state, applied, now, action.actionId);
      return { outcome: 'applied' as const, state: applied.state, ended };
    });
    if (result.outcome === 'applied') this.afterChange(gameId, result.state, result.ended);
    return { outcome: result.outcome, view: this.view(gameId, result.state), me: creaturePrivateView(result.state, userId) };
  }

  requestBriefing(): PlayerTaskView {
    throw new AppError('invalid_state', 'No agents in the lab: the drawing is up to you');
  }

  summary(gameId: string, userId: string): CreatureView {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    return this.view(gameId, state);
  }

  /** More stars, then more parts decoded, then faster. Unfinished: how far the lab got. */
  standing(gameId: string): EventStanding | null {
    const row = this.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    if (!row) return null;
    const s = withDefaults(row.state as CreatureState);
    const finished = isTerminal(s.phase);
    const stars = s.outcome?.stars ?? 0;
    const won = finished ? stars >= 1 : null;
    const sc = score(s);
    const steps = CREATURE_RULES.creatures * 3;
    const step = s.phase === 'interview' ? steps - 0.5 : (s.creature - 1) * 3 + (s.phase === 'drawing' ? 0 : s.phase === 'decode' ? 1 : 2);
    const progress = finished ? 1 : Math.min(0.95, step / steps);
    const label = finished
      ? `${sc.decoded} of ${sc.total} parts decoded · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`
      : s.phase === 'commission'
        ? 'Reading the commission'
        : s.phase === 'interview'
          ? `Job interview · ${sc.decoded} of ${sc.total} decoded`
        : s.phase === 'drawing'
          ? `Creature ${s.creature}: drawing`
          : `Creature ${s.creature}: decoding · ${sc.decoded} of ${sc.total} so far`;
    return {
      finished,
      won,
      score: finished ? stars * 100 + sc.decoded : Math.round(progress * 100),
      label,
      progress,
      finishedAt: finished ? new Date(row.updatedAt).toISOString() : null,
    };
  }

  /**
   * The lab's gallery: creatures from Creature Lab games the user played in (drawings stay inside
   * the game's crew), newest first.
   */
  gallery(userId: string, limit = 24): CreatureGalleryItem[] {
    const rows = this.db
      .select({ gameId: games.id, name: games.name, state: worldStates.state, updatedAt: worldStates.updatedAt })
      .from(gamePlayers)
      .innerJoin(games, eq(games.id, gamePlayers.gameId))
      .innerJoin(worldStates, eq(worldStates.gameId, games.id))
      .where(and(eq(gamePlayers.userId, userId), eq(games.gameType, 'creature-lab')))
      .orderBy(desc(worldStates.updatedAt))
      .limit(50)
      .all();
    const items: CreatureGalleryItem[] = [];
    for (const row of rows) {
      const s = withDefaults(row.state as CreatureState);
      const names = this.names(row.gameId);
      const name = (id: string) => names.get(id) ?? 'Someone';
      for (const h of [...s.history].reverse()) {
        const r = recordView(s, h, s.commission?.words ?? [], name);
        items.push({ gameId: row.gameId, gameName: row.name, creature: h.creature, parts: r.parts, name: r.guide?.name ?? null, decoded: r.decoded, total: r.total, finishedAt: new Date(row.updatedAt).toISOString() });
      }
      if (items.length >= limit) break;
    }
    return items.slice(0, limit);
  }

  /** After a host restart, whatever was counting down gets a little time back, then runs on. */
  recover(): void {
    for (const id of this.activeGameIds()) {
      for (const row of this.tasks?.openTasksOfType(id, CREATURE_TASK_TYPES) ?? []) this.tasks!.cancel(row.id, 'The host restarted');
      this.commit(id, (s) => (s.phase === 'commission' && s.writer?.taskId ? rejectCommission(s, 'The host restarted') : null));
      const now = this.now();
      const state = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, id);
        if (!world) return null;
        const resumed = resumeAfterRestart(world.state, now);
        if (!resumed) return world.state;
        this.write(tx, id, world.version, world.state, resumed, now);
        return resumed.state;
      });
      if (state) this.track(id, state);
      if (state?.phase === 'commission') this.requestCommission(id);
    }
  }

  dispose(): void {
    if (this.clock) clearInterval(this.clock);
    this.clock = null;
    this.live.clear();
  }

  // -------------------------------------------------------------------------
  // The clock
  // -------------------------------------------------------------------------

  /** One check for every live game (the interval calls this; tests call it directly). */
  tick(): void {
    for (const gameId of [...this.live]) this.tickGame(gameId);
  }

  private tickGame(gameId: string): void {
    if (this.lobby.getGame(gameId)?.status !== 'active') {
      this.live.delete(gameId); // ended by the host
      return;
    }
    const now = this.now();
    const waiting = this.loadWorld(this.db, gameId)?.state;
    if (waiting?.phase === 'commission') {
      if (waiting.deadline !== null && now >= waiting.deadline) {
        // Waited long enough for the AI: a built-in commission (the late one is withdrawn).
        if (waiting.writer?.taskId) this.tasks?.cancel(waiting.writer.taskId, 'Too late: the lab used a built-in commission');
        this.installLibrary(gameId, waiting.aiSeat);
      }
      return;
    }
    const result = this.db.transaction((tx) => {
      const world = this.loadWorld(tx, gameId);
      if (!world) return null;
      const applied = tickCreature(world.state, now);
      if (!applied) return { state: world.state, changed: false, ended: false };
      const ended = this.write(tx, gameId, world.version, world.state, applied, now);
      return { state: applied.state, changed: true, ended };
    });
    if (!result) {
      this.live.delete(gameId);
      return;
    }
    if (result.changed) this.afterChange(gameId, result.state, result.ended);
  }

  private afterChange(gameId: string, state: CreatureState, ended: boolean): void {
    this.broadcast(gameId, state);
    if (ended) this.notifier.statusChanged(gameId);
    this.track(gameId, state);
    // "Use a built-in one": the wait is over now.
    if (state.phase === 'commission' && state.deadline !== null && state.deadline <= this.now()) this.tickGame(gameId);
    this.askForText(gameId, state);
  }

  // -------------------------------------------------------------------------
  // The host's AI: the commission, field guides and the verdict letter
  // -------------------------------------------------------------------------

  /**
   * Whose seat runs the AI: in an event the event host first, then the game's creator, then the
   * crew in join order; only a bridge on the server's own machine.
   */
  aiSeat(gameId: string, s: CreatureState): string | null {
    const host = this.lobby.getGame(gameId)?.hostUserId;
    const eventHost = eventLinkOf(this.db, gameId)?.hostUserId;
    const order = [...new Set([...(s.aiSeat ? [s.aiSeat] : []), ...(eventHost ? [eventHost] : []), ...(host ? [host] : []), ...s.players])];
    return order.find((u) => this.canRun(u)) ?? null;
  }

  private canRun(userId: string | null): boolean {
    if (!userId || !this.link) return false;
    const status = this.link.providerStatus(userId);
    if (!status?.available || !this.link.onServerMachine(userId)) return false;
    return this.link.liveAi || SIMULATED_PROVIDERS.has(status.providerId);
  }

  private pick(seed: number): LibraryCommission {
    return this.library[Math.abs(seed) % this.library.length]!;
  }

  /**
   * Asks the host's AI for the commission, or installs a built-in one. In an event only the lead
   * crew asks (on the event host's seat); the other crews wait for it and take the same one.
   */
  private requestCommission(gameId: string, attempt = 1): void {
    if (!this.tasks || !this.link || this.lobby.getGame(gameId)?.status !== 'active') return;
    const s = this.loadWorld(this.db, gameId)?.state;
    if (!s || s.phase !== 'commission' || s.writer?.taskId) return;
    const seat = this.aiSeat(gameId, s);
    const link = eventLinkOf(this.db, gameId);
    if (link && !link.isLead) {
      const leadActive = !!link.leadGameId && this.lobby.getGame(link.leadGameId)?.status === 'active';
      const lead = leadActive ? this.loadWorld(this.db, link.leadGameId!)?.state : null;
      if (lead?.commission) return this.takeCommission(gameId, lead, seat);
      if (leadActive) return; // still being written: shareCommission() brings it
      return this.installLibrary(gameId, seat); // no lead crew any more: the same built-in one (same seed)
    }
    if (!seat) return this.installLibrary(gameId, null);
    const [row] = this.tasks.createTasks(
      gameId,
      [
        {
          userId: seat,
          taskType: COMMISSION_TASK,
          title: 'Creature Lab: write the commission',
          instructions: COMMISSION_INSTRUCTIONS,
          context: commissionContext(s, this.library.map((l) => l.commission.title)),
        },
      ],
      seat,
      'creature.commission.requested',
    );
    if (!row || row.status === 'pending') {
      if (row) this.tasks.cancel(row.id, 'The host’s AI is not reachable');
      return this.installLibrary(gameId, null);
    }
    this.commit(gameId, (st) => (st.phase === 'commission' && !st.writer?.taskId ? startWriting(st, row.id, seat, attempt, this.now()) : null));
  }

  private takeCommission(gameId: string, lead: CreatureState, seat: string | null): void {
    this.commit(gameId, (st) =>
      st.phase === 'commission' && lead.commission ? installCommission(st, lead.commission, lead.source ?? 'library', lead.libraryId, this.now(), seat) : null,
    );
  }

  /** The lead crew of an event has its commission: the crews waiting for it take it now. */
  private shareCommission(gameId: string): void {
    const link = eventLinkOf(this.db, gameId);
    if (link?.isLead) for (const id of link.siblingIds) this.requestCommission(id);
  }

  private installLibrary(gameId: string, seat: string | null): void {
    this.commit(gameId, (st) => {
      if (st.phase !== 'commission') return null;
      const pick = this.pick(st.seed);
      return installCommission(st, pick.commission, 'library', pick.id, this.now(), seat);
    });
  }

  /** The commission task finished: install it (after the checks), retry once, or use a built-in one. */
  private commissionSettled(row: TaskRow): void {
    const s = this.loadWorld(this.db, row.gameId)?.state;
    if (!s || s.phase !== 'commission' || s.writer?.taskId !== row.id) return;
    if (row.status === 'cancelled') return; // withdrawn on purpose (restart, too late, game ended)
    const seat = s.aiSeat;
    let reason = row.error ?? row.status;
    if (row.status === 'completed') {
      try {
        installCommission(s, row.result, 'ai', null, this.now()); // the checks, on a copy
        this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? installCommission(st, row.result, 'ai', null, this.now(), seat) : null));
        return;
      } catch (err) {
        if (!(err instanceof CreatureError)) throw err;
        reason = err.message;
      }
    }
    const attempt = s.writer.attempt;
    this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? rejectCommission(st, reason) : null));
    if (attempt < MAX_ATTEMPTS && this.canRun(seat)) this.requestCommission(row.gameId, attempt + 1);
    else this.installLibrary(row.gameId, this.aiSeat(row.gameId, s));
  }

  /**
   * Flavour text from the host's AI: a field guide for every filed creature and the verdict
   * letter, each asked once. The template text stays until (unless) the AI's arrives.
   */
  private askForText(gameId: string, s: CreatureState): void {
    if (!this.tasks || !this.link || !s.commission) return;
    const wantGuides = s.history.filter((h) => h.guide.source === 'template' && !s.aiText.guides[String(h.creature)]);
    const wantVerdict = s.outcome?.verdict?.source === 'template' && !s.aiText.verdict;
    if (!wantGuides.length && !wantVerdict) return;
    const seat = this.aiSeat(gameId, s);
    if (!seat) return;
    for (const h of wantGuides) {
      const [row] = this.tasks.createTasks(
        gameId,
        [{ userId: seat, taskType: GUIDE_TASK, title: `Creature Lab: field guide for creature ${h.creature}`, instructions: GUIDE_INSTRUCTIONS, context: guideContext(s, h) }],
        seat,
        'creature.guide.requested',
      );
      if (row) this.commit(gameId, (st) => (st.aiText.guides[String(h.creature)] ? null : markAiAsked(st, { guide: h.creature }, row.id)), false);
    }
    if (wantVerdict) {
      const [row] = this.tasks.createTasks(
        gameId,
        [{ userId: seat, taskType: VERDICT_TASK, title: 'Creature Lab: the interview panel’s letter', instructions: VERDICT_INSTRUCTIONS, context: verdictContext(s) }],
        seat,
        'creature.verdict.requested',
      );
      if (row) this.commit(gameId, (st) => (st.aiText.verdict ? null : markAiAsked(st, { verdict: true }, row.id)), false);
    }
  }

  private guideSettled(row: TaskRow): void {
    if (row.status !== 'completed') return; // the template guide stays
    const s = this.loadWorld(this.db, row.gameId)?.state;
    const creature = Object.entries(s?.aiText.guides ?? {}).find(([, id]) => id === row.id)?.[0];
    if (!s || !creature) return;
    this.commit(row.gameId, (st) => setGuide(st, Number(creature), row.result));
  }

  private verdictSettled(row: TaskRow): void {
    if (row.status !== 'completed') return; // the template letter stays
    const s = this.loadWorld(this.db, row.gameId)?.state;
    if (!s || s.aiText.verdict !== row.id) return;
    this.commit(row.gameId, (st) => setVerdictLetter(st, row.result));
  }

  /**
   * Applies a change outside a player action (AI results, fallbacks) in a transaction, then pushes
   * it. A change the rules refuse (too late, malformed text) is dropped.
   */
  private commit(gameId: string, change: (s: CreatureState) => CreatureResult | null, follow = true): void {
    const now = this.now();
    let result: { state: CreatureState; ended: boolean; installed: boolean } | null = null;
    try {
      result = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, gameId);
        if (!world) return null;
        const applied = change(world.state);
        if (!applied) return null;
        const installed = !world.state.commission && !!applied.state.commission;
        return { state: applied.state, ended: this.write(tx, gameId, world.version, world.state, applied, now), installed };
      });
    } catch (err) {
      if (!(err instanceof CreatureError)) throw err;
    }
    if (!result) return;
    this.broadcast(gameId, result.state);
    if (result.ended) this.notifier.statusChanged(gameId);
    this.track(gameId, result.state);
    if (result.installed) this.shareCommission(gameId);
    if (follow) this.askForText(gameId, result.state);
  }

  /** Keeps the clock running while any game has a deadline. */
  private track(gameId: string, state: CreatureState): void {
    if (state.deadline !== null && !isTerminal(state.phase)) this.live.add(gameId);
    else this.live.delete(gameId);
    if (this.clockOptions.manual) return;
    if (this.live.size > 0 && !this.clock) {
      this.clock = setInterval(() => this.tick(), this.clockOptions.tickMs);
      this.clock.unref();
    } else if (this.live.size === 0 && this.clock) {
      clearInterval(this.clock);
      this.clock = null;
    }
  }

  // -------------------------------------------------------------------------

  private write(tx: Tx, gameId: string, readVersion: number, before: CreatureState, applied: CreatureResult, now: number, actionId?: string): boolean {
    const res = tx
      .update(worldStates)
      .set({ state: applied.state, version: applied.state.version, updatedAt: now })
      .where(and(eq(worldStates.gameId, gameId), eq(worldStates.version, readVersion)))
      .run();
    if (res.changes !== 1) throw new AppError('conflict', 'The game changed at the same time; try again');
    for (const e of applied.events) appendEvent(tx, gameId, e.type, e.actorUserId, actionId ? { ...e.payload, actionId } : e.payload, now);
    const ended = isTerminal(applied.state.phase) && !isTerminal(before.phase);
    if (ended) {
      tx.update(games).set({ status: 'finished' }).where(eq(games.id, gameId)).run();
      appendEvent(tx, gameId, 'game.finished', null, { phase: applied.state.phase, stars: applied.state.outcome?.stars ?? 0 }, now);
    }
    return ended;
  }

  /** Shared view to the room, and each player's own word and drawing to them alone. */
  private broadcast(gameId: string, s: CreatureState): void {
    this.notifier.stateChanged(this.view(gameId, s));
    for (const p of s.players) this.notifier.meChanged(p, { gameId, version: s.version, me: creaturePrivateView(s, p) });
  }

  private view(gameId: string, s: CreatureState): CreatureView {
    return creatureView(gameId, s, this.names(gameId), this.now());
  }

  /** For tests: the clock runs a commission wait too. */
  isLive(gameId: string): boolean {
    return this.live.has(gameId);
  }

  private activeGameIds(): string[] {
    return this.db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.gameType, 'creature-lab'), eq(games.status, 'active')))
      .all()
      .map((g) => g.id);
  }

  private loadWorld(db: DbOrTx, gameId: string): { version: number; state: CreatureState } | null {
    const row = db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    return row ? { version: row.version, state: withDefaults(row.state as CreatureState) } : null;
  }

  private requireWorld(db: DbOrTx, gameId: string): { version: number; state: CreatureState } {
    const world = this.loadWorld(db, gameId);
    if (!world) throw notFound('Lab (it has not opened yet)');
    return world;
  }

  private names(gameId: string): Map<string, string> {
    return new Map(this.lobby.members(gameId).map((m) => [m.userId, m.displayName]));
  }
}

function toAppError(err: unknown): unknown {
  if (!(err instanceof CreatureError)) return err;
  const code = err.code === 'invalid_action' ? 'bad_request' : err.code === 'forbidden' ? 'forbidden' : 'invalid_state';
  return new AppError(code, err.message);
}
