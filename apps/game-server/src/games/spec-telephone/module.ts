import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  SpecAction,
  SpecAiSprint,
  SPEC_RULES,
  SPEC_TASK_TYPES,
  type AgentStatus,
  type EventStanding,
  type PlayerTaskView,
  type SpecActionResponse,
  type SpecMeUpdate,
  type SpecStateResponse,
  type SpecView,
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
  applySpecAction,
  createSpecWorld,
  installClient,
  installLines,
  isTerminal,
  linesAsked,
  linesFailed,
  linesWanted,
  planSprint,
  rejectClient,
  resumeAfterRestart,
  screensFor,
  SpecTelephoneError,
  startWriting,
  tickSpec,
  useLibraryClient,
  withDefaults,
  type SpecResult,
  type SpecState,
} from './engine.js';
import type { LibraryClient } from './library.js';
import { CLIENT_INSTRUCTIONS, clientContext, SPRINT_INSTRUCTIONS, sprintContext } from './prompts.js';
import { specPrivateView, specView } from './views.js';

export interface SpecNotifier {
  /** Shared view, to everyone watching the game. */
  stateChanged(view: SpecView): void;
  /** One player's own job, to that player only. */
  meChanged(userId: string, update: SpecMeUpdate): void;
  /** The game finished (lobby lists and summaries change). */
  statusChanged(gameId: string): void;
}

/** Who may write clients and lines: the same rule as the other games' host AI. */
export interface SpecLinkOptions {
  providerStatus(userId: string): AgentStatus | null;
  /** Only a bridge on the host's own machine runs work for the whole game. */
  onServerMachine(userId: string): boolean;
  /** Off: only the simulated provider writes; real AI providers are not asked. */
  liveAi: boolean;
}

/** Providers that are not real AI (always allowed, cost nothing). */
const SIMULATED_PROVIDERS = new Set(['mock']);
const CLIENT_TASK = 'spec-client';
const SPRINT_TASK = 'spec-sprint';
/** A retry needs at least this long left of the wait, or the built-in client comes in instead. */
const MIN_RETRY_MS = 30_000;

export interface SpecClockOptions {
  /** How often running timers are checked. */
  tickMs: number;
  /** Tests drive `tick()` themselves. */
  manual?: boolean;
}

/**
 * Spec Telephone. The world is one JSON snapshot written with its events in one transaction per
 * change (the same pattern as the other games). While a timer runs, a clock checks the deadline
 * every `tickMs` and writes only when one passes. At the start the host's AI writes the client
 * (the team waits at most 90 s, and the game's creator can skip); during each demo it words the
 * next sprint. Built-in clients and the client's templates stand in whenever it can't.
 */
export class SpecTelephoneModule implements GameModule {
  readonly type = 'spec-telephone' as const;
  /** Games with a deadline running. */
  private readonly live = new Set<string>();
  private clock: NodeJS.Timeout | null = null;
  /** Lead crews whose client has been passed on (so each change doesn't look the event up again). */
  private readonly shared = new Set<string>();

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly library: LibraryClient[],
    private readonly notifier: SpecNotifier,
    private readonly now: () => number,
    private readonly clockOptions: SpecClockOptions,
    private readonly tasks: TaskService | null = null,
    private readonly link: SpecLinkOptions | null = null,
    private readonly seed: () => number = () => randomInt(0, 2 ** 31),
  ) {
    tasks?.onSettled((row) => {
      if (row.taskType === CLIENT_TASK) this.clientSettled(row);
      else if (row.taskType === SPRINT_TASK) this.linesSettled(row);
    });
  }

  // -------------------------------------------------------------------------
  // GameModule
  // -------------------------------------------------------------------------

  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seedOverride?: number): void {
    const seed = seedOverride ?? this.seed();
    const hostId = this.lobby.getGame(game.id)?.hostUserId ?? null;
    const created = createSpecWorld(
      crew.map((m) => m.userId),
      seed,
      hostId,
    );
    // With AI wiring the client is asked for after the start (afterStart); without, a built-in one
    // comes in now (an event's crews share the seed, so the same one).
    let { state, events } = created;
    if (!this.tasks || !this.link) {
      const pick = this.pick(seed);
      const installed = installClient(state, pick.client, 'library', pick.id, now, null);
      state = installed.state;
      events = [...events, ...installed.events];
    }
    tx.insert(worldStates).values({ gameId: game.id, version: state.version, state, updatedAt: now }).run();
    for (const e of events) appendEvent(tx, game.id, e.type, e.actorUserId, e.payload, now);
  }

  afterStart(gameId: string): void {
    const world = this.loadWorld(this.db, gameId);
    if (!world) return;
    this.broadcast(gameId, world.state);
    this.track(gameId, world.state);
    if (world.state.phase === 'client') this.requestClient(gameId);
  }

  getState(gameId: string, userId: string): SpecStateResponse {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    if (!state.players.includes(userId)) throw new AppError('forbidden', 'You joined after the project started');
    return { view: this.view(gameId, state), me: specPrivateView(state, userId) };
  }

  act(gameId: string, userId: string, raw: unknown): SpecActionResponse {
    const action = SpecAction.parse(raw);
    this.lobby.requireMember(gameId, userId);
    if (action.type === 'skip') {
      const link = eventLinkOf(this.db, gameId);
      if (link && !link.isLead) throw new AppError('invalid_state', 'The whole event meets one client: it is on its way');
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
      let applied: SpecResult;
      try {
        applied = action.type === 'skip' && world.state.phase === 'client' ? this.skip(world.state, userId, now) : applySpecAction(world.state, userId, action, now);
      } catch (err) {
        throw toAppError(err);
      }
      tx.insert(gameActions).values({ gameId, actionId: action.actionId, userId, type: action.type, createdAt: now }).run();
      if (applied.state === world.state) return { outcome: 'applied' as const, state: world.state, ended: false, unchanged: true };
      const ended = this.write(tx, gameId, world.version, world.state, applied, now, action.actionId);
      return { outcome: 'applied' as const, state: applied.state, ended };
    });
    if (result.outcome === 'applied' && !('unchanged' in result)) this.afterChange(gameId, result.state, result.ended);
    return { outcome: result.outcome, view: this.view(gameId, result.state), me: specPrivateView(result.state, userId) };
  }

  /** The game's creator stops waiting for the AI: a built-in client now. */
  private skip(state: SpecState, userId: string, now: number): SpecResult {
    if (!state.players.includes(userId)) throw new SpecTelephoneError('forbidden', 'You are not on this team');
    if (userId !== state.hostId) throw new SpecTelephoneError('forbidden', 'Only the game’s creator can skip the wait');
    const pick = this.pick(state.seed);
    return useLibraryClient(state, pick.client, pick.id, 'skipped by the game’s creator', now, userId);
  }

  requestBriefing(): PlayerTaskView {
    throw new AppError('invalid_state', 'No agents at the agency: the work is up to you');
  }

  summary(gameId: string, userId: string): SpecView {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    return this.view(gameId, state);
  }

  /** More stars, then a happier client. Unfinished: how far the team got. */
  standing(gameId: string): EventStanding | null {
    const row = this.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    if (!row) return null;
    const s = withDefaults(row.state as SpecState);
    const finished = isTerminal(s.phase);
    const mood = s.moods.length ? s.moods.reduce((n, m) => n + m, 0) / s.moods.length : 0;
    const stars = s.outcome?.stars ?? 0;
    const steps = SPEC_RULES.sprints * 6;
    const within = { client: 0, kickoff: 0, spec: 1, design: 2, build: 3, qa: 4, demo: 5, retro: 5.5, done: 6 }[s.phase];
    const progress = finished ? 1 : Math.min(0.95, ((s.sprint - 1) * 6 + within) / steps);
    const pct = Math.round(mood * 100);
    const label = finished
      ? `Client mood ${pct}% · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`
      : s.phase === 'client'
        ? 'Meeting the client'
        : `Sprint ${s.sprint}: ${s.phase === 'demo' ? 'the demo' : s.phase === 'retro' ? 'the retro' : s.phase === 'kickoff' ? 'kickoff' : s.phase}${s.moods.length ? ` · mood ${pct}%` : ''}`;
    return {
      finished,
      won: finished ? s.outcome?.result === 'victory' : null,
      score: finished ? stars * 100 + pct : Math.round(progress * 100),
      label,
      progress,
      finishedAt: finished ? new Date(row.updatedAt).toISOString() : null,
    };
  }

  /**
   * After a host restart, whatever was counting down gets a little time back, then runs on. AI
   * work in flight died with the host: a team waiting for its client gets a built-in one, and the
   * next sprint's lines fall back to the templates.
   */
  recover(): void {
    for (const id of this.activeGameIds()) {
      const now = this.now();
      const state = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, id);
        if (!world) return null;
        let s = world.state;
        let version = world.version;
        const step = (r: SpecResult | null) => {
          if (!r) return;
          this.write(tx, id, version, s, r, now);
          version = r.state.version;
          s = r.state;
        };
        if (s.phase === 'client') {
          const pick = this.pick(s.seed);
          step(useLibraryClient(s, pick.client, pick.id, 'the host restarted', now));
        }
        step(linesFailed(s, null, 'the host restarted'));
        step(resumeAfterRestart(s, now));
        return s;
      });
      for (const row of this.tasks?.openTasksOfType(id, [...SPEC_TASK_TYPES]) ?? []) this.tasks!.cancel(row.id, 'The host restarted');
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
    const result = this.db.transaction((tx) => {
      const world = this.loadWorld(tx, gameId);
      if (!world) return null;
      const applied = world.state.phase === 'client' ? this.clientTimeout(world.state, now) : tickSpec(world.state, now);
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

  private afterChange(gameId: string, state: SpecState, ended: boolean): void {
    this.broadcast(gameId, state);
    if (ended) this.notifier.statusChanged(gameId);
    this.track(gameId, state);
    if (state.phase !== 'client') {
      this.dropClientTasks(gameId);
      this.shareClient(gameId);
    }
    this.requestLines(gameId, state);
  }

  /** The lead crew of an event has its client: the crews waiting for it take the same one. */
  private shareClient(gameId: string): void {
    if (this.shared.has(gameId)) return;
    this.shared.add(gameId);
    const link = eventLinkOf(this.db, gameId);
    if (link?.isLead) for (const id of link.siblingIds) this.requestClient(id);
  }

  private takeClient(gameId: string, lead: SpecState): void {
    this.commit(gameId, (st) => {
      if (st.phase !== 'client' || !lead.client) return null;
      try {
        return installClient(st, lead.client, lead.source ?? 'library', lead.libraryId, this.now(), lead.aiSeat);
      } catch {
        return this.fallback(st, 'the event’s client does not fit this crew');
      }
    });
  }

  /** The wait for the AI's client is over: a built-in one comes in. */
  private clientTimeout(state: SpecState, now: number): SpecResult | null {
    if (state.deadline === null || now < state.deadline) return null;
    const pick = this.pick(state.seed);
    return useLibraryClient(state, pick.client, pick.id, 'the AI took too long', now);
  }

  // -------------------------------------------------------------------------
  // The host's AI: the client at the start, the lines for sprints 2 and 3
  // -------------------------------------------------------------------------

  /** Whose seat writes: in an event the event host first, then the game's creator, then the team in join order. */
  writerFor(gameId: string, s: SpecState): string | null {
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

  /** Asks the host's AI for the client; nobody to ask (or the bridge just dropped): a built-in one. */
  private requestClient(gameId: string, attempt = 1): void {
    if (this.lobby.getGame(gameId)?.status !== 'active') return;
    const world = this.loadWorld(this.db, gameId);
    if (!world || world.state.phase !== 'client' || (attempt === 1 && world.state.writer)) return;
    const s = world.state;
    // In an event only the lead crew asks (on the event host's seat), with enough screens for the
    // biggest crew; the other crews wait and take the same client (shareClient).
    const link = eventLinkOf(this.db, gameId);
    if (link && !link.isLead) {
      const leadActive = !!link.leadGameId && this.lobby.getGame(link.leadGameId)?.status === 'active';
      const lead = leadActive ? this.loadWorld(this.db, link.leadGameId!)?.state : null;
      if (lead && lead.phase !== 'client') return this.takeClient(gameId, lead);
      if (leadActive) return;
      return this.commit(gameId, (st) => (st.phase === 'client' ? this.fallback(st, 'the event’s lead crew is gone') : null));
    }
    const screens = Math.max(
      screensFor(s.players.length),
      ...(link?.siblingIds ?? []).map((id) => screensFor(this.loadWorld(this.db, id)?.state.players.length ?? 0)),
    );
    const writer = this.writerFor(gameId, s);
    const row = writer
      ? this.tasks!.createTasks(
          gameId,
          [
            {
              userId: writer,
              taskType: CLIENT_TASK,
              title: 'Spec Telephone: write the client',
              instructions: CLIENT_INSTRUCTIONS,
              context: clientContext(s, this.library.map((c) => c.client.company), screens),
            },
          ],
          writer,
          'spec.client.requested',
        )[0]
      : undefined;
    if (!row || row.status === 'pending') {
      if (row) this.tasks!.cancel(row.id, 'The client writer is not reachable');
      this.commit(gameId, (st) => (st.phase === 'client' ? this.fallback(st, writer ? 'the AI is not reachable' : 'no AI on the host') : null));
      return;
    }
    this.commit(gameId, (st) => (st.phase === 'client' ? startWriting(st, row.id, writer!, attempt, this.now()) : null));
  }

  private fallback(s: SpecState, reason: string): SpecResult {
    const pick = this.pick(s.seed);
    return useLibraryClient(s, pick.client, pick.id, reason, this.now());
  }

  /** The client task finished: use it, retry once while there is time, or bring in a built-in one. */
  private clientSettled(row: TaskRow): void {
    const s = this.loadWorld(this.db, row.gameId)?.state;
    const writer = s?.writer;
    if (!s || s.phase !== 'client' || !writer || writer.taskId !== row.id) return;
    let reason = row.error ?? row.status;
    if (row.status === 'completed') {
      try {
        // Checked here (schema and rules) before anything of it is used.
        installClient(s, row.result, 'ai', null, this.now(), s.aiSeat);
        this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? installClient(st, row.result, 'ai', null, this.now(), st.aiSeat) : null));
        return;
      } catch (err) {
        if (!(err instanceof SpecTelephoneError)) throw err;
        reason = err.message;
      }
    }
    const attempt = writer.attempt;
    const timeLeft = (s.deadline ?? 0) - this.now();
    this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? rejectClient(st, reason) : null));
    if (attempt < 2 && timeLeft >= MIN_RETRY_MS && this.canWrite(s.aiSeat)) this.requestClient(row.gameId, attempt + 1);
    else this.commit(row.gameId, (st) => (st.phase === 'client' ? this.fallback(st, `the AI's client was not usable: ${reason}`) : null));
  }

  /** The team moved on without the AI's client: stop it writing one nobody will meet. */
  private dropClientTasks(gameId: string): void {
    if (!this.tasks) return;
    for (const row of this.tasks.openTasksOfType(gameId, [CLIENT_TASK])) this.tasks.cancel(row.id, 'Too late: a built-in client came in');
  }

  /** A demo started: the host's AI words the next sprint while the team watches. */
  private requestLines(gameId: string, s: SpecState): void {
    if (!this.tasks || !this.link) return;
    const sprint = linesWanted(s);
    if (sprint === null) return;
    const writer = this.writerFor(gameId, s);
    if (!writer) return; // the templates will do
    const [row] = this.tasks.createTasks(
      gameId,
      [{ userId: writer, taskType: SPRINT_TASK, title: `Spec Telephone: the client's notes for sprint ${sprint}`, instructions: SPRINT_INSTRUCTIONS, context: sprintContext(s, planSprint(s, sprint)) }],
      writer,
      'spec.lines.requested',
    );
    if (!row || row.status === 'pending') {
      if (row) this.tasks.cancel(row.id, 'The writer is not reachable');
      return;
    }
    this.commit(gameId, (st) => (linesWanted(st) === sprint ? linesAsked(st, sprint, row.id, writer) : null));
  }

  private linesSettled(row: TaskRow): void {
    const answer = row.status === 'completed' ? SpecAiSprint.safeParse(row.result) : null;
    this.commit(row.gameId, (st) => (answer?.success ? installLines(st, row.id, answer.data) : linesFailed(st, row.id, row.error ?? (answer ? 'malformed' : row.status))));
  }

  /** Applies a change to one game's world in a transaction, then pushes it. */
  private commit(gameId: string, change: (s: SpecState) => SpecResult | null): void {
    const now = this.now();
    let result: { state: SpecState; ended: boolean } | null = null;
    try {
      result = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, gameId);
        if (!world) return null;
        const applied = change(world.state);
        if (!applied) return null;
        return { state: applied.state, ended: this.write(tx, gameId, world.version, world.state, applied, now) };
      });
    } catch (err) {
      if (!(err instanceof SpecTelephoneError)) throw err;
    }
    if (result) this.afterChange(gameId, result.state, result.ended);
  }

  private pick(seed: number): LibraryClient {
    return this.library[Math.abs(seed) % this.library.length]!;
  }

  /** Keeps the clock running while any game has a deadline. */
  private track(gameId: string, state: SpecState): void {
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

  private write(tx: Tx, gameId: string, readVersion: number, before: SpecState, applied: SpecResult, now: number, actionId?: string): boolean {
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
      appendEvent(tx, gameId, 'game.finished', null, { phase: applied.state.phase, result: applied.state.outcome?.result ?? null, stars: applied.state.outcome?.stars ?? 0 }, now);
    }
    return ended;
  }

  /** Shared view to the room, and each player's own job to them alone. */
  private broadcast(gameId: string, s: SpecState): void {
    this.notifier.stateChanged(this.view(gameId, s));
    for (const p of s.players) this.notifier.meChanged(p, { gameId, version: s.version, me: specPrivateView(s, p) });
  }

  private view(gameId: string, s: SpecState): SpecView {
    return specView(gameId, s, this.names(gameId), this.now());
  }

  /** For tests. */
  isLive(gameId: string): boolean {
    return this.live.has(gameId);
  }

  private activeGameIds(): string[] {
    return this.db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.gameType, 'spec-telephone'), eq(games.status, 'active')))
      .all()
      .map((g) => g.id);
  }

  private loadWorld(db: DbOrTx, gameId: string): { version: number; state: SpecState } | null {
    const row = db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    return row ? { version: row.version, state: withDefaults(row.state as SpecState) } : null;
  }

  private requireWorld(db: DbOrTx, gameId: string): { version: number; state: SpecState } {
    const world = this.loadWorld(db, gameId);
    if (!world) throw notFound('Project (it has not started yet)');
    return world;
  }

  private names(gameId: string): Map<string, string> {
    return new Map(this.lobby.members(gameId).map((m) => [m.userId, m.displayName]));
  }
}

function toAppError(err: unknown): unknown {
  if (!(err instanceof SpecTelephoneError)) return err;
  const code = err.code === 'invalid_action' ? 'bad_request' : err.code === 'forbidden' ? 'forbidden' : 'invalid_state';
  return new AppError(code, err.message);
}
