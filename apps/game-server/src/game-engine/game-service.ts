import { FeedbackRequest, type EventStanding, type GameSummary, type PlayerTaskView } from '@chaos-club/shared-contracts';
import { AppError } from '../errors.js';
import type { LobbyService } from '../lobby/lobby-service.js';
import type { Db } from '../persistence/db.js';
import { appendEvent } from '../persistence/events.js';
import { gameFeedback } from '../persistence/schema.js';
import type { AnyActionResponse, AnyGameStateResponse, AnySummaryView, GameModule } from './module.js';

/**
 * Routes game requests to the module for the game's type (`games.game_type`), and owns what all
 * games share: launching from the lobby and end-of-game feedback.
 */
export class GameService {
  private readonly modules: Map<string, GameModule>;

  constructor(
    private readonly db: Db,
    private readonly lobby: LobbyService,
    modules: GameModule[],
    private readonly now: () => number,
  ) {
    this.modules = new Map(modules.map((m) => [m.type, m]));
  }

  /** Launches the game and creates its world in the same transaction. */
  /** `seed` makes the world reproducible (an event gives every crew the same one). */
  start(gameId: string, userId: string, seed?: number): GameSummary {
    const module = this.moduleFor(this.lobby.getGame(gameId)?.gameType);
    const summary = this.lobby.start(gameId, userId, (tx, game, crew, now) => module.initWorld(tx, game, crew, now, seed));
    module.afterStart(gameId);
    return summary;
  }

  getState(gameId: string, userId: string): AnyGameStateResponse {
    return this.moduleOf(gameId, userId).getState(gameId, userId);
  }

  act(gameId: string, userId: string, raw: unknown): AnyActionResponse {
    return this.liveModuleOf(gameId, userId).act(gameId, userId, raw);
  }

  requestBriefing(gameId: string, userId: string, raw: unknown): PlayerTaskView {
    return this.liveModuleOf(gameId, userId).requestBriefing(gameId, userId, raw);
  }

  /** How a game is going, for an event's board (null if its module has no standing). */
  standing(gameId: string): EventStanding | null {
    const game = this.lobby.getGame(gameId);
    if (!game) return null;
    return this.moduleFor(game.gameType).standing?.(gameId) ?? null;
  }

  summary(gameId: string, userId: string): AnySummaryView {
    return this.moduleOf(gameId, userId).summary(gameId, userId);
  }

  /** Resumes interrupted work in every game type (called once at boot). */
  recover(): void {
    for (const m of this.modules.values()) m.recover?.();
  }

  providerReady(userId: string): void {
    for (const m of this.modules.values()) m.providerReady?.(userId);
  }

  dispose(): void {
    for (const m of this.modules.values()) m.dispose?.();
  }

  feedback(gameId: string, userId: string, raw: unknown): { ok: true } {
    const body = FeedbackRequest.parse(raw);
    this.lobby.requireMember(gameId, userId);
    const now = this.now();
    this.db.transaction((tx) => {
      tx.insert(gameFeedback)
        .values({ gameId, userId, ...body, comment: body.comment ?? null, createdAt: now })
        .onConflictDoUpdate({
          target: [gameFeedback.gameId, gameFeedback.userId],
          set: { fun: body.fun, difficulty: body.difficulty, collaboration: body.collaboration, comment: body.comment ?? null, createdAt: now },
        })
        .run();
      appendEvent(tx, gameId, 'feedback.given', userId, {}, now);
    });
    return { ok: true };
  }

  private moduleOf(gameId: string, userId: string): GameModule {
    return this.moduleFor(this.lobby.requireMember(gameId, userId).gameType);
  }

  /** Like moduleOf, for requests that change a game: refused once the host has ended it. */
  private liveModuleOf(gameId: string, userId: string): GameModule {
    const game = this.lobby.requireMember(gameId, userId);
    if (game.status === 'closed') throw new AppError('invalid_state', 'The host ended this game');
    return this.moduleFor(game.gameType);
  }

  private moduleFor(gameType: string | undefined): GameModule {
    // An unknown game id falls through to lobby.start / requireMember, which report not_found.
    const module = gameType ? this.modules.get(gameType) : this.modules.values().next().value;
    if (!module) throw new AppError('internal', `No module for game type ${gameType}`);
    return module;
  }
}
