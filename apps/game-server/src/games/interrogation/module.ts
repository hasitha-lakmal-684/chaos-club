import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  InterrogationAction,
  INTERROGATION_RULES,
  INTERROGATION_TASK_TYPES,
  type AgentStatus,
  type EventStanding,
  type InterrogationActionResponse,
  type InterrogationMeUpdate,
  type InterrogationStateResponse,
  type InterrogationView,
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
  applyInterrogationAction,
  createInterrogationWorld,
  dropToTopics,
  giveBack,
  installCase,
  InterrogationError,
  isTerminal,
  pendingQuestion,
  rejectCase,
  resolveAnswer,
  startAnswering,
  startWriting,
  withDefaults,
  type InterrogationResult,
  type InterrogationState,
} from './engine.js';
import type { LibraryCase } from './library.js';
import { ANSWER_INSTRUCTIONS, answerContext, CASE_INSTRUCTIONS, caseContext } from './prompts.js';
import { interrogationPrivateView, interrogationView } from './views.js';

export interface InterrogationNotifier {
  /** Shared view, to everyone watching the game. */
  stateChanged(view: InterrogationView): void;
  /** One player's own cards, to that player only. */
  meChanged(userId: string, update: InterrogationMeUpdate): void;
  /** The game finished (lobby lists and summaries change). */
  statusChanged(gameId: string): void;
}

/** Who may run the suspects: the same rule as OMEGA and the Engine Room voyages. */
export interface InterrogationLinkOptions {
  providerStatus(userId: string): AgentStatus | null;
  /** Only a bridge on the host's own machine runs work for the whole game. */
  onServerMachine(userId: string): boolean;
  /** Off: only the simulated provider plays; real AI providers are not asked. */
  liveAi: boolean;
  /** After a host restart, how long a case still being written waits for the AI's bridge. */
  waitMs: number;
}

/** Providers that are not real AI (always allowed, cost nothing). */
const SIMULATED_PROVIDERS = new Set(['mock']);
const CASE_TASK = 'interrogation-case';
const ANSWER_TASK = 'interrogation-answer';
/** One retry, then the built-in case (or topics). */
const MAX_ATTEMPTS = 2;

/**
 * The Interrogation. The world is one JSON snapshot written with its events in one transaction
 * per change (the same pattern as the other games). The host's AI writes the case (or a built-in
 * one is used) and answers typed questions as the suspects; topics always work, with
 * pre-written answers, and take over if the AI is gone.
 */
export class InterrogationModule implements GameModule {
  readonly type = 'interrogation' as const;
  private readonly timers = new Set<NodeJS.Timeout>();

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly library: LibraryCase[],
    private readonly notifier: InterrogationNotifier,
    private readonly now: () => number,
    private readonly tasks: TaskService | null = null,
    private readonly link: InterrogationLinkOptions | null = null,
    private readonly seed: () => number = () => randomInt(0, 2 ** 31),
  ) {
    tasks?.onSettled((row) => {
      if (row.taskType === CASE_TASK) this.caseSettled(row);
      else if (row.taskType === ANSWER_TASK) this.answerSettled(row);
    });
  }

  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seedOverride?: number): void {
    const seed = seedOverride ?? this.seed();
    const created = createInterrogationWorld(
      crew.map((m) => m.userId),
      seed,
    );
    let state = created.state;
    const events = [...created.events];
    if (!this.tasks || !this.link) {
      // No AI at all on this host: the built-in case, topics only.
      const installed = installCase(state, this.pick(seed).case, 'library', this.pick(seed).id);
      state = installed.state;
      events.push(...installed.events);
    }
    tx.insert(worldStates).values({ gameId: game.id, version: state.version, state, updatedAt: now }).run();
    for (const e of events) appendEvent(tx, game.id, e.type, e.actorUserId, e.payload, now);
  }

  afterStart(gameId: string): void {
    this.broadcast(gameId);
    this.requestCase(gameId);
  }

  /** A bridge came (back): a case waiting for a writer, or a question for an answer, may ask it now. */
  providerReady(): void {
    for (const id of this.activeGameIds()) {
      const s = this.loadWorld(this.db, id)?.state;
      if (!s) continue;
      if (s.phase === 'case' && !s.writer?.taskId) this.requestCase(id);
      else if (s.pending && !s.pending.taskId) this.requestAnswer(id);
    }
  }

  /**
   * After a host restart the AI's work in flight is gone: a question waiting for its answer is
   * given back, and a case being written is asked for again once the bridge is back (or the
   * built-in case after the wait).
   */
  recover(): void {
    for (const id of this.activeGameIds()) {
      for (const row of this.tasks?.openTasksOfType(id, INTERROGATION_TASK_TYPES) ?? []) this.tasks!.cancel(row.id, 'The host restarted');
      this.commit(id, (s) => (s.pending ? giveBack(s, 'The host restarted') : null));
      const s = this.loadWorld(this.db, id)?.state;
      if (s?.phase !== 'case') continue;
      if (s.writer?.taskId) this.commit(id, (st) => (st.phase === 'case' && !st.case ? rejectCase(st, 'The host restarted') : null));
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        this.requestCase(id);
      }, this.link?.waitMs ?? 0);
      timer.unref();
      this.timers.add(timer);
    }
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  getState(gameId: string, userId: string): InterrogationStateResponse {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    if (!state.players.includes(userId)) throw new AppError('forbidden', 'You joined after the interviews started');
    return { view: interrogationView(gameId, state, this.names(gameId)), me: interrogationPrivateView(state, userId) };
  }

  act(gameId: string, userId: string, raw: unknown): InterrogationActionResponse {
    const action = InterrogationAction.parse(raw);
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
      let applied: InterrogationResult;
      try {
        applied = applyInterrogationAction(world.state, userId, action);
      } catch (err) {
        throw toAppError(err);
      }
      tx.insert(gameActions).values({ gameId, actionId: action.actionId, userId, type: action.type, createdAt: now }).run();
      const ended = this.write(tx, gameId, world.version, world.state, applied, now, action.actionId);
      return { outcome: 'applied' as const, state: applied.state, ended };
    });
    if (result.outcome === 'applied') {
      this.broadcast(gameId, result.state);
      if (result.ended) this.notifier.statusChanged(gameId);
      // A typed question: the host's AI answers as the suspect.
      if (result.state.pending && !result.state.pending.taskId) this.requestAnswer(gameId);
    }
    const latest = result.outcome === 'applied' ? (this.loadWorld(this.db, gameId)?.state ?? result.state) : result.state;
    return {
      outcome: result.outcome,
      view: interrogationView(gameId, latest, this.names(gameId)),
      me: interrogationPrivateView(latest, userId),
    };
  }

  requestBriefing(): PlayerTaskView {
    throw new AppError('invalid_state', 'No agents in the interview room: ask the suspects yourselves');
  }

  summary(gameId: string, userId: string): InterrogationView {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    return interrogationView(gameId, state, this.names(gameId));
  }

  /** Solved: more stars, then faster. Unsolved: further along. */
  standing(gameId: string): EventStanding | null {
    const row = this.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    if (!row) return null;
    const s = withDefaults(row.state as InterrogationState);
    const finished = isTerminal(s.phase);
    const won = finished ? s.phase === 'solved' : null;
    const stars = s.outcome?.stars ?? 0;
    const label =
      s.phase === 'solved'
        ? `Case solved · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`
        : s.phase === 'unsolved'
          ? 'Accused the wrong suspect'
          : s.phase === 'accusation'
            ? 'Deciding who did it'
            : s.phase === 'case'
              ? 'Opening the case file'
              : `Round ${s.round} of ${INTERROGATION_RULES.rounds} · ${s.transcript.length} questions asked`;
    const progress = finished ? 1 : s.phase === 'accusation' ? 0.9 : Math.max(0, (s.round - 1) / INTERROGATION_RULES.rounds);
    return { finished, won, score: won ? stars : Math.round(progress * 100), label, progress, finishedAt: finished ? new Date(row.updatedAt).toISOString() : null };
  }

  // -------------------------------------------------------------------------
  // The host's AI: the case, and the suspects' answers
  // -------------------------------------------------------------------------

  /**
   * Whose seat runs the AI: in an event the event host first, then the game's creator, then the
   * crew in join order; only a bridge on the server's own machine.
   */
  aiSeat(gameId: string, s: InterrogationState): string | null {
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

  private pick(seed: number): LibraryCase {
    return this.library[Math.abs(seed) % this.library.length]!;
  }

  /**
   * Asks the host's AI for the case, or installs a built-in one. In an event only the lead crew
   * asks (on the event host's seat); the other crews wait for it and play the same case.
   */
  private requestCase(gameId: string, attempt = 1): void {
    if (!this.tasks || !this.link || this.lobby.getGame(gameId)?.status !== 'active') return;
    const s = this.loadWorld(this.db, gameId)?.state;
    if (!s || s.phase !== 'case' || s.case || s.writer?.taskId) return;
    const seat = this.aiSeat(gameId, s);
    const link = eventLinkOf(this.db, gameId);
    if (link && !link.isLead) {
      const leadActive = !!link.leadGameId && this.lobby.getGame(link.leadGameId)?.status === 'active';
      const lead = leadActive ? this.loadWorld(this.db, link.leadGameId!)?.state : null;
      if (lead?.case) return this.takeCase(gameId, lead, seat);
      if (leadActive) return; // the lead crew's case is still being written: shareCase() brings it
      return this.installLibrary(gameId, seat); // no lead crew any more: the same built-in case (same seed)
    }
    if (!seat) return this.installLibrary(gameId, seat);
    const [row] = this.tasks.createTasks(
      gameId,
      [{ userId: seat, taskType: CASE_TASK, title: 'The Interrogation: write the case', instructions: CASE_INSTRUCTIONS, context: caseContext(s, this.library.map((l) => l.case.title)) }],
      seat,
      'interrogation.case.requested',
    );
    if (!row || row.status === 'pending') {
      if (row) this.tasks.cancel(row.id, 'The host’s AI is not reachable');
      return this.installLibrary(gameId, null);
    }
    this.commit(gameId, (st) => (st.phase === 'case' && !st.case && !st.writer?.taskId ? startWriting(st, row.id, seat, attempt) : null));
  }

  /** One crew takes the lead crew's case (AI-written or built-in); its own cards are dealt by its seed. */
  private takeCase(gameId: string, lead: InterrogationState, seat: string | null): void {
    this.commit(gameId, (st) =>
      st.phase === 'case' && !st.case && lead.case
        ? installCase(st, lead.case, lead.source ?? 'library', lead.libraryId, { aiMode: !!seat, aiSeat: seat })
        : null,
    );
  }

  /** The lead crew of an event has its case: the crews waiting for it take it now. */
  private shareCase(gameId: string): void {
    const link = eventLinkOf(this.db, gameId);
    if (link?.isLead) for (const id of link.siblingIds) this.requestCase(id);
  }

  private installLibrary(gameId: string, seat: string | null): void {
    this.commit(gameId, (st) => {
      if (st.phase !== 'case' || st.case) return null;
      const pick = this.pick(st.seed);
      return installCase(st, pick.case, 'library', pick.id, { aiMode: !!seat, aiSeat: seat });
    });
  }

  /** The case task finished: install it (after the checks), retry once, or use a built-in case. */
  private caseSettled(row: TaskRow): void {
    const s = this.loadWorld(this.db, row.gameId)?.state;
    if (!s || s.phase !== 'case' || s.writer?.taskId !== row.id) return;
    if (row.status === 'cancelled') return; // withdrawn on purpose (restart, game ended): recover() decides
    const seat = s.aiSeat;
    let reason = row.error ?? row.status;
    if (row.status === 'completed') {
      try {
        installCase(s, row.result, 'ai'); // the checks, on a copy
        const aiMode = this.canRun(seat);
        this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? installCase(st, row.result, 'ai', null, { aiMode, aiSeat: aiMode ? seat : null }) : null));
        return;
      } catch (err) {
        if (!(err instanceof InterrogationError)) throw err;
        reason = err.message;
      }
    }
    const attempt = s.writer.attempt;
    this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? rejectCase(st, reason) : null));
    if (attempt < MAX_ATTEMPTS && this.canRun(seat)) this.requestCase(row.gameId, attempt + 1);
    else this.installLibrary(row.gameId, this.aiSeat(row.gameId, s));
  }

  /** Hands the pending typed question to the host's AI, or falls back to topics if it is gone. */
  private requestAnswer(gameId: string, retryOf: string | null = null): void {
    if (!this.tasks || this.lobby.getGame(gameId)?.status !== 'active') return;
    const s = this.loadWorld(this.db, gameId)?.state;
    const p = s?.pending;
    if (!s || !p || isTerminal(s.phase) || p.taskId !== retryOf) return;
    const exchange = pendingQuestion(s)!;
    const seat = this.aiSeat(gameId, s);
    if (!seat) return this.commit(gameId, (st) => (st.pending?.exchangeId === p.exchangeId ? dropToTopics(st, 'The host’s AI is not connected') : null));
    const suspect = s.case!.suspects.find((x) => x.id === exchange.suspectId)!;
    const [row] = this.tasks.createTasks(
      gameId,
      [{ userId: seat, taskType: ANSWER_TASK, title: `The Interrogation: ${suspect.name} answers`, instructions: ANSWER_INSTRUCTIONS, context: answerContext(s.case!, s, exchange) }],
      seat,
      'interrogation.question.requested',
    );
    if (!row || row.status === 'pending') {
      if (row) this.tasks.cancel(row.id, 'The host’s AI is not reachable');
      return this.commit(gameId, (st) => (st.pending?.exchangeId === p.exchangeId ? dropToTopics(st, 'The host’s AI is not reachable') : null));
    }
    const attempt = retryOf ? p.attempt + 1 : p.attempt;
    this.commit(gameId, (st) => (st.pending?.exchangeId === p.exchangeId && st.pending.taskId === retryOf ? startAnswering(st, p.exchangeId, row.id, attempt) : null));
  }

  /** The answer task finished: apply the reply (the server decides what it changes), retry once, or switch to topics. */
  private answerSettled(row: TaskRow): void {
    const s = this.loadWorld(this.db, row.gameId)?.state;
    const p = s?.pending;
    if (!s || !p || p.taskId !== row.id) return;
    let reason = row.error ?? row.status;
    if (row.status === 'completed') {
      try {
        resolveAnswer(s, p.exchangeId, row.result); // the checks, on a copy
        this.commit(row.gameId, (st) => (st.pending?.taskId === row.id ? resolveAnswer(st, p.exchangeId, row.result) : null));
        return;
      } catch (err) {
        reason = err instanceof Error ? err.message : String(err);
      }
    }
    if (row.status === 'cancelled') return; // withdrawn on purpose (restart, game ended)
    if (p.attempt < MAX_ATTEMPTS && this.aiSeat(row.gameId, s)) return this.requestAnswer(row.gameId, row.id);
    this.commit(row.gameId, (st) => (st.pending?.taskId === row.id ? dropToTopics(st, reason) : null));
  }

  /** Applies a change to one game's world in a transaction, then pushes it. */
  private commit(gameId: string, change: (s: InterrogationState) => InterrogationResult | null): void {
    const now = this.now();
    let result: { state: InterrogationState; ended: boolean; installed: boolean } | null = null;
    try {
      result = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, gameId);
        if (!world) return null;
        const applied = change(world.state);
        if (!applied) return null;
        const installed = !world.state.case && !!applied.state.case;
        return { state: applied.state, ended: this.write(tx, gameId, world.version, world.state, applied, now), installed };
      });
    } catch (err) {
      if (!(err instanceof InterrogationError)) throw err; // e.g. "too late": nothing to do
    }
    if (!result) return;
    this.broadcast(gameId, result.state);
    if (result.ended) this.notifier.statusChanged(gameId);
    if (result.installed) this.shareCase(gameId);
  }

  private activeGameIds(): string[] {
    return this.db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.gameType, 'interrogation'), eq(games.status, 'active')))
      .all()
      .map((g) => g.id);
  }

  // -------------------------------------------------------------------------

  private write(tx: Tx, gameId: string, readVersion: number, before: InterrogationState, applied: InterrogationResult, now: number, actionId?: string): boolean {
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
      appendEvent(tx, gameId, 'game.finished', null, { phase: applied.state.phase }, now);
    }
    return ended;
  }

  /** Shared view to the room, and each player's own cards to them alone. */
  private broadcast(gameId: string, state?: InterrogationState): void {
    const s = state ?? this.loadWorld(this.db, gameId)?.state;
    if (!s) return;
    this.notifier.stateChanged(interrogationView(gameId, s, this.names(gameId)));
    for (const p of s.players) this.notifier.meChanged(p, { gameId, version: s.version, me: interrogationPrivateView(s, p) });
  }

  private loadWorld(db: DbOrTx, gameId: string): { version: number; state: InterrogationState } | null {
    const row = db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    return row ? { version: row.version, state: withDefaults(row.state as InterrogationState) } : null;
  }

  private requireWorld(db: DbOrTx, gameId: string): { version: number; state: InterrogationState } {
    const world = this.loadWorld(db, gameId);
    if (!world) throw notFound('Case (it has not started yet)');
    return world;
  }

  private names(gameId: string): Map<string, string> {
    return new Map(this.lobby.members(gameId).map((m) => [m.userId, m.displayName]));
  }
}

function toAppError(err: unknown): unknown {
  if (!(err instanceof InterrogationError)) return err;
  const code = err.code === 'invalid_action' ? 'bad_request' : err.code === 'forbidden' ? 'forbidden' : 'invalid_state';
  return new AppError(code, err.message);
}
