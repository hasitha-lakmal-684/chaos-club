import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  IncidentAction,
  INCIDENT_RULES,
  INCIDENT_TASK_TYPES,
  type AgentStatus,
  type EventStanding,
  type IncidentActionResponse,
  type IncidentMeUpdate,
  type IncidentStateResponse,
  type IncidentView,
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
  admissionFor,
  answerBuiltIn,
  applyIncidentAction,
  createIncidentWorld,
  IncidentError,
  installWeek,
  isTerminal,
  rejectWeek,
  resolveTypedAnswer,
  resumeAfterRestart,
  startAnswering,
  startWriting,
  tickIncident,
  waitForLead,
  totalAffected,
  useLibraryWeek,
  withDefaults,
  type IncidentResult,
  type IncidentState,
} from './engine.js';
import type { LibraryWeek } from './library.js';
import { ANSWER_INSTRUCTIONS, answerContext, WEEK_INSTRUCTIONS, weekContext } from './prompts.js';
import { incidentPrivateView, incidentView } from './views.js';

export interface IncidentNotifier {
  /** Shared view, to everyone watching the game. */
  stateChanged(view: IncidentView): void;
  /** One player's own roles and clues, to that player only. */
  meChanged(userId: string, update: IncidentMeUpdate): void;
  /** The game finished (lobby lists and summaries change). */
  statusChanged(gameId: string): void;
}

/** Who may write for the game: the same rule as the other host-AI games. */
export interface IncidentLinkOptions {
  providerStatus(userId: string): AgentStatus | null;
  /** Only a bridge on the host's own machine runs work for the whole game. */
  onServerMachine(userId: string): boolean;
  /** Off: only the simulated provider plays; real AI providers are not asked. */
  liveAi: boolean;
}

/** Providers that are not real AI (always allowed, cost nothing). */
const SIMULATED_PROVIDERS = new Set(['mock']);
const WEEK_TASK = 'incident-week';
const ANSWER_TASK = 'incident-answer';
/** One retry, then the built-in week (or the pre-written answer). */
const MAX_ATTEMPTS = 2;

export interface IncidentClockOptions {
  /** How often running timers are checked. */
  tickMs: number;
  /** Tests drive `tick()` themselves. */
  manual?: boolean;
}

/**
 * 3 AM Incident. The world is one JSON snapshot written with its events in one transaction per
 * change (the same pattern as the other games). While a timer runs, a clock checks the deadline
 * every `tickMs` and writes only when one passes. The host's AI writes the week while the crew
 * waits (at most `weekWaitMs`; the game's creator can skip), and answers typed pages as the staff;
 * a built-in week and the pre-written answers take over whenever it can't.
 */
export class IncidentModule implements GameModule {
  readonly type = 'incident' as const;
  /** Games with a deadline running. */
  private readonly live = new Set<string>();
  private clock: NodeJS.Timeout | null = null;
  /** Lead crews whose week has been passed on (so each change doesn't look the event up again). */
  private readonly shared = new Set<string>();

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly library: LibraryWeek[],
    private readonly notifier: IncidentNotifier,
    private readonly now: () => number,
    private readonly clockOptions: IncidentClockOptions,
    private readonly tasks: TaskService | null = null,
    private readonly link: IncidentLinkOptions | null = null,
    private readonly seed: () => number = () => randomInt(0, 2 ** 31),
  ) {
    tasks?.onSettled((row) => {
      if (row.taskType === WEEK_TASK) this.weekSettled(row);
      else if (row.taskType === ANSWER_TASK) this.answerSettled(row);
    });
  }

  // -------------------------------------------------------------------------
  // GameModule
  // -------------------------------------------------------------------------

  initWorld(tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number, seedOverride?: number): void {
    const seed = seedOverride ?? this.seed();
    const hostId = this.lobby.getGame(game.id)?.hostUserId ?? null;
    const created = createIncidentWorld(
      crew.map((m) => m.userId),
      seed,
      hostId,
    );
    // With AI wiring the week is asked for after the start (afterStart); without, a built-in one
    // comes in now (an event's crews share the seed, so the same one).
    let { state, events } = created;
    if (!this.tasks || !this.link) {
      const pick = this.pick(seed);
      const installed = installWeek(state, pick.week, 'library', pick.id, now, null);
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
    if (world.state.phase === 'week') this.requestWeek(gameId);
  }

  getState(gameId: string, userId: string): IncidentStateResponse {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    if (!state.players.includes(userId)) throw new AppError('forbidden', 'You joined after the week started');
    return { view: this.view(gameId, state), me: incidentPrivateView(state, userId) };
  }

  act(gameId: string, userId: string, raw: unknown): IncidentActionResponse {
    const action = IncidentAction.parse(raw);
    this.lobby.requireMember(gameId, userId);
    if (action.type === 'skip') {
      const link = eventLinkOf(this.db, gameId);
      if (link && !link.isLead) throw new AppError('invalid_state', 'The whole event plays one week: it is on its way');
    }
    const now = this.now();
    const result = this.db.transaction((tx) => {
      const world = this.requireWorld(tx, gameId);
      const seen = tx
        .select({ actionId: gameActions.actionId })
        .from(gameActions)
        .where(and(eq(gameActions.gameId, gameId), eq(gameActions.actionId, action.actionId)))
        .get();
      if (seen) return { outcome: 'duplicate' as const, state: world.state, ended: false, changed: false };
      let applied: IncidentResult;
      try {
        applied = action.type === 'skip' && world.state.phase === 'week' ? this.skip(gameId, world.state, userId, now) : applyIncidentAction(world.state, userId, action, now);
      } catch (err) {
        throw toAppError(err);
      }
      tx.insert(gameActions).values({ gameId, actionId: action.actionId, userId, type: action.type, createdAt: now }).run();
      if (applied.state === world.state) return { outcome: 'applied' as const, state: world.state, ended: false, changed: false };
      const ended = this.write(tx, gameId, world.version, world.state, applied, now, action.actionId);
      return { outcome: 'applied' as const, state: applied.state, ended, changed: true };
    });
    if (result.changed) this.afterChange(gameId, result.state, result.ended);
    // A typed page: the host's AI answers as the member of staff.
    if (result.changed && result.state.pending && !result.state.pending.taskId) this.requestAnswer(gameId);
    const latest = result.changed ? (this.loadWorld(this.db, gameId)?.state ?? result.state) : result.state;
    return { outcome: result.outcome, view: this.view(gameId, latest), me: incidentPrivateView(latest, userId) };
  }

  /** The game's creator stops waiting for the AI: a built-in week now. */
  private skip(gameId: string, state: IncidentState, userId: string, now: number): IncidentResult {
    if (!state.players.includes(userId)) throw new IncidentError('forbidden', 'You are not on call this week');
    if (userId !== state.hostId) throw new IncidentError('forbidden', 'Only the game’s creator can skip the wait');
    const pick = this.pick(state.seed);
    return useLibraryWeek(state, pick.week, pick.id, 'skipped by the game’s creator', now, this.answerSeat(gameId, state), userId);
  }

  requestBriefing(): PlayerTaskView {
    throw new AppError('invalid_state', 'No agents on call: page the staff instead');
  }

  summary(gameId: string, userId: string): IncidentView {
    this.lobby.requireMember(gameId, userId);
    const { state } = this.requireWorld(this.db, gameId);
    return this.view(gameId, state);
  }

  /** Winners: more stars, then fewer users affected. Losers: further into the week. */
  standing(gameId: string): EventStanding | null {
    const row = this.db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    if (!row) return null;
    const s = withDefaults(row.state as IncidentState);
    const finished = isTerminal(s.phase);
    const affected = totalAffected(s);
    const within = { week: 0, page: 0, night: 0.4, debrief: 0.9, postmortem: 0, done: 0 }[s.phase];
    const progress = finished ? 1 : s.phase === 'postmortem' ? 0.95 : Math.min(0.9, (s.night - 1 + within) / INCIDENT_RULES.nights);
    const k = (n: number) => `${Math.round(n / 1000)}k`;
    const stars = s.outcome?.stars ?? 0;
    const label = finished
      ? `${s.outcome?.result === 'victory' ? 'Culprit found' : 'Culprit missed'} · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · ${k(affected)} users`
      : s.phase === 'week'
        ? 'Planning the week'
        : s.phase === 'postmortem'
          ? `Post-mortem · ${k(affected)} users`
          : `Night ${s.night} of ${INCIDENT_RULES.nights}${affected ? ` · ${k(affected)} users so far` : ''}`;
    return {
      finished,
      won: finished ? s.outcome?.result === 'victory' : null,
      score: finished ? stars * 1_000_000 + Math.max(0, 999_999 - affected) : Math.round(progress * 100),
      label,
      progress,
      finishedAt: finished ? new Date(row.updatedAt).toISOString() : null,
    };
  }

  /**
   * After a host restart, whatever was counting down gets a little time back, then runs on. AI
   * work in flight died with the host: a crew waiting for its week gets a built-in one, and a page
   * waiting for its answer gets the pre-written one (typed pages carry on once the bridge is back).
   */
  recover(): void {
    for (const id of this.activeGameIds()) {
      const now = this.now();
      const state = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, id);
        if (!world) return null;
        let s = world.state;
        let version = world.version;
        const step = (r: IncidentResult | null) => {
          if (!r) return;
          this.write(tx, id, version, s, r, now);
          version = r.state.version;
          s = r.state;
        };
        if (s.phase === 'week') {
          const pick = this.pick(s.seed);
          step(useLibraryWeek(s, pick.week, pick.id, 'the host restarted', now, s.aiSeat));
        }
        step(answerBuiltIn(s, 'the host restarted', false));
        step(resumeAfterRestart(s, now));
        return s;
      });
      for (const row of this.tasks?.openTasksOfType(id, [...INCIDENT_TASK_TYPES]) ?? []) this.tasks!.cancel(row.id, 'The host restarted');
      if (state) this.track(id, state);
    }
  }

  /** A bridge came (back): a typed page waiting without a task may be answered now. */
  providerReady(): void {
    for (const id of this.activeGameIds()) {
      const s = this.loadWorld(this.db, id)?.state;
      if (s?.pending && !s.pending.taskId) this.requestAnswer(id);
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
      const applied = world.state.phase === 'week' ? this.weekTimeout(gameId, world.state, now) : tickIncident(world.state, now);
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

  private afterChange(gameId: string, state: IncidentState, ended: boolean): void {
    this.broadcast(gameId, state);
    if (ended) this.notifier.statusChanged(gameId);
    this.track(gameId, state);
    if (state.phase !== 'week') {
      this.dropTasks(gameId, WEEK_TASK, 'Too late: a built-in week came in');
      this.shareWeek(gameId);
    }
    if (!state.pending) this.dropTasks(gameId, ANSWER_TASK, 'Too late: the night is over');
  }

  /** The lead crew of an event has its week: the crews waiting for it take the same one. */
  private shareWeek(gameId: string): void {
    if (this.shared.has(gameId)) return;
    this.shared.add(gameId);
    const link = eventLinkOf(this.db, gameId);
    if (link?.isLead) for (const id of link.siblingIds) this.requestWeek(id);
  }

  /** One crew takes the lead crew's week (AI-written or built-in); its own roles are dealt by its seed. */
  private takeWeek(gameId: string, lead: IncidentState): void {
    this.commit(gameId, (st) => {
      if (st.phase !== 'week' || !lead.week) return null;
      return installWeek(st, lead.week, lead.source ?? 'library', lead.libraryId, this.now(), this.answerSeat(gameId, st));
    });
  }

  /** The wait for the AI's week is over: a built-in one comes in. */
  private weekTimeout(gameId: string, state: IncidentState, now: number): IncidentResult | null {
    if (state.deadline === null || now < state.deadline) return null;
    const pick = this.pick(state.seed);
    return useLibraryWeek(state, pick.week, pick.id, 'the AI took too long', now, this.answerSeat(gameId, state));
  }

  // -------------------------------------------------------------------------
  // The host's AI: the week at the start, the staff's answers to typed pages
  // -------------------------------------------------------------------------

  /** Whose seat writes: the seat already chosen, in an event the event host, then the game's creator, then the crew. */
  writerFor(gameId: string, s: IncidentState): string | null {
    const host = this.lobby.getGame(gameId)?.hostUserId;
    const eventHost = eventLinkOf(this.db, gameId)?.hostUserId;
    const order = [...new Set([...(s.aiSeat ? [s.aiSeat] : []), ...(eventHost ? [eventHost] : []), ...(host ? [host] : []), ...s.players])];
    return order.find((u) => this.canWrite(u)) ?? null;
  }

  /** The seat that will answer typed pages with a built-in week (null: topics only). */
  private answerSeat(gameId: string, s: IncidentState): string | null {
    return this.tasks && this.link ? this.writerFor(gameId, s) : null;
  }

  private canWrite(userId: string | null): boolean {
    if (!userId || !this.link) return false;
    const status = this.link.providerStatus(userId);
    if (!status?.available || !this.link.onServerMachine(userId)) return false;
    return this.link.liveAi || SIMULATED_PROVIDERS.has(status.providerId);
  }

  /** Asks the host's AI for the week; nobody to ask (or the bridge just dropped): a built-in one. */
  private requestWeek(gameId: string, attempt = 1): void {
    if (!this.tasks || !this.link || this.lobby.getGame(gameId)?.status !== 'active') return;
    const world = this.loadWorld(this.db, gameId);
    if (!world || world.state.phase !== 'week' || (attempt === 1 && world.state.writer)) return;
    const s = world.state;
    // In an event only the lead crew asks (on the event host's seat); the other crews wait and take
    // the same week (shareWeek). If the lead crew is gone, the same built-in week (same seed).
    const link = eventLinkOf(this.db, gameId);
    if (link && !link.isLead) {
      const leadActive = !!link.leadGameId && this.lobby.getGame(link.leadGameId)?.status === 'active';
      const lead = leadActive ? this.loadWorld(this.db, link.leadGameId!)?.state : null;
      if (lead && lead.phase !== 'week') return this.takeWeek(gameId, lead);
      if (leadActive) return this.commit(gameId, (st) => (st.phase === 'week' && st.deadline === null ? waitForLead(st, this.now()) : null));
      return this.commit(gameId, (st) => (st.phase === 'week' ? this.fallback(gameId, st, 'the event’s lead crew is gone') : null));
    }
    const writer = this.writerFor(gameId, s);
    const row = writer
      ? this.tasks.createTasks(
          gameId,
          [{ userId: writer, taskType: WEEK_TASK, title: '3 AM Incident: write the week', instructions: WEEK_INSTRUCTIONS, context: weekContext(s, this.library.map((l) => l.week.company)) }],
          writer,
          'incident.week.requested',
        )[0]
      : undefined;
    if (!row || row.status === 'pending') {
      if (row) this.tasks.cancel(row.id, 'The week writer is not reachable');
      return this.commit(gameId, (st) => (st.phase === 'week' ? this.fallback(gameId, st, writer ? 'the AI is not reachable' : 'no AI on the host') : null));
    }
    this.commit(gameId, (st) => (st.phase === 'week' ? startWriting(st, row.id, writer!, attempt, this.now()) : null));
  }

  private fallback(gameId: string, s: IncidentState, reason: string): IncidentResult {
    const pick = this.pick(s.seed);
    return useLibraryWeek(s, pick.week, pick.id, reason, this.now(), this.answerSeat(gameId, s));
  }

  /** The week task finished: use it (after the checks), retry once while there is time, or a built-in week. */
  private weekSettled(row: TaskRow): void {
    const s = this.loadWorld(this.db, row.gameId)?.state;
    const writer = s?.writer;
    if (!s || s.phase !== 'week' || !writer || writer.taskId !== row.id) return;
    if (row.status === 'cancelled') return; // withdrawn on purpose (restart, skip, game ended)
    let reason = row.error ?? row.status;
    if (row.status === 'completed') {
      try {
        installWeek(s, row.result, 'ai', null, this.now()); // the checks, on a copy
        this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? installWeek(st, row.result, 'ai', null, this.now(), st.aiSeat) : null));
        return;
      } catch (err) {
        if (!(err instanceof IncidentError)) throw err;
        reason = err.message;
      }
    }
    const timeLeft = (s.deadline ?? 0) - this.now();
    this.commit(row.gameId, (st) => (st.writer?.taskId === row.id ? rejectWeek(st, reason) : null));
    if (writer.attempt < MAX_ATTEMPTS && timeLeft >= INCIDENT_RULES.minRetryMs && this.canWrite(s.aiSeat)) this.requestWeek(row.gameId, writer.attempt + 1);
    else this.commit(row.gameId, (st) => (st.phase === 'week' ? this.fallback(row.gameId, st, `the AI's week was not usable: ${reason}`) : null));
  }

  /** Hands the pending typed page to the host's AI, or gives the pre-written answer if it is gone. */
  private requestAnswer(gameId: string, retryOf: string | null = null): void {
    if (!this.tasks || this.lobby.getGame(gameId)?.status !== 'active') return;
    const s = this.loadWorld(this.db, gameId)?.state;
    const p = s?.pending;
    if (!s || !p || p.taskId !== retryOf) return;
    const same = (st: IncidentState) => st.pending?.id === p.id && st.pending.taskId === retryOf;
    const seat = this.writerFor(gameId, s);
    if (!seat) return this.commit(gameId, (st) => (same(st) ? answerBuiltIn(st, 'the host’s AI is not connected', true) : null));
    const staff = s.week!.staff[p.staff]!;
    const [row] = this.tasks.createTasks(
      gameId,
      [{ userId: seat, taskType: ANSWER_TASK, title: `3 AM Incident: ${staff.name} answers the page`, instructions: ANSWER_INSTRUCTIONS, context: answerContext(s, p, admissionFor(s, p.staff, p.clue)) }],
      seat,
      'incident.answer.requested',
    );
    if (!row || row.status === 'pending') {
      if (row) this.tasks.cancel(row.id, 'The host’s AI is not reachable');
      return this.commit(gameId, (st) => (same(st) ? answerBuiltIn(st, 'the host’s AI is not reachable', true) : null));
    }
    const attempt = retryOf ? p.attempt + 1 : p.attempt;
    this.commit(gameId, (st) => (same(st) ? startAnswering(st, row.id, attempt) : null));
  }

  /** The answer task finished: record the reply (the server decides what it admits), retry once, or the pre-written answer. */
  private answerSettled(row: TaskRow): void {
    const s = this.loadWorld(this.db, row.gameId)?.state;
    const p = s?.pending;
    if (!s || !p || p.taskId !== row.id) return;
    if (row.status === 'cancelled') return; // withdrawn on purpose (restart, night over, game ended)
    let reason = row.error ?? row.status;
    if (row.status === 'completed') {
      try {
        resolveTypedAnswer(s, row.id, row.result); // the checks, on a copy
        this.commit(row.gameId, (st) => (st.pending?.taskId === row.id ? resolveTypedAnswer(st, row.id, row.result) : null));
        return;
      } catch (err) {
        if (!(err instanceof IncidentError)) throw err;
        reason = err.message;
      }
    }
    if (p.attempt < MAX_ATTEMPTS && this.writerFor(row.gameId, s)) return this.requestAnswer(row.gameId, row.id);
    this.commit(row.gameId, (st) => (st.pending?.taskId === row.id ? answerBuiltIn(st, reason, true) : null));
  }

  private dropTasks(gameId: string, taskType: string, reason: string): void {
    if (!this.tasks) return;
    for (const row of this.tasks.openTasksOfType(gameId, [taskType])) this.tasks.cancel(row.id, reason);
  }

  /** Applies a change to one game's world in a transaction, then pushes it. */
  private commit(gameId: string, change: (s: IncidentState) => IncidentResult | null): void {
    const now = this.now();
    let result: { state: IncidentState; ended: boolean } | null = null;
    try {
      result = this.db.transaction((tx) => {
        const world = this.loadWorld(tx, gameId);
        if (!world) return null;
        const applied = change(world.state);
        if (!applied) return null;
        return { state: applied.state, ended: this.write(tx, gameId, world.version, world.state, applied, now) };
      });
    } catch (err) {
      if (!(err instanceof IncidentError)) throw err;
    }
    if (result) this.afterChange(gameId, result.state, result.ended);
  }

  private pick(seed: number): LibraryWeek {
    return this.library[Math.abs(seed) % this.library.length]!;
  }

  /** Keeps the clock running while any game has a deadline. */
  private track(gameId: string, state: IncidentState): void {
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

  private write(tx: Tx, gameId: string, readVersion: number, before: IncidentState, applied: IncidentResult, now: number, actionId?: string): boolean {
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

  /** Shared view to the room, and each player's own roles and clues to them alone. */
  private broadcast(gameId: string, s: IncidentState): void {
    this.notifier.stateChanged(this.view(gameId, s));
    for (const p of s.players) this.notifier.meChanged(p, { gameId, version: s.version, me: incidentPrivateView(s, p) });
  }

  private view(gameId: string, s: IncidentState): IncidentView {
    return incidentView(gameId, s, this.names(gameId), this.now());
  }

  /** For tests. */
  isLive(gameId: string): boolean {
    return this.live.has(gameId);
  }

  private activeGameIds(): string[] {
    return this.db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.gameType, 'incident'), eq(games.status, 'active')))
      .all()
      .map((g) => g.id);
  }

  private loadWorld(db: DbOrTx, gameId: string): { version: number; state: IncidentState } | null {
    const row = db.select().from(worldStates).where(eq(worldStates.gameId, gameId)).get();
    return row ? { version: row.version, state: withDefaults(row.state as IncidentState) } : null;
  }

  private requireWorld(db: DbOrTx, gameId: string): { version: number; state: IncidentState } {
    const world = this.loadWorld(db, gameId);
    if (!world) throw notFound('Week (it has not started yet)');
    return world;
  }

  private names(gameId: string): Map<string, string> {
    return new Map(this.lobby.members(gameId).map((m) => [m.userId, m.displayName]));
  }
}

function toAppError(err: unknown): unknown {
  if (!(err instanceof IncidentError)) return err;
  const code = err.code === 'invalid_action' ? 'bad_request' : err.code === 'forbidden' ? 'forbidden' : 'invalid_state';
  return new AppError(code, err.message);
}
