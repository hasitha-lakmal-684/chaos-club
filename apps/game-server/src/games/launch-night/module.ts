import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  LaunchAction,
  LaunchAiProduct,
  LaunchPostmortem,
  LAUNCH_RULES,
  LAUNCH_TASK_TYPES,
  type AgentStatus,
  type EventStanding,
  type LaunchActionResponse,
  type LaunchMeUpdate,
  type LaunchProduct,
  type LaunchStateResponse,
  type LaunchView,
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
  applyLaunchAction,
  createLaunchWorld,
  installProduct,
  isTerminal,
  LaunchNightError,
  pauseForRestart,
  postmortemAsked,
  postmortemFailed,
  setDesign,
  setPostmortem,
  tickLaunch,
  useFallbackProduct,
  withDefaults,
  type Design,
  type LaunchResult,
  type LaunchState,
} from './engine.js';
import type { LaunchLibrary } from './library.js';
import { POSTMORTEM_INSTRUCTIONS, PRODUCT_INSTRUCTIONS, postmortemContext, productContext } from './prompts.js';
import { launchPrivateView, launchView } from './views.js';

export interface LaunchNotifier {
  /** Shared view, to everyone watching the game. */
  stateChanged(view: LaunchView): void;
  /** One player's own panel and order, to that player only. */
  meChanged(userId: string, update: LaunchMeUpdate): void;
  /** The game finished (lobby lists and summaries change). */
  statusChanged(gameId: string): void;
}

/** Who may write products and post-mortems: the same rule as OMEGA and Engine Room Panic. */
export interface LaunchLinkOptions {
  providerStatus(userId: string): AgentStatus | null;
  /** Only a bridge on the host's own machine runs work for the whole game. */
  onServerMachine(userId: string): boolean;
  /** Off: only the simulated provider writes; real AI providers are not asked. */
  liveAi: boolean;
}

export interface LaunchClockOptions {
  /** How often running acts tick. */
  tickMs: number;
  /** Tests drive `tick()` themselves. */
  manual?: boolean;
}

/** Providers that are not real AI (always allowed, cost nothing). */
const SIMULATED_PROVIDERS = new Set(['mock']);
const PRODUCT_TASK = 'launch-product';
const POSTMORTEM_TASK = 'launch-postmortem';

/**
 * Launch Night. The world is one JSON snapshot written with its events in one transaction per
 * change. While an act counts down or runs, a clock ticks every `tickMs` and writes only when
 * something changed. During Act 1 the host's AI writes the product for acts 2-4; at the end it
 * writes the post-mortem. Both are optional: built-in content stands in.
 */
export class LaunchNightModule implements GameModule {
  readonly type = 'launch-night' as const;
  /** Games whose act is counting down or running. */
  private readonly live = new Set<string>();
  private clock: NodeJS.Timeout | null = null;
  /** Product tasks already cancelled because Act 1 ended first. */
  private readonly abandoned = new Set<string>();
  /** What each event lead last passed on, so a lead's every tick doesn't re-check its siblings. */
  private readonly shared = new Map<string, string>();
  /** Every control name a product must not reuse (the code freeze's and the built-in products'). */
  private readonly reservedNames: string[];

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly library: LaunchLibrary,
    private readonly notifier: LaunchNotifier,
    private readonly now: () => number,
    private readonly isOnline: (gameId: string, userId: string) => boolean,
    private readonly clockOptions: LaunchClockOptions,
    private readonly tasks: TaskService | null = null,
    private readonly link: LaunchLinkOptions | null = null,
    private readonly seed: () => number = () => randomInt(0, 2 ** 31),
  ) {
    this.reservedNames = Object.values(library.codeFreeze.pack.controls)
      .flat()
      .map((c) => c.name);
    tasks?.onSettled((row) => {
      if (row.taskType === PRODUCT_TASK) this.productSettled(row);
      else if (row.taskType === POSTMORTEM_TASK) this.postmortemSettled(row);
    });
  }

  // -------------------------------------------------------------------------
  // GameModule
  // -------------------------------------------------------------------------

  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seedOverride?: number): void {
    const seed = seedOverride ?? this.seed();
    // The host's AI writes acts 2+ during Act 1; this built-in product stands by. An event's
    // crews share the seed, so they would launch the same one.
    const fallback = this.library.products[seed % this.library.products.length]!;
    const { state, events } = createLaunchWorld(
      crew.map((m) => m.userId),
      seed,
      this.library.codeFreeze,
      this.tasks && this.link ? null : fallback,
      fallback,
    );
    tx.insert(worldStates).values({ gameId: game.id, version: state.version, state, updatedAt: now }).run();
    for (const e of events) appendEvent(tx, game.id, e.type, e.actorUserId, e.payload, now);
  }

  afterStart(gameId: string): void {
    this.broadcast(gameId);
    this.requestProduct(gameId);
  }

  /** A bridge came (back): games still waiting for a product writer may ask it now. */
  providerReady(): void {
    for (const id of this.activeGameIds()) this.requestProduct(id);
  }

  getState(gameId: string, userId: string): LaunchStateResponse {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    if (!state.players.includes(userId)) throw new AppError('forbidden', 'You joined after the launch started');
    const now = this.now();
    return { view: launchView(gameId, state, this.names(gameId), this.online(gameId, state), now), me: launchPrivateView(state, userId, now) };
  }

  act(gameId: string, userId: string, raw: unknown): LaunchActionResponse {
    const action = LaunchAction.parse(raw);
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
      let applied: LaunchResult;
      try {
        applied = applyLaunchAction(world.state, userId, action, now, this.online(gameId, world.state));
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
      view: launchView(gameId, result.state, this.names(gameId), this.online(gameId, result.state), now),
      me: launchPrivateView(result.state, userId, now),
    };
  }

  requestBriefing(): PlayerTaskView {
    throw new AppError('invalid_state', 'No time for agents on launch night: shout instead');
  }

  summary(gameId: string, userId: string): LaunchView {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    return launchView(gameId, state, this.names(gameId), this.online(gameId, state), this.now());
  }

  /** Winners: more uptime left (as a share). Losers: further along. */
  standing(gameId: string): EventStanding | null {
    const row = this.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    if (!row) return null;
    const s = withDefaults(row.state as LaunchState);
    const uptimePct = Math.round((100 * s.uptime) / s.uptimeMax);
    const inAct = s.phase === 'running' && s.target > 0 ? Math.min(1, s.progress / s.target) : 0;
    const progress = s.phase === 'victory' ? 1 : (s.act - 1 + inAct) / LAUNCH_RULES.acts;
    const finished = isTerminal(s.phase);
    const won = finished ? s.phase === 'victory' : null;
    const label =
      s.phase === 'victory'
        ? `Launched · uptime ${uptimePct}%`
        : s.phase === 'defeat'
          ? `Outage in act ${s.act}`
          : s.phase === 'running'
            ? `Act ${s.act} of ${LAUNCH_RULES.acts} · uptime ${uptimePct}%`
            : s.act === 1
              ? 'Getting ready'
              : `Stand-up before act ${s.act} · uptime ${uptimePct}%`;
    return { finished, won, score: won ? uptimePct : Math.round(progress * 1000), label, progress, finishedAt: finished ? new Date(row.updatedAt).toISOString() : null };
  }

  /** After a host restart, running acts wait paused until a player resumes them; AI requests start over. */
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
        // A product request in flight died with the host: ask again when a bridge connects.
        if (s.design.status === 'designing') {
          const waiting = setDesign(s, { status: 'waiting', providerUserId: null, taskId: null, attempt: 0 });
          this.write(tx, id, version, s, waiting, now);
          s = waiting.state;
        }
        return s;
      });
      for (const row of this.tasks?.openTasksOfType(id, [...LAUNCH_TASK_TYPES]) ?? []) this.tasks!.cancel(row.id, 'The host restarted');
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
      const applied = tickLaunch(world.state, now, this.online(gameId, world.state));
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

  private afterChange(gameId: string, state: LaunchState, ended: boolean): void {
    this.broadcast(gameId, state);
    if (ended) this.notifier.statusChanged(gameId);
    this.track(gameId, state);
    // Act 1 ended (or the game did) before the AI delivered: stop it writing a product nobody will launch.
    const taskId = state.design.taskId;
    if (taskId && (state.design.status === 'library' || ended) && !this.abandoned.has(taskId)) {
      this.abandoned.add(taskId);
      this.tasks?.cancel(taskId, ended ? 'The night is over' : 'Too late: the team launched a built-in product');
    }
    this.shareDesign(gameId, state);
    if (ended) this.requestPostmortem(gameId, state);
  }

  /**
   * An event's lead crew passes its product on: while it is being written the other crews show
   * that; once it is in (AI or built-in) every crew still in Act 1 gets the same one.
   */
  private shareDesign(gameId: string, lead: LaunchState): void {
    const key = `${lead.design.status}:${lead.product?.id ?? ''}`;
    if (this.shared.get(gameId) === key || lead.design.status === 'waiting') return;
    const link = eventLinkOf(this.db, gameId);
    if (!link?.isLead) return;
    this.shared.set(gameId, key);
    for (const id of link.siblingIds) this.passOn(lead, id);
  }

  private passOn(lead: LaunchState, gameId: string): void {
    if (lead.design.status === 'waiting') return;
    this.commit(gameId, (st) => {
      if (st.act !== 1 || st.product || isTerminal(st.phase)) return null;
      if (lead.design.status === 'designing') {
        return st.design.status === 'waiting' ? setDesign(st, { status: 'designing', providerUserId: lead.design.providerUserId, taskId: null, attempt: 1 }) : null;
      }
      if (lead.design.status === 'ai' && lead.product) {
        const installed = installProduct(st, lead.product);
        installed.state.design = { ...installed.state.design, providerUserId: lead.design.providerUserId };
        return installed;
      }
      return useFallbackProduct(st, 'the event launches the built-in product');
    });
  }

  // -------------------------------------------------------------------------
  // The host's AI writes the product (during Act 1) and the post-mortem (at the end)
  // -------------------------------------------------------------------------

  /** Whose seat writes: in an event the event host first, then the game's creator, then the team in join order. */
  productWriter(gameId: string, s: LaunchState): string | null {
    const host = this.lobby.getGame(gameId)?.hostUserId;
    const eventHost = eventLinkOf(this.db, gameId)?.hostUserId;
    const order = [...new Set([...(eventHost ? [eventHost] : []), ...(host ? [host] : []), ...s.players])];
    return order.find((u) => this.canWrite(u)) ?? null;
  }

  private canWrite(userId: string | null): boolean {
    if (!userId || !this.link) return false;
    const status = this.link.providerStatus(userId);
    if (!status?.available || !this.link.onServerMachine(userId)) return false;
    return this.link.liveAi || SIMULATED_PROVIDERS.has(status.providerId);
  }

  private requestProduct(gameId: string, attempt = 1): void {
    if (!this.tasks || !this.link) return;
    const world = this.loadWorld(this.db, gameId);
    if (!world) return;
    const s = world.state;
    if (s.design.status !== 'waiting' || s.act !== 1 || isTerminal(s.phase) || s.product) return;
    // An event's other crews don't ask: they take the lead crew's product (shareDesign).
    const link = eventLinkOf(this.db, gameId);
    if (link && !link.isLead && link.leadGameId && this.lobby.getGame(link.leadGameId)?.status === 'active') {
      const lead = this.loadWorld(this.db, link.leadGameId)?.state;
      if (lead) this.passOn(lead, gameId);
      return;
    }
    const provider = this.productWriter(gameId, s);
    if (!provider) return; // a bridge may still connect during Act 1 (providerReady)
    const avoid = [...this.reservedNames, ...this.library.products.map((p) => p.product.product.name)];
    const [row] = this.tasks.createTasks(
      gameId,
      [
        {
          userId: provider,
          taskType: PRODUCT_TASK,
          title: 'Launch Night: write the product',
          instructions: PRODUCT_INSTRUCTIONS,
          context: productContext(s, s.rng, avoid),
        },
      ],
      provider,
      'launch.product.requested',
    );
    if (!row || row.status === 'pending') {
      // Not delivered (the bridge dropped in between): leave the game waiting for the next bridge.
      if (row) this.tasks.cancel(row.id, 'The product writer is not reachable');
      return;
    }
    this.commit(gameId, (st) =>
      st.design.status === 'waiting' && st.act === 1 && !st.product ? setDesign(st, { status: 'designing', providerUserId: provider, taskId: row.id, attempt }) : null,
    );
  }

  /** A product must not reuse a code-freeze control: the planted flag stays on a panel in acts 2 and 3. */
  private clashes(product: LaunchProduct): boolean {
    const reserved = new Set(this.reservedNames.map((n) => n.toLowerCase()));
    return Object.values(product.controls)
      .flat()
      .some((c) => reserved.has(c.name.toLowerCase()));
  }

  /** The product task finished: use the product, retry once, or launch the built-in one. */
  private productSettled(row: TaskRow): void {
    const world = this.loadWorld(this.db, row.gameId);
    if (!world) return;
    const s = world.state;
    if (s.design.taskId !== row.id || s.design.status !== 'designing' || isTerminal(s.phase)) return;
    if (row.status === 'completed') {
      const product = LaunchAiProduct.safeParse(row.result);
      if (product.success && !this.clashes(product.data) && s.act === 1 && !s.product) {
        this.commit(row.gameId, (st) => (st.design.taskId === row.id ? installProduct(st, { source: 'ai', id: row.id, product: product.data }) : null));
        return;
      }
    }
    const design: Design = s.design;
    if (design.attempt < 2 && this.canWrite(design.providerUserId) && s.act === 1 && !isTerminal(s.phase)) {
      this.commit(row.gameId, (st) => (st.design.taskId === row.id ? setDesign(st, { status: 'waiting', providerUserId: null, taskId: null, attempt: design.attempt }) : null));
      this.requestProduct(row.gameId, design.attempt + 1);
      return;
    }
    this.commit(row.gameId, (st) => (st.design.taskId === row.id ? useFallbackProduct(st, row.error ?? row.status) : null));
  }

  /** The night is over: the host's AI writes the post-mortem (the template shows meanwhile). */
  private requestPostmortem(gameId: string, s: LaunchState): void {
    if (!this.tasks || !this.link || !s.postmortem || s.postmortem.taskId || s.postmortem.source === 'ai') return;
    const provider = this.productWriter(gameId, s);
    if (!provider) return;
    const [row] = this.tasks.createTasks(
      gameId,
      [{ userId: provider, taskType: POSTMORTEM_TASK, title: 'Launch Night: the post-mortem', instructions: POSTMORTEM_INSTRUCTIONS, context: postmortemContext(s) }],
      provider,
      'launch.postmortem.requested',
    );
    if (!row || row.status === 'pending') {
      if (row) this.tasks.cancel(row.id, 'The post-mortem writer is not reachable');
      return;
    }
    this.commit(gameId, (st) => postmortemAsked(st, row.id, provider));
  }

  private postmortemSettled(row: TaskRow): void {
    const text = row.status === 'completed' ? LaunchPostmortem.safeParse(row.result) : null;
    this.commit(row.gameId, (st) => (text?.success ? setPostmortem(st, row.id, text.data) : postmortemFailed(st, row.id)));
  }

  /** Applies a change to one game's world in a transaction, then pushes it. */
  private commit(gameId: string, change: (s: LaunchState) => LaunchResult | null): void {
    const now = this.now();
    let result: { state: LaunchState; ended: boolean } | null = null;
    try {
      result = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, gameId);
        if (!world) return null;
        const applied = change(world.state);
        if (!applied) return null;
        return { state: applied.state, ended: this.write(tx, gameId, world.version, world.state, applied, now) };
      });
    } catch (err) {
      if (!(err instanceof LaunchNightError)) throw err; // e.g. "too late": nothing to do
    }
    if (result) this.afterChange(gameId, result.state, result.ended);
  }

  private activeGameIds(): string[] {
    return this.db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.gameType, 'launch-night'), eq(games.status, 'active')))
      .all()
      .map((g) => g.id);
  }

  /**
   * Keeps the clock running while any act counts down or runs (paused acts don't tick), and
   * between acts once someone is ready, so a holdout who drops off doesn't block the rest.
   */
  private track(gameId: string, state: LaunchState): void {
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
  private write(tx: Tx, gameId: string, readVersion: number, before: LaunchState, applied: LaunchResult, now: number, actionId?: string): boolean {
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
  private broadcast(gameId: string, state?: LaunchState): void {
    const s = state ?? this.loadWorld(this.db, gameId)?.state;
    if (!s) return;
    const now = this.now();
    this.notifier.stateChanged(launchView(gameId, s, this.names(gameId), this.online(gameId, s), now));
    for (const p of s.players) {
      this.notifier.meChanged(p, { gameId, version: s.version, serverNow: now, me: launchPrivateView(s, p, now) });
    }
  }

  private online(gameId: string, s: LaunchState): Set<string> {
    return new Set(s.players.filter((p) => this.isOnline(gameId, p)));
  }

  private loadWorld(db: DbOrTx, gameId: string): { version: number; state: LaunchState } | null {
    const row = db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    return row ? { version: row.version, state: withDefaults(row.state as LaunchState) } : null;
  }

  private requireWorld(db: DbOrTx, gameId: string): { version: number; state: LaunchState } {
    const world = this.loadWorld(db, gameId);
    if (!world) throw notFound('Launch (it has not started yet)');
    return world;
  }

  private names(gameId: string): Map<string, string> {
    return new Map(this.lobby.members(gameId).map((m) => [m.userId, m.displayName]));
  }
}

function toAppError(err: unknown): unknown {
  if (err instanceof LaunchNightError) return new AppError(err.code === 'invalid_action' ? 'bad_request' : err.code, err.message);
  return err;
}
