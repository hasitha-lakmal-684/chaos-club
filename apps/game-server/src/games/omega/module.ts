import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  type EventStanding,
  BriefingRequest,
  OMEGA_RULES,
  isOmegaTask,
  OmegaAction,
  OmegaTurnResult,
  type AgentStatus,
  type OmegaActionResponse,
  type OmegaStateResponse,
  type OmegaView,
  type PlayerTaskView,
} from '@chaos-club/shared-contracts';
import { toView, type TaskRow, type TaskService } from '../../agents/task-service.js';
import { AppError, notFound } from '../../errors.js';
import { eventLinkOf } from '../../events/event-link.js';
import type { GameModule } from '../../game-engine/module.js';
import type { LobbyService, Member } from '../../lobby/lobby-service.js';
import type { Db, DbOrTx, Tx } from '../../persistence/db.js';
import { appendEvent } from '../../persistence/events.js';
import { gameActions, games, worldStates } from '../../persistence/schema.js';
import {
  applyOmegaAction,
  assignLink,
  createOmegaWorld,
  dropToOptions,
  installScenario,
  intelFor,
  isTerminal,
  OmegaEngineError,
  resolveTurn,
  type LinkTask,
  type OmegaEvent,
  type OmegaResult,
  type OmegaState,
} from './engine.js';
import type { LibraryScenario } from './library.js';
import {
  BRIEFING_INSTRUCTIONS,
  briefingContext,
  briefingTitle,
  GENESIS_INSTRUCTIONS,
  genesisContext,
  turnContext,
  TURN_INSTRUCTIONS,
} from './prompts.js';

/** How often a player can ask their own agent about one round. */
export const OMEGA_BRIEFINGS_PER_ROUND = 2;
import { omegaPrivateView, omegaView } from './views.js';

export interface OmegaNotifier {
  stateChanged(view: OmegaView): void;
  statusChanged(gameId: string): void;
}

export interface OmegaLinkOptions {
  /** Status of a player's connected bridge if its provider is available, else null. */
  providerStatus(userId: string): AgentStatus | null;
  /** Whether that player's ready bridge connected from the game server's own machine. */
  onServerMachine(userId: string): boolean;
  /**
   * Whether a live AI provider (the host's Claude) may run OMEGA. On by default (approved
   * 2026-11-15); when off, only the simulated `mock` provider can.
   */
  liveAi: boolean;
  /** How long to wait for a provider to (re)connect before falling back. */
  waitMs: number;
}

/** Providers that never call a real AI service: always allowed to play OMEGA. */
const SIMULATED_PROVIDERS: ReadonlySet<string> = new Set(['mock']);
const OPEN_STATUSES: readonly string[] = ['pending', 'assigned'];

/**
 * OMEGA: The Last Protocol.
 *
 * The world (one JSON snapshot) and the event log are written together in one transaction per
 * change. OMEGA's work runs as agent tasks on the bridge running on the game server's own
 * machine, with one retry, then the built-in library or fixed options. Players' bridges on other
 * laptops never get OMEGA's work. There is never more than one OMEGA request in flight per game.
 */
export class OmegaModule implements GameModule {
  readonly type = 'omega' as const;
  private readonly pumping = new Set<string>();
  private readonly again = new Set<string>();
  private readonly waitingSince = new Map<string, number>();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly library: LibraryScenario[],
    private readonly notifier: OmegaNotifier,
    private readonly now: () => number,
    private readonly tasks: TaskService,
    private readonly link: OmegaLinkOptions,
    private readonly seed: () => number = () => randomInt(0, 2 ** 31),
  ) {
    tasks.onSettled((row) => {
      if (isOmegaTask(row.taskType)) this.pump(row.gameId);
    });
  }

  // -------------------------------------------------------------------------
  // GameModule
  // -------------------------------------------------------------------------

  /** Winners: lower protocol, then fewer rounds. Losers: more weaknesses found. */
  standing(gameId: string): EventStanding | null {
    const row = this.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    if (!row) return null;
    const s = row.state as OmegaState;
    const found = s.discovered.length;
    const finished = isTerminal(s.phase);
    const won = finished ? s.phase === 'victory' : null;
    const progress = won ? 1 : Math.min(1, (found + (s.phase === 'confrontation' ? 0.5 : 0)) / (OMEGA_RULES.weaknesses + 1));
    const label =
      s.phase === 'victory'
        ? `OMEGA shut down · protocol ${s.protocol}/${OMEGA_RULES.protocolMax}`
        : s.phase === 'defeat'
          ? `OMEGA won · ${found}/${OMEGA_RULES.weaknesses} weaknesses found`
          : s.phase === 'genesis'
            ? 'OMEGA is waking up'
            : s.phase === 'confrontation'
              ? `Final confrontation · protocol ${s.protocol}/${OMEGA_RULES.protocolMax}`
              : `Round ${s.round} · ${found}/${OMEGA_RULES.weaknesses} weaknesses · protocol ${s.protocol}/${OMEGA_RULES.protocolMax}`;
    const score = won ? (OMEGA_RULES.protocolMax - s.protocol) * 100 - s.rounds.length : found * 100 - s.protocol;
    return { finished, won, score, label, progress, finishedAt: finished ? new Date(row.updatedAt).toISOString() : null };
  }

  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seed?: number): void {
    const { state, events } = createOmegaWorld(
      crew.map((m) => m.userId),
      seed ?? this.seed(),
    );
    tx.insert(worldStates).values({ gameId: game.id, version: state.version, state, updatedAt: now }).run();
    for (const e of events) appendEvent(tx, game.id, e.type, e.actorUserId, e.payload, now);
  }

  afterStart(gameId: string): void {
    this.broadcast(gameId);
    this.pump(gameId);
  }

  getState(gameId: string, userId: string): OmegaStateResponse {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    const names = this.names(gameId);
    const me = omegaPrivateView(state, userId, names);
    if (!me) throw new AppError('forbidden', 'You joined after the mission started');
    return { view: omegaView(gameId, state, names), me };
  }

  act(gameId: string, userId: string, raw: unknown): OmegaActionResponse {
    const action = OmegaAction.parse(raw);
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
      let applied: OmegaResult;
      try {
        applied = applyOmegaAction(world.state, userId, action);
      } catch (err) {
        throw toAppError(err);
      }
      tx.insert(gameActions).values({ gameId, actionId: action.actionId, userId, type: action.type, createdAt: now }).run();
      const ended = this.write(tx, gameId, world.version, world.state, applied, now, action.actionId);
      return { outcome: 'applied' as const, state: applied.state, ended };
    });

    const view = omegaView(gameId, result.state, this.names(gameId));
    if (result.outcome === 'applied') {
      this.notifier.stateChanged(view);
      if (result.ended) this.notifier.statusChanged(gameId);
      if (result.state.phase === 'deliberation') this.pump(gameId);
    }
    return { outcome: result.outcome, view };
  }

  /**
   * "Ask my agent": the player's own agent (on their own bridge) looks at their own intel for
   * this round. Any ready provider may do this; it is the player's own help, not OMEGA.
   */
  requestBriefing(gameId: string, userId: string, raw: unknown): PlayerTaskView {
    const req = BriefingRequest.parse(raw ?? {});
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    if (!state.challenge || (state.phase !== 'investigation' && state.phase !== 'deliberation')) {
      throw new AppError('invalid_state', 'There is no challenge to analyse right now');
    }
    if (!state.players.some((p) => p.userId === userId)) throw new AppError('forbidden', 'You are not on this team');
    if (this.link.providerStatus(userId) === null) throw new AppError('invalid_state', 'Connect your agent first (see "Your field agent")');
    if (this.tasks.openTasks(gameId, userId, 'role-briefing').length > 0) throw new AppError('conflict', 'Your agent is already working on it');
    const title = briefingTitle(state.round, state.challenge.data.title);
    const asked = this.tasks.countTasks(gameId, userId, 'role-briefing').filter((t) => t.title === title).length;
    if (asked >= OMEGA_BRIEFINGS_PER_ROUND) throw new AppError('rate_limited', `Your agent can help ${OMEGA_BRIEFINGS_PER_ROUND} times per round`);

    const names = this.names(gameId);
    const [row] = this.tasks.createTasks(
      gameId,
      [
        {
          userId,
          taskType: 'role-briefing',
          title,
          instructions: BRIEFING_INSTRUCTIONS,
          context: briefingContext(state, userId, intelFor(state, userId), names, req.question),
        },
      ],
      userId,
      'briefing.requested',
    );
    return toView(row!);
  }

  summary(gameId: string, userId: string): OmegaView {
    this.lobby.requireMember(gameId, userId);
    return omegaView(gameId, this.requireWorld(this.db, gameId).state, this.names(gameId));
  }

  /** After a host restart: drop requests the world no longer tracks, then carry on. */
  recover(): void {
    const active = this.db.select({ id: games.id }).from(games).where(and(eq(games.gameType, 'omega'), eq(games.status, 'active'))).all();
    for (const { id } of active) {
      const world = this.loadWorld(this.db, id);
      const current = world?.state.link.task?.taskId;
      for (const row of this.tasks.openOmegaTasks(id)) {
        // Undelivered requests may wait for a bridge that never returns: settle them so the link moves on.
        if (row.id !== current || row.status === 'pending') this.tasks.cancel(row.id, 'interrupted by a host restart');
      }
      this.pump(id);
    }
  }

  /** A player's bridge became available: a game waiting for a provider can continue now. */
  providerReady(userId: string): void {
    // Every waiting game: an event host's bridge serves crews they aren't a member of.
    for (const gameId of [...this.waitingSince.keys()]) this.pump(gameId);
    void userId;
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  // -------------------------------------------------------------------------
  // The OMEGA link
  // -------------------------------------------------------------------------

  /**
   * Who plays OMEGA: the player whose ready agent runs on the game server's own machine (the
   * game's creator first, then in join order). Bridges on other laptops never play OMEGA. With
   * none, the game waits briefly for one before using its built-in fallback.
   */
  omegaProvider(gameId: string): string | null {
    const game = this.lobby.getGame(gameId);
    if (!game) return null;
    const members = this.lobby.members(gameId).map((m) => m.userId);
    // In an event, the event host's agent plays OMEGA for every crew, even crews they aren't in.
    const eventHost = eventLinkOf(this.db, gameId)?.hostUserId;
    const ordered = [...new Set([...(eventHost ? [eventHost] : []), game.hostUserId, ...members])];
    return ordered.find((u) => (members.includes(u) || u === eventHost) && this.canPlayOmega(u)) ?? null;
  }

  private canPlayOmega(userId: string): boolean {
    const status = this.link.providerStatus(userId);
    if (!status?.available || !this.link.onServerMachine(userId)) return false;
    return this.link.liveAi || SIMULATED_PROVIDERS.has(status.providerId);
  }

  /** Drives OMEGA's requests forward until the game waits for someone. Re-entrant calls are folded in. */
  private pump(gameId: string): void {
    if (this.pumping.has(gameId)) {
      this.again.add(gameId);
      return;
    }
    this.pumping.add(gameId);
    try {
      for (let i = 0; i < 20; i++) {
        this.again.delete(gameId);
        if (!this.step(gameId) && !this.again.has(gameId)) break;
      }
    } finally {
      this.pumping.delete(gameId);
      this.again.delete(gameId);
    }
  }

  /** One move of the link state machine. Returns true if the world changed. */
  private step(gameId: string): boolean {
    if (this.lobby.getGame(gameId)?.status !== 'active') {
      this.waitingSince.delete(gameId);
      return false; // ended by the host: OMEGA stops asking
    }
    const world = this.loadWorld(this.db, gameId);
    if (!world) return false;
    const s = world.state;
    if (s.phase !== 'genesis' && s.phase !== 'deliberation') {
      this.waitingSince.delete(gameId);
      return false;
    }
    const kind = s.phase === 'genesis' ? 'genesis' : 'turn';
    const task = s.link.task;

    // An event's other crews don't ask for a scenario: they get the lead crew's (same as theirs).
    if (kind === 'genesis' && !task) {
      const link = eventLinkOf(this.db, gameId);
      if (link && !link.isLead && link.leadGameId && this.lobby.getGame(link.leadGameId)?.status === 'active') {
        const lead = this.loadWorld(this.db, link.leadGameId)?.state;
        if (!lead?.scenario) return false; // the lead crew's scenario isn't written yet
        this.commit(gameId, world.version, s, installScenario(s, lead.scenario, lead.source ?? 'library', lead.libraryId));
        return true;
      }
    }

    if (task) {
      const row = this.tasks.findRow(task.taskId);
      if (row && OPEN_STATUSES.includes(row.status)) return false; // still working
      if (row?.status === 'completed') {
        const applied = this.tryApply(s, kind, row);
        if (applied) {
          this.commit(gameId, world.version, s, applied);
          return true;
        }
      }
      // Failed, timed out, cancelled, missing, or an answer the engine rejected.
      const next = this.nextTry(gameId, task);
      if (next) return this.dispatch(gameId, world.version, s, kind, next);
      return this.fallBack(gameId, world.version, s);
    }

    const host = this.omegaProvider(gameId);
    if (host) return this.dispatch(gameId, world.version, s, kind, { providerUserId: host, attempt: 1 });
    return this.fallBack(gameId, world.version, s);
  }

  private tryApply(s: OmegaState, kind: 'genesis' | 'turn', row: TaskRow): OmegaResult | null {
    try {
      return kind === 'genesis' ? installScenario(s, row.result, 'ai') : resolveTurn(s, OmegaTurnResult.parse(row.result));
    } catch {
      return null; // treated like a failed request: retry on the host or fall back
    }
  }

  /** One retry on the same bridge, while it still qualifies. Never another provider mid-request. */
  private nextTry(gameId: string, task: LinkTask): Omit<LinkTask, 'taskId' | 'kind'> | null {
    const allowed = this.lobby.isMember(gameId, task.providerUserId) || eventLinkOf(this.db, gameId)?.hostUserId === task.providerUserId;
    const same = task.attempt < 2 && allowed && this.canPlayOmega(task.providerUserId);
    return same ? { providerUserId: task.providerUserId, attempt: task.attempt + 1 } : null;
  }

  private dispatch(
    gameId: string,
    readVersion: number,
    s: OmegaState,
    kind: 'genesis' | 'turn',
    target: Omit<LinkTask, 'taskId' | 'kind'>,
  ): boolean {
    this.waitingSince.delete(gameId);
    const names = this.names(gameId);
    const [row] = this.tasks.createTasks(
      gameId,
      [
        kind === 'genesis'
          ? {
              userId: target.providerUserId,
              taskType: 'omega-genesis',
              title: 'OMEGA: design the game',
              instructions: GENESIS_INSTRUCTIONS,
              context: genesisContext(s),
            }
          : {
              userId: target.providerUserId,
              taskType: 'omega-turn',
              title: `OMEGA: answer round ${s.round}`,
              instructions: TURN_INSTRUCTIONS,
              context: turnContext(s, names),
            },
      ],
      target.providerUserId,
      'omega.requested',
    );
    this.commit(gameId, readVersion, s, assignLink(s, { taskId: row!.id, kind, ...target }));
    // Not delivered (the bridge dropped in between): settle it now so the next try starts.
    if (row!.status === 'pending') this.tasks.cancel(row!.id, "OMEGA's provider is not reachable");
    return true;
  }

  /** No provider can answer: wait briefly for one to (re)connect, then use the built-in fallback. */
  private fallBack(gameId: string, readVersion: number, s: OmegaState): boolean {
    const now = this.now();
    if (!this.waitingSince.has(gameId)) this.waitingSince.set(gameId, now);
    const remaining = this.waitingSince.get(gameId)! + this.link.waitMs - now;
    if (remaining > 0) {
      this.schedule(gameId, remaining);
      return false;
    }
    this.waitingSince.delete(gameId);

    if (s.phase === 'genesis') {
      const pick = this.library[s.seed % this.library.length]!;
      const installed = installScenario(s, pick.scenario, 'library', pick.id);
      const events: OmegaEvent[] = s.link.task
        ? [{ type: 'omega.link.lost', actorUserId: null, payload: { during: 'genesis' } }, ...installed.events]
        : installed.events;
      this.commit(gameId, readVersion, s, { state: installed.state, events });
      return true;
    }
    this.commit(gameId, readVersion, s, dropToOptions(s));
    return true;
  }

  private schedule(gameId: string, ms: number): void {
    if (this.timers.has(gameId)) return;
    const timer = setTimeout(() => {
      this.timers.delete(gameId);
      this.pump(gameId);
    }, ms);
    timer.unref();
    this.timers.set(gameId, timer);
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  /** Writes an engine result outside a player action, then broadcasts it. */
  private commit(gameId: string, readVersion: number, before: OmegaState, applied: OmegaResult): void {
    const now = this.now();
    const ended = this.db.transaction((tx) => this.write(tx, gameId, readVersion, before, applied, now));
    this.broadcast(gameId, applied.state);
    if (ended) this.notifier.statusChanged(gameId);
    // The lead crew of an event has its scenario: the other crews take it now.
    if (before.phase === 'genesis' && applied.state.scenario) {
      const link = eventLinkOf(this.db, gameId);
      if (link?.isLead) for (const id of link.siblingIds) this.pump(id);
    }
  }

  /** Snapshot + events (+ finished status) in the caller's transaction. Returns true if the game just ended. */
  private write(tx: Tx, gameId: string, readVersion: number, before: OmegaState, applied: OmegaResult, now: number, actionId?: string): boolean {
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

  private broadcast(gameId: string, state?: OmegaState): void {
    const s = state ?? this.loadWorld(this.db, gameId)?.state;
    if (s) this.notifier.stateChanged(omegaView(gameId, s, this.names(gameId)));
  }

  private loadWorld(db: DbOrTx, gameId: string): { version: number; state: OmegaState } | null {
    const row = db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    return row ? { version: row.version, state: row.state as OmegaState } : null;
  }

  private requireWorld(db: DbOrTx, gameId: string): { version: number; state: OmegaState } {
    const world = this.loadWorld(db, gameId);
    if (!world) throw notFound('Mission (it has not started yet)');
    return world;
  }

  private names(gameId: string): Map<string, string> {
    return new Map(this.lobby.members(gameId).map((m) => [m.userId, m.displayName]));
  }
}

function toAppError(err: unknown): unknown {
  if (err instanceof OmegaEngineError) return new AppError(err.code === 'invalid_action' ? 'bad_request' : err.code, err.message);
  return err;
}
