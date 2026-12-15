import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { CreateGameRequest, type GameStatus, type GameSummary, type GameType } from '@chaos-club/shared-contracts';
import { AppError, forbidden, notFound } from '../errors.js';
import type { Db, DbOrTx, Tx } from '../persistence/db.js';
import { appendEvent } from '../persistence/events.js';
import { gamePlayers, games, users } from '../persistence/schema.js';

export interface Member {
  userId: string;
  displayName: string;
  joinedAt: number;
}

type GameRow = typeof games.$inferSelect;

/** Game creation and membership. All writes are transactional and append to the event log. */
export class LobbyService {
  constructor(
    private readonly db: Db,
    private readonly minPlayersToStart: number,
    private readonly now: () => number,
  ) {}

  /**
   * Lobby games anyone can join, plus every game the user belongs to (past ones included). `all`
   * (the admin): every game, so they can clear out anyone's. Never the removed ones.
   */
  listGames(userId: string, all = false): GameSummary[] {
    const memberOf = this.db
      .select({ gameId: gamePlayers.gameId })
      .from(gamePlayers)
      .where(and(eq(gamePlayers.userId, userId), isNull(gamePlayers.leftAt)));
    const rows = this.db
      .select()
      .from(games)
      .where(
        and(
          isNull(games.removedAt),
          all ? undefined : or(eq(games.status, 'lobby'), and(inArray(games.status, ['active', 'finished', 'closed']), inArray(games.id, memberOf))),
        ),
      )
      .orderBy(desc(games.createdAt))
      .limit(all ? 200 : 50)
      .all();
    return rows.map((g) => this.toSummary(this.db, g, userId));
  }

  getSummary(gameId: string, userId: string): GameSummary {
    return this.toSummary(this.db, this.requireGame(this.db, gameId), userId);
  }

  createGame(userId: string, input: unknown): GameSummary {
    const req = CreateGameRequest.parse(input);
    const now = this.now();
    const id = randomUUID();
    return this.db.transaction((tx) => {
      tx.insert(games)
        .values({ id, name: req.name, gameType: req.gameType, status: 'lobby', hostUserId: userId, maxPlayers: req.maxPlayers, createdAt: now, updatedAt: now })
        .run();
      appendEvent(tx, id, 'game.created', userId, { name: req.name, gameType: req.gameType, maxPlayers: req.maxPlayers }, now);
      const joinSeq = appendEvent(tx, id, 'player.joined', userId, { userId }, now);
      tx.insert(gamePlayers).values({ gameId: id, userId, joinedAt: now, joinSeq }).run();
      return this.toSummary(tx, this.requireGame(tx, id), userId);
    });
  }

  /**
   * One crew's game in an event: created with the whole crew already in it (join order = the
   * given order, the crew host first). Returns the game id. The event service starts it next.
   */
  createEventGame(input: { name: string; gameType: GameType; hostUserId: string; memberIds: string[]; eventId: string; crew: number }): string {
    const now = this.now();
    const id = randomUUID();
    this.db.transaction((tx) => {
      tx.insert(games)
        .values({
          id,
          name: input.name,
          gameType: input.gameType,
          status: 'lobby',
          hostUserId: input.hostUserId,
          maxPlayers: Math.max(input.memberIds.length, 1),
          eventId: input.eventId,
          crew: input.crew,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      appendEvent(tx, id, 'game.created', input.hostUserId, { name: input.name, gameType: input.gameType, eventId: input.eventId, crew: input.crew }, now);
      const order = [input.hostUserId, ...input.memberIds.filter((m) => m !== input.hostUserId)];
      for (const userId of order) {
        const joinSeq = appendEvent(tx, id, 'player.joined', userId, { userId }, now);
        tx.insert(gamePlayers).values({ gameId: id, userId, joinedAt: now, joinSeq }).run();
      }
    });
    return id;
  }

  /** Ends a game on the system's behalf (the event host ending a whole event). No-op if it is over. */
  closeAsSystem(gameId: string, actorUserId: string, reason: string): boolean {
    const now = this.now();
    return this.db.transaction((tx) => {
      const game = this.requireGame(tx, gameId);
      if (game.status !== 'lobby' && game.status !== 'active') return false;
      tx.update(games).set({ status: 'closed', updatedAt: now }).where(eq(games.id, gameId)).run();
      appendEvent(tx, gameId, 'game.closed', actorUserId, { reason, was: game.status }, now);
      return true;
    });
  }

  /** Idempotent: joining a game you're already in is a no-op. */
  join(gameId: string, userId: string): { summary: GameSummary; changed: boolean } {
    const now = this.now();
    return this.db.transaction((tx) => {
      const game = this.requireGame(tx, gameId);
      const membership = tx
        .select()
        .from(gamePlayers)
        .where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.userId, userId)))
        .get();
      if (membership && membership.leftAt === null) {
        return { summary: this.toSummary(tx, game, userId), changed: false };
      }
      if (game.status !== 'lobby') throw new AppError('invalid_state', 'This expedition has already launched');
      if (this.memberCount(tx, gameId) >= game.maxPlayers) throw new AppError('game_full', 'The crew is full');
      const joinSeq = appendEvent(tx, gameId, 'player.joined', userId, { userId }, now);
      if (membership) {
        tx.update(gamePlayers)
          .set({ leftAt: null, joinedAt: now, joinSeq })
          .where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.userId, userId)))
          .run();
      } else {
        tx.insert(gamePlayers).values({ gameId, userId, joinedAt: now, joinSeq }).run();
      }
      return { summary: this.toSummary(tx, this.requireGame(tx, gameId), userId), changed: true };
    });
  }

  /** Leaving is only possible before launch. If the host leaves, the longest-waiting player takes over. */
  leave(gameId: string, userId: string): void {
    const now = this.now();
    this.db.transaction((tx) => {
      const game = this.requireGame(tx, gameId);
      if (!this.isMemberTx(tx, gameId, userId)) return;
      if (game.status !== 'lobby') throw new AppError('invalid_state', 'You cannot abandon a launched expedition');
      tx.update(gamePlayers)
        .set({ leftAt: now })
        .where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.userId, userId)))
        .run();
      appendEvent(tx, gameId, 'player.left', userId, { userId }, now);
      if (game.hostUserId !== userId) return;
      const next = this.membersTx(tx, gameId)[0];
      if (next) {
        tx.update(games).set({ hostUserId: next.userId }).where(eq(games.id, gameId)).run();
        appendEvent(tx, gameId, 'host.changed', userId, { from: userId, to: next.userId }, now);
      } else {
        tx.update(games).set({ status: 'closed' }).where(eq(games.id, gameId)).run();
        appendEvent(tx, gameId, 'game.closed', userId, { reason: 'empty' }, now);
      }
    });
  }

  /**
   * Launches the expedition. `onStart` runs inside the same transaction (e.g. to create the
   * game world), so a failure there leaves the game in the lobby.
   */
  start(
    gameId: string,
    userId: string,
    onStart?: (tx: Tx, game: { id: string; gameType: string }, crew: Member[], now: number) => void,
  ): GameSummary {
    const now = this.now();
    return this.db.transaction((tx) => {
      const game = this.requireGame(tx, gameId);
      if (game.hostUserId !== userId) throw forbidden('Only the host can launch the expedition');
      if (game.status !== 'lobby') throw new AppError('invalid_state', 'The expedition has already launched');
      const crew = this.memberCount(tx, gameId);
      if (crew < this.minPlayersToStart) {
        throw new AppError('invalid_state', `Need at least ${this.minPlayersToStart} survivors to launch (have ${crew})`);
      }
      tx.update(games).set({ status: 'active' }).where(eq(games.id, gameId)).run();
      appendEvent(tx, gameId, 'game.started', userId, { crew }, now);
      onStart?.(tx, { id: game.id, gameType: game.gameType }, this.membersTx(tx, gameId), now);
      return this.toSummary(tx, this.requireGame(tx, gameId), userId);
    });
  }

  /** The host ends a game that is still open or in play. It moves to everyone's past games. */
  close(gameId: string, userId: string): void {
    const now = this.now();
    this.db.transaction((tx) => {
      const game = this.requireGame(tx, gameId);
      if (game.hostUserId !== userId) throw forbidden('Only the host can end this game');
      if (game.status !== 'lobby' && game.status !== 'active') throw new AppError('invalid_state', 'This game is already over');
      tx.update(games).set({ status: 'closed', updatedAt: now }).where(eq(games.id, gameId)).run();
      appendEvent(tx, gameId, 'game.closed', userId, { reason: 'ended-by-host', was: game.status }, now);
    });
  }

  members(gameId: string): Member[] {
    return this.membersTx(this.db, gameId);
  }

  isMember(gameId: string, userId: string): boolean {
    return this.isMemberTx(this.db, gameId, userId);
  }

  /** Throws unless the game exists and the user is a current member. */
  requireMember(gameId: string, userId: string): GameRow {
    const game = this.requireGame(this.db, gameId);
    if (!this.isMemberTx(this.db, gameId, userId)) throw forbidden('You are not part of this crew');
    return game;
  }

  getGame(gameId: string): GameRow | null {
    return this.db.select().from(games).where(eq(games.id, gameId)).get() ?? null;
  }

  /** Games (lobby or active) the user currently belongs to. */
  openGameIdsFor(userId: string): string[] {
    return this.db
      .select({ id: games.id })
      .from(games)
      .innerJoin(gamePlayers, eq(gamePlayers.gameId, games.id))
      .where(and(eq(gamePlayers.userId, userId), isNull(gamePlayers.leftAt), inArray(games.status, ['lobby', 'active'])))
      .all()
      .map((r) => r.id);
  }

  // -------------------------------------------------------------------------

  private requireGame(tx: DbOrTx, gameId: string): GameRow {
    const game = tx.select().from(games).where(eq(games.id, gameId)).get();
    if (!game || game.removedAt !== null) throw notFound('Game');
    return game;
  }

  /**
   * The admin removes a game: ended first if it is still open or in play, then off every list and
   * page. Its history stays in the database. Returns whether it was in play (to cancel its tasks).
   */
  remove(gameId: string, actorUserId: string): { wasLive: boolean } {
    const now = this.now();
    return this.db.transaction((tx) => {
      const game = this.requireGame(tx, gameId);
      const wasLive = game.status === 'lobby' || game.status === 'active';
      if (wasLive) {
        tx.update(games).set({ status: 'closed' }).where(eq(games.id, gameId)).run();
        appendEvent(tx, gameId, 'game.closed', actorUserId, { reason: 'removed-by-admin', was: game.status }, now);
      }
      tx.update(games).set({ removedAt: now, updatedAt: now }).where(eq(games.id, gameId)).run();
      appendEvent(tx, gameId, 'game.removed', actorUserId, { was: game.status }, now);
      return { wasLive };
    });
  }

  private membersTx(tx: DbOrTx, gameId: string): Member[] {
    return tx
      .select({ userId: gamePlayers.userId, displayName: users.displayName, joinedAt: gamePlayers.joinedAt })
      .from(gamePlayers)
      .innerJoin(users, eq(users.id, gamePlayers.userId))
      .where(and(eq(gamePlayers.gameId, gameId), isNull(gamePlayers.leftAt)))
      .orderBy(asc(gamePlayers.joinSeq))
      .all();
  }

  private memberCount(tx: DbOrTx, gameId: string): number {
    const row = tx
      .select({ n: count() })
      .from(gamePlayers)
      .where(and(eq(gamePlayers.gameId, gameId), isNull(gamePlayers.leftAt)))
      .get();
    return row?.n ?? 0;
  }

  private isMemberTx(tx: DbOrTx, gameId: string, userId: string): boolean {
    const row = tx
      .select({ userId: gamePlayers.userId })
      .from(gamePlayers)
      .where(and(eq(gamePlayers.gameId, gameId), eq(gamePlayers.userId, userId), isNull(gamePlayers.leftAt)))
      .get();
    return row !== undefined;
  }

  private toSummary(tx: DbOrTx, g: GameRow, viewerId: string): GameSummary {
    const host = tx.select({ displayName: users.displayName }).from(users).where(eq(users.id, g.hostUserId)).get();
    return {
      id: g.id,
      name: g.name,
      gameType: g.gameType as GameType,
      status: g.status as GameStatus,
      hostUserId: g.hostUserId,
      hostName: host?.displayName ?? 'Unknown',
      playerCount: this.memberCount(tx, g.id),
      maxPlayers: g.maxPlayers,
      minPlayersToStart: this.minPlayersToStart,
      createdAt: new Date(g.createdAt).toISOString(),
      isMember: this.isMemberTx(tx, g.id, viewerId),
      eventId: g.eventId ?? null,
    };
  }
}
