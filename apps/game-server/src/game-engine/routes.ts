import type { PlayerTaskView } from '@chaos-club/shared-contracts';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { GameParams } from '../lobby/routes.js';
import type { AnyActionResponse, AnyGameStateResponse, AnySummaryView } from './module.js';

export function registerGameRoutes(app: FastifyInstance, ctx: AppContext): void {
  /** The shared state plus the caller's private role and clues. */
  app.get('/api/games/:gameId/state', async (req): Promise<AnyGameStateResponse> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.games.getState(gameId, user.id);
  });

  /** Game-specific actions (see each module). Idempotent per actionId. */
  app.post('/api/games/:gameId/actions', async (req): Promise<AnyActionResponse> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.games.act(gameId, user.id, req.body);
  });

  /** Ask your own field agent to analyse your role's clues (optionally with a question). */
  app.post('/api/games/:gameId/agent/briefing', async (req, reply): Promise<PlayerTaskView> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    reply.status(201);
    return ctx.games.requestBriefing(gameId, user.id, req.body);
  });

  app.get('/api/games/:gameId/summary', async (req): Promise<AnySummaryView> => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.games.summary(gameId, user.id);
  });

  app.post('/api/games/:gameId/feedback', async (req) => {
    const user = ctx.requireUser(req);
    const { gameId } = GameParams.parse(req.params);
    return ctx.games.feedback(gameId, user.id, req.body);
  });
}
