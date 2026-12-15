import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  EngineAction,
  EngineAiVoyage,
  type AgentStatus,
  type EngineActionResponse,
  type EventStanding,
  type EngineMeUpdate,
  type EngineStateResponse,
  type EngineView,
  type PlayerTaskView,
} from '@chaos-club/shared-contracts';
import type { TaskRow, TaskService } from '../../agents/task-service.js';
import { AppError, notFound } from '../../errors.js';
import { eventLinkOf } from '../../events/event-link.js';
import type { GameModule } from '../../game-engine/module.js';
import type { LobbyService, Member } from '../../lobby/lobby-service.js';
import type { Db, DbOrTx, Tx } from '../../persistence/db.js';
import { appendEvent } from '../../persistence/events.js';
import { gameActions, games, worldStates } from '../../persistence/schema.js';
import {
  applyEngineAction,
  createEngineWorld,
  EngineRoomError,
  installVoyage,
  isTerminal,
  pauseForRestart,
  setDesign,
  tickEngine,
  useFallbackVoyage,
  withDefaults,
  type Design,
  type EngineResult,
  type EngineState,
} from './engine.js';
import type { EngineLibrary } from './library.js';
import { VOYAGE_INSTRUCTIONS, voyageContext } from './prompts.js';
import { enginePrivateView, engineView } from './views.js';

export interface EngineNotifier {
  /** Shared view, to everyone watching the game. */
  stateChanged(view: EngineView): void;
  /** One player's own panel and order, to that player only. */
  meChanged(userId: string, update: EngineMeUpdate): void;
  /** The game finished (lobby lists and summaries change). */
  statusChanged(gameId: string): void;
}

/** Who may design the voyage: the same rule as OMEGA (see OmegaLinkOptions). */
export interface EngineLinkOptions {
  providerStatus(userId: string): AgentStatus | null;
  /** Only a bridge on the host's own machine runs work for the whole game. */
  onServerMachine(userId: string): boolean;
  /** Off: only the simulated provider designs voyages; real AI providers are not asked. */
  liveAi: boolean;
}

/** Providers that are not real AI (always allowed, cost nothing). */
const SIMULATED_PROVIDERS = new Set(['mock']);
const VOYAGE_TASK = 'engine-voyage';

export interface EngineClockOptions {
  /** How often running shifts tick. */
  tickMs: number;
  /** Tests drive `tick()` themselves. */
  manual?: boolean;
}

/**
 * Engine Room Panic. The world is one JSON snapshot written with its events in one transaction
 * per change. While a shift counts down or runs, a clock ticks every `tickMs` and writes only
 * when something changed (an order issued or expired, the shift started or paused).
 */
export class EngineRoomModule implements GameModule {
  readonly type = 'engine-room' as const;
  /** Games whose shift is counting down or running. */
  private readonly live = new Set<string>();
  private clock: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly library: EngineLibrary,
    private readonly notifier: EngineNotifier,
    private readonly now: () => number,
    private readonly isOnline: (gameId: string, userId: string) => boolean,
    private readonly clockOptions: EngineClockOptions,
    private readonly tasks: TaskService | null = null,
    private readonly link: EngineLinkOptions | null = null,
    private readonly seed: () => number = () => randomInt(0, 2 ** 31),
  ) {
    tasks?.onSettled((row) => {
      if (row.taskType === VOYAGE_TASK) this.voyageSettled(row);
    });
  }

  /** Voyage tasks already cancelled because shift 1 ended first. */
  private readonly abandoned = new Set<string>();

  // -------------------------------------------------------------------------
  // GameModule
  // -------------------------------------------------------------------------

  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seedOverride?: number): void {
    const seed = seedOverride ?? this.seed();
    // The host's AI designs shifts 2+ during shift 1; this built-in voyage stands by.
    const fallback = this.library.voyages[seed % this.library.voyages.length]!;
    const { state, events } = createEngineWorld(
      crew.map((m) => m.userId),
      seed,
      this.library.shakedown,
      this.tasks && this.link ? null : fallback,
      now,
      fallback,
    );
    tx.insert(worldStates).values({ gameId: game.id, version: state.version, state, updatedAt: now }).run();
    for (const e of events) appendEvent(tx, game.id, e.type, e.actorUserId, e.payload, now);
  }

  afterStart(gameId: string): void {
    this.broadcast(gameId);
    this.requestVoyage(gameId);
  }

  /** A bridge came (back): games still waiting for a voyage designer may ask it now. */
  providerReady(): void {
    for (const id of this.activeGameIds()) this.requestVoyage(id);
  }

  getState(gameId: string, userId: string): EngineStateResponse {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    if (!state.players.includes(userId)) throw new AppError('forbidden', 'You joined after the voyage started');
    const now = this.now();
    return { view: engineView(gameId, state, this.names(gameId), this.online(gameId, state), now), me: enginePrivateView(state, userId, now) };
  }

  act(gameId: string, userId: string, raw: unknown): EngineActionResponse {
    const action = EngineAction.parse(raw);
    this.lobby.requireMember(gameId, userId);
    const now = this.now();
    const result = this.db.transaction((tx) => {
      const world = this.requireWorld(tx, gameId);
      const seen = tx
        .select({ actionId: gameActions.actionId })
        .from(gameActions)
        .where(and(eq(gameActions.gameId, gameId), eq(gameActions.actionId, action.actionId)))
        .get();
      if (seen) return { outcome: 'duplicate' as const, state: world.state, ended: false };
      let applied: EngineResult;
      try {
        applied = applyEngineAction(world.state, userId, action, now, this.online(gameId, world.state));
      } catch (err) {
        throw toAppError(err);
      }
      tx.insert(gameActions).values({ gameId, actionId: action.actionId, userId, type: action.type, createdAt: now }).run();
      const ended = this.write(tx, gameId, world.version, world.state, applied, now, action.actionId);
      return { outcome: 'applied' as const, state: applied.state, ended };
    });

    if (result.outcome === 'applied') this.afterChange(gameId, result.state, result.ended);
    return {
      outcome: result.outcome,
      view: engineView(gameId, result.state, this.names(gameId), this.online(gameId, result.state), now),
      me: enginePrivateView(result.state, userId, now),
    };
  }

  requestBriefing(): PlayerTaskView {
    throw new AppError('invalid_state', 'No time for agents in the engine room: shout instead');
  }

  summary(gameId: string, userId: string): EngineView {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    return engineView(gameId, state, this.names(gameId), this.online(gameId, state), this.now());
  }

  /** Winners: more hull left (as a share), then faster. Losers: further along. */
  standing(gameId: string): EventStanding | null {
    const row = this.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    if (!row) return null;
    const s = withDefaults(row.state as EngineState);
    const hullPct = Math.round((100 * s.hull) / s.hullMax);
    const inShift = s.phase === 'running' && s.target > 0 ? Math.min(1, s.progress / s.target) : 0;
    const progress = s.phase === 'victory' ? 1 : (s.shift - 1 + inShift) / 4;
    const finished = isTerminal(s.phase);
    const won = finished ? s.phase === 'victory' : null;
    const label =
      s.phase === 'victory'
        ? `Reached port · hull ${hullPct}%`
        : s.phase === 'defeat'
          ? `Sank in shift ${s.shift}`
          : s.phase === 'running'
            ? `Shift ${s.shift} of 4 · hull ${hullPct}%`
            : s.shift === 1
              ? 'Getting ready'
              : `Workshop before shift ${s.shift} · hull ${hullPct}%`;
    return { finished, won, score: won ? hullPct : Math.round(progress * 1000), label, progress, finishedAt: finished ? new Date(row.updatedAt).toISOString() : null };
  }

  /** After a host restart, running shifts wait paused until a player resumes them. */
  recover(): void {
    for (const id of this.activeGameIds()) {
      const now = this.now();
      const state = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, id);
        if (!world) return null;
        let s = world.state;
        let version = world.version;
        const paused = pauseForRestart(s, now);
        if (paused) {
          this.write(tx, id, version, s, paused, now);
          version = paused.state.version;
          s = paused.state;
        }
        // A voyage request in flight died with the host: ask again when a bridge connects.
        if (s.design.status === 'designing') {
          const waiting = setDesign(s, { status: 'waiting', providerUserId: null, taskId: null, attempt: 0 });
          this.write(tx, id, version, s, waiting, now);
          s = waiting.state;
        }
        return s;
      });
      for (const row of this.tasks?.openTasksOfType(id, [VOYAGE_TASK]) ?? []) this.tasks!.cancel(row.id, 'The host restarted');
      if (state) this.track(id, state);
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

  /** One tick for every live game (the interval calls this; tests call it directly). */
  tick(): void {
    for (const gameId of [...this.live]) this.tickGame(gameId);
  }

  private tickGame(gameId: string): void {
    if (this.lobby.getGame(gameId)?.status !== 'active') {
      this.live.delete(gameId); // ended by the host
      return;
    }
    const now = this.now();
    const result = this.db.transaction((tx) => {
      const world = this.loadWorld(tx, gameId);
      if (!world) return null;
      const applied = tickEngine(world.state, now, this.online(gameId, world.state));
      if (!applied) return { state: world.state, changed: false, ended: false };
      const ended = this.write(tx, gameId, world.version, world.state, applied, now);
      return { state: applied.state, changed: true, ended };
    });
    if (!result) {
      this.live.delete(gameId);
      return;
    }
    if (result.changed) this.afterChange(gameId, result.state, result.ended);
    else this.track(gameId, result.state);
  }

  private afterChange(gameId: string, state: EngineState, ended: boolean): void {
    this.broadcast(gameId, state);
    if (ended) this.notifier.statusChanged(gameId);
    this.track(gameId, state);
    // Shift 1 ended (or the game did) before the AI delivered: stop it working on a voyage nobody will sail.
    const taskId = state.design.taskId;
    if (taskId && (state.design.status === 'library' || ended) && !this.abandoned.has(taskId)) {
      this.abandoned.add(taskId);
      this.tasks?.cancel(taskId, ended ? 'The voyage is over' : 'Too late: the crew sailed on with a built-in voyage');
    }
    this.shareDesign(gameId, state);
  }

  /** What each event lead last passed on, so a lead's every tick doesn't re-check its siblings. */
  private readonly shared = new Map<string, string>();

  /**
   * An event's lead crew passes its voyage on: while it is being designed the other crews show
   * that; once it is in (AI or built-in) every crew still in shift 1 gets the same one.
   */
  private shareDesign(gameId: string, lead: EngineState): void {
    const key = `${lead.design.status}:${lead.voyage?.id ?? ''}`;
    if (this.shared.get(gameId) === key || lead.design.status === 'waiting') return;
    const link = eventLinkOf(this.db, gameId);
    if (!link?.isLead) return;
    this.shared.set(gameId, key);
    for (const id of link.siblingIds) this.passOn(lead, id);
  }

  /** One crew takes the lead crew's design state (still in shift 1, without a voyage yet). */
  private passOn(lead: EngineState, gameId: string): void {
    if (lead.design.status === 'waiting') return;
    this.commit(gameId, (st) => {
      if (st.shift !== 1 || st.voyage || isTerminal(st.phase)) return null;
      if (lead.design.status === 'designing') {
        return st.design.status === 'waiting' ? setDesign(st, { status: 'designing', providerUserId: lead.design.providerUserId, taskId: null, attempt: 1 }) : null;
      }
      if (lead.design.status === 'ai' && lead.voyage) {
        const installed = installVoyage(st, lead.voyage);
        installed.state.design = { ...installed.state.design, providerUserId: lead.design.providerUserId };
        return installed;
      }
      return useFallbackVoyage(st, 'the event sails with the built-in voyage');
    });
  }

  // -------------------------------------------------------------------------
  // The host's AI designs the voyage (during shift 1)
  // -------------------------------------------------------------------------

  /**
   * Whose seat designs the voyage: in an event the event host first (for every crew), then the
   * game's creator, then the crew in join order.
   */
  voyageDesigner(gameId: string, s: EngineState): string | null {
    const host = this.lobby.getGame(gameId)?.hostUserId;
    const eventHost = eventLinkOf(this.db, gameId)?.hostUserId;
    const order = [...new Set([...(eventHost ? [eventHost] : []), ...(host ? [host] : []), ...s.players])];
    return order.find((u) => this.canDesign(u)) ?? null;
  }

  private canDesign(userId: string | null): boolean {
    if (!userId || !this.link) return false;
    const status = this.link.providerStatus(userId);
    if (!status?.available || !this.link.onServerMachine(userId)) return false;
    return this.link.liveAi || SIMULATED_PROVIDERS.has(status.providerId);
  }

  private requestVoyage(gameId: string, attempt = 1): void {
    if (!this.tasks || !this.link) return;
    const world = this.loadWorld(this.db, gameId);
    if (!world) return;
    const s = world.state;
    if (s.design.status !== 'waiting' || s.shift !== 1 || isTerminal(s.phase) || s.voyage) return;
    // An event's other crews don't ask: they take the lead crew's voyage (shareDesign).
    const link = eventLinkOf(this.db, gameId);
    if (link && !link.isLead && link.leadGameId && this.lobby.getGame(link.leadGameId)?.status === 'active') {
      const lead = this.loadWorld(this.db, link.leadGameId)?.state;
      if (lead) this.passOn(lead, gameId);
      return;
    }
    const provider = this.voyageDesigner(gameId, s);
    if (!provider) return; // a bridge may still connect during shift 1 (providerReady)
    const [row] = this.tasks.createTasks(
      gameId,
      [
        {
          userId: provider,
          taskType: VOYAGE_TASK,
          title: 'Engine Room Panic: design the voyage',
          instructions: VOYAGE_INSTRUCTIONS,
          context: voyageContext(s, s.rng),
        },
      ],
      provider,
      'engine.voyage.requested',
    );
    if (!row || row.status === 'pending') {
      // Not delivered (the bridge dropped in between): leave the game waiting for the next bridge.
      if (row) this.tasks.cancel(row.id, 'The voyage designer is not reachable');
      return;
    }
    this.commit(gameId, (st) =>
      st.design.status === 'waiting' && st.shift === 1 && !st.voyage
        ? setDesign(st, { status: 'designing', providerUserId: provider, taskId: row.id, attempt })
        : null,
    );
  }

  /** The voyage task finished: use the voyage, retry once, or sail with the built-in one. */
  private voyageSettled(row: TaskRow): void {
    const world = this.loadWorld(this.db, row.gameId);
    if (!world) return;
    const s = world.state;
    if (s.design.taskId !== row.id || s.design.status !== 'designing' || isTerminal(s.phase)) return;
    if (row.status === 'completed') {
      const voyage = EngineAiVoyage.safeParse(row.result);
      if (voyage.success && s.shift === 1 && !s.voyage) {
        this.commit(row.gameId, (st) => (st.design.taskId === row.id ? installVoyage(st, { source: 'ai', id: row.id, voyage: voyage.data }) : null));
        return;
      }
    }
    const design: Design = s.design;
    if (design.attempt < 2 && this.canDesign(design.providerUserId) && s.shift === 1 && !isTerminal(s.phase)) {
      this.commit(row.gameId, (st) => (st.design.taskId === row.id ? setDesign(st, { status: 'waiting', providerUserId: null, taskId: null, attempt: design.attempt }) : null));
      this.requestVoyage(row.gameId, design.attempt + 1);
      return;
    }
    this.commit(row.gameId, (st) => (st.design.taskId === row.id ? useFallbackVoyage(st, row.error ?? row.status) : null));
  }

  /** Applies a change to one game's world in a transaction, then pushes it. */
  private commit(gameId: string, change: (s: EngineState) => EngineResult | null): void {
    const now = this.now();
    let result: { state: EngineState; ended: boolean } | null = null;
    try {
      result = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, gameId);
        if (!world) return null;
        const applied = change(world.state);
        if (!applied) return null;
        return { state: applied.state, ended: this.write(tx, gameId, world.version, world.state, applied, now) };
      });
    } catch (err) {
      if (!(err instanceof EngineRoomError)) throw err; // e.g. "too late": nothing to do
    }
    if (result) this.afterChange(gameId, result.state, result.ended);
  }

  private activeGameIds(): string[] {
    return this.db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.gameType, 'engine-room'), eq(games.status, 'active')))
      .all()
      .map((g) => g.id);
  }

  /**
   * Keeps the clock running while any shift counts down or runs (paused shifts don't tick), and
   * between shifts once someone is ready, so a holdout who drops off doesn't block the rest.
   */
  private track(gameId: string, state: EngineState): void {
    const ticking =
      (!state.paused && (state.phase === 'countdown' || state.phase === 'running')) || (state.phase === 'between' && state.ready.length > 0);
    if (ticking) this.live.add(gameId);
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
  // Persistence and pushes
  // -------------------------------------------------------------------------

  /** Snapshot + events (+ finished status) in the caller's transaction. Returns true if the game just ended. */
  private write(tx: Tx, gameId: string, readVersion: number, before: EngineState, applied: EngineResult, now: number, actionId?: string): boolean {
    const res = tx
      .update(worldStates)
      .set({ state: applied.state, version: applied.state.version, updatedAt: now })
      .where(and(eq(worldStates.gameId, gameId), eq(worldStates.version, readVersion)))
      .run();
    if (res.changes !== 1) throw new AppError('conflict', 'The game changed at the same time; try again');
    for (const e of applied.events) {
      appendEvent(tx, gameId, e.type, e.actorUserId, actionId ? { ...e.payload, actionId } : e.payload, now);
    }
    const ended = isTerminal(applied.state.phase) && !isTerminal(before.phase);
    if (ended) {
      tx.update(games).set({ status: 'finished' }).where(eq(games.id, gameId)).run();
      appendEvent(tx, gameId, 'game.finished', null, { phase: applied.state.phase }, now);
    }
    return ended;
  }

  /** Shared view to the room, and each player's own panel and order to them alone. */
  private broadcast(gameId: string, state?: EngineState): void {
    const s = state ?? this.loadWorld(this.db, gameId)?.state;
    if (!s) return;
    const now = this.now();
    this.notifier.stateChanged(engineView(gameId, s, this.names(gameId), this.online(gameId, s), now));
    for (const p of s.players) {
      this.notifier.meChanged(p, { gameId, version: s.version, serverNow: now, me: enginePrivateView(s, p, now) });
    }
  }

  private online(gameId: string, s: EngineState): Set<string> {
    return new Set(s.players.filter((p) => this.isOnline(gameId, p)));
  }

  private loadWorld(db: DbOrTx, gameId: string): { version: number; state: EngineState } | null {
    const row = db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    return row ? { version: row.version, state: withDefaults(row.state as EngineState) } : null;
  }

  private requireWorld(db: DbOrTx, gameId: string): { version: number; state: EngineState } {
    const world = this.loadWorld(db, gameId);
    if (!world) throw notFound('Voyage (it has not started yet)');
    return world;
  }

  private names(gameId: string): Map<string, string> {
    return new Map(this.lobby.members(gameId).map((m) => [m.userId, m.displayName]));
  }
}

function toAppError(err: unknown): unknown {
  if (err instanceof EngineRoomError) return new AppError(err.code === 'invalid_action' ? 'bad_request' : err.code, err.message);
  return err;
}
