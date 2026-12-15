import { randomInt, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import {
  CreateEventRequest,
  crewName,
  EVENT_LIMITS,
  MoveMemberRequest,
  type EventCrewView,
  type EventMemberView,
  type EventStanding,
  type EventStatus,
  type EventSummary,
  type EventView,
  type GameType,
} from '@chaos-club/shared-contracts';
import { AppError, forbidden, notFound } from '../errors.js';
import type { GameService } from '../game-engine/game-service.js';
import type { LobbyService } from '../lobby/lobby-service.js';
import type { Db, DbOrTx } from '../persistence/db.js';
import { eventMembers, events, games, users } from '../persistence/schema.js';
import { crewCount, splitIntoCrews } from './split.js';

type EventRow = typeof events.$inferSelect;

/** A crew game's standing, from its game module (V2); null while the module has none. */
export type StandingFn = (gameId: string) => EventStanding | null;

/**
 * Ranks crews that have a standing: winners first (higher score, then faster), then crews that
 * lost (higher score), then crews still playing (further along). Crews without a game stay unranked.
 */
export function rankCrews(crews: EventCrewView[]): void {
  const group = (s: EventStanding) => (s.finished ? (s.won ? 0 : 1) : 2);
  const ranked = crews
    .filter((c) => c.standing)
    .sort((a, b) => {
      const x = a.standing!;
      const y = b.standing!;
      if (group(x) !== group(y)) return group(x) - group(y);
      if (x.score !== y.score) return y.score - x.score;
      return (x.finishedAt ?? '9').localeCompare(y.finishedAt ?? '9');
    });
  ranked.forEach((c, i) => (c.rank = i + 1));
}

/**
 * Events: a bigger group split into crews that all play the same game (docs/events-plan.md).
 * The event owns membership and crews; each crew plays an ordinary game created and started
 * through the lobby and game service, so every game rule, recovery and test still applies.
 */
export class EventService {
  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    private readonly games: GameService,
    /** The smallest crew a game may start with on this server (CHAOS_MIN_PLAYERS). */
    private readonly minCrew: number,
    private readonly now: () => number,
    private readonly standing: StandingFn = () => null,
    private readonly random: () => number = () => randomInt(0, 2 ** 31) / 2 ** 31,
  ) {}

  create(userId: string, input: unknown): EventView {
    const req = CreateEventRequest.parse(input);
    const now = this.now();
    const id = randomUUID();
    this.db.transaction((tx) => {
      tx.insert(events)
        .values({
          id,
          name: req.name,
          gameType: req.gameType,
          status: 'lobby',
          hostUserId: userId,
          crewSize: Math.max(req.crewSize, this.minCrew),
          hostPlays: req.hostPlays,
          seed: randomInt(0, 2 ** 31),
          createdAt: now,
          updatedAt: now,
        })
        .run();
      tx.insert(eventMembers).values({ eventId: id, userId, joinedAt: now }).run();
    });
    return this.view(id, userId);
  }

  /** Open events anyone can join, plus every event the user belongs to (newest first). */
  /** Open and running events, plus the user's own; `all` (the admin): every event. Never removed ones. */
  list(userId: string, all = false): EventSummary[] {
    const mine = this.db
      .select({ id: eventMembers.eventId })
      .from(eventMembers)
      .where(and(eq(eventMembers.userId, userId), isNull(eventMembers.leftAt)));
    const rows = this.db
      .select()
      .from(events)
      .where(and(isNull(events.removedAt), all ? undefined : or(eq(events.status, 'lobby'), eq(events.status, 'running'), inArray(events.id, mine))))
      .orderBy(desc(events.createdAt))
      .all();
    return rows.map((e) => {
      const members = this.membersOf(this.db, e.id);
      return {
        id: e.id,
        name: e.name,
        gameType: e.gameType as GameType,
        status: this.refreshStatus(e),
        hostName: this.nameOf(e.hostUserId),
        memberCount: members.length,
        isMember: members.some((m) => m.userId === userId),
        createdAt: new Date(e.createdAt).toISOString(),
      };
    });
  }

  view(eventId: string, userId: string): EventView {
    const e = this.require(this.db, eventId);
    const status = this.refreshStatus(e);
    const members = this.membersOf(this.db, eventId);
    const crewGames = this.crewGames(eventId);
    const crewCountNow = Math.max(-1, ...members.map((m) => m.crew ?? -1), ...crewGames.map((g) => g.crew ?? -1)) + 1;
    const crews: EventCrewView[] = Array.from({ length: crewCountNow }, (_, index) => {
      const game = crewGames.find((g) => g.crew === index) ?? null;
      return {
        index,
        name: crewName(index),
        members: members.filter((m) => m.crew === index),
        gameId: game?.id ?? null,
        gameStatus: game?.status ?? null,
        standing: game ? this.standing(game.id) : null,
        rank: null,
      };
    });
    rankCrews(crews);
    const me = members.find((m) => m.userId === userId) ?? null;
    return {
      id: e.id,
      name: e.name,
      gameType: e.gameType as GameType,
      status,
      hostUserId: e.hostUserId,
      hostName: this.nameOf(e.hostUserId),
      hostPlays: e.hostPlays,
      crewSize: e.crewSize,
      minCrew: this.minCrew,
      maxCrew: EVENT_LIMITS.maxCrewSize,
      maxMembers: EVENT_LIMITS.maxMembers,
      members,
      crews,
      me: {
        isMember: !!me,
        isHost: e.hostUserId === userId,
        crew: me?.crew ?? null,
        gameId: me?.crew != null ? (crews[me.crew]?.gameId ?? null) : null,
      },
      createdAt: new Date(e.createdAt).toISOString(),
    };
  }

  /** Idempotent. New people after a split have no crew until the host splits again or moves them. */
  join(eventId: string, userId: string): void {
    const now = this.now();
    this.db.transaction((tx) => {
      const e = this.require(tx, eventId);
      const row = tx.select().from(eventMembers).where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId))).get();
      if (row && row.leftAt === null) return;
      if (e.status !== 'lobby') throw new AppError('invalid_state', 'This event has already started');
      if (this.membersOf(tx, eventId).length >= EVENT_LIMITS.maxMembers) throw new AppError('game_full', 'The event is full');
      if (row) {
        tx.update(eventMembers)
          .set({ leftAt: null, joinedAt: now, crew: null })
          .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)))
          .run();
      } else {
        tx.insert(eventMembers).values({ eventId, userId, joinedAt: now }).run();
      }
      this.touch(tx, eventId, now);
    });
  }

  leave(eventId: string, userId: string): void {
    const now = this.now();
    this.db.transaction((tx) => {
      const e = this.require(tx, eventId);
      if (e.hostUserId === userId) throw new AppError('invalid_state', 'The host runs the event: end it instead');
      if (e.status !== 'lobby') throw new AppError('invalid_state', 'The event has already started');
      tx.update(eventMembers)
        .set({ leftAt: now, crew: null })
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)))
        .run();
      this.touch(tx, eventId, now);
    });
  }

  /** Host: random, balanced crews within the game's limits. Can be repeated until the start. */
  split(eventId: string, userId: string): void {
    const now = this.now();
    this.db.transaction((tx) => {
      const e = this.requireHostInLobby(tx, eventId, userId);
      const players = this.membersOf(tx, eventId).filter((m) => e.hostPlays || m.userId !== e.hostUserId);
      const k = crewCount(players.length, e.crewSize, this.minCrew, EVENT_LIMITS.maxCrewSize);
      if (k === null) throw new AppError('invalid_state', `Need at least ${this.minCrew} players for a crew (have ${players.length})`);
      tx.update(eventMembers).set({ crew: null }).where(eq(eventMembers.eventId, eventId)).run();
      splitIntoCrews(
        players.map((p) => p.userId),
        k,
        this.random,
      ).forEach((crew, index) => {
        for (const member of crew) {
          tx.update(eventMembers)
            .set({ crew: index })
            .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, member)))
            .run();
        }
      });
      this.touch(tx, eventId, now);
    });
  }

  /** Host: put one person into another (existing) crew. */
  move(eventId: string, userId: string, input: unknown): void {
    const req = MoveMemberRequest.parse(input);
    const now = this.now();
    this.db.transaction((tx) => {
      const e = this.requireHostInLobby(tx, eventId, userId);
      const members = this.membersOf(tx, eventId);
      const crews = Math.max(-1, ...members.map((m) => m.crew ?? -1)) + 1;
      if (crews === 0) throw new AppError('invalid_state', 'Split into crews first');
      if (req.crew >= crews) throw new AppError('bad_request', 'There is no such crew');
      if (!members.some((m) => m.userId === req.userId)) throw notFound('Event member');
      if (req.userId === e.hostUserId && !e.hostPlays) throw new AppError('invalid_state', 'The host is not playing in this event');
      tx.update(eventMembers)
        .set({ crew: req.crew })
        .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, req.userId)))
        .run();
      this.touch(tx, eventId, now);
    });
  }

  /**
   * Host: one game per crew, every crew the same seed, all started at once. Returns the new game
   * ids. Checked first: every player has a crew and every crew is within the game's limits.
   */
  start(eventId: string, userId: string): string[] {
    const now = this.now();
    const plan = this.db.transaction((tx) => {
      const e = this.requireHostInLobby(tx, eventId, userId);
      const members = this.membersOf(tx, eventId);
      const players = members.filter((m) => e.hostPlays || m.userId !== e.hostUserId);
      const loose = players.filter((m) => m.crew === null);
      if (loose.length) throw new AppError('invalid_state', `${loose.length} ${loose.length === 1 ? 'person has' : 'people have'} no crew yet: split again or move them`);
      const crews = Math.max(-1, ...players.map((m) => m.crew!)) + 1;
      if (crews === 0) throw new AppError('invalid_state', 'Split into crews first');
      const byCrew = Array.from({ length: crews }, (_, i) => players.filter((m) => m.crew === i));
      byCrew.forEach((crew, i) => {
        if (crew.length < this.minCrew || crew.length > EVENT_LIMITS.maxCrewSize) {
          throw new AppError('invalid_state', `${crewName(i)} has ${crew.length}: every crew needs ${this.minCrew}–${EVENT_LIMITS.maxCrewSize}`);
        }
      });
      tx.update(events).set({ status: 'running', updatedAt: now }).where(eq(events.id, eventId)).run();
      return { e, byCrew };
    });

    const ids: string[] = [];
    plan.byCrew.forEach((crew, index) => {
      const host = crew.some((m) => m.userId === plan.e.hostUserId) ? plan.e.hostUserId : crew[0]!.userId;
      const gameId = this.lobby.createEventGame({
        name: `${plan.e.name} · ${crewName(index)}`,
        gameType: plan.e.gameType as GameType,
        hostUserId: host,
        memberIds: crew.map((m) => m.userId),
        eventId,
        crew: index,
      });
      this.games.start(gameId, host, plan.e.seed);
      ids.push(gameId);
    });
    return ids;
  }

  /** Host: closes every crew game still running, and the event. Returns the games it closed. */
  end(eventId: string, userId: string): string[] {
    const e = this.require(this.db, eventId);
    if (e.hostUserId !== userId) throw forbidden('Only the host can end the event');
    if (e.status === 'closed') throw new AppError('invalid_state', 'This event is already over');
    const closed = this.crewGames(eventId)
      .filter((g) => this.lobby.closeAsSystem(g.id, userId, 'event-ended'))
      .map((g) => g.id);
    this.db.update(events).set({ status: 'closed', updatedAt: this.now() }).where(eq(events.id, eventId)).run();
    return closed;
  }

  /** The crews' games of an event (to end them before the admin removes it). */
  gameIdsOf(eventId: string): string[] {
    this.require(this.db, eventId);
    return this.crewGames(eventId)
      .filter((g) => g.removedAt === null)
      .map((g) => g.id);
  }

  /** The event a game belongs to (to tell its watchers when the game changes). */
  eventOfGame(gameId: string): string | null {
    return this.lobby.getGame(gameId)?.eventId ?? null;
  }

  // -------------------------------------------------------------------------

  /** A running event is finished once every crew's game is over. */
  private refreshStatus(e: EventRow): EventStatus {
    if (e.status !== 'running') return e.status;
    const crewGames = this.crewGames(e.id);
    if (crewGames.length === 0 || crewGames.some((g) => g.status === 'lobby' || g.status === 'active')) return 'running';
    this.db.update(events).set({ status: 'finished', updatedAt: this.now() }).where(eq(events.id, e.id)).run();
    return 'finished';
  }

  private crewGames(eventId: string) {
    return this.db
      .select({ id: games.id, crew: games.crew, status: games.status, removedAt: games.removedAt })
      .from(games)
      .where(eq(games.eventId, eventId))
      .orderBy(asc(games.crew))
      .all();
  }

  private membersOf(tx: DbOrTx, eventId: string): EventMemberView[] {
    return tx
      .select({ userId: eventMembers.userId, displayName: users.displayName, crew: eventMembers.crew })
      .from(eventMembers)
      .innerJoin(users, eq(users.id, eventMembers.userId))
      .where(and(eq(eventMembers.eventId, eventId), isNull(eventMembers.leftAt)))
      .orderBy(asc(eventMembers.joinedAt))
      .all();
  }

  private require(tx: DbOrTx, eventId: string): EventRow {
    const e = tx.select().from(events).where(eq(events.id, eventId)).get();
    if (!e || e.removedAt !== null) throw notFound('Event');
    return e;
  }

  /**
   * The admin removes an event with all its crews' games (ended first if still going). Returns
   * the games that were still in play, to cancel their tasks and tell their players.
   */
  remove(eventId: string, actorUserId: string): string[] {
    const e = this.require(this.db, eventId);
    const live: string[] = [];
    for (const g of this.crewGames(eventId)) {
      if (g.removedAt !== null) continue;
      if (this.lobby.remove(g.id, actorUserId).wasLive) live.push(g.id);
    }
    const now = this.now();
    this.db
      .update(events)
      .set({ status: e.status === 'lobby' || e.status === 'running' ? 'closed' : e.status, removedAt: now, updatedAt: now })
      .where(eq(events.id, eventId))
      .run();
    return live;
  }

  private requireHostInLobby(tx: DbOrTx, eventId: string, userId: string): EventRow {
    const e = this.require(tx, eventId);
    if (e.hostUserId !== userId) throw forbidden('Only the host can do that');
    if (e.status !== 'lobby') throw new AppError('invalid_state', 'The event has already started');
    return e;
  }

  private touch(tx: DbOrTx, eventId: string, now: number): void {
    tx.update(events).set({ updatedAt: now }).where(eq(events.id, eventId)).run();
  }

  private nameOf(userId: string): string {
    return this.db.select({ n: users.displayName }).from(users).where(eq(users.id, userId)).get()?.n ?? 'Unknown';
  }
}
