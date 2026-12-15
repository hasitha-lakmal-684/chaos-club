import { GameId, type GameSummary } from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';

export const GameParams = z.object({ gameId: GameId });

export function registerLobbyRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/games', async (req): Promise<GameSummary[]> => {
    const user = ctx.requireUser(req);
    // The admin sees every game (to clear out old ones); everyone else the open ones and their own.
    return ctx.lobby.listGames(user.id, ctx.admin.isAdmin(user.id));
  });

  /** The admin removes any game: ended first if it is still going, then off every list. */
  app.delete('/api/games/:gameId', async (req) => {
    const user = ctx.requireUser(req);
    if (!ctx.admin.isAdmin(user.id)) throw new AppError('forbidden', 'Only the admin can remove games');
    const { gameId } = GameParams.parse(req.params);
    // End it the ordinary way first, so anyone still in it sees "ended" (removed games aren't pushed).
    if (ctx.lobby.closeAsSystem(gameId, user.id, 'removed-by-admin')) {
      ctx.tasks.cancelOpenForGame(gameId, 'the admin removed the game');
      ctx.broadcaster.broadcast(gameId);
    }
    ctx.lobby.remove(gameId, user.id);
    ctx.broadcaster.broadcast(gameId);
    ctx.broadcaster.gamesChanged();
    return { ok: true };
  });

  app.post('/api/games', async (req, reply): Promise<GameSummary> => {
    const user = ctx.requireUser(req);
    if (ctx.config.adminOnlyCreate && !ctx.admin.isAdmin(user.id)) throw new AppError('forbidden', 'Only the admin can create games. Join one when it opens.');
    const game = ctx.lobby.createGame(user.id, req.body);
    ctx.broadcaster.gamesChanged();
    reply.status(201);
    return game;
  });

  app.get('/api/games/:gameId', async (req): Promise<GameSummary> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.lobby.getSummary(gameId, user.id);
  });

  app.post('/api/games/:gameId/join', async (req): Promise<GameSummary> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    const { summary, changed } = ctx.lobby.join(gameId, user.id);
    if (changed) {
      ctx.broadcaster.broadcast(gameId);
      ctx.broadcaster.gamesChanged();
    }
    return summary;
  });

  app.post('/api/games/:gameId/leave', async (req) => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    ctx.lobby.leave(gameId, user.id);
    ctx.broadcaster.removeFromGame(gameId, user.id);
    ctx.broadcaster.broadcast(gameId);
    ctx.broadcaster.gamesChanged();
    return { ok: true };
  });

  app.post('/api/games/:gameId/close', async (req): Promise<GameSummary> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    ctx.lobby.close(gameId, user.id);
    ctx.tasks.cancelOpenForGame(gameId, 'the host ended the game');
    ctx.broadcaster.broadcast(gameId);
    ctx.broadcaster.gamesChanged();
    return ctx.lobby.getSummary(gameId, user.id);
  });

  app.post('/api/games/:gameId/start', async (req): Promise<GameSummary> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    const summary = ctx.games.start(gameId, user.id);
    ctx.broadcaster.broadcast(gameId);
    ctx.broadcaster.gamesChanged();
    return summary;
  });
}
